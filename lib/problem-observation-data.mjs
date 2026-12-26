import {latestOutcomes} from '../js/creator-review.js';
import {beforePublication} from '../js/outcome-context.js';
import {directConcern,problemOptions,publicQuestion} from './problem-content.mjs';
import crypto from 'node:crypto';
import {isRealEvidence,isResearchComment} from '../js/evidence-kind.js';
import {businessScopeFor,demandScopeMatcher,inferBusinessScope} from '../js/demand-scope.js';
import {demandLanguage,purchaseCondition} from '../js/demand-rules.js';
import {conversationHold} from '../js/contact-boundaries.js';
import {contactIdentity,qualificationDirectory} from '../js/lead-qualification.js';
import {currentPrice} from './product-scope.mjs';
import {approvedSalesDocuments} from './sales-knowledge.mjs';
export const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const clean=(v,max=1500)=>String(v??'').trim().slice(0,max);
export const anonymous=v=>clean(v,6000).replace(/\b1[3-9]\d{9}\b/g,'[电话已隐藏]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[邮箱已隐藏]')
  .replace(/(?:微信号?|微号|vx|weixin|QQ)\s*[:：是]?\s*[a-z0-9_-]{5,}/gi,'[账号已隐藏]');
const signalKey=s=>JSON.stringify(['signal',s.platform,s.workId,s.recordId||s.id]);
const messageKey=(lead,m)=>m.platformMessageId
  ? JSON.stringify(['platform',lead.platform,m.accountId,m.channel,m.platformMessageId])
  : JSON.stringify(['message',lead.id,m.id]);
export const SOURCE_LABELS={customer:'客户咨询（匿名提炼）',own:'自己作品评论',external:'公开评论',service:'服务现场记录',search:'搜索线索（不代表需求量）',market:'市场与对标观点',hypothesis:'待验证假设',answer:'答案资料'};
export const ANGLES={situation:'客户处境',compare:'比较',contrast:'反差',risk:'风险',judgment:'判断',process:'过程与演示'};

// No private inbound conversation is sent to a model. It must first be anonymized by its owner.
export function observationCatalog(customer, acquisition={}, scope) {
  const sources=[],seen=new Set(),recordKeys=new Set(),works=(acquisition.works||[]).filter(w=>w.customerId===customer.id&&isRealEvidence(w));
  const add=(id,kind,text,extra={})=>{text=anonymous(text);if(!text||seen.has(id))return;seen.add(id);const row={id,kind,text,...extra};if(row.origin)row.origin=anonymous(row.origin);sources.push({...row,revision:digest(row)});};
  // New topics are prepended. Keep the original reference when a second title uses the same event.
  for(const t of (customer.demandTopics||[]).toReversed()){
    const lead=t.kind!=='comment'&&(acquisition.leads||[]).find(l=>l.id===t.leadId&&l.customerId===customer.id&&isRealEvidence(l));
    const signal=t.kind!=='message'&&(acquisition.signals||[]).find(s=>s.id===t.evidenceId&&s.customerId===customer.id);
    let key;
    if(t.kind==='message'){
      const message=lead?.messages?.find(m=>m.id===t.evidenceId&&m.direction==='inbound'&&isRealEvidence(m));
      if(!message)continue;
      key=messageKey(lead,message);
    }else{
      if(!isResearchComment(signal,works)||demandLanguage(signal.text).seller)continue;
      if(t.kind!=='comment' && !(t.kind==='signal'&&lead&&signal.leadId===lead.id&&signal.status==='confirmed'))continue;
      key=signalKey(signal);
    }
    if(recordKeys.has(key))continue;
    recordKeys.add(key);
    add('demand:'+t.id,t.kind==='comment'?(signal?.publicationAttribution?.publicationId?'own':'external'):'customer',t.title,{at:t.updatedAt||t.createdAt,origin:'人工匿名提炼',recordId:t.evidenceId,publicationId:signal?.publicationAttribution?.publicationId||''});
  }
  for(const s of acquisition.signals||[]){
    if(s.customerId!==customer.id||!isResearchComment(s,works)||demandLanguage(s.text||'').seller)continue;
    const key=signalKey(s);
    if(recordKeys.has(key))continue;recordKeys.add(key);
    const w=works.find(w=>w.id===s.workId),publicationId=s.publicationAttribution?.publicationId||'';
    add('signal:'+s.id,publicationId?'own':'external',s.text,{at:s.publishedAt||s.collectedAt||'',url:s.url||w?.url||'',workId:s.workId||'',platform:s.platform||'',accountKey:s.authorId?digest([s.platform,s.authorId]):'',publicationId,recordId:s.id,parentId:s.parentRecordId||'',origin:s.sourceType||'导入记录'});
  }
  for(const w of works)add('work:'+w.id,'market',[w.title,w.description].filter(Boolean).join('\n'),{at:w.publishedAt||'',url:w.url||'',workId:w.id,platform:w.platform||'',origin:w.source==='manual_paste'?'粘贴参考，未独立核验':'已取得的参考作品'});
  for(const b of customer.keywordLibraries||[])for(const k of b.items||[])add(`keyword:${b.id}:${k.id}`,'search',k.keyword,{at:b.createdAt,origin:b.expansion?.provider==='5118'?'5118 官方查询，按各字段口径核对':b.expansion?'搜索引擎建议，非站内搜索量':'导入词库，按原始来源核对'});
  for(const n of customer.observationNotes||[])if(isRealEvidence(n) && !n.archived && (n.kind!=='answer' || !scope?.productIds?.length))add('note:'+n.id,n.kind,n.text,{at:n.observedAt||n.createdAt,url:n.url||'',origin:n.source,problemId:n.problemId||'',...(n.version>1?{version:n.version}:{})});
  for(const f of customer.factCards||[])if(isRealEvidence(f)&&f.status==='confirmed' && !scope?.productIds?.length)add('fact:'+f.id,'answer',f.text,{origin:f.source||'用户确认的事实卡',...(f.scope?.trim()?{scopeLabel:anonymous(f.scope)}:{})});
  const products=(acquisition.products||[]).filter(p=>isRealEvidence(p)&&p.customerId===customer.id && p.status==='active' && (!scope?.productIds?.length || scope.productIds.includes(p.id)));
  const productIds=products.map(p=>p.id);
  const skus=(acquisition.skus||[]).filter(s=>isRealEvidence(s)&&s.customerId===customer.id && s.status==='active' && productIds.includes(s.productId));
  for(const p of products) if(p.source) {
    const price=skus.some(s=>s.productId===p.id) ? '' : currentPrice(p).priceTerms;
    add('product:'+p.id,'answer',[p.name,p.facts,price].filter(Boolean).join('\n'),{origin:p.source,productId:p.id,scopeLabel:p.name});
  }
  const selected=skus.filter(s=>!scope?.productIds?.length || scope.skuIds?.includes(s.id));
  const skuIds=selected.map(s=>s.id);
  for(const s of selected){
    const text=[s.attributes,s.facts,currentPrice(s).priceTerms].filter(Boolean).join('\n');
    if(!s.source||!text)continue;
    const scopeLabel=products.find(p=>p.id===s.productId).name+' · '+s.name;
    add('sku:'+s.id,'answer',text,{origin:s.source+' · '+scopeLabel,scopeLabel,productId:s.productId,skuId:s.id});
  }
  for(const d of approvedSalesDocuments({acquisition},customer.id,{productIds,skuIds})) if(isRealEvidence(d)&&d.source) {
    const product=products.find(p=>p.id===d.productId),sku=skus.find(s=>s.id===d.skuId);
    const scopeLabel=[product?.name,sku?.name].filter(Boolean).join(' · ');
    const origin=[d.source,scopeLabel && '适用于'+scopeLabel,d.revision && '版本 '+d.revision].filter(Boolean).join(' · ');
    add('document:'+d.id,'answer',[d.title,d.body].filter(Boolean).join('\n'),{origin,
      ...(d.productId?{productId:d.productId}:{}),...(d.skuId?{skuId:d.skuId}:{}),...(scopeLabel?{scopeLabel}:{})});
  }
  return sources;
}

// Round robin by source kind and work; do not let one viral post occupy the whole sample.
export function observationSample(catalog,limit=120) {
  const groups=new Map();
  for(const s of [...catalog].sort((a,b)=>String(b.at||'').localeCompare(String(a.at||''))||a.id.localeCompare(b.id))){const key=s.kind+':'+(s.workId||'other');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(s);}
  const byKind=new Map();for(const [key,rows] of groups){const kind=rows[0].kind;if(!byKind.has(kind))byKind.set(kind,[]);byKind.get(kind).push(rows);}
  const selected=[];let progress=true,round=0;
  while(selected.length<limit&&progress){progress=false;for(const buckets of byKind.values()){const available=buckets.filter(b=>b.length);if(!available.length)continue;const bucket=available[round%available.length];selected.push(bucket.shift());progress=true;if(selected.length===limit)break;}round++;}
  return selected;
}
export function businessSearchTerms(customer, acquisition={}) {
  // A suggested query may leave Harta. Never source it from comments, private
  // conversations or observation titles, even when their display is anonymized.
  // An industry such as “空调” is only a fallback. Treating it as a second
  // service alongside “空调清洗” would also approve old installation queries.
  const profile={...customer,hunt:''};
  const scope=businessScopeFor(acquisition,profile);
  const saved=acquisition.businessScopes?.includes(scope);
  const explicitServices=saved && scope.services.length>0;
  const source=saved&&!explicitServices ? inferBusinessScope(profile,acquisition) : scope;
  const projects=source.services.length || !customer.hunt ? source.services : inferBusinessScope(customer,acquisition).services;
  const services=projects.map(s=>explicitServices?s:s.replace(/^(?:给|为|帮|面向).{1,30}?(?:提供|定制|做|解决)(?=.{2})/u,''));
  // Preserve a shared verb in a list such as “能换拉篮和铰链”.
  if(!explicitServices){
    const extra=String(customer.pitch||'').split(/[。；，,;\n]/).slice(1).flatMap(phrase=>{
      const match=phrase.trim().match(/^(?:可以|支持|能|可)?(更换|维修|换|修|安装|装|清洗|改造)(.{1,16})$/u);
      return match ? match[2].split(/[和、]/).filter(Boolean).map(part=>match[1]+part) : [];
    });
    services.splice(1,0,...extra);
  }
  const seeds=[...(customer.observationSettings?.seeds||[])];
  const library=customer.keywordLibraries?.findLast(batch=>batch.items?.length);
  if(library)seeds.push(library.items[0].keyword);
  // Explicit scope takes priority over older keyword lists.
  const matches=demandScopeMatcher({businessScopes:[{...scope,customerId:customer.id,services}]},customer);
  const related=seeds.filter(term=>!services.length||matches(term).matchedProject);
  const terms=explicitServices ? services : [...related,...services];
  const result=new Set();
  for(const area of scope.areas.length?scope.areas:['']){
    for(const term of terms){
      if(!term || matches(term).review || scope.areas.some(other=>other!==area && term.includes(other)))continue;
      const text=(area&&!term.includes(area)?area+' '+term:term).normalize('NFKC').trim();
      if(!text || text.length>80 || anonymous(text)!==text || /[\r\n@]|https?:|微信|电话|手机号|\d(?:[ -]?\d){6}|(?:路|街|巷)\d+号|\d+室/u.test(text))continue;
      result.add(text);
      if(result.size===3)return [...result];
    }
  }
  const first=[...result][0];
  if(first && first.length<=24){
    result.add(first+' 怎么选');
    result.add(first+' 多少钱');
  }
  return [...result].slice(0,3);
}

export function observationPlan(customer,acquisition={},catalog=observationCatalog(customer,acquisition)) {
  const cfg=customer.observationSettings||{},counts=Object.fromEntries(Object.keys(SOURCE_LABELS).map(k=>[k,catalog.filter(s=>s.kind===k).length]));
  const products=(acquisition.products||[]).filter(p=>p.customerId===customer.id&&p.status==='active').map(p=>p.name);
  const seeds=(cfg.seeds?.length?cfg.seeds:[...products,customer.hunt]).filter(Boolean).slice(0,5);
  const discovered=[...new Set(catalog.filter(s=>['customer','own','external'].includes(s.kind)).map(s=>s.text).filter(t=>t.length<=60))].slice(0,5);
  return {settings:cfg,counts,seeds,queries:[...new Set([...seeds.flatMap(s=>[s+' 怎么选',s+' 使用问题',s+' 喜欢的地方',s+' 实际经历']),...discovered])].slice(0,20),scope:cfg.scope||[customer.pitch,customer.city].filter(Boolean).join(' · '),hypothesis:true,
    next:catalog.length?'先整理已有材料；新结果重复时停止补采，出现关键分歧再定向查找。':'尚无观察材料：记录一次实际咨询或服务经历，或到作品发现按建议词寻找公开原文。',
    sampling:'按来源类型和作品轮流抽取，优先近期记录；平台未提供的排序、日期和身份保留未知。搜索建议与同行观点不计为客户提问。',
    privateMessages:(acquisition.leads||[]).filter(l=>l.customerId===customer.id&&isRealEvidence(l)).reduce((n,l)=>n+(l.messages||[]).filter(m=>m.direction==='inbound').length,0)};
}
function validSources(problem,revisions){
  return !problem.archived && !problem.mergedInto && [...(problem.evidence||[]),...(problem.answerEvidence||[])]
    .every(e=>revisions.has(e.id)&&revisions.get(e.id)===e.revision);
}
export function problemCurrent(problem,catalog){
  return validSources(problem,new Map(catalog.map(s=>[s.id,s.revision])));
}
export function problemAnswerFacts(snapshot) {
  return (snapshot.answerEvidence||[]).map(e=>({id:'problem:'+e.id,text:e.quote,source:e.origin,status:'confirmed',
    scope:[e.scopeLabel,...(snapshot.uncertainties||[])].filter(Boolean).join('；')}));
}
export function reviewedSource(snapshot){
  return !!snapshot?.review && (snapshot.answerEvidence?.length>0 ||
    (snapshot.review.mode==='guide' && snapshot.angleId==='guide' && snapshot.approach?.guide && !!directConcern(snapshot)));
}
function currentOptions(p,customer){
  return problemOptions(p).filter(a=>a.id!=='choice'||p.permission.choice.profileVersion===customer.creatorProfile?.version);
}
export function problemSource(customer,acquisition,key,scope,catalog){
  const split=String(key).split('|');if(split.length!==2)return null;
  const p=(customer.observedProblems||[]).find(p=>p.id===split[0]),a=p&&currentOptions(p,customer).find(a=>a.id===split[1]);
  if(!p||!a||!problemCurrent(p,catalog||observationCatalog(customer,acquisition,scope)))return null;
  return problemAngleSource(p,a);
}
// Keep historical drafts intact. A restored note needs a new approval.
export function markProblemSources(customer,acquisition){
  const catalogs=new Map();
  for(const pack of [...customer.packs||[],...customer.drops||[]]){
    const topic=pack.topicSnapshot,s=topic?.source;
    if(!s?.problemId)continue;
    const scope=pack.productScope,key=JSON.stringify([scope?.productIds,scope?.skuIds]);
    if(!catalogs.has(key))catalogs.set(key,observationCatalog(customer,acquisition,scope));
    const current=problemSource(customer,acquisition,s.problemId+'|'+s.angleId,scope,catalogs.get(key));
    Object.defineProperty(pack,'problemSourceCurrent',{configurable:true,enumerable:false,value:current?.basis===topic.sourceBasis && !!current});
  }
}
function problemAngleSource(p,a){
  const snapshot={source:'真实问题研究',problemId:p.id,angleId:a.id,title:a.title,why:p.whyNow,reader:p.reader,situation:p.situation,question:p.question,angleType:a.type,coreAnswer:p.coreAnswer,takeaway:p.takeaway,evidence:p.evidence,answerEvidence:p.answerEvidence,uncertainties:p.uncertainties,status:p.status,review:p.review||null};
  if(p.review?.mode){
    const {at,source,mode}=p.review;
    snapshot.review={at,source,mode};
    snapshot.approach={type:a.type};
    if(mode==='guide'){
      snapshot.approach.guide=p.guide;
      snapshot.reader='正在核对条件的人';snapshot.why=a.reason;
      snapshot.situation='';snapshot.uncertainties=[];snapshot.evidence=[directConcern(p)];
    }
    if(['choice','demonstration'].includes(a.id)){
      snapshot.approach.displayId=p.permission.displayId;
      snapshot.approach.approvedAt=p.permission.at;
      if(a.id==='choice')snapshot.approach.choice=p.permission.choice;
    }
  }
  return {basis:digest(snapshot),snapshot};
}
export function problemFeedback(customer,acquisition,problemId,feedback={}){
  const problemIds=new Set([problemId]);let changed=true;while(changed){changed=false;for(const p of customer.observedProblems||[])if(p.mergedInto&&problemIds.has(p.mergedInto)&&!problemIds.has(p.id)){problemIds.add(p.id);changed=true;}}
  const packs=[...(customer.drops||[]),...(customer.packs||[])].filter(p=>isRealEvidence(p)&&problemIds.has(p.topicSnapshot?.source?.problemId)),ids=new Set(packs.map(p=>p.id));
  const demoAccounts=new Set((acquisition.accounts||[]).filter(a=>a.customerId===customer.id&&!isRealEvidence(a)).map(a=>a.id));
  const publications=(acquisition.publications||[]).filter(p=>p.customerId===customer.id&&ids.has(p.packId)&&!demoAccounts.has(p.accountId)&&p.status==='published'&&isRealEvidence(p));
  const contacts=new Set(),active=new Set(),inquiries=new Map(),comments=new Map(),byPublication=new Map(publications.map(p=>[p.id,p]));
  if(publications.length)for(const lead of acquisition.leads||[]){
    if(lead.customerId!==customer.id||!isRealEvidence(lead))continue;
    const identity=contactIdentity(lead);
    if(lead.sourcePaths?.includes('active'))active.add(identity);
    for(const m of lead.messages||[]){
      const pub=byPublication.get(m.publicationId);
      if(!pub||!isRealEvidence(m)||m.direction!=='inbound'||!m.id||m.accountId!==pub.accountId)continue;
      const key=messageKey(lead,m);
      if(inquiries.has(key))continue;
      contacts.add(identity);
      inquiries.set(key,{id:m.id,publicationId:pub.id});
    }
  }
  if(publications.length)for(const s of acquisition.signals||[]){
    const publicationId=s.publicationAttribution?.publicationId;
    if(s.customerId!==customer.id||!byPublication.has(publicationId)||!isResearchComment(s,acquisition.works)||demandLanguage(s.text).seller)continue;
    comments.set(signalKey(s),{id:s.id,publicationId,text:anonymous(s.text)});
  }
  const windows=new Set(),outcomes=[],orders=[];
  // Legacy rows without platform or revision remain readable but cannot be adopted.
  const matches=(pub,r)=>pub&&pub.accountId===r.accountId&&pub.platform===r.platform&&pub.revision===r.revision;
  for(const pack of packs)for(const [contentKey,rows] of Object.entries(pack.outcomes||{})){
    for(const r of Array.isArray(rows)?rows:[]){
      const pub=byPublication.get(r?.publicationId);
      if(!isRealEvidence(r)||!matches(pub,r)||pub.packId!==pack.id||pub.index!==r.index||beforePublication(r,pub.publishedAt))continue;
      const key=JSON.stringify([pub.id,r.start,r.end]);
      if(windows.has(key))continue;
      windows.add(key);
      outcomes.push({...r,packId:pack.id,contentKey,angle:pack.topicSnapshot.source.title,current:pack.problemSourceCurrent!==false});
    }
  }
  // Order windows use payment and refund dates. Never add them to manually reported totals.
  if(publications.length&&customer.orderReviewWindows?.length){
    for(const {pack,row,pendingAttribution} of latestOutcomes({drops:packs,orderReviewWindows:customer.orderReviewWindows})){
      if(!pack&&matches(byPublication.get(row.publicationId),row))orders.push({...row,pendingAttribution});
    }
  }
  return {drafts:packs.map(p=>({id:p.id,title:p.topicSnapshot.title,angleId:p.topicSnapshot.source.angleId,current:p.problemSourceCurrent!==false})),
    publications:publications.map(p=>({id:p.id,packId:p.packId,platform:p.platform,accountId:p.accountId,accountName:p.accountName,revision:p.revision,url:p.url,publishedAt:p.publishedAt})),
    outcomes,orders,contacts:contacts.size,overlap:[...contacts].filter(id=>active.has(id)).length,
    comments:[...comments.values()],
    inquiries:[...inquiries.values()],
    legacyFeedback:Object.entries(feedback).filter(([key])=>packs.some(p=>key.startsWith(p.id+'::'))).map(([key,value])=>({key,value})),note:'逐发布版本展示，不累加重叠统计窗口；评论与人工咨询可能重叠，不能相加为人数或推断因果。'};
}
// Only a unique source in a specific need can establish a later choice. Never
// attach private conversation text, lead IDs or qualification notes to a topic.
function choiceIndex(customer,acquisition,records){
  const linked=new Map(),topics=new Map((customer.demandTopics||[]).map(t=>['demand:'+t.id,t]));
  const linkedEvidence=records.some(p=>p.evidence?.some(e=>/^(?:demand|signal):/.test(e.id)));
  const contacts=linkedEvidence&&acquisition.opportunities?.length?qualificationDirectory(acquisition,customer.id).contacts.values():[];
  for(const {lead,scopes} of contacts){
    for(const {opportunity:op,sources} of scopes){
      if(!op)continue;
      const won=op.stage==='已成交'&&op.events?.find(e=>e.stage==='已成交'&&isRealEvidence(e));
      const pause=sources.find(s=>s.key.startsWith('message:')&&conversationHold(s.text)==='paused');
      for(const source of sources){
        if(linked.has(source.key)){linked.set(source.key,null);continue;}
        const later=e=>Date.parse(e?.at)>Date.parse(source.at)?e.at:'';
        linked.set(source.key,{leadId:lead.id,won:later(won),paused:later(pause),hold:conversationHold(source.text),condition:purchaseCondition(source.text)});
      }
    }
  }
  return e=>{
    const topic=topics.get(e.id);
    const key=topic?(topic.kind==='message'?'message:':'signal:')+topic.evidenceId:e.id;
    const match=linked.get(key);
    const link=topic?.leadId&&topic.leadId!==match?.leadId?null:match;
    const paused=link?link.hold==='paused':!topic&&conversationHold(e.quote)==='paused';
    const choice=link?.won?'won':link?.paused||paused?'paused':'unknown';
    return {...e,choice,choiceAt:link?.won||link?.paused||'',condition:link?.condition??(!topic&&purchaseCondition(e.quote))};
  };
}

function proofTask(question){
  if(/费用|收费|计费|报价|多少钱|价格|加价|另算|优惠/.test(question))return '请报价人提供现行明细，标出包含项、另收费条件和计价单位。';
  if(/退货|退换|退款|保修/.test(question))return '请售后负责人核对现行条款，标出适用品类、期限和例外。';
  if(/到货|送达|交付|工期|发货/.test(question))return '请履约负责人核对当前排期，注明适用地区、起算时间和限制。';
  if(/赠礼|送礼|送给|纪念|心意|刻字/.test(question))return '请经办人核对可选样式、定制限制和交付时间，区分送礼人和收礼人的要求。';
  return '请业务负责人找一份能回答这个问题的现行资料，标明对应条款和适用范围。';
}

// Only attributed questions need a live grant. A free-form question has no
// source id, even when its wording happens to match a previous topic.
export function demandSourceCurrent(customer,acquisition,{demandTopicId,demandTopicBasis}={}) {
  if (!demandTopicId && !demandTopicBasis) return true;
  return typeof demandTopicId==='string' && !!demandTopicId && observationCatalog(customer,acquisition)
    .some(item=>item.id==='demand:'+demandTopicId && item.revision===demandTopicBasis);
}

export function observationView(customer,acquisition={},feedback={}){
  const catalog=observationCatalog(customer,acquisition),records=customer.observedProblems||[];
  const choice=choiceIndex(customer,acquisition,records);
  const revisions=new Map(catalog.map(s=>[s.id,s.revision]));
  const problems=records.map(p=>{
    const current=validSources(p,revisions);
    const evidence=(p.evidence||[]).map(e=>revisions.get(e.id)===e.revision&&['customer','own','external'].includes(e.kind)?choice(e):e);
    const priority=evidence.some(e=>e.choice==='paused');
    const task=!current?'来源已变化，请重新整理并核对引用。':!p.answerEvidence?.length?proofTask(p.question):'';
    const options=currentOptions(p,customer);
    const concern=directConcern(p),canGuide=!!(current&&!p.review&&concern&&p.status==='needs_answer'&&!p.answerEvidence.length);
    const guideQuestion=canGuide?(publicQuestion(concern.quote,p.question)||publicQuestion(concern.quote)):'';
    return {...p,current,evidence,priority,task,options,canGuide,guideQuestion,angleBasis:Object.fromEntries(options.map(a=>[a.id,problemAngleSource(p,a).basis])),feedback:problemFeedback(customer,acquisition,p.id,feedback)};
  });
  const last=customer.observationRuns?.[0];
  const cited=new Set(problems.filter(p=>p.current).flatMap(p=>p.evidence.map(e=>e.id)));
  const sampled=new Set(last?.sourceIds);
  const uncovered=catalog.filter(s=>sampled.has(s.id)&&['customer','own','external','service'].includes(s.kind)&&!cited.has(s.id));
  return {plan:observationPlan(customer,acquisition,catalog),catalog,problems,uncoveredIds:uncovered.map(s=>s.id),runs:customer.observationRuns||[]};
}
