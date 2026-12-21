import { contactIdentity, qualificationDirectory } from './lead-qualification.js';
import { reachableAt, verifiedLeadSignal } from './contact-boundaries.js';
import { isRealEvidence } from './evidence-kind.js';
import { messageTime, threadKey } from './conversation-state.js';

export const rejectedReasons=['地区不符','预算不符','已解决','同行推广','需求不明','无法联系','产品不符','重复'];
const time=v=>Date.parse(v)||0;
const day=86400000;
const first=(a,b)=>!a?b:!b?a:Math.min(a,b);
const qualifiedEvent=e=>e?.type==='qualification' && !e.assessment?.cleared && e.assessment?.note?.trim() && time(e.assessment.observedAt) && e.assessment.fit==='yes' &&
  e.assessment.need==='specific' && (e.effectiveCondition==='fit-need'||e.qualifiedActions?.includes(e.assessment.commitment));

// One first attributable touch per person. Count subsequent responses only after
// a recorded send. A self-submitted form alone is not a verified contact.
export function acquisitionReport(a,id,days=7,now=Date.now()){
  const since=now-days*day, inWindow=t=>t>=since && t<=now;
  const rows=k=>(a[k]||[]).filter(r=>r.customerId===id&&isRealEvidence(r));
  const {contacts}=qualificationDirectory(a,id,now);
  const pubs=new Map(rows('publications').filter(x=>x.status==='published').map(x=>[x.id,x]));
  const works=new Map(rows('works').map(w=>[w.id,w]));
  const tasks=new Map(rows('tasks').map(t=>[t.id,t]));
  const sources=new Map(),people=new Map(), exclusions=new Map();
  const source=(key,label,path)=>{
    if(!sources.has(key))sources.set(key,{key,label,path,newPeople:0,effective:0,sent:0,responded:0,won:0,minutes:null,cost:null,excluded:0});
    return sources.get(key);
  };
  const publication=pid=>source('p:'+pid,pubs.get(pid)?.content?.title||pubs.get(pid)?.content?.cover||pubs.get(pid)?.url||'已登记作品','内容');
  for(const p of pubs.values())if(inWindow(time(p.publishedAt)))publication(p.id);
  const linked=new Map(),workIds=new Set(works.keys());
  for(const s of rows('signals')){
    if(!s.leadId||!verifiedLeadSignal(s,workIds))continue;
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
    for(const platform of task.platforms||[])signalSource({platform,taskId:task.id});
  }
  for(const w of works.values())if(w.keyword&&inWindow(time(w.createdAt||w.importedAt)))signalSource({workId:w.id,platform:w.platform});
  for(const s of rows('signals')){
    if(s.status!=='excluded'||!s.exclusionReason||!inWindow(time(s.review?.at)))continue;
    exclusions.set(s.exclusionReason,(exclusions.get(s.exclusionReason)||0)+1);
    signalSource(s).excluded++;
  }
  for(const {lead,blocked,scopes} of contacts.values()){
    const key=contactIdentity(lead);
    if(!people.has(key))people.set(key,{touches:[],sent:false,responded:false,firstAt:0,qualified:0,wonAt:0});
    const person=people.get(key);
    person.firstAt=first(person.firstAt,time(lead.createdAt));
    for(const s of linked.get(lead.id)||[]){
      if(s.workId&&!works.has(s.workId))continue;
      person.touches.push({at:time(s.collectedAt||s.review?.at),source:signalSource(s),work:works.get(s.workId)});
    }
    const sent=new Map(),messages=(lead.messages||[]).filter(isRealEvidence);
    for(const m of messages){
      const at=messageTime(m);
      if(!at||at>now||!['sent_platform','sent_manual'].includes(m.status))continue;
      person.sent=true;
      if(m.source==='openfind_inbox'&&!m.sentAt)continue;
      sent.set(threadKey(m),first(sent.get(threadKey(m)),at));
    }
    for(const m of messages){
      if(m.direction!=='inbound')continue;
      const at=messageTime(m),previous=sent.get(threadKey(m));
      if(previous&&at>previous&&at<=now&&!m.intake&&m.channel!=='表单'&&(m.source!=='openfind_inbox'||m.receivedAt))person.responded=true;
      const entry=m.intake;
      const origin=pubs.has(m.publicationId)?publication(m.publicationId):
        entry?source('i:'+entry.entryId,entry.channel+' · '+entry.title,'入口'):
        m.liveSource?source('l:'+m.liveSource.id,m.liveSource.title||'直播','内容'):null;
      if(origin)person.touches.push({at,source:origin});
    }
    const events=(lead.events||[]).filter(isRealEvidence);
    const reachable=reachableAt(lead,now);
    if(!blocked&&reachable){
      const last=new Map();
      for(const e of events)if(e.type==='qualification')last.set(e.opportunityId,e);
      for(const e of events){
        if(!qualifiedEvent(e)||!qualifiedEvent(last.get(e.opportunityId))||!time(e.at))continue;
        person.qualified=first(person.qualified,Math.max(reachable,time(e.at)));
      }
    }
    for(const scope of scopes){
      const target=scope.opportunity||lead;
      if(target.stage==='已成交'){
        // Editing a won order must not create a new conversion this week.
        const stages=(target.events||[]).filter(e=>isRealEvidence(e)&&e.stage);
        const closed=stages[stages.findLastIndex(e=>e.stage!=='已成交')+1];
        person.wonAt=first(person.wonAt,time(closed?.at||target.wonAt));
      }
    }
  }
  let total=0,won=0,latency=null;
  for(const p of people.values()){
    const primary=p.touches.filter(t=>t.at).sort((a,b)=>a.at-b.at)[0];
    const row=primary?.source||source('unknown','未明确来源','未知');
    if(inWindow(p.firstAt)){
      row.newPeople++;
      if(p.sent)row.sent++;
      if(p.responded)row.responded++;
    }
    if(inWindow(p.qualified)){
      total++;row.effective++;
      if(p.firstAt&&p.qualified>=p.firstAt)latency=Math.min(latency??Infinity,p.qualified-p.firstAt);
    }
    if(inWindow(p.wonAt)){won++;row.won++;}
    if(row.key.startsWith('k:')&&primary?.work&&[p.firstAt,p.qualified,p.wonAt].some(inWindow)){
      const w=primary.work;
      row.works||=[];
      let detail=row.works.find(x=>x.id===w.id);
      if(!detail){detail={id:w.id,label:w.title||w.url,url:w.url,newPeople:0,effective:0,won:0};row.works.push(detail);}
      if(inWindow(p.firstAt))detail.newPeople++;
      if(inWindow(p.qualified))detail.effective++;
      if(inWindow(p.wonAt))detail.won++;
    }
  }
  for(const x of rows('acquisitionSpend')){
    if(!inWindow(time(x.at)))continue;
    const item=source(x.sourceKey,x.label,x.path);
    for(const k of ['cost','minutes'])if(x[k]!=null)item[k]=(item[k]??0)+x[k];
  }
  const groups=[...sources.values()].filter(g=>g.key!=='unknown'||g.newPeople||g.effective||g.won||g.cost!=null||g.minutes!=null)
    .sort((a,b)=>b.effective-a.effective||b.won-a.won||b.responded-a.responded||b.newPeople-a.newPeople);
  const best=groups.find(g=>g.effective&&g.path!=='未知');
  const rejected=[...exclusions].sort((a,b)=>b[1]-a[1]);
  const reasons={'地区不符':'搜索词和内容标题中明确服务地区','预算不符':'在首次咨询前说明价格区间','已解决':'缩短监测间隔，核对最新回复','同行推广':'收窄目标账号，优先看求助原帖','需求不明':'优先核实有场景、尺寸或期限的问题','无法联系':'增加可回复的授权咨询入口','产品不符':'在筛选条件中补上产品适配要求','重复':'核实并关联同一人的跨渠道记录'};
  const tip=reasons[rejected[0]?.[0]];
  const suggestion=best?('下一轮优先验证「'+best.label+'」，已记录 '+best.effective+' 位首次有效客户。'+
    (best.path==='内容'?'沿用客户问题，换一个场景再发布。':best.path==='入口'?'复查这处入口的留资与回复情况。':
      best.key.startsWith('k:')?'保留原词，增加地区或交付时间再试一批。':'用客户原话里的需求和地区搜索相似求助。')):
    tip?'排除最多的原因是「'+rejected[0][0]+'」，建议'+tip+'。':groups.some(g=>g.sent&&!g.responded)?'回看尚无回应的开场，先核实渠道和需求是否仍在。':'还没有可比较的有效记录，先核实客户需求和联系条件。';
  return {days,groups,total,won,latency,suggestion,exclusions:rejected};
}
