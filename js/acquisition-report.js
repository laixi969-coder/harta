import { conversationProgress } from './followup-progress.js';
import { contactIdentity, qualificationDirectory, qualificationStarts } from './lead-qualification.js';
import { commentTime, publicationPrecedes } from './publication-attribution.js';
import { reachableAt, verifiedLeadSignal } from './contact-boundaries.js';
import { isRealEvidence } from './evidence-kind.js';
import { currentStageEvent, messageTime, threadKey, unansweredMessages } from './conversation-state.js';

export const rejectedReasons=['地区不符','预算不符','已解决','同行推广','需求不明','无法联系','产品不符','重复'];
const time=v=>Date.parse(v)||0;
const day=86400000;
const first=(a,b)=>!a?b:!b?a:Math.min(a,b);

function efficiencySuggestion(groups) {
  const measured=groups.filter(g=>g.effective && g.path!=='未知');
  if(!measured.length)return '';
  const repeated=measured.filter(g=>g.effective>1);
  if(!repeated.length)return '各来源仅有单个有效样本。先补齐费用和人工用时，暂不判断哪条路径更省。';
  if(repeated.length===1)return '可比较的来源样本不足。核对本期其他来源的咨询、评定和投入。';
  const complete=repeated.filter(g=>g.perCost!=null && g.perMinutes!=null);
  if(complete.length!==repeated.length)return '费用或人工用时缺失。补齐有多位有效客户的来源投入，再比较每位有效的费用和用时。';
  const lowCost=Math.min(...complete.map(g=>g.perCost)), shortTime=Math.min(...complete.map(g=>g.perMinutes));
  const candidates=complete.filter(g=>g.perCost===lowCost && g.perMinutes===shortTime);
  if(!candidates.length)return '费用最低与用时最少的来源不同。先核对平台、目标、产品、流量来源和统计窗口是否一致。';
  if(candidates.length>1)return '多个来源的人均费用和用时相同。先核对客户适配情况与成交记录。';
  const g=candidates[0];
  return '在有多位有效客户的来源中，「'+g.label+'」本期首次有效 '+g.effective+' 人，每人约 '+
    Number(g.perCost.toFixed(2))+' 元、'+Number(g.perMinutes.toFixed(2))+' 分钟。按同平台、目标、产品、流量来源和统计窗口核对后再决定投入。';
}

// Each person has already been attributed once per metric. Include all
// observed sources, even when no one qualified. Unknown is distinct from zero.
export function pathSummary(groups){
  const byPath=new Map();
  for(const g of groups){
    if(!byPath.has(g.path))byPath.set(g.path,{path:g.path,sources:0,effective:0,won:0,excluded:0,newPeople:0,sent:0,responded:0,
      cost:null,minutes:null,missingCost:0,missingMinutes:0,zeroEffectiveCost:null,zeroEffectiveMinutes:null});
    const row=byPath.get(g.path);
    row.sources++;
    for(const field of ['newPeople','sent','responded','effective','won','excluded'])row[field]+=g[field]||0;
    for(const [field,missing,zero] of [['cost','missingCost','zeroEffectiveCost'],['minutes','missingMinutes','zeroEffectiveMinutes']]){
      if(!Number.isFinite(g[field])){row[missing]++;continue;}
      row[field]=(row[field]??0)+g[field];
      if(!g.effective)row[zero]=(row[zero]??0)+g[field];
    }
  }
  return [...byPath.values()].map(row=>({...row,
    perCost:row.effective&&!row.missingCost?row.cost/row.effective:null,
    perMinutes:row.effective&&!row.missingMinutes?row.minutes/row.effective:null,
    noSend:row.newPeople-row.sent,noResponse:row.sent-row.responded
  }));
}

// Measure only explicitly linked, timed replies. A later unanswered
// question may still need attention in an otherwise answered conversation.
function replySummary(contacts,inWindow){
  const waits=[];
  let pending=0,oldest=null,invalid=0,untimed=0;
  for(const {lead,blocked} of contacts.values()){
    const messages=(lead.messages||[]).filter(isRealEvidence);
    const inquiries=new Map(),threads=new Map();
    for(const m of messages){
      if(m.direction!=='inbound'||!m.id||!inWindow(time(m.receivedAt)))continue;
      const key=threadKey(m),thread=threads.get(key)||{start:0,sent:0};
      thread.start=first(thread.start,time(m.receivedAt));
      threads.set(key,thread);
      inquiries.set(m.id,{m,thread});
    }
    if(!inquiries.size)continue;
    for(const reply of messages){
      const inquiry=inquiries.get(reply.replyTo);
      if(!inquiry || !['sent_manual','sent_platform'].includes(reply.status))continue;
      if(reply.status==='sent_platform' && (reply.direction!=='outbound'||threadKey(reply)!==threadKey(inquiry.m)))continue;
      if(time(reply.sentAt) && time(reply.sentAt)<time(inquiry.m.receivedAt)){invalid++;continue;}
      const t=inquiry.thread,at=time(reply.sentAt);
      if(!at){t.unknown=true;continue;}
      if(!inWindow(at))continue;
      // Never substitute a later, more precise follow-up for the first reply.
      if(reply.sentPrecision==='minute')t.minute=first(t.minute,at);
      else t.sent=first(t.sent,at);
    }
    for(const t of threads.values()){
      if(t.unknown||t.minute&&(!t.sent||t.minute<=t.sent))untimed++;
      else if(t.sent)waits.push(t.sent-t.start);
    }
    if(blocked)continue;
    for(const m of unansweredMessages(messages)){
      if(!inquiries.has(m.id))continue;
      pending++;
      const at=time(m.receivedAt);
      if(!oldest||at<oldest.at)oldest={at,leadId:lead.id,messageId:m.id,opportunityId:m.opportunityId||''};
    }
  }
  waits.sort((a,b)=>a-b);
  const middle=Math.floor(waits.length/2);
  const median=waits.length?(waits[middle]+waits[Math.floor((waits.length-1)/2)])/2:null;
  return {pending,oldest,invalid,median,timed:waits.length,untimed};
}

// One first attributable touch per person. Count subsequent responses only after
// a recorded send. A self-submitted form alone is not a verified contact.
export function acquisitionReport(a,id,days=7,now=Date.now()){
  const since=now-days*day, inWindow=t=>t>0 && t>=since && t<=now;
  const rows=k=>(a[k]||[]).filter(r=>r.customerId===id&&isRealEvidence(r));
  const {contacts}=qualificationDirectory(a,id,now);
  const entries=new Map([...rows('intakes'),...rows('channelSources')].map(x=>[x.id,x]));
  const pubs=new Map(rows('publications').filter(x=>x.status==='published').map(x=>[x.id,x]));
  const works=new Map(rows('works').map(w=>[w.id,w]));
  const tasks=new Map(rows('tasks').map(t=>[t.id,t]));
  const sources=new Map(),people=new Map(), exclusions=new Map(),observed=new Set();
  const source=(key,label,path)=>{
    if(!sources.has(key))sources.set(key,{key,label,path,newPeople:0,effective:0,sent:0,responded:0,won:0,minutes:null,cost:null,excluded:0});
    return sources.get(key);
  };
  const publication=pid=>source('p:'+pid,pubs.get(pid)?.content?.title||pubs.get(pid)?.content?.cover||pubs.get(pid)?.url||'已登记作品','内容');
  for(const p of pubs.values())if(inWindow(time(p.publishedAt)))observed.add(publication(p.id).key);
  const linked=new Map(),workIds=new Set(works.keys());
  for(const s of rows('signals')){
    if(!s.leadId||!verifiedLeadSignal(s,workIds))continue;
    // Removing the only verified source does not create an outbound touch.
    // Older reviews recorded a separate link event only for later attribution.
    if(!s.publicationAttribution && s.publicationAttributionHistory?.length){
      const firstLink=contacts.get(s.leadId)?.lead.events?.find(e=>e.type==='publication-attribution'&&e.signalId===s.id);
      if((s.review?.sourcePath || (firstLink?.action==='link'?'active':'unknown'))!=='active')continue;
    }
    if(!linked.has(s.leadId))linked.set(s.leadId,[]);
    linked.get(s.leadId).push(s);
  }
  function signalSource(s){
    const pid=s.publicationAttribution?.publicationId;
    if(pubs.has(pid))return publication(pid);
    const keyword=s.keyword||works.get(s.workId)?.keyword||tasks.get(s.taskId)?.query;
    if(keyword)return source('k:'+s.platform+':'+keyword,s.platform+' · '+keyword,'主动');
    const w=works.get(s.workId);
    if(w)return source('w:'+w.id,w.title||w.url,'主动');
    return source('s:'+s.platform,s.platform+' · 录入需求','主动');
  }
  for(const task of tasks.values())if(task.query&&inWindow(time(task.createdAt))){
    for(const platform of task.platforms||[])observed.add(signalSource({platform,taskId:task.id}).key);
  }
  for(const w of works.values())if(w.keyword&&inWindow(time(w.createdAt||w.importedAt)))observed.add(signalSource({workId:w.id,platform:w.platform}).key);
  let endedNeeds=0;
  for(const s of rows('signals')){
    if(s.status!=='excluded'||!s.exclusionReason||!inWindow(time(s.review?.at)))continue;
    exclusions.set(s.exclusionReason,(exclusions.get(s.exclusionReason)||0)+1);
    signalSource(s).excluded++;
  }
  for(const {lead,blocked,scopes} of contacts.values()){
    // A recalled-only service thread is kept for audit and future deduplication.
    if(lead.events?.some(e=>e.type==='platform-recall') && !lead.messages?.some(isRealEvidence) &&
       !lead.signalIds?.length && lead.events.every(e=>e.type==='platform-recall') &&
       !scopes.some(s=>s.opportunity))continue;
    const key=contactIdentity(lead);
    if(!people.has(key))people.set(key,{sent:false,responded:false,firstAt:0,qualified:0,wonAt:0,paths:new Map()});
    const person=people.get(key);
    person.firstAt=first(person.firstAt,time(lead.createdAt));
    function touch(at,source,work){
      if(inWindow(at))observed.add(source.key);
      if(at && at<=now)person.paths.set(source.path,first(person.paths.get(source.path),at));
      if(at && at<=now && (!person.primary || at<person.primary.at))person.primary={at,source,work};
    }
    for(const s of linked.get(lead.id)||[]){
      if(s.workId&&!works.has(s.workId))continue;
      const pid=s.publicationAttribution?.publicationId;
      if(pid && !publicationPrecedes(pubs.get(pid)?.publishedAt,commentTime(s)))continue;
      touch(time(pid?commentTime(s):s.collectedAt||s.review?.at),signalSource(s),works.get(s.workId));
    }
    const messages=(lead.messages||[]).filter(isRealEvidence);
    // Imported history belongs to the day it happened. A later link to
    // a publication cannot earn that publication retroactive credit.
    const receipts=[...messages,...[lead,...scopes.map(s=>s.opportunity).filter(Boolean)].flatMap(t=>t.events||[])];
    for(const item of receipts){
      const r=item.receipt;
      if(!r || !isRealEvidence(item) || r.leadId!==lead.id)continue;
      const at=time(r.occurredAt),entry=entries.get(r.entryId);
      if(!at||at>now||!entry)continue;
      person.firstAt=first(person.firstAt,at);
      touch(at,source('i:'+entry.id,entry.kind+' · '+entry.title,'入口'));
    }
    const progress=conversationProgress(lead,messages,now);
    if(progress.sent)person.sent=true;
    if(progress.responses.size)person.responded=true;
    for(const m of messages){
      if(m.direction!=='inbound')continue;
      const at=messageTime(m);
      const entry=m.intake;
      if(m.publicationId && !publicationPrecedes(pubs.get(m.publicationId)?.publishedAt,m.receivedAt))continue;
      const origin=m.publicationId?publication(m.publicationId):
        entry?source('i:'+entry.entryId,entry.channel+' · '+entry.title,'入口'):
        m.liveSource?source('l:'+m.liveSource.id,m.liveSource.title||'直播','内容'):null;
      if(origin)touch(at,origin);
    }
    const reachable=reachableAt(lead,now);
    if(!blocked&&reachable){
      for(const at of qualificationStarts(lead,now).values())person.qualified=first(person.qualified,Math.max(reachable,at));
    }
    // A new need must not hide a previous contact-level sale. An older sale
    // outside this window must not suppress a separate purchase within it.
    for(const target of [lead,...scopes.map(s=>s.opportunity).filter(Boolean)]){
      if(target.stage==='已成交'||target.stage==='已结束'){
        const closed=currentStageEvent(target);
        if(target.stage==='已结束'){
          if(target!==lead && inWindow(time(closed?.at)))endedNeeds++;
          continue;
        }
        const wonAt=time(closed?.at||target.wonAt);
        if(inWindow(wonAt))person.wonAt=first(person.wonAt,wonAt);
      }
    }
  }
  let total=0,won=0,latency=null,overlapEffective=0;
  for(const p of people.values()){
    for(const [metric,at] of [['newPeople',p.firstAt],['effective',p.qualified],['won',p.wonAt]]){
      if(!inWindow(at))continue;
      const row=p.primary?.at<=at?p.primary.source:source('unknown','未明确来源','未知');
      row[metric]++;
      if(metric==='newPeople'){
        if(p.sent)row.sent++;
        if(p.responded)row.responded++;
      }else if(metric==='effective'){
        total++;
        if(p.paths.get('主动')<=at && p.paths.get('内容')<=at)overlapEffective++;
        if(p.firstAt&&at>=p.firstAt)latency=Math.min(latency??Infinity,at-p.firstAt);
      }else won++;
      const w=p.primary?.work;
      if(row.key.startsWith('k:')&&w){
        row.works||=[];
        let detail=row.works.find(x=>x.id===w.id);
        if(!detail){detail={id:w.id,label:w.title||w.url,url:w.url,newPeople:0,effective:0,won:0};row.works.push(detail);}
        detail[metric]++;
      }
    }
  }
  for(const x of rows('acquisitionSpend')){
    if(!inWindow(time(x.at)))continue;
    const item=source(x.sourceKey,x.label,x.path);
    for(const k of ['cost','minutes'])if(x[k]!=null)item[k]=(item[k]??0)+x[k];
  }
  const groups=[...sources.values()].filter(g=>observed.has(g.key)||g.newPeople||g.effective||g.won||g.excluded||g.cost!=null||g.minutes!=null)
    .sort((a,b)=>b.effective-a.effective||b.won-a.won||b.responded-a.responded||b.newPeople-a.newPeople);
  for(const g of groups){
    g.perCost=g.effective && g.cost!=null ? g.cost/g.effective : null;
    g.perMinutes=g.effective && g.minutes!=null ? g.minutes/g.effective : null;
  }
  const rejected=[...exclusions].sort((a,b)=>b[1]-a[1]);
  const reasons={'地区不符':'搜索词和内容标题中明确服务地区','预算不符':'在首次咨询前说明价格区间','已解决':'缩短监测间隔，核对最新回复','同行推广':'收窄目标账号，优先看求助原帖','需求不明':'优先核实有场景、尺寸或期限的问题','无法联系':'增加可回复的授权咨询入口','产品不符':'在筛选条件中补上产品适配要求','重复':'核实并关联同一人的跨渠道记录'};
  const tip=reasons[rejected[0]?.[0]];
  const suggestion=efficiencySuggestion(groups)||(total?'先核对已达标客户的来源，再比较投入。':
    tip?'排除最多的原因是「'+rejected[0][0]+'」，建议'+tip+'。':groups.some(g=>g.sent&&!g.responded)?'回看尚无回应的开场，先核实渠道和需求是否仍在。':'还没有可比较的有效记录，先核实客户需求和联系条件。');
  const paths=pathSummary(groups),replies=replySummary(contacts,inWindow);
  const gaps=paths.filter(p=>p.missingCost||p.missingMinutes);
  const next=replies.invalid?'先核对早于来信的发送记录，避免重复回复。':
    replies.pending?'先处理等待最久的来信。':
    tip?'排除最多的是「'+rejected[0][0]+'」，建议'+tip+'。':
    gaps.length?'补齐'+gaps.map(p=>p.path).join('、')+'的'+[gaps.some(p=>p.missingCost)&&'费用',gaps.some(p=>p.missingMinutes)&&'人工用时'].filter(Boolean).join('和')+'，再比较投入。':
    paths.some(p=>p.effective===0 && (p.cost>0||p.minutes>0))?'有投入但暂无首次有效客户。先核对来源、联系条件和评定记录。':suggestion;
  return {days,groups,total,won,latency,suggestion,exclusions:rejected,paths,replies,overlapEffective,endedNeeds,next};
}
