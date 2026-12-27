import { savedComment, assessComment, intentScore, laterDecision } from './demand-assessment.js';
import { demandLanguage, demandPriority, ambiguousFollowUp } from './demand-rules.js';
import { demandScopeMatcher } from './demand-scope.js';
import { isRealEvidence, isResearchComment } from './evidence-kind.js';
import { blockedContactIdentities, contactIdentity, pendingRefusals, refusedContact } from './contact-boundaries.js';
import { publicationIdentity } from './publication-identity.js';

const help = /求购|求推荐|求助|求平替|有没有.{0,26}(推荐|靠谱|能做|能接)|想找|想换|找替代|换一家|谁能|哪里能|需要.{1,18}(上门|安装|服务|师傅)|准备装修/;
const advertising = /欢迎|推荐给大家|攻略|合集|接单中|本店|私信我|联系我们|我来教|干货分享|如何引流|招商|代理加盟/;
const identity = row => row.authorId ? JSON.stringify([row.platform,row.authorId]) : row.id;
const ranked = (a,b) => b.score-a.score || (Date.parse(b.publishedAt)||0)-(Date.parse(a.publishedAt)||0);

// All unreviewed evidence stays available in the archive. Only a reviewed post
// becomes a stored signal. Recompute its evidence on the server before accepting.
export function opportunities(a,customerId,now=Date.now(),customer={}) {
  const matchScope=demandScopeMatcher(a,customer?.id===customerId?customer:{id:customerId});
  const scoped = key => (a[key]||[]).filter(x=>x.customerId===customerId && isRealEvidence(x));
  const works=new Map(scoped('works').map(w=>[w.id,w]));
  const byUrl=new Map(scoped('publications').filter(p=>p.status==='published'&&p.url)
    .map(p=>[p.platform+publicationIdentity(p.platform,p.url),p]));
  const signals=scoped('signals'), seenPosts=new Set(), threads=new Map();
  const optedOut=pendingRefusals(a,customerId,now);
  const blocked=blockedContactIdentities(a,customerId,undefined,undefined,optedOut);
  const leads=new Map(scoped('leads').map(l=>[identity(l),l]));
  const ready=[], review=[], research=[];
  const priorities=new Map();
  function consider(s,w,result,post=false) {
    const key=identity(s), language=demandLanguage(s.text), lead=leads.get(key);
    if ((lead?blocked.has(contactIdentity(lead)):optedOut.has(contactIdentity(s)))||refusedContact({},[s])||w?.organization?.archived||result.exclusions.length||
        s.openfindSemantic?.verdict==='resolved') return;
    const pub=w && byUrl.get(w.platform+publicationIdentity(w.platform,w.url));
    const source=post?'求助原帖':s.sourceType==='search_summary'?'搜索摘要':pub?'作品咨询':w?'评论':'录入';
    const inquiry=result.inquiry;
    const item={...s,sourceLabel:source,existingId:lead?.id,publicationId:pub?.id,
      recent:result.withinSevenDays,actionable:inquiry?.priority===true,context:result.threadEvidence,score:result.score,reason:language.scenario?'有具体适配、交付或替换条件':result.verdict,
      route:s.authorUrl?'可查看主页':s.url?'可回原文':'联系渠道待核实'};
    const fit=matchScope(s.text);
    if(inquiry)item.reason=inquiry.reason;
    const followUp=s.parentRecordId && ambiguousFollowUp(s.text) && !language.demand;
    if(followUp && source!=='搜索摘要' && !s.fitExcluded && !['discussion','resolved'].includes(s.openfindSemantic?.verdict)){
      review.push({...item,reason:(result.ageDays==null?'日期待确认，':!result.withinSevenDays?'超过 7 天，':'')+'回到上文核实问的是数量、费用还是时间'});
    } else if (!result.withinSevenDays || source==='搜索摘要') {
      if (language.demand || inquiry || post || source==='搜索摘要' || !w) {
        const age=result.ageDays==null?'日期待确认':'超过 7 天，需确认需求是否仍在';
        review.push({...item,reason:source==='搜索摘要'?'需回源核实':[age,inquiry?.reason,fit.review?fit.reason:''].filter(Boolean).join(' · ')});
      }
    } else if (s.openfindSemantic?.verdict==='discussion'){
      if(inquiry)review.push({...item,reason:inquiry.reason+' · 与历史模型判断不一致，请回看原话'});
      else if(isResearchComment(s)&&/[？?]|怎么|为什么|如何/.test(s.text))research.push(item);
    } else if ((result.recommended||post) && !s.fitExcluded) {
      if(fit.review){
        review.push({...item,reason:fit.reason});
        return;
      }
      if(post)item.reason='作者本人在寻找方案，需核实是否已解决';
      const rank=demandPriority(s.text,{keyword:s.keyword??w?.keyword,needTerms:s.needTerms});
      priorities.set(item,{fit:fit.tier,rank:post?3:rank.priority});
      if(inquiry)item.reason=[inquiry.reason,fit.reason].filter(Boolean).join(' · ');
      else if(fit.reason)item.reason=fit.reason;
      else if(!post && rank.matched)item.reason='原话提到本批业务词，'+item.reason;
      else if(!post && rank.vague)item.reason='先核对所求链接或同款对应的物件';
      ready.push(item);
    } else if (inquiry||language.priceOnly||language.demand||['purchase','service'].includes(s.openfindSemantic?.verdict)) {
      review.push({...item,reason:s.fitExcluded?'不符合本批筛选条件':fit.review?fit.reason:inquiry?inquiry.reason:language.priceOnly?'只有问价，先核实用途':'需结合上下文确认意向'});
    } else if (isResearchComment(s)&&/[？?]|怎么|为什么|如何/.test(s.text)) research.push(item);
  }
  for(const s of signals) {
    if(s.sourceType==='request_post'){seenPosts.add(s.workId);continue;}
    if(!s.workId||!works.has(s.workId))continue;
    if(!threads.has(s.workId))threads.set(s.workId,[]);
    threads.get(s.workId).push(savedComment(s));
  }
  for(const [id,w] of works) {
    const thread=threads.get(id)||[],note={...w,body:w.description};
    for(const c of thread) if(c.signal.status==='pending'&&!c.signal.isAuthorReply)
      consider(c.signal,w,assessComment(c,note,now,thread));
    if(w.owned||!w.url||seenPosts.has(id)||byUrl.has(w.platform+publicationIdentity(w.platform,w.url)))continue;
    const text=[w.title,w.description].filter(Boolean).join('\n').slice(0,6000);
    if(!help.test(text)||advertising.test(text))continue;
    if(laterDecision({authorId:w.authorId,createdAt:w.publishedAt},thread.filter(c=>c.source==='live' && c.platform===w.platform),now))continue;
    const result=intentScore(text,w.publishedAt,'',now);
    consider({id:'post:'+id,customerId,workId:id,platform:w.platform,authorName:w.authorName,authorId:w.authorId,
      url:w.url,publishedAt:w.publishedAt,collectedAt:w.createdAt||w.importedAt,text,sourceType:'request_post'},w,result,true);
  }
  for(const s of signals) if(!s.workId && s.status==='pending'&&!s.isAuthorReply)
    consider(s,null,intentScore(s.text||'',s.publishedAt,'',now));
  const distinct=new Map();
  for(const row of ready.sort((a,b)=>priorities.get(b).fit-priorities.get(a).fit ||
      priorities.get(b).rank-priorities.get(a).rank || ranked(a,b)))
    if(!distinct.has(identity(row)))distinct.set(identity(row),row);
  return {ready:[...distinct.values()],review:review.sort((a,b)=>Number(b.recent)-Number(a.recent)||Number(b.actionable)-Number(a.actionable)||ranked(a,b)),research:research.sort(ranked)};
}
