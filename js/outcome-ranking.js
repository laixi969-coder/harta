import { demandLanguage } from './demand-rules.js';
import { contactIdentity, conversationHold, refusal } from './contact-boundaries.js';
import { currentStageEvent, latestSendTime, threadKey } from './conversation-state.js';
import { matchingPublications } from './publication-identity.js';
import { publicationPrecedes } from './publication-attribution.js';
import { isRealEvidence } from './evidence-kind.js';

const day=86400000;
export const outcomeWindow={history:90,follow:7,minimum:5};
const labels={
  booking:'预约',visit:'到店',enrollment:'报名试听',fees:'询价',purchase:'求购',rental:'求租',
  commission:'委托',project:'项目需求',reach:'服务范围',referral:'联系服务商',location:'地址',
  options:'可选方案',choice:'选购比较',later:'后续计划',path:'购买渠道',scenario:'适配与交付'
};

// Use the same speaker and intent extraction for history and new candidates.
// Neither an author's identity nor the keywords that found them are features.
function kindOf(text) {
  const d=demandLanguage(text);
  if(d.seller || d.resolved || d.reported)return;
  return d.inquiry?.kind || (d.scenario?'scenario':d.purchasePath?'path':d.priceOnly?'fees':undefined);
}
const key=(platform,source,kind)=>JSON.stringify([platform,source,kind]);

function firstSends({directory,now,duplicates}) {
  const people=new Map();
  for(const contact of directory.contacts.values()){
    const {lead}=contact, person=contactIdentity(lead);
    if(!lead.authorId?.trim() || !lead.platform || duplicates.has(person))continue;
    for(const sent of lead.messages||[]){
      if(!isRealEvidence(sent) || sent.direction!=='outbound' || !['sent_manual','sent_platform'].includes(sent.status))continue;
      // Unknown platform timestamps cannot be replaced by a known later send.
      const at=Date.parse(sent.sentAt)||0, through=latestSendTime(sent,at);
      if(at>now)continue;
      const first=people.get(person);
      if(!first || through<first.at)people.set(person,{...contact,sent,at,through});
      else if(at<=first.through){
        first.ambiguous=true;
        first.at=Math.min(first.at,at);
      }
    }
  }
  return people.values();
}

function sameConversation(reply,sent,lead) {
  return reply && !reply.intake && !reply.publicationId && !reply.liveSource &&
    (!reply.platform || reply.platform===lead.platform) && threadKey(reply)===threadKey(sent);
}

function verifiedOutcome({lead,sent,at,through,blocked},scope,incoming,policy,now) {
  // A subsequent opt-out must not improve a cohort's apparent results by
  // removing the send from its denominator. Never give it positive credit.
  if(blocked)return {};
  const target=scope.opportunity||lead;
  const during=value=>Date.parse(value)>through && Date.parse(value)<=at+outcomeWindow.follow*day;
  const won=target.stage==='已成交' && during(currentStageEvent(target)?.at);

  // Follow-up assessments of other messages do not overwrite the first week.
  // A correction replaces the same evidence; withdrawal clears the whole need.
  const facts=new Map();
  function record(f){
    if(!isRealEvidence(f) || !(Date.parse(f.updatedAt)<=now))return;
    if(f.cleared || f.fit==='no')facts.clear();
    else if(during(f.observedAt))facts.set(f.sourceKey==='note'?f.observedAt:f.sourceKey,f);
  }
  for(const event of lead.events||[]){
    if(event.type==='qualification' && isRealEvidence(event) && (event.opportunityId||'')===scope.scopeId &&
      Date.parse(event.at)<=now)record(event.assessment);
  }
  record(scope.assessment);
  let replied=false,appointment=false;
  for(const f of facts.values()){
    if(f.fit!=='yes' || f.need!=='specific' || !f.note?.trim() || !(Date.parse(f.updatedAt)>=Date.parse(f.observedAt)))continue;
    if(f.policyRevision!==policy.revision || (scope.opportunity && f.productBasis!==scope.productBasis))return null;
    if(f.sourceKey!=='note'){
      const reply=f.sourceKey?.startsWith('message:') && incoming.get(f.sourceKey.slice(8));
      if(!sameConversation(reply,sent,lead) || !reply.text?.trim() || reply.text!==f.quote ||
        Date.parse(reply.receivedAt)!==Date.parse(f.observedAt) || refusal(reply.text) || conversationHold(reply.text))continue;
      replied=true;
    }
    if(f.commitment==='appointment')appointment=true;
  }
  return {replied,appointment,won};
}

function originalSignal({scope,scopes,lead,at},signals,context) {
  const op=scope.opportunity;
  const ids=op?.signalIds||lead.signalIds||[];
  if(ids.length!==1 || (op && !(Date.parse(op.signalsChangedAt||op.createdAt)<=at)))return;
  const s=signals.get(ids[0]), work=context.works.get(s?.workId);
  if(!s || !isRealEvidence(s.review) || s.leadId!==lead.id || s.platform!==lead.platform || s.authorId!==lead.authorId ||
     !scope.sources.some(r=>r.key==='signal:'+s.id) || s.sourceType==='search_summary' ||
     scopes.some(other=>other!==scope && other.opportunity?.signalIds?.includes(s.id)) ||
     !(Date.parse(s.publishedAt)<=Date.parse(s.review.at) && Date.parse(s.review.at)<=at) ||
     (work && (work.platform!==s.platform || work.organization?.archived)) ||
     (s.sourceType==='request_post' ? !work || work.authorId!==s.authorId : work?.authorId===s.authorId))return;
  const pub=context.publication(work), link=s.publicationAttribution;
  // A matching URL suggests a source for review. It cannot undo a manual unlink.
  if(pub || link || s.publicationAttributionHistory?.length){
    if(!pub || !isRealEvidence(link) || link.publicationId!==pub.id || !(Date.parse(link.confirmedAt)<=at) ||
      !matchingPublications(s,[work],[pub]).length || !publicationPrecedes(pub.publishedAt,s.publishedAt))return;
  }
  return {signal:s,source:context.sourceOf(s,work,pub)};
}

function history(context) {
  const {directory,signals,now}=context;
  const groups=new Map();
  let pending=0;
  if(!directory.contacts.size)return {groups,pending};
  const byId=new Map(signals.map(s=>[s.id,s]));
  for(const touch of firstSends(context)){
    const {scopes,lead,sent,at,through,ambiguous}=touch;
    if(!at || ambiguous || now-at>outcomeWindow.history*day || at<Date.parse(directory.policy.updatedAt) ||
       !sent.accountId || !sent.channel || sent.channel==='表单' || sent.intake ||
       context.accounts.get(sent.accountId)?.platform!==lead.platform || (sent.platform && sent.platform!==lead.platform))continue;
    const scope=scopes.find(s=>s.scopeId===(sent.opportunityId||''));
    if(!scope)continue;
    const incoming=new Map(lead.messages.filter(m=>isRealEvidence(m) && m.direction==='inbound' && m.id).map(m=>[m.id,m]));
    const prior=incoming.get(sent.replyTo);
    if(sent.replyTo && (!sameConversation(prior,sent,lead) || !(Date.parse(prior.receivedAt)<=at)))continue;
    const origin=originalSignal({...touch,scope},byId,context);
    if(!origin)continue;
    const {signal:s,source}=origin;
    const kind=kindOf(s.text);
    if(!labels[kind])continue;
    if(now-through<outcomeWindow.follow*day){pending++;continue;}
    const outcome=verifiedOutcome(touch,scope,incoming,directory.policy,now);
    if(!outcome)continue;
    const id=key(s.platform,source,kind);
    if(!groups.has(id))groups.set(id,{platform:s.platform,source,kind,label:labels[kind],
      attempts:0,replies:0,appointments:0,won:0,progressed:0,advanced:0});
    const group=groups.get(id);
    const {replied,appointment,won}=outcome;
    group.attempts++;
    if(replied)group.replies++;
    if(appointment)group.appointments++;
    if(won)group.won++;
    // Cumulative milestones, not three independent votes from one buyer.
    if(replied || appointment || won)group.progressed++;
    if(appointment || won)group.advanced++;
  }
  return {groups,pending};
}

// Wilson bounds are a conservative guard against tiny observed differences.
// These observational groups are not a randomized test of conversion uplift.
function bounds(count,n) {
  const z=1.96, p=count/n, center=count+z*z/2, radius=z*Math.sqrt(count*(1-p)+z*z/4);
  return [(center-radius)/(n+z*z),(center+radius)/(n+z*z)];
}
const milestones={won:'登记成交',advanced:'预约或成交',progressed:'有进展'};
function advantage(a,b) {
  const steps=Object.keys(milestones);
  if(steps.some(step=>a[step]*b.attempts<b[step]*a.attempts))return;
  return steps.find(step=>bounds(a[step],a.attempts)[0]>bounds(b[step],b.attempts)[1]);
}

export function calibrateReady(ready,priorities,context) {
  const {groups,pending}=history(context);
  const slots=new Map();
  if(groups.size>1)ready.forEach((item,index)=>{
    if(item.existingId || !item.authorId?.trim())return;
    const group=groups.get(key(item.platform,item.sourceLabel,kindOf(item.text)));
    if(!group || group.attempts<outcomeWindow.minimum)return;
    const {fit,rank}=priorities.get(item);
    const bucket=JSON.stringify([group.platform,group.source,fit,rank,item.score]);
    if(!slots.has(bucket))slots.set(bucket,[]);
    slots.get(bucket).push({index,item,group});
  });
  let promoted=0;
  for(const rows of slots.values()){
    const classes=[...new Set(rows.map(r=>r.group))];
    if(classes.length<2)continue;
    const leader=classes.find(g=>classes.every(other=>g===other || advantage(g,other)));
    if(!leader)continue;
    const other=classes.find(g=>g!==leader), step=advantage(leader,other);
    const rate=g=>g.label+'类 '+g[step]+'/'+g.attempts;
    // Only permute these exact slots. Unmeasured, unrelated and existing
    // contacts keep their positions even when interleaved with measured rows.
    const sorted=rows.slice().sort((a,b)=>Number(b.group===leader)-Number(a.group===leader));
    sorted.forEach(({item,index},i)=>{
      const position=rows[i].index;
      if(position<index){
        promoted++;
        item.reason+=' · 同分前移 · '+milestones[step]+'人数占比，'+rate(leader)+'，'+rate(other);
      }
      ready[position]=item;
    });
  }
  return {groups:[...groups.values()],pending,promoted};
}
