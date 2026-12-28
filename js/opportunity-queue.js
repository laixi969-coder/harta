import { savedComment, assessComment, intentScore, laterDecision } from './demand-assessment.js';
import { demandLanguage, demandPriority, ambiguousFollowUp } from './demand-rules.js';
import { demandScopeMatcher } from './demand-scope.js';
import { isRealEvidence, isResearchComment } from './evidence-kind.js';
import { contactIdentity, refusedContact } from './contact-boundaries.js';
import { qualificationDirectory } from './lead-qualification.js';
import { calibrateReady } from './outcome-ranking.js';
import { publicationIdentity } from './publication-identity.js';

// A work is not a reply to a specific offer. Require an ask of its own.
// Prices, provider names and menus alone describe supply just as often.
const advertising = /欢迎(?:大家|购买|下单|预约|咨询|光临)|推荐给大家|攻略|合集|(?:一条|一个)?视频.{0,6}(?:讲明白|讲清楚|教会你)|接单中|本店|新店开业|联系我们|我来教|干货分享|如何引流|招商|代理加盟|(?:成长|体验|服务|实测|消费|手术|绝育)日记|避坑|(?:无|没有)任何隐形(?:收费|消费)/;
const seeks = /求助|求推荐|推荐.{0,6}(?:吗|嘛|呢|不|[?？])|求平替|求报价|求链接|想换|换一家|找替代|想找|想请|想买|哪里买|怎么买|谁能|哪里能|有没有|有.{0,10}推荐|需要.{1,18}(上门|安装|服务|师傅)|准备装修|(?:想|打算|准备|需要|求|寻找|找人).{1,20}(?:做|找|改|办|订|上门|安排|提供)|怎么(?:预约|收费)|多少(?:钱|米)|预约.{0,8}[?？]/;

const identity = row => row.authorId ? JSON.stringify([row.platform,row.authorId]) : row.id;
const ranked = (a,b) => b.score-a.score || (Date.parse(b.publishedAt)||0)-(Date.parse(a.publishedAt)||0);

// All unreviewed evidence stays available in the archive. Only a reviewed post
// becomes a stored signal. Recompute its evidence on the server before accepting.
export function opportunities(a,customerId,now,customer) {
  return opportunityView(a,customerId,now,customer).queue;
}

export function opportunityView(a,customerId,now=Date.now(),customer={}) {
  const matchScope=demandScopeMatcher(a,customer?.id===customerId?customer:{id:customerId});
  const scoped = key => (a[key]||[]).filter(x=>x.customerId===customerId && isRealEvidence(x));
  const works=new Map(scoped('works').map(w=>[w.id,w]));
  const byUrl=new Map(scoped('publications').filter(p=>p.status==='published'&&p.url)
    .map(p=>[p.platform+publicationIdentity(p.platform,p.url),p]));
  const signals=scoped('signals'), seenPosts=new Set(), threads=new Map();
  const publication=w=>w && byUrl.get(w.platform+publicationIdentity(w.platform,w.url));
  const sourceOf=(s,w,pub)=>s.sourceType==='request_post'?'求助原帖':
    s.sourceType==='search_summary'?'搜索摘要':pub?'作品咨询':w?'评论':'录入';
  const directory=qualificationDirectory(a,customerId,now);
  const {optedOut}=directory, blocked=new Set(directory.blockedIdentities);
  // A duplicate account cannot revoke a refusal or hide an explicit person link.
  const leads=new Map(), duplicates=new Set();
  for(const {lead} of directory.contacts.values()){
    if(!lead.platform || !lead.authorId?.trim())continue;
    const key=identity(lead), previous=leads.get(key);
    if(previous){
      const first=contactIdentity(previous), next=contactIdentity(lead);
      duplicates.add(first);
      duplicates.add(next);
      const conflicting=previous.personId && lead.personId && first!==next;
      if(conflicting || blocked.has(first) || blocked.has(next)){
        blocked.add(first);
        blocked.add(next);
      }
    }
    if(!previous || (!previous.personId && lead.personId))leads.set(key,lead);
  }
  const leadFor=row=>row.authorId?leads.get(identity(row)):undefined;
  const ready=[], review=[], research=[];
  const priorities=new Map();
  function consider(s,w,result,post=false) {
    const language=demandLanguage(s.text), lead=leadFor(s);
    const refused=lead?blocked.has(contactIdentity(lead)):optedOut.has(contactIdentity(s));
    if (refused||refusedContact({},[s])||w?.organization?.archived||result.exclusions.length||
        s.openfindSemantic?.verdict==='resolved') return;
    const pub=publication(w);
    const source=sourceOf(s,w,pub);
    const inquiry=result.inquiry;
    const item={...s,sourceLabel:source,existingId:lead?.id,publicationId:pub?.id,
      recent:result.withinSevenDays,actionable:inquiry?.priority===true,context:result.threadEvidence,score:result.score,reason:language.scenario?'有具体适配、交付或替换条件':result.verdict,
      route:s.authorUrl?'可查看主页':s.url?'可回原文':'联系渠道待核实'};
    let fit=matchScope(language.text);
    // A concrete request outside this business is not a priority just because
    // the buyer is ready. Keep short contextual replies attached to their work.
    const namedRequest=['rental','commission','purchase','choice'].includes(inquiry?.kind) ||
      /(?:求推荐|有.{0,8}推荐|想买|要买|求购|想订).{2,}/.test(language.text) ||
      /(?:想了解|想问下).{2,18}(?:多少钱|怎么收费)|报名.{2,12}(?:课|培训班)/.test(language.text);
    if(fit.unmatchedService && (post || namedRequest)) {
      if(!result.recommended && !inquiry?.priority && inquiry?.kind!=='project' && !(fit.inferred && inquiry) && !/求助|寻求/.test(language.text))return;
      fit={review:true,reason:'原话与本业务项目未匹配，需确认能否承接'};
    }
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
    } else if (result.recommended && !s.fitExcluded) {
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
    if(w.owned||!w.url||seenPosts.has(id)||publication(w))continue;
    const text=[w.title,w.description].filter(Boolean).join('\n').slice(0,6000);
    if(advertising.test(text))continue;
    const result=intentScore(text,w.publishedAt,'',now);
    const request=result.inquiry;
    const explicit=request && ['purchase','rental','commission','enrollment','booking','project','choice','referral','later'].includes(request.kind);
    if(!explicit && (!seeks.test(text) || !demandLanguage(text).demand))continue;
    if(laterDecision({authorId:w.authorId,createdAt:w.publishedAt},thread.filter(c=>c.source==='live' && c.platform===w.platform),now))continue;
    consider({id:'post:'+id,customerId,workId:id,platform:w.platform,authorName:w.authorName,authorId:w.authorId,
      url:w.url,publishedAt:w.publishedAt,collectedAt:w.createdAt||w.importedAt,text,sourceType:'request_post'},w,result,true);
  }
  for(const s of signals) if(!s.workId && s.status==='pending'&&!s.isAuthorReply)
    consider(s,null,intentScore(s.text||'',s.publishedAt,'',now));
  const distinct=new Map();
  for(const row of ready.sort((a,b)=>priorities.get(b).fit-priorities.get(a).fit ||
      priorities.get(b).rank-priorities.get(a).rank || ranked(a,b))){
    const key=contactIdentity(leadFor(row) || row);
    if(!distinct.has(key))distinct.set(key,row);
  }
  const queue={ready:[...distinct.values()],review:review.sort((a,b)=>Number(b.recent)-Number(a.recent)||Number(b.actionable)-Number(a.actionable)||ranked(a,b)),research:research.sort(ranked)};
  const accounts=new Map(scoped('accounts').map(account=>[account.id,account]));
  const calibration=calibrateReady(queue.ready,priorities,{directory,accounts,signals,works,sourceOf,now,
    duplicates,publication});
  return {queue,calibration,directory};
}
