import { demandLanguage } from './demand-rules.js';
import { contactIdentity } from './contact-boundaries.js';
import { latestSendTime } from './conversation-state.js';
import { followupProgress, milestonesFor, sameConversation } from './followup-progress.js';
import { matchingPublications } from './publication-identity.js';
import { publicationPrecedes } from './publication-attribution.js';
import { isRealEvidence } from './evidence-kind.js';

const day=86400000;
export const outcomeWindow={history:90,follow:7,split:49,minimum:10};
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

// Link identities before selecting a first touch. An earlier inbound on
// another account also makes this a returning conversation, not prospecting.
function conversations({directory,now}) {
  const people=new Map();
  for(const contact of directory.contacts.values()){
    const {lead}=contact, person=contactIdentity(lead);
    if(!people.has(person))people.set(person,{sends:[],inbound:Infinity});
    const row=people.get(person);
    for(const sent of lead.messages||[]){
      if(!isRealEvidence(sent))continue;
      if(sent.direction==='inbound'){
        row.inbound=Math.min(row.inbound,Date.parse(sent.receivedAt)||0);
      }else if(sent.direction==='outbound' && ['sent_manual','sent_platform'].includes(sent.status)){
        const at=Date.parse(sent.sentAt)||0;
        if(at<=now)row.sends.push({...contact,sent,at,through:latestSendTime(sent,at)});
      }
    }
  }
  for(const row of people.values())row.sends.sort((a,b)=>a.at-b.at);
  return people;
}

function originalSignal({scope,scopes,lead,at},signals,context) {
  const op=scope.opportunity;
  const ids=op?.signalIds||lead.signalIds||[];
  if(ids.length!==1 || (op && !(Date.parse(op.signalsChangedAt||op.createdAt)<=at)))return;
  const s=signals.get(ids[0]), work=context.works.get(s?.workId);
  if(!s || !isRealEvidence(s.review) || s.leadId!==lead.id || s.platform!==lead.platform || s.authorId!==lead.authorId ||
     !scope.sources.some(r=>r.key==='signal:'+s.id) || s.sourceType==='search_summary' ||
     scopes.some(other=>other!==scope && other.opportunity?.signalIds?.includes(s.id)) ||
     !(Date.parse(s.publishedAt)<=at && Date.parse(s.publishedAt)<=Date.parse(s.review.at) && Date.parse(s.review.at)<=context.now) ||
     (work && (work.platform!==s.platform || work.organization?.archived)) ||
     (s.sourceType==='request_post' ? !work || work.authorId!==s.authorId : work?.authorId===s.authorId))return;
  const pub=context.publication(work), link=s.publicationAttribution;
  // A matching URL suggests a source for review. It cannot undo a manual unlink.
  if(pub || link || s.publicationAttributionHistory?.length){
    if(!pub || !isRealEvidence(link) || link.publicationId!==pub.id || !(Date.parse(link.confirmedAt)<=at) ||
      !matchingPublications(s,[work],[pub]).length || !publicationPrecedes(pub.publishedAt,s.publishedAt))return;
  }
  // Backfilled first sends belong in the owner report. A review made
  // after sending cannot establish what was known when choosing a prospect.
  return {signal:s,source:context.sourceOf(s,work,pub),reviewedBefore:Date.parse(s.review.at)<=at};
}

const metrics={won:'登记成交',appointments:'确认预约',replies:'有效回复'};
const counts=()=>({attempts:0,replies:0,appointments:0,won:0,progressed:0,advanced:0,blocked:0,unverified:0});
function record(row,{replied,appointment,won,unverified},blocked){
  if(unverified && !replied)row.unverified++;
  row.attempts++;
  if(blocked)row.blocked++;
  if(replied)row.replies++;
  if(appointment)row.appointments++;
  if(won)row.won++;
  if(replied || appointment || won)row.progressed++;
  if(appointment || won)row.advanced++;
}

const sample=()=>({...counts(),recent:counts(),earlier:counts()});
function observe(row,period,result,blocked,week){
  if(week)observe(row.week,period,week,blocked);
  record(row,result,blocked);
  record(row[period],result,blocked);
}

// Require independent support in both parts of the mature history. A busy
// week, a single successful cohort or a different mix of weeks cannot win.
// Wilson intervals are a filter for historical differences, not causal proof.
function bounds(count,n,z) {
  const p=count/n, center=count+z*z/2, radius=z*Math.sqrt(count*(1-p)+z*z/4);
  return [(center-radius)/(n+z*z),(center+radius)/(n+z*z)];
}
const supported=row=>Math.min(row.recent.attempts,row.earlier.attempts)>=outcomeWindow.minimum;
// Missing review is not evidence that a customer was a poor prospect.
// The winner must survive crediting every unresolved reply to the other arm.
const possible=(row,k)=>['replies','progressed'].includes(k)?Math.min(row.attempts,row[k]+row.unverified):row[k];
function noRegression(a,b){
  return a.blocked*b.attempts<=b.blocked*a.attempts &&
    [...Object.keys(metrics),'advanced','progressed'].every(k=>a[k]*b.attempts>=possible(b,k)*a.attempts);
}
function advantage(a,b){
  if(!supported(a)||!supported(b))return;
  // Compare 99% intervals overall and 95% in each period separately.
  const periods=[[a,b,2.58],[a.recent,b.recent,1.96],[a.earlier,b.earlier,1.96]];
  if(!periods.every(([x,y])=>noRegression(x,y)))return;
  return Object.keys(metrics).find(k=>periods.every(([x,y,z])=>bounds(x[k],x.attempts,z)[0]>bounds(possible(y,k),y.attempts,z)[1]));
}

// Only distinguish observable forms. Don't classify a bare greeting,
// several questions or a question written without punctuation as an answer.
function styleOf(text){
  const line=typeof text==='string' && text.normalize('NFKC').trim();
  if(!line || !/[。！!.]/.test(line) || line.includes('\n'))return;
  const body=line.replace(/^(?:你好|您好|嗨)(?:[，, ]?我是[^。!.]*)?[。!.]/,'');
  if(!/[^。!.?]{6,}[。!.]/u.test(body))return;
  if(/^[^?]+[。!.][^。!.?]+\?$/.test(body))return 'ask';
  if(!/[?吗呢]|请问|能否|是否|方便.{0,6}么/.test(body))return 'tell';
}

const variants={opening:{ask:'说明后问一句',tell:'只作说明'},timing:{early:'24–48 小时',late:'48–72 小时'}};
function experiment(type){
  return Object.entries(variants[type]).map(([id,label])=>({id,label,...sample(),week:sample()}));
}
function conclude(arms){
  const [a,b]=arms;
  for(const [best,other] of [[a,b],[b,a]]){
    const metric=advantage(best,other);
    // Faster replies alone must not trade away week-one bookings or sales.
    if(metric && noRegression(best.week,other.week) &&
      noRegression(best.week.earlier,other.week.earlier) && noRegression(best.week.recent,other.week.recent))
      return {choice:best.id,label:best.label,reason:metrics[metric]+' '+best[metric]+'/'+best.attempts+' 对 '+other[metric]+'/'+other.attempts};
  }
  if(!arms.every(supported))return {reason:'两期样本不足'};
  return {reason:arms.some(a=>a.week.unverified)?'先核实来信':'差异不稳定或指标冲突'};
}

const segmentKey=(scope,sent)=>JSON.stringify([sent.accountId,sent.channel,scope.productBasis||'[[],[]]']);
function history(context) {
  const {directory,signals,now,duplicates}=context;
  const groups=new Map(),people=conversations(context),byId=new Map(signals.map(s=>[s.id,s]));
  const total=counts(),unclassified=counts(),toReview=[],excluded={ambiguous:0,inbound:0,source:0};
  const observing=counts();
  for(const [person,{sends,inbound}] of people){
    if(!sends.length)continue;
    const [touch,repeat,third]=sends;
    const {scopes,lead,sent,at,through,blocked}=touch;
    if(at && now-at>outcomeWindow.history*day)continue;
    if(!at || !inbound || duplicates.has(person) || !lead.authorId?.trim() || repeat?.at<=through){
      excluded.ambiguous++;continue;
    }
    if(sent.replyTo || inbound<=through){excluded.inbound++;continue;}
    const scope=scopes.find(s=>s.scopeId===(sent.opportunityId||''));
    const origin=scope && originalSignal({...touch,scope},byId,context);
    const kind=origin && kindOf(origin.signal.text);
    // A channel-only conversation can prove an actual first send, but
    // cannot tell us which public signal or opening to promote.
    const direct=scope && sent.source==='channel_receipt' && sent.receipt?.type==='sent' &&
      sent.receipt.conversationKey===sent.threadId && sent.receipt.leadId===lead.id &&
      !(scope.opportunity?.signalIds||lead.signalIds||[]).length;
    if((!origin&&!direct) || at<Date.parse(directory.policy.updatedAt) || sent.followupOf || !sent.accountId ||
       !sent.channel || sent.channel==='表单' || sent.intake || sent.publicationId || sent.liveSource ||
       context.accounts.get(sent.accountId)?.platform!==lead.platform || (sent.platform && sent.platform!==lead.platform)){
      excluded.source++;continue;
    }
    let unverifiedAt;
    if(!blocked && inbound<=Math.min(now,at+outcomeWindow.follow*day)){
      const {canVerify,confirm}=followupProgress(lead,scope,directory.policy,now);
      if(canVerify && sameConversation(confirm,sent,lead) && Date.parse(confirm.receivedAt)<=at+outcomeWindow.follow*day){
        unverifiedAt=Date.parse(confirm.receivedAt);
        toReview.push({leadId:lead.id,scopeId:scope.scopeId,name:lead.authorName,at:confirm.receivedAt});
      }
    }
    const incoming=new Map(lead.messages.filter(m=>isRealEvidence(m) && m.direction==='inbound' && m.id).map(m=>[m.id,m]));
    const results=(after,end)=>{
      if(blocked)return {};
      const facts=milestonesFor(lead,scope,directory.policy,now,{sent,
        during:value=>Date.parse(value)>after && Date.parse(value)<=end,
        replyTo:id=>sameConversation(incoming.get(id),sent,lead) && incoming.get(id)
      });
      if(facts && unverifiedAt>after && unverifiedAt<=end)facts.unverified=true;
      return facts;
    };
    const outcome=results(through,Math.min(now,at+outcomeWindow.follow*day));
    if(!outcome){excluded.source++;continue;}
    if(now-through<outcomeWindow.follow*day){
      record(observing,outcome,blocked);
      continue;
    }
    record(total,outcome,blocked);
    if(!origin?.reviewedBefore || !labels[kind]){
      record(unclassified,outcome,blocked);
      continue;
    }
    const {source}=origin,platform=lead.platform,id=key(platform,source,kind);
    const period=now-at<outcomeWindow.split*day?'recent':'earlier';
    if(!groups.has(id))groups.set(id,{platform,source,kind,label:labels[kind],...counts(),segments:new Map()});
    const group=groups.get(id),segment=segmentKey(scope,sent);
    if(!group.segments.has(segment))group.segments.set(segment,{
      account:context.accounts.get(sent.accountId).name,channel:sent.channel,productIds:scope.opportunity?.productIds,
      screening:sample(),opening:experiment('opening'),timing:experiment('timing')
    });
    const row=group.segments.get(segment);
    record(group,outcome,blocked);
    observe(row.screening,period,outcome,blocked);

    // Compare opening forms before the first optional follow-up can occur.
    const style=styleOf(sent.text);
    // A prompt response from the seller after the buyer answered is
    // normal conversation. Dropping those rows would penalize fast replies.
    if(style && (!repeat || repeat.at>=through+day || inbound<repeat.at)){
      const first=results(through,at+day-1);
      if(first)observe(row.opening.find(r=>r.id===style),period,first,blocked,outcome);
    }

    // Give each second send the same 72-hour window. A message that
    // prompted the send or a different thread can never earn it credit.
    if(!repeat || repeat.lead!==lead || repeat.sent.replyTo || inbound<=repeat.through ||
       !sameConversation(repeat.sent,sent,lead) || repeat.sent.followupOf && repeat.sent.followupOf!==sent.id ||
       repeat.at<through+day || repeat.through>=at+3*day || third?.at<=repeat.through)continue;
    const early=repeat.through<at+2*day;
    if(!early && repeat.at<through+2*day)continue;
    const before=results(through,repeat.through);
    if(!before || before.appointment || before.won)continue;
    const after=results(repeat.through,repeat.at+3*day);
    if(after)observe(row.timing[early?0:1],period,after,blocked,outcome);
  }
  for(const group of groups.values())for(const row of group.segments.values()){
    row.advice={opening:conclude(row.opening),timing:conclude(row.timing)};
  }

  // Resolve against today's verified source, actor and product versions.
  // No customer copy, contact identifier or saved decision crosses cohorts.
  function guidance(leadId,scopeId,sender){
    const contact=directory.contacts.get(leadId);
    const scope=contact?.scopes.find(s=>s.scopeId===scopeId);
    if(!scope || contact.blocked || scope.review || !['A','B','C','pending'].includes(scope.code))return;
    const person=contactIdentity(contact.lead),row=people.get(person);
    if(!row || duplicates.has(person) || row.inbound<=now || row.sends.length>1)return;
    const first=row.sends[0];
    if(first && (first.lead!==contact.lead || first.sent!==sender || !first.at || sender.replyTo || sender.followupOf))return;
    const origin=originalSignal({...contact,scope,at:first?.at||now},byId,context);
    if(!origin?.reviewedBefore)return;
    const group=groups.get(key(origin.signal.platform,origin.source,kindOf(origin.signal.text)));
    const advice=group?.segments.get(segmentKey(scope,sender))?.advice[first?'timing':'opening'];
    if(advice?.choice)return advice;
  }
  return {groups,total,unclassified,observing,pending:observing.attempts,excluded,guidance,toReview:toReview.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))};
}

// Screening takes place before a sender is selected. Require a consistent
// advantage in every matching account/channel/product segment, never a pooled win.
function leadsOn(a,b){
  if(a.segments.size!==b.segments.size)return;
  let metric;
  for(const [key,row] of a.segments){
    const other=b.segments.get(key);
    const step=other && advantage(row.screening,other.screening);
    if(!step || metric && metric!==step)return;
    metric=step;
  }
  if(!noRegression(a,b) || a[metric]*b.attempts<=b[metric]*a.attempts)return;
  return metric;
}
export function calibrateReady(ready,priorities,context) {
  const {groups,...report}=history(context);
  for(const g of groups.values())g.comparable=[...g.segments.values()].every(s=>supported(s.screening));
  const slots=new Map();
  if(groups.size>1)ready.forEach((item,index)=>{
    if(item.existingId || !item.authorId?.trim())return;
    const group=groups.get(key(item.platform,item.sourceLabel,kindOf(item.text)));
    if(!group || !group.comparable)return;
    const {fit,rank}=priorities.get(item);
    const bucket=JSON.stringify([group.platform,group.source,fit,rank,item.score]);
    if(!slots.has(bucket))slots.set(bucket,[]);
    slots.get(bucket).push({index,item,group});
  });
  let promoted=0;
  for(const rows of slots.values()){
    const classes=[...new Set(rows.map(r=>r.group))];
    if(classes.length<2)continue;
    const leader=classes.find(g=>classes.every(other=>g===other || leadsOn(g,other)));
    if(!leader)continue;
    const other=classes.find(g=>g!==leader), step=leadsOn(leader,other);
    const rate=g=>g.label+'类 '+g[step]+'/'+g.attempts;
    // Only permute these exact slots. Unmeasured, unrelated and existing
    // contacts keep their positions even when interleaved with measured rows.
    const sorted=rows.slice().sort((a,b)=>Number(b.group===leader)-Number(a.group===leader));
    sorted.forEach(({item,index},i)=>{
      const position=rows[i].index;
      if(position<index){
        promoted++;
        item.reason+=' · 同分前移 · '+metrics[step]+'人数占比，'+rate(leader)+'，'+rate(other);
      }
      ready[position]=item;
    });
  }
  return {...report,groups:[...groups.values()].map(g=>({...g,segments:[...g.segments.values()]})),promoted};
}
