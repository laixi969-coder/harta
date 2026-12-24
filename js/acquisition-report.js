import { contactIdentity, qualificationDirectory, qualificationStarts } from './lead-qualification.js';
import { commentTime, publicationPrecedes } from './publication-attribution.js';
import { reachableAt, verifiedLeadSignal } from './contact-boundaries.js';
import { isRealEvidence } from './evidence-kind.js';
import { messageTime, threadKey } from './conversation-state.js';

export const rejectedReasons=['地区不符','预算不符','已解决','同行推广','需求不明','无法联系','产品不符','重复'];
const time=v=>Date.parse(v)||0;
const day=86400000;
const first=(a,b)=>!a?b:!b?a:Math.min(a,b);

function efficiencySuggestion(groups) {
  const measured=groups.filter(g=>g.effective && g.path!=='未知');
  if(!measured.length)return '';
  const repeated=measured.filter(g=>g.effective>1);
  if(!repeated.length)return '各来源仅有单个有效样本。先按相同条件再测一批，记录费用和人工用时。';
  if(repeated.length===1)return '可比较的来源样本不足。先按相同预算和时段复测，暂不增加投入。';
  const complete=repeated.filter(g=>g.perCost!=null && g.perMinutes!=null);
  if(complete.length!==repeated.length)return '费用或人工用时缺失。补齐有多位有效客户的来源投入，再比较每位有效的费用和用时。';
  const lowCost=Math.min(...complete.map(g=>g.perCost)), shortTime=Math.min(...complete.map(g=>g.perMinutes));
  const candidates=complete.filter(g=>g.perCost===lowCost && g.perMinutes===shortTime);
  if(!candidates.length)return '费用最低与用时最少的来源不同。按本期更紧缺的投入安排小批复测。';
  if(candidates.length>1)return '多个来源的人均费用和用时相同。再测一批，核对成交和客户适配情况。';
  const g=candidates[0];
  return '在有多位有效客户的来源中，「'+g.label+'」本期首次有效 '+g.effective+' 人，每人约 '+
    Number(g.perCost.toFixed(2))+' 元、'+Number(g.perMinutes.toFixed(2))+' 分钟。可小批复测，核对投入是否记全。';
}

// One first attributable touch per person. Count subsequent responses only after
// a recorded send. A self-submitted form alone is not a verified contact.
export function acquisitionReport(a,id,days=7,now=Date.now()){
  const since=now-days*day, inWindow=t=>t>0 && t>=since && t<=now;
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
    if(!people.has(key))people.set(key,{sent:false,responded:false,firstAt:0,qualified:0,wonAt:0});
    const person=people.get(key);
    person.firstAt=first(person.firstAt,time(lead.createdAt));
    function touch(at,source,work){
      if(at && at<=now && (!person.primary || at<person.primary.at))person.primary={at,source,work};
    }
    for(const s of linked.get(lead.id)||[]){
      if(s.workId&&!works.has(s.workId))continue;
      const pid=s.publicationAttribution?.publicationId;
      if(pid && !publicationPrecedes(pubs.get(pid)?.publishedAt,commentTime(s)))continue;
      touch(time(pid?commentTime(s):s.collectedAt||s.review?.at),signalSource(s),works.get(s.workId));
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
      if(target.stage==='已成交'){
        // Editing a won order must not create a new conversion this week.
        const stages=(target.events||[]).filter(e=>isRealEvidence(e)&&e.stage);
        const closed=stages[stages.findLastIndex(e=>e.stage!=='已成交')+1];
        const wonAt=time(closed?.at||target.wonAt);
        if(inWindow(wonAt))person.wonAt=first(person.wonAt,wonAt);
      }
    }
  }
  let total=0,won=0,latency=null;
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
  const groups=[...sources.values()].filter(g=>g.key!=='unknown'||g.newPeople||g.effective||g.won||g.cost!=null||g.minutes!=null)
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
  return {days,groups,total,won,latency,suggestion,exclusions:rejected};
}
