import {openCustomerSync} from './customer-sync.js';
import {activeReceipts,receiptColumns,receiptLabels} from './channel-receipts.js';
import {renewedInquiry} from './sales-timing.js';
import { beforePublication, reviewContextText } from './outcome-context.js';
import {businessScopeFor,inferBusinessScope,demandScopeMatcher} from './demand-scope.js';
import {todayInbox} from './today-inbox.js';
import {customerHub} from './customer-hub.js';
import {opportunities as opportunityQueue, opportunityView} from './opportunity-queue.js';
import {followupBasis,followupProgress} from './followup-progress.js';
import {outcomeWindow} from './outcome-ranking.js';
import {acquisitionReport} from './acquisition-report.js';
import { followupLocalTime, interactionFormData } from './conversation-state.js';
import {shortFinder,installShortFinder} from './short-finder.js';
import {shortTechnique} from './practical-shorts.js';
import {problemObservationView} from './problem-observation-ui.js';
import {topicBoardView} from './topic-board-ui.js';
import { LEVEL, gradeLabel, qualificationDirectory } from './lead-qualification.js';
import { closingGradesView, qualificationHistory, qualificationSettings, qualificationView, syncQualificationSource } from './lead-qualification-ui.js';
import {LEAD_INTENTS,suggestedLeadIntents,leadIntentEventLabel} from './lead-intent.js';
import {refreshWechatState,wechatConnectionsView,wechatArticlesView,initWechatUI} from './wechat-ui.js';
import { creationHome, creationPreview, reviewedAngles, syncCreationPreview, demandSourceFields, demandRevision, setDemandSource, checkDemandSource } from './creation-home.js';
import { studioAcquisitionOverview } from './studio-overview.js';
import { CREATION_ENTRIES, DISTRIBUTION_INTENTS, creationIntentLabel } from './creation-intent.js';
import {officialObservations} from './official-observations.js';
import {orderReviewPanel,handleOrderReview,clearOrderPreview} from './order-review-ui.js';
import { reviewExperiment } from './account-review-suggestions.js';
import { reviewDecision, reviewDecisionPanel, reviewEvidence } from './account-review-decision.js';
import { filterReviewWindows } from './account-review-window.js';
import { isRealEvidence, isResearchComment } from './evidence-kind.js';
import { verifiedLeadSignal } from './contact-boundaries.js';
import { priorPublicationOutcome, carriedCsvMetrics, csvCriteria, metricSourceText } from './account-csv-carry.js';
import { previewAccountCsv } from './account-csv.js';
import { carryOutcome, outcomeContextFields } from './outcome-carry.js';
import { liveSources } from './live-sources.js';
import { productionDraft } from './production-workflow.js';
import { liveReviewSummary, liveAttributionCounts } from './live-review.js';
import { businessResults, businessActions, actionPage } from './business-results.js';
import { manualDraftScope } from './draft-scope.js';
import { initNativeWorkMedia, refreshNativeWorkPreview } from './work-media.js';
import { mountOpenFindWorkbench, nativeWorkCover, nativeWorkGallery, installAcquisitionShell, openAcquisitionPage, canLeaveAcquisition } from './openfind-workbench.js';
import { initOpenFindUI, monitorPanel, openFindPanel, openFindWorkActions, refreshOpenFindWork } from './openfind-ui.js';
import { discoveryWorks, demandEvidence, recentDemandQueue } from './discovery.js';
import {refreshHostedState,hostedConnectionsView,initHostedUI} from './hosted-browser-ui.js';
import { SIMPLE_GOALS, reconcileLiveScheduleInput, openProductionEditor } from './growth-ui.js';
import { GROWTH_GOALS, growthGoal, METRICS, interactionReview } from './growth.js';
import { creatorRadar } from './creator-radar.js';
import { comparableOutcomes, sameReviewGroup, comparisonEvidence, accountMemoryCurrent, reviewGoalResult, reviewMetricText, reviewPackText, reviewJobText } from './creator-review.js';
import { publicationIdentity, matchingPublications } from './publication-identity.js';
import { calendarItems, calendarWeek, calendarMonth, calendarWeekOffset, pastPlannedPosts, localDay, weeklyCalendarCoverage, weeklyJobSuggestion } from './content-calendar.js';
import { nextAction } from './journey.js';
import { pendingPublicationReviews, publicationReviewCurrent } from './publication-review.js';
import { publicationAttributionCounts } from './publication-attribution.js';
// Business context, product facts and purchasing needs are independent scopes.
const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp = value => value?new Date(value).toLocaleString('zh-CN'):'时间未知';
const opts=(rows,value)=>rows.map(r=>{const [id,label]=Array.isArray(r)?r:[r,r];return `<option value="${esc(id)}" ${id===value?'selected':''}>${esc(label)}</option>`;}).join('');
const field=(name,label,value='',required=false,type='text',max=2000)=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="${max}" ${['sentAt','receivedAt','publishedAt'].includes(name)?'step="1"':''} ${required?'required':''}></label>`;
const area=(name,label,value='',required=false,max=3000)=>`<label>${esc(label)}<textarea name="${name}" rows="3" maxlength="${max}" ${required?'required':''}>${esc(value)}</textarea></label>`;
const select=(name,label,rows,value='')=>`<label>${esc(label)}<select name="${name}">${opts(rows,value)}</select></label>`;
const button=(act,label,id='',main=false,messageId)=>`<button type="button" class="btn ${main?'':'ghost'}" data-cm="${act}" data-id="${esc(id)}"${messageId?` data-message="${esc(messageId)}"`:''}>${esc(label)}</button>`;
const anchor=(url,label)=>{try{const u=new URL(url);if(['https:','http:'].includes(u.protocol))return `<a class="btn ghost" target="_blank" rel="noopener noreferrer" href="${esc(u.href)}">${esc(label)} ↗</a>`;}catch{}return '';};
const empty=(title,note,action='')=>`<div class="cm-empty ui-empty"><h2 class="ui-empty-title">${esc(title)}</h2><p class="ui-empty-description">${esc(note)}</p>${action?`<div class="ui-empty-actions">${action}</div>`:''}</div>`;
const topicBoardStates=new Map();
const topicPools=new Map(), accountCsvPreviews=new Map(), workImportPreviews=new Map();
const followupPages=new Map(), contentPackPages=new Map(), referencePages=new Map(), demandPages=new Map(), contentTabs=new Map(), reviewWindows=new Map(), reviewGoals=new Map();
let pendingOpenFindHandoff = null, performOpenFindHandoff;
let reviewSignalId='';
let ctx, businessId='', targetId='', workId='', contactId='', opId='', editProduct='', editSku='', poll;
const drafts=new Map(), openDetails=new Set();
const renderedPanels=new WeakMap();
const discoveryFilters=new Map(), discoveryTabs=new Map(), discoveryPages=new Map();
const targetSearches=new Map(), targetSearchDrafts=new Map(), targetPages=new Map();
const contactSearches=new Map(), contactSearchDrafts=new Map(), contactPages=new Map(), contactFilters=new Map();
const radarHookNotices=new Map(), radarHookGenerating=new Set(), radarFilters=new Map();
let deliveryTab='publish';
let platformAuth={providers:[],connections:[]}, authFlow=null, authTimer;
const douyinVideoCursors=new Map(), videoScopePreferences=new Map();
let delivery={jobs:[],assets:[],rules:[],events:[]};
let busy=0, browserState={connections:[],jobs:[]}, pairing=null, contactPreview=null, browserPoll;
let radarBusy=false;
let calendarOffset=0, calendarMonthOffset=0;
const jobLabels={queued:'等待浏览器读取',running:'正在读取',partial:'已读取可见范围',completed:'读取完成',login_required:'需要登录',challenge:'需要平台验证',unsupported:'未识别到内容',failed:'读取失败',cancelled:'已取消',interrupted:'浏览器未回传'};
const ws=()=>ctx.getWorkspace();
const data=()=>ws().acquisition||{};
const rows=key=>(data()[key]||[]).filter(r=>r.customerId===businessId);
const customer=()=>ws().customers.find(c=>c.id===businessId);
const productName=id=>rows('products').find(p=>p.id===id)?.name||'历史产品';
const scopeNames=o=>o?.productIds?.length?o.productIds.map(productName).join('、'):'品牌通用';
const submit=label=>`<button class="btn" type="submit">${esc(label)}</button>`;
const form=(action,body,id='',extra='',contextKey='')=>`<form class="cm-form" data-cm-form="${action}" data-key="${esc(`${businessId}:${action}:${id}${contextKey?':'+contextKey:''}`)}" data-id="${esc(id)}" ${extra}>${body}<p class="cm-error" role="alert"></p></form>`;
const panel=(key,title,body)=>`<details class="cm-panel" data-cm-detail="${esc(`${businessId}:${key}`)}"><summary>${esc(title)}</summary>${body}</details>`;
const qualificationUI={esc,panel,form,select,area,field,submit,stamp,anchor,button};
export function preserveCommerceDrafts(){stash();}
function stash(){document.querySelectorAll('[data-cm-form]').forEach(f=>{if(!f.getClientRects().length)return;const values={};for(const el of f.elements)if(el.name&&el.type!=='password')values[el.name]=el.type==='checkbox'?el.checked:el.type==='file'?null:el.value;const checks=[...f.querySelectorAll('input[type=checkbox]')].map(el=>[el.name,el.value,el.checked]);drafts.set(f.dataset.key,{values,checks});});document.querySelectorAll('[data-cm-detail]').forEach(d=>{if(d.open)openDetails.add(d.dataset.cmDetail);else openDetails.delete(d.dataset.cmDetail);});}
function restore(){
  document.querySelectorAll('[data-cm-form]').forEach(f=>{
    const d=drafts.get(f.dataset.key);
    if(!d)return;
    // A different conversation on this customer can advance the revision.
    // Restore only the operator's edits, never stale message IDs or approval.
    if(['first-touch','follow-up','record-response','confirm-progress'].includes(f.dataset.cmForm)){
      for(const el of f.elements)if(el.name && el.type!=='hidden' && el.type!=='checkbox' && Object.hasOwn(d.values,el.name))el.value=d.values[el.name];
      return;
    }
    if(f.dataset.cmForm==='hub-reply'){
      const {elements}=f;
      for(const name of ['text','sentAt','note']){
        if(elements[name] && Object.hasOwn(d.values,name))elements[name].value=d.values[name];
      }
      elements.confirmed.checked=d.values.revision===elements.revision.value && d.values.confirmed===true;
      return;
    }
    const currentBasis=f.elements.basis?.value,currentRevision=f.elements.baseRevision?.value;
    for(const el of f.elements)if(el.name&&el.type!=='file'&&el.type!=='checkbox'&&Object.hasOwn(d.values,el.name))el.value=d.values[el.name];
    if(f.dataset.cmForm==='account-review-memory'&&!String(d.values.text||'').trim())f.elements.basis.value=currentBasis;
    if(f.dataset.cmForm==='account-audience'&&['followers','observedAt','source'].every(k=>!String(d.values[k]||'').trim()))f.elements.baseRevision.value=currentRevision;
    if(f.dataset.cmForm==='sales-document'){const selected=f.querySelector('[name=productId]').value;f.querySelector('[name=skuId]').innerHTML=opts([['','产品所有规格通用'],...rows('skus').filter(s=>s.productId===selected).map(s=>[s.id,s.name])],d.values.skuId||'');}
    for(const [name,value,checked]of d.checks){const el=[...f.elements].find(e=>e.name===name&&e.value===value&&e.type==='checkbox');if(el)el.checked=checked;}
  });
  document.querySelectorAll('[data-cm-detail]').forEach(d=>d.open=openDetails.has(d.dataset.cmDetail));
  document.querySelectorAll('[data-cm-form=generate]').forEach(syncCreationForm);
  syncCreationPreview(document.querySelector('[data-cm-form=creation-start]'),customer());
  document.querySelectorAll('[data-cm-form=qualify-lead]').forEach(syncQualificationSource);
}
const picker=()=>`<label class="cm-business">业务<select data-cm-business>${opts(ws().customers.map(c=>[c.id,c.name]),businessId)}</select></label>`;
const heading=(title,subtitle)=>`<header class="cm-heading"><div><h1>${esc(title)}</h1>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div>${picker()}</header>`;
function scopeFields(value={},forNeed=false){
  value ||= {};
  const products=rows('products').filter(p=>p.status==='active');
  return `<fieldset class="cm-scope"><legend>${forNeed?'涉及的产品（尚未明确可不选）':'这次涉及的产品（不选则为品牌通用）'}</legend>${products.map(p=>`<label class="cm-check"><input type="checkbox" name="productIds" value="${p.id}" ${(value.productIds||[]).includes(p.id)?'checked':''}>${esc(p.name)}</label>`).join('')||'<p>还没有产品，可先使用业务资料。</p>'}<details><summary>具体规格（需要报价或参数时再选）</summary>${rows('skus').filter(s=>s.status==='active'&&products.some(p=>p.id===s.productId)).map(s=>`<label class="cm-check"><input type="checkbox" name="skuIds" value="${s.id}" ${(value.skuIds||[]).includes(s.id)?'checked':''}>${esc(productName(s.productId))} · ${esc(s.name)}</label>`).join('')||'<p>规格尚未添加，不影响品牌或产品内容。</p>'}</details></fieldset>`;
}
function businessForm(){return panel('business-new','添加业务',form('business',`${field('name','业务名称','',true)}${field('pitch','一句话介绍','',true)}${field('hunt','行业（选填）','',false)}${submit('建立业务')}`));}
export function setContentWorkspaceTab(tab){contentTabs.set(ctx?.getBusiness?.()||businessId,tab);}
export function contentWorkspaceTab(){return contentTabs.get(ctx?.getBusiness?.()||businessId)||'library';}
const hub=customerHub({esc,form,button,field,select,area,submit,panel,stamp,anchor});
const inbox=todayInbox({esc,button,form,field,submit,stamp,hub,anonymousTopicForm});
function businessScopePanel(){
  const scope=businessScopeFor(data(),customer());
  const saved=rows('businessScopes')[0];
  const terms=[...scope.areas,...scope.services].slice(0,3).join(' · ').slice(0,48);
  const body=`<input type="hidden" name="baseRevision" value="${saved?.revision||0}">
    <p class="meta">${saved?'应用于找客、创作和销售建议。':'根据业务资料建议，请核对后保存。'}多项用顿号隔开，留空表示不限。</p>
    ${field('areas','服务地区',scope.areas.join('、'),false,'text',2429)}
    ${field('services','承接项目',scope.services.join('、'),false,'text',2429)}
    ${field('excluded','不承接项目',scope.excluded.join('、'),false,'text',2429)}
    <div class="acts">${submit('保存承接范围')}${button('scope-suggest','从业务资料重新提取')}</div>`;
  return panel('business-scope','承接范围'+(terms?' · '+terms:'')+(saved?'':'（待确认）'),form('business-scope',body));
}
function outcomePanel({groups,total,unclassified,observing,pending,excluded,promoted,toReview},key='outcome-ranking'){
  const {history,follow,split,minimum}=outcomeWindow;
  const status=promoted?`${promoted} 条同分需求前移`:'沿用原排序';
  const rate=(n,base)=>Number((n*100/base).toFixed(1))+'%';
  const metrics={replies:'有效回复',appointments:'预约',won:'成交'};
  const summary=total.attempts?`<div class="conversion-rates">${Object.entries(metrics).map(([id,label])=>
    `<div>${label}率<strong>${rate(total[id],total.attempts)}</strong>${total[id]} / ${total.attempts} 人</div>`).join('')}</div>`:'';
  const compare=(segment,type)=>{
    const arms=segment[type],hint=segment.advice[type];
    if(!arms.some(a=>a.attempts))return '';
    const action=type==='opening'?'开场后 24 小时':'补充后 72 小时';
    return `<p><b>${action}</b> · ${hint.choice?'建议'+hint.label+' · ':''}${hint.reason}</p>`+arms.map(a=>
      `<small>${a.label} · ${a.attempts} 人（前期 ${a.earlier.attempts}，近期 ${a.recent.attempts}） · 有效回复 ${a.replies} · 预约 ${a.appointments} · 成交 ${a.won} · 拒联 ${a.blocked}</small>`).join('');
  };
  const rows=groups.map(g=>{
    const recommended=g.segments.some(s=>s.advice.opening.choice||s.advice.timing.choice);
    const breakdown=g.segments.map(s=>`<div><b>${esc([s.account,s.channel,s.productIds?.length?scopeNames(s):''].filter(Boolean).join(' · '))}</b>
      <small>首发 · 前期 ${s.screening.earlier.attempts} 人 · 近期 ${s.screening.recent.attempts} 人</small>
      ${compare(s,'opening')}${compare(s,'timing')}</div>`).join('');
    return `<details class="conversion-group"><summary>${esc([g.platform,g.source,g.label].join(' · '))} · ${g.attempts} 人${recommended?' · 有建议':!g.comparable?' · 样本不足':''}
      <small>${Object.entries(metrics).map(([k,label])=>label+' '+g[k]+'（'+rate(g[k],g.attempts)+'）').join(' · ')} · 拒联 ${g.blocked}</small></summary>
      ${breakdown}</details>`;
  }).join('');
  const check=r=>button(r.scopeId?'open-need':'open-contact','核实 '+(r.name||'客户'),r.scopeId||r.leadId);
  const review=toReview.length?`<div class="acts"><strong>${toReview.length} 人有来信待核实</strong>${toReview.slice(0,3).map(check).join('')}</div>
    ${toReview.length>3?`<details><summary>其他待核实来信</summary><div class="acts">${toReview.slice(3).map(check).join('')}</div></details>`:''}`:'';
  const omitted=Object.values(excluded).reduce((sum,n)=>sum+n,0);
  return panel(key,`主动触达复盘 · ${status}`,`<div class="conversion-review">
    <p>近 ${history} 天首发 · 已观察满 ${follow} 天 ${total.attempts} 人${pending?' · 观察中 '+pending+' 人':''}${omitted?' · 未纳入 '+omitted+' 人':''}</p>
    ${summary}
    ${pending?`<p class="meta">观察中已有 ${observing.replies} 人有效回复 · ${observing.appointments} 人预约 · ${observing.won} 人成交，暂不计入转化率。</p>`:''}
    ${review}${rows}
    <div class="acts">${button('customer-sync','连接跟进渠道')}${button('hub-connect-results','接入跟进回执')}</div>
    ${unclassified.attempts?`<p class="meta">仅计入总览 · ${unclassified.attempts} 人在发送后核实原话或需求类别不明，不影响建议。</p>`:''}
    ${!total.attempts&&!pending?'<p>登记实际发送并核对客户回复后，在这里比较首周结果。</p>'+button('go-conversations','客户跟进'):''}
    <details class="cm-support"><summary>统计和排序依据</summary>
      ${omitted?`<p>未纳入 · 客户先咨询或收发同时 ${excluded.inbound} · 身份或时间不明 ${excluded.ambiguous} · 来源、会话或分级依据不符 ${excluded.source}</p>`:''}
      <p>每人仅计首次主动发送，需对应一条已核实需求。三项均除以观察满 ${follow} 天的人数，可重叠。有效回复须核实同一会话的具体需求。预约须双方确认，成交以登记为准。拒联保留分母。待核实来信不计有效回复，如果核实后可能改变判断，暂不采纳建议。</p>
      <p>开场比较先作说明后是否以一个问题收尾。补充跟进只比较客户未回复时的第二次发送，按实际间隔分组。两者各看发送后相同长度的观察期。</p>
      <p>同业务、平台、来源、账号、渠道与产品范围内比较。前期为 ${split}–${history} 天前，近期为满 ${follow} 天至不足 ${split} 天。每组每期至少 ${minimum} 人，同一指标两期均明显领先、其他指标及拒联比例未变差才建议。仅调整同分同优先级的新需求、开场草稿和可选提醒。历史差异不能证明因果。</p>
    </details></div>`);
}
function opportunityHome(queue,calibration){
  const latest=rows('tasks').findLast(t=>isRealEvidence(t)&&t.sourceType==='search_summary');
  const incomplete=latest&&['failed','partial'].includes(latest.status);
  return heading('主动找客','')+`<div class="acts hub-search">
    <button class="btn" data-acq-page="discover">搜索作品</button>
    <button class="btn ghost" data-acq-page="acquisition">批量采集</button>
    ${button('import-needs','导入需求')}${button('raw-signal','全部记录')}
  </div>
  ${businessScopePanel()}
  ${monitorPanel(businessId,customer(),rows('works').filter(isRealEvidence),rows('targets').filter(isRealEvidence))}
  ${incomplete?panel('public-status','上次公开搜索'+(latest.status==='partial'?'结果不完整':'失败')+(latest.query?' · '+latest.query:''),
    (latest.results||[]).filter(r=>r.error||r.warning).map(r=>`<p>${esc(r.platform)} · ${esc(r.error||r.warning)}</p>`).join('')+
    '<p>公开摘要不含站内评论，可用批量采集或导入需求补充。</p>'):''}
  ${outcomePanel(calibration)}
  ${hub.discover(queue,customer())}
  ${panel('research','任务与需求研究',`<div class="acts"><button class="btn ghost" data-acq-page="history">任务记录</button>${button('go-prospecting-archive','历史资料与目标账号')}${button('public-search','搜索公开摘要')}${button('comment-insights','评论洞察与对标拆解')}${button('keyword-scope','扩展关键词',JSON.stringify(['领域',customer().hunt||'']))}</div>`)}`;
}
function weeklySummary(c){
  const r=acquisitionReport(data(),c.id);
  return `<button type="button" class="hub-summary" data-cm="review-home" title="查看获客分析">近 7 天 <span>首次有效 <b>${r.total}</b></span><span>成交 <b>${r.won}</b></span><span aria-hidden="true">›</span></button>`;
}
function today(view,incoming){
  const {queue,directory}=view;
  const now=new Date(), pending=queue.ready.length;
  const actions=businessActions(data(),businessId,now.getTime(),pending,view),results=businessResults(data(),businessId,pending);
  const c=customer(), next=nextAction(c,data(),ws().contentStates || {},now,actions), packs=[...(c.drops||[]),...(c.packs||[])];
  const empty=!packs.some(isRealEvidence) && !c.demandTopics?.length && !c.topicBoard?.length &&
    !['works','signals','leads','publications'].some(key=>rows(key).some(isRealEvidence));
  const tray=inbox.render(c,data(),queue.ready,incoming,directory);
  const inTray=action=>action.action==='pending-needs'||Boolean(action.messageId);
  const start=empty?`<section class="first-tasks" aria-label="开始经营">
    <div><h2>主动找客</h2>${button('go-prospecting','找第一条需求','',true)}${button('import-needs','导入已有需求')}</div>
    <div><h2>内容获客</h2>${button('content','做第一篇内容','',true)}${button('creation-options','查看创作方式')}</div>
  </section>`:inTray(next)||next.action==='go-content-home'?'':`<section class="cm-next studio-action-strip"><div><h2>${esc(next.title)}</h2>${next.note?`<p>${esc(next.note)}</p>`:''}</div>${button(next.action,next.label,next.id,true)}</section>`;
  const followups=actions.filter(a=>!inTray(a)&&!(a.id===next.id&&a.action===next.action));
  return heading('今日','')+start+tray+(empty?'':weeklySummary(c)+studioAcquisitionOverview(c,data(),ws().contentStates,queue.ready,results))+`
    ${followups.length?followupQueue(followups):''}
    <details class="cm-panel" data-cm-detail="${businessId}:all-results"><summary>全部业务结果</summary>${resultCards(results)}</details>
    ${packs.some(p=>p.productReview?.required)?`<section class="cm-panel"><h2>资料更新后，核对待用内容</h2>${packs.filter(p=>p.productReview?.required).map(p=>`<article class="cm-row"><strong>${esc(p.title||'内容批次')}</strong>${button('open-pack','核对内容',p.id)}</article>`).join('')}</section>`:''}
    <details class="cm-support" data-cm-detail="${businessId}:business-support"><summary>补充业务资料</summary><div class="acts">${button('open-scope','承接范围')}${button('go-products','维护产品与服务')}${button('knowledge','查看业务资料')}${button('keyword-scope','领域关键词',JSON.stringify(['领域',c.hunt||'']))}${button('keyword-scope','品牌关键词',JSON.stringify(['品牌',c.name]))}</div>${businessForm()}</details>`;
}
const publishingAccount=a=>isRealEvidence(a)&&['小红书','抖音','视频号','公众号','TikTok'].includes(a.platform);
function contentHome(calibration){
  const c=customer(),packs=c.drops||[],packPage=actionPage(packs,contentPackPages.get(businessId)||0,8);
  const livePlans=liveSources(c).map(item=>{const p=[...(c.drops||[]),...(c.packs||[])].find(pack=>pack.id===item.packId),draft=productionDraft(p,item.platform,item.index,true),attribution=liveAttributionCounts(item.id,businessId,rows('leads'));return {...item,version:draft?.version,review:draft?.fields?.liveReview||'',metrics:liveReviewSummary(draft?.fields),messageCount:attribution.messages,contacts:attribution.contacts,linkedContacts:attribution.linkedContacts};}).sort((a,b)=>(a.time||'9999').localeCompare(b.time||'9999'));
  const radarPlatform=radarFilters.get(c.id)||'all',radar=creatorRadar(c,rows('works'),{platform:radarPlatform}),weeklyTopics=Array.isArray(c.topicBoard)?c.topicBoard.filter(p=>p.bucket==='now').length:radar.nowCount;
  const radarRow=({work,hits,action})=>`<article class="cm-row"><div><strong>${esc(work.title||'未命名作品')}</strong><p>${esc(work.platform)}${work.authorName?` · ${esc(work.authorName)}`:''}${shortTechnique(work.shortTechnique)?' · '+esc(shortTechnique(work.shortTechnique).name)+'（已观看）':work.source==='manual_paste'?' · 粘贴样本，未独立核实':work.source==='douyin_official'?` · 官方列表 · ${work.officialVisibility==='public'?'公开视频':'公开状态待核对'}（仅标题）`:work.source==='wechat_api'?(work.wechat?.source==='published'?' · 已发表文章':' · 素材库，未证明发表'):''} · ${hits.length?`匹配词：${hits.slice(0,3).map(esc).join('、')}`:'当前资料未匹配到词语，请自行判断'}</p>${anchor(work.url,'回查原作品')}<label>安排<select data-radar-work="${esc(work.id)}" data-radar-customer="${esc(c.id)}" data-previous="${esc(action)}">${opts([['reset','候选'],['now','本周'],['next','下一批'],['parked','待定'],['discard','舍弃']],action)}</select></label></div>${button('reference-work','参考此作品创作',work.id)}${panel(`radar-hook-${work.id}`,'设计自己的开头',`<p class="meta">可直接写，也可让 AI 参考当前业务资料与该样本提出建议；事实和参考来源需自行核对。保存后仅在业务及参考资料未变化时带入后续创作。</p>${c.radarHooks?.[work.id]?.text?`<p class="meta">${c.radarHookStatuses?.[work.id]==='current'?'已保存 · 当前会随参考作品用于创作':'资料已变化 · 此开头暂不带入创作，请核对后重新保存'}</p>`:''}${button('radar-hook-generate','AI 换开头',work.id)}${radarHookNotices.get(`${c.id}:${work.id}`)?`<p class="meta">${esc(radarHookNotices.get(`${c.id}:${work.id}`))}</p>`:''}${form('radar-hook',`${area('text','自己的开头',c.radarHooks?.[work.id]?.text||'',false,200)}<input type="hidden" name="basis" value=""><input type="hidden" name="version" value="${esc(c.radarHooks?.[work.id]?.version||0)}">${submit('保存开头')}`,work.id)}`)}</article>`;
  const activeTab=contentTabs.get(businessId)||'library';
  const tabs=[['library','内容库'],['schedule','排期与直播'],['review','获客分析'],['ideas','选题池']];
  const tabPanel=(id,html)=>`<div id="content-panel-${id}" class="cm-content-tab-panel" role="tabpanel" aria-labelledby="content-tab-${id}" ${activeTab===id?'':'hidden'}>${html}</div>`;
  return heading(activeTab==='review'?'获客分析':'内容获客','')+`
    <div class="creation-tools" ${activeTab==='review'?'hidden':''}>
    <div class="cm-content-toolbar"><div class="acts">${button('content',packs.length?'创作新内容':'开始创作','',true)}${button('hub-intakes','咨询入口')}
    <button type="button" class="btn ghost" data-acq-page="studio">作品草稿</button></div>
    <details class="hub-tools" data-cm-detail="${esc(businessId)}:creation-options"><summary>创作设置</summary>
      <div class="acts">${button('creator-profile','创作者资料')}${button('contact-entry','文案联系方式')}${button('creation-standards','创作标准')}</div>
    </details></div></div>
    <div class="cm-content-tabs" role="tablist" aria-label="内容工作区">${tabs.map(([id,label])=>`<button type="button" id="content-tab-${id}" role="tab" data-cm="content-tab" data-content-tab="${id}" data-id="${id}" aria-selected="${activeTab===id}" aria-controls="content-panel-${id}" tabindex="${activeTab===id?'0':'-1'}">${label}</button>`).join('')}</div>
    ${tabPanel('library',`${creationHome(c,form)}<section class="cm-panel cm-content-library" id="content-library" tabindex="-1"><h2>内容库</h2>${packPage.items.map(p=>`<article class="cm-row"><div><strong>${esc(p.title||'内容批次')}</strong><p>${esc(p.date||p.createdAt||'')} · ${esc((p.battlefields||[]).join('、'))}</p>${creationIntentLabel(p.origin)?`<p class="meta">创作用途：${esc(creationIntentLabel(p.origin))}</p>`:''}</div>${button('open-pack','查看与制作',p.id)}</article>`).join('')||'<p class="cm-library-empty">暂无作品。</p>'}${packPage.pages>1?`<p role="status">共 ${packPage.total} 个批次 · 第 ${packPage.page+1} / ${packPage.pages} 页</p>`:''}<div class="acts">${packPage.page>0?button('content-pack-page','上一页',String(packPage.page-1)):''}${packPage.page+1<packPage.pages?button('content-pack-page','下一页',String(packPage.page+1)):''}</div></section>
<details class="cm-panel" id="content-production" tabindex="-1" data-cm-detail="${esc(`${businessId}:production-create`)}"><summary>新建脚本或直播场次 / 公众号长文</summary>${form('production-create',`${demandSourceFields}${field('title','主题（公众号最多64字，其他平台最多20字）','',true,'text',64)}${select('platform','平台',['小红书','抖音','视频号','公众号'])}${submit('新建并打开')}`)}</details>
${panel('quick-cover','从封面文字开始',form('quick-cover',`${field('coverLine','封面文字（最多28字）','',true,'text',56)}${select('platform','平台',['小红书','抖音','视频号','公众号'])}<p class="meta">新建未发布的制作稿，封面文字完整保留。</p>${submit('新建封面')}`))}
${wechatArticlesView(businessId,rows('works'))}
${hub.intakes(data(),c)}<section class="cm-after"><h2>发布与咨询</h2><div class="acts">${rows('accounts').some(publishingAccount)?
  button('review-open-form','登记已发布作品','owned-import'):button('review-open-form','登记发布账号','owned-account')}${button('execution-publish','手动发布说明')}${button('legacy','查看发布与来源')}${button('new-inquiry','登记收到的咨询')}</div></section>`)}
    ${tabPanel('schedule',`${contentCalendar(c)}
<section class="cm-panel" id="content-live" tabindex="-1"><h2>直播排期与复盘</h2><p class="meta">直播时间按填写时的本地时间显示；排期、复盘和手工统计在作品的制作草稿中维护。咨询人数为汇总数字，不会自动创建联系人。复制场次会沿用脚本，时间和统计需重新填写。</p>${livePlans.length?livePlans.map(p=>`<article class="cm-row"><div><strong>${esc(p.title)}</strong><p>${p.time?esc(p.time.replace('T',' ')):'未排期'} · ${p.review?'已记录复盘':'待复盘'}</p><p class="meta">进场 ${esc(p.metrics.attendance ?? '未记录')} · 留存 ${esc(p.metrics.retained ?? '未记录')} · 咨询 ${esc(p.metrics.inquiries ?? '未记录')} · 有效咨询 ${esc(p.metrics.qualified ?? '未记录')}</p><p class="meta">留存 / 进场：${esc(p.metrics.retention)} · 有效咨询 / 咨询：${esc(p.metrics.qualifiedShare)}（手工统计，同口径时可参考）</p><p class="meta">已人工关联咨询 ${p.messageCount} 条 / ${p.contacts} 个联系人记录，与手工汇总可能重叠。</p>${p.linkedContacts.length?`<div class="acts">${p.linkedContacts.slice(0,5).map(l=>button('open-contact-history',`查看 ${l.name}`,l.id)).join('')}${p.linkedContacts.length>5?button('go-conversations',`还有 ${p.linkedContacts.length-5} 位，查看客户跟进`):''}</div>`:''}</div><div class="acts">${button('open-live','查看场次',p.id)}${button('duplicate-live','复制为新场次',JSON.stringify([p.packId,p.platform,p.index,p.version]))}${button('new-live-inquiry','登记直播咨询',p.id)}</div></article>`).join(''):'<p>暂无直播排期。可在作品制作稿中设置时间。</p>'}</section>`)}
    ${tabPanel('review',`${outcomePanel(calibration,'conversion-review')}${ownAccountReview(c)}
${publicationReviewPanel()}`)}
    ${tabPanel('ideas',`${recentTopics(c)}${problemObservationView(c)}${topicBoardView(c,topicBoardStates.get(c.id)||{})}${demandTopics()}
<section class="cm-panel" id="content-radar" tabindex="-1"><h2>内容雷达</h2>${shortFinder(c.id)}<div class="acts">${button('benchmark-groups','管理对标账号与作品')}</div><p class="meta">从本业务已保存的国内平台、TikTok、Instagram 和 YouTube 作品中，按业务介绍和创作者资料的词语匹配；不是热度排名，也不代表能带来线索。已检查 ${radar.sampleSize} 条${radar.truncated?'（最多最近 500 条）':''}；本周选题共安排 ${weeklyTopics}/5（含其他来源）。海外作品可作为参考，安排后默认制作小红书内容，请在选题库调整目标平台。</p><label>查看平台<select data-radar-filter aria-label="筛选雷达平台">${opts([['all','全部平台'],['小红书','小红书'],['抖音','抖音'],['公众号','公众号'],['TikTok','TikTok'],['Instagram','Instagram'],['YouTube','YouTube']],radarPlatform)}</select></label>${workImportPanel(c,'reference')}${panel('radar-import','粘贴参考样本',form('radar-import',`${select('platform','样本平台',['小红书','抖音','公众号','TikTok'])}${area('text','每条首行为标题，其余为正文；小红书和抖音样本以空行分隔，公众号文章以单独一行 --- 分隔','',true,40000)}<p class="meta">一次最多10条，每条标题最多300字、正文最多3000字；粘贴的样本及来源需自行核对，不会自动视为客户线索。</p>${submit('导入样本')}`))}${radar.items.length?radar.items.map(radarRow).join(''):`<p>${radar.hasProfile?'暂无匹配作品。可以先从主动获客读取或导入作品，再回来查看。':'先在业务资料或创作者资料中补充行业、受众和内容方向。'}</p>`}${radar.moreCandidates.length?`<details data-cm-detail="${esc(`${businessId}:radar-more`)}"><summary>更多候选（${radar.moreCandidates.length}）</summary>${radar.moreCandidates.map(radarRow).join('')}</details>`:''}${radar.discarded.length?`<details data-cm-detail="${esc(`${businessId}:radar-discarded`)}"><summary>已舍弃的作品（${radar.discarded.length}）</summary>${radar.discarded.map(w=>`<p>${esc(w.title||'未命名作品')} <label>恢复<select data-radar-work="${esc(w.id)}" data-radar-customer="${esc(c.id)}" data-previous="discard">${opts([['discard','已舍弃'],['reset','恢复候选'],['parked','移到待定']], 'discard')}</select></label></p>`).join('')}</details>`:''}</section>`)}
  `;
}

function publicationReviewPanel(){
  const published=rows('publications').filter(p=>p.status==='published' && p.url && !p.demo && p.source!=='demo' && p.sourceType!=='demo');
  const due=pendingPublicationReviews(data(),businessId), dueIds=new Set(due.map(p=>p.id));
  const ordered=[...due,...published.filter(p=>!dueIds.has(p.id)).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))];
  return `<section class="cm-panel" aria-label="发布后回看评论"><h2>发布后回看评论</h2><p class="meta">${due.length} 篇发布满两天尚未记录回看。请打开原作品核对评论和咨询；未采集不代表没有需求，回看不会自动建立线索。</p>${ordered.map(p=>panel(`publication-review-${p.id}`,`${p.platform} · ${p.content?.title || p.content?.cover || '已发布作品'} · ${dueIds.has(p.id)?'待回看':publicationReviewCurrent(p)?'已记录回看':'尚未记录回看'}`,`<p>${esc(p.accountName || '账号未知')} · 发布 ${esc(stamp(p.publishedAt))}</p>${anchor(p.url,'打开原作品')}${button('new-publication-inquiry','登记这篇作品收到的咨询',p.id)}${publicationReviewCurrent(p)?`<p class="meta">上次人工回看：${esc(stamp(p.commentReview.checkedAt))}${p.commentReview.note?` · ${esc(p.commentReview.note)}`:''}</p>`:''}${form('publication-review',`<input type="hidden" name="expectedUrl" value="${esc(p.url)}"><input type="hidden" name="expectedPublishedAt" value="${esc(p.publishedAt)}"><input type="hidden" name="expectedAccountId" value="${esc(p.accountId)}">${area('note','回看备注（选填）','',false,1000)}<label class="cm-check"><input type="checkbox" name="confirmed" required>我已回看此作品的评论和咨询</label>${submit('记录本次回看')}`,p.id)}`)).join('')||'<p>尚未登记发布作品。</p>'}</section>`;
}
function accountAudiencePanel(c,accounts){
 const records=Array.isArray(c.accountAudience)?c.accountAudience:[];
 const cards=accounts.map(account=>{
  const history=records.filter(r=>r.accountId===account.id).sort((a,b)=>String(b.observedAt).localeCompare(String(a.observedAt))||String(b.createdAt).localeCompare(String(a.createdAt))||(b.revision||0)-(a.revision||0)),latest=history[0],prior=latest&&history.find(r=>r.observedAt<latest.observedAt),difference=prior?latest.followers-prior.followers:null;
  return `<article class="cm-row account-audience-card"><div><strong>${esc(account.name)} · ${esc(account.platform)}</strong>${latest?`<p>粉丝 ${Number(latest.followers).toLocaleString('zh-CN')} · ${esc(latest.observedAt)} · ${esc(latest.source)}</p>${prior?`<p class="meta">相对 ${esc(prior.observedAt)} 的记录 ${difference>=0?'+':''}${difference.toLocaleString('zh-CN')}；日期与来源由用户核对，不归因到单篇作品。</p>`:''}`:'<p class="meta">尚未登记粉丝数。</p>'}${history.length?`<details><summary>粉丝历史 · ${history.length} 条</summary>${history.map(r=>`<p>${esc(r.observedAt)} · ${Number(r.followers).toLocaleString('zh-CN')} · ${esc(r.source)}</p>`).join('')}</details>`:''}${panel(`audience-${account.id}`,'记录粉丝数',form('account-audience',`<input type="hidden" name="accountId" value="${esc(account.id)}"><input type="hidden" name="baseRevision" value="${history.length}">${field('followers','粉丝数（整数）','',true,'number')}${field('observedAt','统计日期','',true,'date')}${field('source','数据来源（例如后台记录）','',true,'text',500)}<p class="meta">仅记录你填写的账号数据，不会自动读取平台或推断增长原因。</p><div class="acts">${submit('保存粉丝快照')}${button('audience-refresh','重新载入记录并核对',account.id)}</div>`,account.id))}</div></article>`;
 }).join('');
 return `<section class="cm-panel account-audience" aria-label="账号粉丝"><h3>账号粉丝</h3><p class="meta">按账号保存手工快照，未记录不视为零。</p>${cards||'<p>请先登记自己的发布账号。</p>'}</section>`;
}
function workImportPanel(c,kind,accounts=[]){
 const preview=workImportPreviews.get(`${c.id}:${kind}`), own=kind==='owned';
 const formBody=`${own?(accounts.length?select('accountId','这些作品属于哪个发布账号',accounts.map(a=>[a.id,`${a.platform} · ${a.name}`])):'<p>请先登记发布账号，再导入自有作品。</p>'):select('platform','参考作品平台',['小红书','抖音','公众号','TikTok'])}<label>选择 UTF-8 文件<input type="file" name="file" accept=".csv,.json,.jsonl,text/csv,application/json"></label><label>或选择 MediaCrawler 结果目录<input type="file" name="directory" webkitdirectory multiple></label><details><summary>或从数据接口读取</summary><label>数据接口地址<input type="url" name="sourceUrl" maxlength="2048" placeholder="https://…"></label><label>接口密钥（选填，仅本次读取）<input type="password" name="sourceKey" maxlength="4096" autocomplete="off"></label><p class="meta">公网接口须使用 HTTPS；管理员也可读取本机接口。不会跟随跳转，密钥不会保存；读取可能产生服务商费用。</p></details><details class="ui-info"><summary aria-label="目录导入要求" title="目录导入要求"><span aria-hidden="true">ⓘ</span></summary><div>目录导入由浏览器读取你选择的 JSON 文件，最多 80 个、合计 500 KB；只识别作品记录。平台由上方选择，并需与文件中标注的平台一致。</div></details>${area('text','或粘贴 CSV、JSON 或 JSONL 数据','',false,500000)}<p class="meta">每批最多 100 条。需要标题；自有作品还需实际链接和发布时间，参考作品需正文。平台可在文件中填写，须与上方选择一致；仅有日期时按本地当天零点记录。TikTok 仅支持手工导入与复盘，不连接平台。文件中的指标不代表已核验。</p>${own?`<details><summary>文件含效果指标时填写统计口径</summary><p class="meta">文件有播放、完播率、点赞、评论、收藏或分享时必须填写；完播率按 0–100 百分数填写，其他指标为非负整数。无指标可留空。</p>${field('start','统计开始','','','date')}${field('end','统计结束','','','date')}${field('source','统计来源（例如后台导出文件）','',false,'text',1000)}</details>`:''}${own&&!accounts.length?'':submit('预览作品')}`;
 const result=preview?`<section class="cm-panel" aria-label="作品导入预览"><h3>作品导入预览 · ${preview.rows.length} 条</h3><p class="meta">${own?`将登记到 ${esc(preview.accountName)}；作品和指标归属由你核对。`:'作为未独立核验的参考样本，不创建线索。'}</p>${preview.rows.map(r=>`<article class="cm-row"><div><strong>第 ${r.line} 条 · ${esc(r.title||'缺少标题')}</strong><p>${esc(r.platform)}${r.publishedAt?' · '+esc(stamp(r.publishedAt)):''}${r.author?' · '+esc(r.author):''}</p><p class="meta">${esc(r.url||'无链接')} ${Object.entries(r.metrics).map(([k,v])=>`${esc(METRICS[k]||k)} ${esc(v)}`).join(' · ')}</p>${r.body?`<details><summary>查看正文</summary><p class="asis">${esc(r.body)}</p></details>`:''}${r.errors.length?`<p class="cm-error">${r.errors.map(esc).join('；')}</p>`:''}</div></article>`).join('')}${preview.rows.some(r=>r.errors.length)?'<p>请修正后重新预览，任何一条有错误都不会保存。</p>':form('works-import-confirm',`<input type="hidden" name="kind" value="${kind}"><label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对作品、${own?'账号及统计口径':'平台和来源'}</label>${submit('确认导入全部作品')}`,kind)}${button('works-import-cancel','清除预览',kind)}</section>`:'';
 return panel(`works-import-${kind}`,own?'批量导入已发布作品':'批量导入参考作品',form('works-import-preview',`<input type="hidden" name="kind" value="${kind}">${formBody}`,kind))+result;
}
function ownAccountReview(c){
  const accounts=rows('accounts').filter(publishingAccount);
  const publications=rows('publications').filter(p=>isRealEvidence(p)&&p.origin==='manual_external' && p.status==='published').sort((a,b)=>String(b.publishedAt).localeCompare(String(a.publishedAt)));
  const focus=reviewGoals.get(c.id)||'',allComparisons=comparableOutcomes(c);
  const comparisons=focus?comparableOutcomes(c,focus):allComparisons, reviewWindow=reviewWindows.get(c.id)||'all', visibleComparisons=filterReviewWindows(comparisons,reviewWindow);
  const evidence=reviewEvidence(c,rows('publications').filter(p=>accounts.some(a=>a.id===p.accountId && a.platform===p.platform)));
  const selection=g=>JSON.stringify({accountId:g.accountId,platform:g.platform,start:g.start,end:g.end,seriesId:g.seriesId||'',filterGoal:g.filterGoal||''});
  const decision=reviewDecision(evidence,visibleComparisons,focus,reviewWindow,rows('acquisitionSpend'));
  const memoryCard=g=>{
    const id=selection(g);
    const canSave=g.rows.length<=200 && g.rows.every(r=>r.outcomeId);
    const adoption=evidence.canAdopt(g)?submit('采用为创作记忆'):
      '<p class="meta">'+(g.pendingAttribution?'还有订单来源待确认，核对后可采用。':'请核对当前发布版本与效果记录。')+'</p>';
    const suggestions=evidence.suggestions(g),trial=reviewExperiment(g,suggestions);
    const metric=GROWTH_GOALS[g.filterGoal||g.rows[0]?.goal]?.metric;
    const experiment=trial ? `<div class="review-experiment"><strong>下一次试什么 · ${esc(trial.label)}</strong><p>${esc(trial.hypothesis)}</p>${canSave?button('plan-experiment','编辑这条假设',trial.id):''}</div>`
      : metric ? `<p class="meta">同目标、同形式和同产品的两篇作品，需核实相同的自然或付费来源，补齐同口径的${esc(METRICS[metric])}。</p>` : '';
    const suggestionPanel=suggestions.length?`<details class="cm-review-suggestions"><summary>查看按数据整理的复盘建议（${suggestions.length}）</summary><p class="meta">根据当前记录提出下一步测试方向；请先核对统计口径与发布条件，选择后可修改。</p>${suggestions.map(s=>`<article><h4>${esc(s.label)}</h4><p>${esc(s.observation)}</p><p class="meta">下一步：${esc(s.hypothesis)}</p>${button('use-account-suggestion','填入此建议（替换输入框）',s.id)}</article>`).join('')}</details>`:'';
    const rowsView=g.rows.map(r=>`<div class="review-work-result"><strong>${esc(r.title)}</strong><span>${esc(reviewGoalResult(r))}</span><small>${esc(reviewContextText(r))}</small>${r.creatorPack||r.contentJob?`<small>${r.creatorPack?'打法：'+esc(reviewPackText(r)):''} ${r.contentJob?'内容任务：'+esc(reviewJobText(r)):''}</small>`:''}</div>`).join('');
    const detail=g.rows.map(r=>`<p><b>${esc(r.title)}</b> · ${esc(reviewMetricText(r))}<br><small>${esc(r.source||'来源待补')}${r.creatorPack?'':' · 打法：未记录打法'} · ${r.revision?'版本 '+esc(String(r.revision).slice(0,12)):'版本未记录'}</small></p>`).join('');
    return `<article class="review-period"><header><strong>${esc(g.accountName)} · ${esc(g.platform)}</strong><small>${esc(g.start)} 至 ${esc(g.end)}${g.seriesId?' · 订单对账':''}</small></header>${g.pendingAttribution?'<p class="meta">仅对照已归属流水。该店同期还有 '+esc(g.pendingAttribution)+' 行待确认作品来源。</p>':''}${experiment}${rowsView}<details data-cm-detail="${esc(`${businessId}:review-metrics:${id}`)}"><summary>全部指标与来源</summary>${detail}</details>${canSave?panel(`account-review-memory:${id}`,'写下复盘假设',form('account-review-memory',`<input type="hidden" name="selection" value="${esc(id)}"><input type="hidden" name="basis" value="${esc(comparisonEvidence(g))}">${suggestionPanel}${area('text','下一步准备验证什么？（可选建议后修改）','',true,1000)}${button('refresh-account-evidence','我已重新核对当前对照')}<p class="meta">保存的是你的假设和本次数据快照，不代表平台已核验，也不证明数据差异的原因。</p>${adoption}`,id)):'<p class="meta">本组超过200条或缺少记录标识，暂不能保存为记忆。</p>'}</article>`;
  };
  const memories=(c.creatorMemories||[]).filter(m=>m.active && m.kind==='account-review').map(m=>`<article class="cm-row"><div><strong>${esc(m.text)}</strong><p class="meta">${esc(m.source)} · ${accountMemoryCurrent(c,m,allComparisons)?'当前证据可用':'对照已变化，暂停用于创作'}</p><details><summary>查看保存时的依据</summary>${(m.evidence?.rows||[]).map(r=>`<p>${esc(r.title)}：${esc(reviewMetricText(r))} · 打法：${esc(reviewPackText(r))} · 内容任务：${esc(reviewJobText(r))} · ${esc(r.source)}</p>`).join('')}</details></div>${form('retire-account-memory',submit('停用记忆'),m.id)}</article>`).join('');
  const importForm=accounts.length?form('owned-publication',`${select('accountId','选择发布账号',accounts.map(a=>[a.id,`${a.platform} · ${a.name}`]))}${field('title','作品标题','',true,'text',200)}${field('url','实际作品链接','',true,'url',2000)}${field('publishedAt','实际发布时间','',true,'datetime-local')}${area('body','正文或口播（选填）','',false,12000)}${select('goal','发布目标',Object.entries(GROWTH_GOALS).map(([key,g])=>[key,g.label]),growthGoal(c))}<label class="cm-check"><input type="checkbox" name="confirmed" required>我确认这是上述账号实际发布的作品</label>${submit('登记作品')}`):'<p>请先登记自己的发布账号。</p>';
  const officialPending=rows('works').filter(w=>w.source==='douyin_official'&&w.officialVisibility!=='public'&&!rows('publications').some(p=>p.accountId===w.accountId&&p.platform==='抖音'&&publicationIdentity('抖音',p.url)===publicationIdentity('抖音',w.url)));
  const officialCandidates=officialPending.length?panel('douyin-unverified',`抖音作品待核对（${officialPending.length}）`,officialPending.map(w=>{const local=followupLocalTime(w.publishedAt,true);return panel(`douyin-check-${w.id}`,w.title,`<p class="meta">官方列表未确认公开视频状态，请先到抖音核对实际状态和发布时间。该作品尚未计入发布复盘。</p>${anchor(w.url,'核对原作品')}${form('owned-publication',`<input type="hidden" name="accountId" value="${esc(w.accountId)}">${field('title','作品标题',w.title,true,'text',200)}${field('url','实际作品链接',w.url,true,'url',2000)}${field('publishedAt','实际发布时间',local,true,'datetime-local')}${area('body','正文或口播（选填）','',false,12000)}${select('goal','发布目标',Object.entries(GROWTH_GOALS).map(([key,g])=>[key,g.label]),growthGoal(c))}<label class="cm-check"><input type="checkbox" name="confirmed" required>我已确认此作品实际发布，并核对账号与时间</label>${submit('确认并登记发布')}`,w.id)}`);}).join('')):'';
  const csvPreview=accountCsvPreviews.get(c.id);
  const csvImport=panel('owned-csv','批量导入作品效果 CSV',form('owned-csv-preview',`${field('start','统计开始','',true,'date')}${field('end','统计结束','',true,'date')}${field('source','数据来源（文件名或后台记录）','',true)}${area('criteria','客资去重或订单归因口径（导入客资、订单或金额时必填）','',false,1000)}<label>选择 UTF-8 CSV 文件<input type="file" name="file" accept=".csv,text/csv"></label>${area('csv','或粘贴 CSV 文本','',false,1000000)}<label class="cm-check"><input type="checkbox" name="carryExisting">沿用同一作品、账号和统计窗口中已有的空缺指标</label><p class="meta">表头需包含“平台、作品链接”和至少一列指标（播放量、完播率、点赞、评论、收藏、分享、咨询次数、有效线索、订单数、销售额、退款金额）；完播率填写百分数，如 18.5 或 18.5%。先登记已发布的作品，最多 100 行；不按标题猜测匹配。数据应属于所填的同一统计窗口。</p>${submit('预览匹配')}`));
  const csvResult=csvPreview?`<section class="cm-panel" aria-label="CSV 导入预览"><h3>导入预览 · ${csvPreview.rows.length} 条</h3><p class="meta">${esc(csvPreview.start)} 至 ${esc(csvPreview.end)} · ${esc(csvPreview.source)}${csvPreview.carryExisting?'。已选择沿用同窗口旧指标，请核对每项来源。':'。空指标不会从旧记录自动补齐。'}保存后形成新的独立快照。</p>${csvPreview.rows.map(r=>`<article class="cm-row"><div><strong>第 ${r.line} 行 · ${esc(r.title||r.url||'未匹配')}</strong><p>${esc(r.platform)} · ${esc(r.accountName||'账号未匹配')}</p><p>${Object.entries(r.metrics).map(([k,v])=>`${esc(METRICS[k])}：${esc(v)}`).join(' · ')}</p>${r.criteria?`<p class="meta">线索 / 成交口径：${esc(r.criteria)}</p>`:''}${r.carried&&Object.keys(r.carried).length?`<p class="meta">沿用：${Object.entries(r.carried).map(([k,v])=>`${esc(METRICS[k])}：${esc(v)}（来源：${esc(r.priorSources[k]||'未记录')}）`).join('；')}</p>`:csvPreview.carryExisting?'<p class="meta">无可沿用的空缺指标。</p>':''}${r.errors.length?`<p class="cm-error">${r.errors.map(esc).join('；')}</p>`:''}</div></article>`).join('')}${csvPreview.rows.some(r=>r.errors.length)?'<p>请更正文件后重新预览；有错误时不会导入任何行。</p>':form('owned-csv-confirm',`<label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对作品、账号和统计口径</label>${submit('确认导入全部记录')}`)}${button('owned-csv-cancel','清除预览')}</section>`:'';
  const observed=rows('publications').filter(p=>isRealEvidence(p)&&p.status==='published'&&p.douyinOfficialSnapshot);
  const observationLine=row=>{
    const visibility={public:'当时公开',not_public:'当时未公开',unknown:'当时的公开状态未知'}[row.visibility] || '未记录公开状态';
    const metrics=Object.entries(row.metrics||{}).map(([k,v])=>esc(METRICS[k]||k)+' '+esc(v)).join(' · ');
    return '<p>'+esc(stamp(row.observedAt))+' · '+visibility+' · '+(metrics||'未返回指标')+'</p>';
  };
  const officialHistory=observed.length?panel('official-observations','抖音官方观测记录',observed.map(p=>panel('observation-'+p.id,p.content?.title||'未命名作品',
    '<p class="meta">'+esc(p.accountName)+' · 读取时的累计值</p>'+officialObservations(p).reverse().map(observationLine).join(''))).join('')):'';
  const metricFields=Object.entries(METRICS).map(([key,label])=>`<label>${esc(label)}<input type="number" name="metric-${esc(key)}" min="0" step="${['revenue','refunds','cost','completionRate'].includes(key)?'any':'1'}" ${key==='completionRate'?'max="100"':''} placeholder="未知留空"></label>`).join('');
  const cards=publications.map(p=>{const history=(c.accountReviewOutcomes||[]).filter(r=>isRealEvidence(r)&&r.publicationId===p.id),latest=history.find(r=>!beforePublication(r)),linked=publicationAttributionCounts(p.id,c.id,rows('leads'),rows('signals'),rows('works'),p.publishedAt||''),localTime=followupLocalTime(p.publishedAt,true);return panel(`owned-${p.id}`,`${p.content?.title || '未命名作品'} · ${p.platform} · ${p.accountName || '账号'}`,`<p class="meta">${esc(p.publishedAt)} · 人工登记，平台未自动核验</p>${anchor(p.url,'查看原作品')}<p class="meta">当前已登记咨询 ${linked.messages} 条 / ${linked.contacts} 个联系人记录；已人工关联评论 ${linked.comments} 条 / ${linked.commentContacts} 个联系人记录。两类可能重叠，不相加；仅统计本地记录。</p>${panel(`owned-correct-${p.id}`,'更正作品信息',form('owned-correct',`${select('accountId','发布账号',accounts.filter(a=>a.platform===p.platform).map(a=>[a.id,a.name]),p.accountId)}${field('title','作品标题',p.content?.title || '',true,'text',200)}${field('url','实际作品链接',p.url,true,'url',2000)}${field('publishedAt','实际发布时间',localTime,true,'datetime-local')}${area('body','正文或口播（选填）',p.content?.body || '',false,12000)}<input type="hidden" name="version" value="${esc(p.metadataVersion || 1)}"><p class="meta">更正账号会同步更新本作品的咨询入口，原链接继续有效。已有历史效果、咨询或关联评论时不能更换账号。</p><label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对更正后的信息</label>${submit('保存更正')}`,p.id))}${p.douyinOfficialSnapshot?`<p class="meta">抖音官方作品列表 ${esc(stamp(p.douyinOfficialSnapshot.observedAt))} 的数据：${Object.entries(p.douyinOfficialSnapshot.metrics||{}).map(([key,value])=>`${esc(METRICS[key]||key)} ${esc(value)}`).join(' · ')||'未返回指标'}；不自动视为指定统计窗口的效果。</p>`:''}${latest?`<p>最新记录：${esc(latest.start)} 至 ${esc(latest.end)} · ${Object.entries(latest.metrics||{}).map(([k,v])=>`${esc(METRICS[k]||k)} ${esc(v)}`).join(' · ')} · 来源 ${esc(latest.source)}${metricSourceText(latest,METRICS)?`<br>指标来源：${esc(metricSourceText(latest,METRICS))}`:''}${(latest.publicationVersion||1)!==(p.metadataVersion||1)?' · 基于更正前的作品信息':''}</p>`:'<p>尚未记录效果。</p>'}${interactionReview(latest).map(note=>`<p class="meta">${esc(note)}</p>`).join('')}<details data-cm-detail="${esc(`${businessId}:owned-metrics:${p.id}`)}"><summary>记录 / 更新效果</summary>${form('owned-outcome',`${field('start','统计开始','',true,'date')}${field('end','统计结束','',true,'date')}${field('source','数据来源（后台截图 / 文件名）','',true)}${outcomeContextFields(esc)}${latest?button('carry-owned-outcome','沿用上次记录',p.id):''}<p class="meta">沿用只填空白项；补录前请核对统计日期、来源及口径。平台完播率按后台百分数填写，与完整播放次数 / 播放的手工比值分别保存；比较前请核对统计口径。</p><div class="growth-fields">${metricFields}</div>${area('criteria','客资去重或订单归因口径（录入客资或成交时必填）','',false,1000)}${area('note','备注（选填）','',false,1000)}${submit('保存效果记录')}`,p.id)}</details>${history.length>(latest?1:0)?`<details><summary>历史记录（${history.length}）</summary>${history.map(r=>`<p>${beforePublication(r)?'统计早于发布，仅保留历史 · ':''}${esc(r.start)} 至 ${esc(r.end)} · ${esc(r.source)} · ${Object.entries(r.metrics||{}).map(([k,v])=>`${esc(METRICS[k]||k)} ${esc(v)}`).join(' · ')}</p>`).join('')}</details>`:''}`);}).join('');
  const allPublished=rows('publications').filter(p=>p.status==='published'&&isRealEvidence(p));
  const firstAction=!accounts.length?['owned-account','登记第一个发布账号']:!allPublished.length?['owned-import','登记第一篇作品']:['owned-csv','导入作品效果'];
  const periodFilter=`<label>发布目标<select data-review-goal>${opts([['','全部目标'],...Object.entries(GROWTH_GOALS).map(([key,g])=>[key,g.label])],focus)}</select></label><div class="acts" role="group" aria-label="按统计结束日期筛选">${[['all','全部'],[7,'近 7 天'],[30,'近 30 天'],[90,'近 90 天']].map(([value,label])=>`<button type="button" class="btn ${value===reviewWindow?'':'ghost'}" data-cm="review-window" data-id="${value}" aria-pressed="${value===reviewWindow}">${label}</button>`).join('')}</div>`;
  const noMatch=comparisons.length?'<p>所选时间内没有符合条件的对照；可查看全部记录。</p>' : focus?'<p>请为同一账号的两篇作品登记「'+esc(GROWTH_GOALS[focus].label)+'」目标的同窗口数据，或选择全部目标。</p>':'';
  const setup=!accounts.length&&!rows('leads').some(isRealEvidence);
  const reviewHeader=`<div class="review-heading"><h2>作品复盘</h2>${button('review-open-form',firstAction[1],firstAction[0],setup)}</div>`;
  return `<section class="cm-panel" id="content-review" tabindex="-1" aria-label="账号复盘">
    ${reviewHeader}
    ${allComparisons.length||focus?'<div class="review-filters">'+periodFilter+'</div>':''}
    ${reviewDecisionPanel(decision,{esc,button,selection})}
    ${!decision&&!visibleComparisons.length?noMatch:''}
    ${hub.report(data(),c)}
    <div class="acts"><button type="button" class="btn ghost" data-acq-page="acquisition">按批次查看效率</button>${button('go-ledger','历史跟进台账')}</div>
    <p class="meta" role="status">${visibleComparisons.length?'按已录入的统计结束日期筛选 · '+visibleComparisons.length+' 组对照':''}</p>${visibleComparisons.map(memoryCard).join('')}
    ${panel('owned-account','登记发布账号',form('review-account',`${select('platform','平台',['小红书','抖音','视频号','公众号','TikTok'])}${field('name','账号名称','',true,'text',200)}${submit('登记账号')}`))}${accountAudiencePanel(c,accounts)}${officialCandidates}${panel('owned-import','登记自己已发布的作品',importForm)}${workImportPanel(c,'owned',accounts)}${csvImport}${csvResult}${orderReviewPanel(c,qualificationUI)}${officialHistory}${panel('account-review-memories','已采用的账号复盘记忆',memories||'<p>尚无已采用的账号复盘记忆。</p>')}${cards||'<p>暂无手工登记的自有作品。</p>'}${button('owned-review-export','导出自有作品与效果记录')}</section>`;
}
function calendarMonthView(items,todayKey,weekDays) {
  const month=calendarMonth(new Date(),calendarMonthOffset),counts=new Map();
  for(const item of items)counts.set(item.date,(counts.get(item.date)||0)+1);
  const weekdays=['一','二','三','四','五','六','日'];
  return panel('calendar-month','按月查看与跳转',`<div class="acts">${button('calendar-month','上一月','-1')}${button('calendar-month','本月','0')}${button('calendar-month','下一月','1')}</div><p role="status">${month.year} 年 ${month.month} 月</p><details class="ui-info"><summary aria-label="日历统计口径" title="日历统计口径"><span aria-hidden="true">ⓘ</span></summary><div>选择日期跳到对应周；数字为排期记录数，包含已发布的历史排期和拆分字段，不代表实际发布数量。</div></details><div class="cm-calendar-month" role="group" aria-label="${month.year} 年 ${month.month} 月排期">${weekdays.map(day=>`<span class="cm-calendar-weekday">${day}</span>`).join('')}${month.days.map(day=>day?`<button type="button" class="cm-calendar-date" data-cm="calendar-day" data-id="${day}" aria-label="${day}，${counts.get(day)||0} 条排期记录${day===todayKey?'，今天':''}${weekDays.includes(day)?'，正在查看的周':''}" ${day===todayKey?'aria-current="date"':''} ${weekDays.includes(day)?'data-in-week':''}><span>${Number(day.slice(-2))}${day===todayKey?' · 今天':''}</span>${counts.has(day)?`<small>${counts.get(day)} 条</small>`:''}</button>`:'<span aria-hidden="true"></span>').join('')}</div>`);
}
function contentCalendar(c){
  const {items,candidates}=calendarItems(c,ws().contentStates), days=calendarWeek(new Date(),calendarOffset), todayKey=localDay(new Date()), coverage=weeklyCalendarCoverage(items,days), pastPlans=pastPlannedPosts(items);
  const pastRow=item=>`<div class="cm-row"><div><strong>${esc(item.title)}</strong><p class="meta">${esc(item.date)} · ${esc(item.platform)}${item.partial?' · 部分字段':''}</p></div><div class="acts">${Math.abs(calendarWeekOffset(item.date))<=520?button('calendar-day','查看该周',item.date):''}${button('open-pack','打开作品',item.packId)}</div></div>`;
  const card=(item,i)=>{
    const id=`${item.kind}:${item.packId}:${item.platform}:${item.index ?? i}:${item.date}:${item.status || ''}`;
    const data=esc(JSON.stringify(item));
    const label=item.kind==='live'?`直播 · ${item.platform} · ${item.review?'已记录复盘':'待复盘'}`:`${item.platform} · ${{image:'图文',video:'短视频',article:'长文'}[item.format]||'形式未标注'} · ${{pending:'待筛选',selected:'已选用',paused:'暂不用',published:'已发布'}[item.status] || item.status}${item.partial?' · 部分字段':''}`;
    const editable=item.kind==='live'||item.status!=='published';
    const editor=editable?form('calendar-schedule',`<input type="hidden" name="item" value="${data}">${field('time',item.kind==='live'?'直播时间':'计划日期',item.kind==='live'?item.time:item.date,false,item.kind==='live'?'datetime-local':'date')}<p class="meta">清空时间并保存可取消排期。</p>${submit('保存排期')}`,id):'<p class="meta">已发布内容保留历史排期。</p>';
    return `<article class="cm-calendar-card"><strong>${esc(item.title)}</strong><p class="meta">${esc(label)} · 内容任务：${esc(reviewJobText({contentJob:item.job}))}</p>${item.kind==='live'?button('open-live','查看直播',JSON.stringify([item.packId,item.platform,item.index])):button('open-pack','打开作品',item.packId)}<details><summary>${editable?'调整排期':'查看状态'}</summary>${editor}</details></article>`;
  };
  return `<section class="cm-panel" id="content-calendar" tabindex="-1" aria-label="内容与直播排期"><h2>内容与直播排期</h2><p class="meta">按本地日期查看；只记录计划，不会自动发布或开播。直播时间在作品制作草稿中维护。</p>${calendarMonthView(items,todayKey,days)}${pastPlans.length?panel('calendar-past',`过去的计划待核对（${pastPlans.length}）`,`<p class="meta">计划日期已过且本地状态仍待筛选或已选用；请核对是否实际发布。拆分字段可能分别列出，不包含直播和暂不用内容。</p>${pastPlans.slice(0,10).map(pastRow).join('')}${pastPlans.length>10?`<details><summary>更早的计划（${pastPlans.length-10}）</summary>${pastPlans.slice(10).map(pastRow).join('')}</details>`:''}`):''}<div class="acts">${button('calendar-week','上一周','-1')}${button('calendar-week','本周','0')}${button('calendar-week','下一周','1')}</div><p role="status">${esc(days[0])} 至 ${esc(days[6])}</p><div aria-label="本周平台与形式"><p class="meta">以下为本周有日期的作品记录，含已发布的历史排期；同一作品的不同字段只计一次，暂不用不计。不代表平台实际发布或效果。</p>${coverage.map(r=>`<p><strong>${esc(r.platform)}</strong> · 图文 ${r.image} · 短视频 ${r.video} · 长文 ${r.article} · 直播 ${r.live} · 形式未标注 ${r.unknown}<br><span class="meta">流量 ${r.goals.reach} · 传播 ${r.goals.spread} · 有效线索 ${r.goals.leads} · 流量与线索 ${r.goals.reach_leads} · 成交 ${r.goals.sales} · 目标未标注 ${r.goals.unknown}<br>内容任务：流量 ${r.jobs.traffic} · 获客 ${r.jobs.lead} · 引流 ${r.jobs.divert} · 转化 ${r.jobs.convert} · 未标注 ${r.jobs.unknown}</span></p>`).join('')}<p>${esc(weeklyJobSuggestion(coverage))}</p>${button('calendar-topics','去选题库安排内容')}</div><div class="cm-calendar-week">${days.map((day,i)=>`<section class="cm-calendar-day" data-calendar-day="${esc(day)}" tabindex="-1"><h3>${['周一','周二','周三','周四','周五','周六','周日'][i]} · ${esc(day.slice(5))}${day===todayKey?' · 今天':''}</h3>${items.filter(x=>x.date===day).map(card).join('')||'<p class="meta">暂无安排</p>'}</section>`).join('')}</div>${panel('calendar-unscheduled',`待排期内容（${candidates.length}）`,candidates.length?candidates.map(card).join(''):'<p>暂无待排期的平台作品。</p>')}<p class="meta">直播请先在作品制作区选择直播、填写时间并保存；排期后可在此调整。</p></section>`;
}
// Only a previously confirmed anonymous title can enter this single brief.
export async function writeSavedTopic(customerId, source) {
  if (customerId !== ctx.getBusiness()) return;
  const match = (customer()?.demandTopics || []).find(t => source.id ? t.id === source.id :
    t.evidenceId === source.evidenceId && t.kind === source.kind && (t.leadId || '') === (source.leadId || '') &&
    t.title === source.topic.trim().replace(/\s+/g, ' '));
  const revision=match && demandRevision(customer(),match.id);
  if (!revision || customer()?.id !== customerId) return ctx.toast('选题已变化，请重新查看');
  if (!await ctx.openContent(customerId) || ctx.getBusiness() !== customerId) return;
  const latest = customer()?.demandTopics?.find(t => t.id === match.id);
  if (latest?.title !== match.title || demandRevision(customer(),match.id)!==revision)
    return ctx.toast('选题已变化，请重新查看');
  openDetails.add(customerId + ':create-content');
  restore();
  const form = document.querySelector('#cm-content-scope [data-cm-form=generate]');
  if (form?.dataset.id !== customerId) return;
  const {readerQuestion, problemKey} = form.elements;
  if (readerQuestion.value.trim() && readerQuestion.value !== match.title &&
      !window.confirm('本篇已有未提交的问题。替换为刚才的匿名选题？取消将保留原问题，选题仍在「选题与雷达」里。')) return;
  if (problemKey) problemKey.value = '';
  readerQuestion.value = match.title;
  readerQuestion.setCustomValidity('');
  setDemandSource(form,match.id,revision);
  syncCreationForm(form);
  stash();
  readerQuestion.focus({preventScroll:true});
  form.closest('details')?.scrollIntoView({block:'start'});
  ctx.toast('已带入本篇，未修改长期创作方向');
}

function recentTopics(c) {
  const topics = (c.demandTopics || []).slice(0, 3);
  if (!topics.length) return '';
  return `<section class="cm-panel recent-topics"><h2>最近保存的匿名选题</h2>${topics.map(t =>
    `<div class="topic-row"><strong>${esc(t.title)}</strong>${button('write-topic','用这条创作',t.id)}</div>`).join('')}</section>`;
}
function demandTopics(){
 const pool=topicPools.get(businessId),c=customer(),comments=(c.demandTopics||[]).filter(t=>t.kind==='comment'),topics=pool?.topics||[],status=pool?.status||'候选';
 const topicCard=t=>`<article class="cm-row"><div><strong>${esc(t.angle)}</strong><p>${esc(t.source)} · ${esc(t.why||'待验证的内容方向')}</p>${t.evidence?.quote?`<blockquote>${esc(t.evidence.quote)}</blockquote>`:''}${t.evidence?.workTitle?`<p>来源作品：${esc(t.evidence.workTitle)}</p>`:''}</div><div class="acts">${t.status==='候选'?button('collect-topic','加入选题库',t.key)+button('use-topic','采用并创作',t.key)+button('skip-topic','暂时不用',t.key):button('reset-topic','恢复候选',t.key)}</div></article>`;
 const manage=comments.length?panel('manage-comment-topics',`管理评论灵感（${comments.length}）`,`<p class="meta">在此更正或移除匿名选题；已生成内容不会自动修改。</p>${comments.map(t=>panel(`manage-comment-topic-${t.id}`,t.title,topicRevisionForm(t,''))).join('')}`):'';
 return `<section class="cm-panel" id="content-demand" tabindex="-1"><h2>从真实需求选题</h2><p>「采用并创作」会加入当前业务的长期创作方向。</p>${c.painClusters?.staleReason?`<p class="cm-notice">${esc(c.painClusters.staleReason)} 旧归集已暂停进入选题池；历史方向不会自动修改。</p>`:''}${(c.benchmarkTeardowns||[]).some(t=>t.staleReason)?'<p class="cm-notice">部分对标拆解的评论依据已被排除，旧拆解已暂停进入选题池；已写入的创作方向需人工核对。</p>':''}${button('load-topics','查看 / 更新需求选题')}${pool?`<div class="acts" aria-label="选题状态">${['候选','已用','不用'].map(value=>button('topic-status',`${value}（${pool.counts[value]||0}）`,value,value===status)).join('')}</div>${status==='已用'?'<p class="meta">恢复候选不会移除已写入的创作方向或改动已生成内容。</p>':''}${topics.length?topics.slice(0,8).map(topicCard).join('')+(topics.length>8?panel(`more-demand-topics-${status}`,`本页更多选题（${topics.length-8}）`,topics.slice(8).map(topicCard).join('')):''):`<p>暂无${esc(status)}选题。</p>`}<p role="status">${esc(status)} ${esc(pool.total ?? topics.length)} 条 · 第 ${esc((pool.page||0)+1)} / ${esc(Math.max(1,Math.ceil((pool.total||0)/40)))} 页</p><div class="acts">${(pool.page||0)>0?button('topic-page','上一页',String(pool.page-1)):''}${(pool.page||0)+1<Math.ceil((pool.total||0)/40)?button('topic-page','下一页',String(pool.page+1)):''}</div>`:''}${manage}</section>`;
}
function productForm(p,isSku=false){
  return form(isSku?'sku':'product',`${field('name',isSku?'规格名称':'产品或服务名称',p?.name||'',true)}${isSku?field('attributes','规格参数',p?.attributes||''):''}${area('facts','已确认的事实、适用场景与限制',p?.facts||'',false,8000)}<details class="cm-optional" data-cm-detail="${businessId}:price:${isSku?'sku':'product'}:${p?.id||'new'}"><summary>价格、有效期与推广状态（选填）</summary>${area('priceTerms',isSku?'价格、单位及适用条件（未知留空）':'基础价格与适用条件（有规格时使用规格报价）',p?.priceTerms||'')}${field('priceExpiresAt','报价有效至（长期有效可留空）',followupLocalTime(p?.priceExpiresAt),false,'datetime-local')}${select('status','推广状态',[['active','正常使用'],['archived','停止推广，保留历史']],p?.status||'active')}</details>${field('source','资料来源（填写事实时必填）',p?.source||'')}<input type="hidden" name="baseRevision" value="${p?.revision||0}">${isSku?`<input type="hidden" name="productId" value="${esc(p?.productId||editProduct)}">`:''}${submit(p?.id?'保存修改':'添加')}`,p?.id||'','',isSku&&!p?.id?(p?.productId||editProduct):'');
}
function salesDocumentForm(d){
  const selected=d?.productId||editProduct||'';
  return form('sales-document',`${field('title','资料标题',d?.title||'',true)}${select('productId','适用产品',[['','整个业务通用'],...rows('products').filter(p=>p.status==='active'||p.id===selected).map(p=>[p.id,p.name])],selected)}${select('skuId','适用规格',[['','产品所有规格通用'],...rows('skus').filter(s=>s.productId===selected).map(s=>[s.id,s.name])],d?.skuId||'')}${area('body','FAQ、适用条件、使用说明或已获准公开的案例',d?.body||'',true,30000)}${field('source','可追溯的原始资料或核对依据',d?.source||'',true)}${field('expiresAt','失效时间（长期有效可留空）',followupLocalTime(d?.expiresAt),false,'datetime-local')}${select('status','使用状态',[['draft','待确认，不用于沟通'],['approved','已确认，可用于沟通'],['archived','停用，保留历史']],d?.status||'draft')}<label class="cm-check"><input type="checkbox" name="confirmed">我已核实内容，且允许用于对外沟通</label><input type="hidden" name="baseRevision" value="${d?.revision||0}">${submit('保存资料')}`,d?.id||'');
}
function salesDocuments(){
  return `<section class="cm-panel"><h2>销售知识库</h2><p class="meta">报价以产品或规格价格为准。</p>${panel('document-new','添加销售资料',salesDocumentForm())}${rows('salesDocuments').map(d=>panel(`document-${d.id}`,`${d.title} · ${d.status==='approved'?(d.expiresAt&&Date.parse(d.expiresAt)<=Date.now()?'已到期':'可用于沟通'):d.status==='archived'?'已停用':'待确认'}`,`<p class="meta">${esc(d.productId?productName(d.productId):'业务通用')} · v${d.revision} · ${esc(d.source)}</p>${salesDocumentForm(d)}`)).join('')||''}</section>`;
}
function salesPlanView(plan,method){
  if(!plan)return '';
  return `<details class="cm-sales-plan"><summary>${esc(plan.name)} · ${method==='template'?'基础模板':'沟通建议'}</summary><p><strong>本轮目标：</strong>${esc(plan.goal)}</p><p>${esc(plan.rationale)}</p><p><strong>下一步：</strong>${esc(plan.nextStep)}</p>${plan.missing.map(t=>`<p class="meta">待核对：${esc(t)}</p>`).join('')}${plan.understanding?`<h4>客户说过什么</h4><p class="cm-quote">${esc(plan.understanding.currentQuestion||'暂无明确原话')}</p><p class="meta">${esc(plan.understanding.relationship)}</p>${plan.understanding.hypotheses.length?`<h4>还需要验证</h4>${plan.understanding.hypotheses.map(h=>`<p>${h.possibilities.map(esc).join('；')}。</p><p class="meta">${esc(h.resolution||h.question)}</p>`).join('')}<p class="meta">以下原因待核实。</p>`:''}`:''}<h4>本轮提供的依据</h4>${plan.references.map(r=>`<p class="meta">${esc(r.title)} · v${r.revision} · ${esc(r.source||'来源待补')}</p>${r.text?`<blockquote class="cm-evidence">${esc(r.text)}</blockquote>`:''}`).join('')||'<p class="meta">尚无产品资料，先澄清需求。</p>'}<p class="meta">${esc(plan.version)} · 建议不会自动改变阶段或标记成交。</p></details>`;
}
function firstResults(c) {
  const first=c.firstResults,start=Date.parse(first?.startedAt);
  if(!isRealEvidence(c) || !Number.isFinite(start))return '';
  const elapsed=at=>{
    const ms=Date.parse(at)-start;
    if(!(ms>=0))return '未完成';
    if(ms<60000)return '不到 1 分钟';
    return ms<3600000 ? Math.floor(ms/60000)+' 分钟' : Math.floor(ms/3600000)+' 小时 '+Math.floor(ms/60000%60)+' 分钟';
  };
  return `<details class="cm-support"><summary>从建档到首次完成</summary><p>人工核实或排除需求 · ${elapsed(first.reviewedAt)}</p><p>保存通过制作检查的完整稿 · ${elapsed(first.draftAt)}</p></details>`;
}
function resultCards(r){
 return `<section class="cm-panel"><h2>当前业务结果</h2>${firstResults(customer())}<div class="cm-result-grid">${[['已保存作品',r.works],['待核实需求',r.pending],['去重联系人',r.contacts],['当前有效联系人',r.qualified],['有发送记录的人',r.contacted],['有来信记录的人',r.replied],['登记成交的购买需求',r.wonNeeds],['登记成交人数',r.wonContacts]].map(([label,n])=>`<article><strong>${n}</strong><p>${label}</p></article>`).join('')}</div><p class="meta">仅当前业务累计记录；复制不算发送，成交由人工登记。曝光、收入及退款未核实，不记为零。不同阶段不相加，不据此推断转化率。</p><p class="meta">人工记录的咨询类型：购买 ${r.intents.buy.contacts} 人（标记成交 ${r.intents.buy.completed}） · 商务合作 ${r.intents.ad.contacts} 人（标记签约 ${r.intents.ad.completed}） · 私域承接 ${r.intents.divert.contacts} 人（标记转入 ${r.intents.divert.completed}） · 售后服务 ${r.intents.service.contacts} 人（已办结 ${r.intents.service.completed}）。同一联系人可能有多类，不相加；这些事项不自动计入上方购买成交。</p><details class="cm-support"><summary>按等级查看去重联系人</summary><div class="acts">${Object.entries(r.grades).filter(([,n])=>n>0).map(([code,n])=>button('grade-contacts',LEVEL[code]+' · '+n+' 人',code)).join('')||'暂无联系人'}</div></details>${closingGradesView(r.closedGrades)}${button('legacy','查看发布与来源记录')}</section>`;
}
function followupQueue(actions){
 const result=actionPage(actions,followupPages.get(businessId)||0,5);
 followupPages.set(businessId,result.page);
 return `<section class="cm-panel" aria-label="今天值得处理"><h2>今天值得处理</h2>${result.items.map(a=>`<article class="cm-row"><div><span class="cm-tag">${esc(a.label)}${['A','B','C'].includes(a.grade)&&a.label!=='A 级待排期'?' · '+LEVEL[a.grade]:''}</span><strong>${esc(a.title)}</strong>${a.label==='待回复'?'':`<p>${esc(a.note)}</p>`}</div>${button(a.action,a.messageId?'查看来信':a.action==='open-need'?'继续跟进':'处理',a.id,false,a.messageId)}</article>`).join('')||'<p>暂无待处理事项。</p>'}${result.pages>1?`<p role="status">共 ${result.total} 项 · 第 ${result.page+1} / ${result.pages} 页</p><div class="acts">${result.page>0?button('followup-page','上一页',String(result.page-1)):''}${result.page+1<result.pages?button('followup-page','下一页',String(result.page+1)):''}</div>`:''}</section>`;
}

function products(){
  const list=rows('products'),p=list.find(p=>p.id===editProduct),s=rows('skus').find(s=>s.id===editSku);
  return heading('产品与服务','')+`<div class="cm-columns ${list.length?'':'cm-first-product'}"><div class="cm-catalog"><div class="cm-panel"><h2>产品目录</h2>${list.map(p=>`<div class="cm-product"><div class="cm-row"><button type="button" class="cm-link" data-cm="select-product" data-id="${p.id}">${esc(p.name)}</button><span>${p.status==='archived'?'已停止推广':''}</span>${button('write-product','写内容',p.id)}${button('keyword-scope','导入品类关键词',JSON.stringify(['产品品类',p.name]))}</div><details><summary>${rows('skus').filter(s=>s.productId===p.id).length} 个规格</summary>${rows('skus').filter(s=>s.productId===p.id).map(s=>`<div class="cm-sku">${button('select-sku',s.name,s.id)}<span>${esc(s.attributes)}${s.status==='archived'?' · 已停止推广':''}</span></div>`).join('')}${button('add-sku','添加规格',p.id)}</details><details><summary>资料来源 · v${p.revision}</summary><p>${esc(p.source||'待补充资料')}</p></details></div>`).join('')||empty('先添加一款产品或服务','可先填写名称和介绍。')}</div>${list.length?button('new-product','添加另一款产品'):''}</div><div class="cm-panel"><h2>${editSku==='new'?'添加规格':s?'编辑规格':p?'编辑产品':'添加产品或服务'}</h2>${productForm(editSku==='new'?{productId:editProduct}:s||p,Boolean(s)||editSku==='new')}<p class="meta">资料更新后，请核对引用它的草稿。</p></div></div>${list.length?`<div class="cm-convergence"><div class="acts">${button('go-content-home','去内容获客')}${button('go-prospecting','去主动获客')}</div></div>`:''}<details class="cm-support" data-cm-detail="${businessId}:sales-library"><summary>常见问题与销售资料（选填）</summary>${salesDocuments()}</details>`;
}
async function browserApi(action,payload){const r=await fetch('/api/browser-connections'+(action?'/'+action:''),action?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}:{}),v=await r.json();if(!r.ok)throw new Error(v.error||'连接操作失败');return v;}
async function browserRefresh(){clearTimeout(browserPoll);try{[browserState,delivery,platformAuth]=await Promise.all([browserApi(),deliveryApi(),platformAuthApi(),refreshHostedState(),refreshWechatState()]);if(pairing&&(Date.parse(pairing.expiresAt)<Date.now()||browserState.connections.some(c=>c.id===pairing.code.split('.')[0])))pairing=null;if(browserState.jobs.some(j=>['queued','running'].includes(j.status))||delivery.jobs.some(j=>['queued','preparing','submitting'].includes(j.status))||delivery.rules.some(r=>r.enabled)){browserPoll=setTimeout(browserRefresh,5000);}const r=await fetch('/api/acquisition');if(r.ok)ctx.setWorkspace((await r.json()).workspace);renderCommerceUI();}catch(e){ctx.toast(e.message);}}
async function deliveryApi(action,payload){const r=await fetch('/api/delivery'+(action?'/'+action:''),action?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}:{});const v=await r.json();if(!r.ok)throw new Error(v.error||'执行操作失败');return v;}
const deliveryLabels={queued:'等待浏览器执行',preparing:'正在核对并填写',submitting:'正在提交平台',succeeded:'平台回读成功',submitted:'平台已受理，等待作品结果',unknown:'结果不明，禁止自动重发',failed:'提交前失败',unsupported:'页面暂不支持，未提交',login_required:'需要登录',challenge:'需要验证码',cancelled:'已取消'};
function sendForm(){return '<p class="meta">复制草稿后，到官方平台自行发送。</p>';}
function deliveryView(){const jobs=delivery.jobs.filter(j=>j.customerId===businessId);return heading('人工发送与发布','')+`<section class="cm-panel"><h2>手动发送与发布</h2><p>平台托管、自动回复和代发已关闭。请在客户跟进中复制草稿，或在内容工作室下载素材后，前往官方平台发送与发布。</p><div class="acts">${button('go-conversations','客户跟进')}${button('execution-jobs','刷新历史记录')}</div></section><section class="cm-panel"><h2>历史执行记录</h2>${jobs.map(j=>`<article><strong>${esc(j.kind)} · ${esc(j.status)}</strong><p>${esc(j.error||'')}</p></article>`).join('')||'<p>暂无历史记录。</p>'}</section>`;}

function browserJobs(){const list=browserState.jobs.filter(j=>j.customerId===businessId);return list.length?`<section class="cm-support"><h3>最近读取任务</h3>${list.slice(0,6).map(j=>`<article class="cm-row"><div><strong>${esc(j.platform)} · ${j.kind==='works'?'作品':'评论'} · ${esc(jobLabels[j.status]||j.status)}</strong><p>读取 ${j.read||0} · 新增 ${j.added||0} · 重复 ${j.duplicate||0} · 条件排除 ${j.filtered||0}</p><p class="meta">${esc(j.error||j.scope||'打开浏览器连接器，点击「读取待办任务」；开启自动读取后每 30 秒检查一次。')}</p></div>${['queued','running'].includes(j.status)?button('browser-cancel','取消',j.id):''}</article>`).join('')}</section>`:'';}
function collectionForm(kind,source){if(!source)return '';if(kind==='works'&&!source.url)return '<p class="meta">来源中没有可核对的账号主页，可直接打开已保存作品并读取评论。</p>';const available=browserState.connections.filter(c=>c.customerId===businessId&&c.platform===source.platform&&c.status==='paired');return panel(`collect-${kind}-${source.id}`,kind==='works'?'从浏览器读取作品':'从浏览器读取评论',available.length?form('browser-collect',`<input type="hidden" name="kind" value="${kind}"><input type="hidden" name="${kind==='works'?'targetId':'workId'}" value="${source.id}">${select('connectionId','使用我的平台账号',available.map(c=>[c.id,c.name+' · '+c.deviceName]))}${field('limit','本次最多读取条数（1–100）','50',true,'number')}${kind==='comments'?`${field('keyword','评论关键词（选填）')}${field('region','页面显示的 IP 属地（选填，不代表常住地）')}${field('since','起始日期（选填；时间不明确的评论会被排除）','',false,'date')}`:''}<p class="meta">连接账号后读取作品与评论；遇到登录或验证时暂停。</p>${submit('创建读取任务')}`,source.id):`<p>先连接当前业务的${esc(source.platform)}浏览器账号。</p>${button('go-connections','连接平台账号')}`);}
async function platformAuthApi(action,payload){const r=await fetch('/api/platform-auth'+(action?'/'+action:''),action?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}:{});const v=await r.json();if(!r.ok)throw new Error(v.error||'授权连接失败');return v;}
const authLabels={pending:'等待扫码',scanned:'已扫码，请在手机上确认',authorized:'已授权账号',expired:'已过期，请重新连接',cancelled:'已取消',failed:'授权未完成',disconnected:'已从 Harta 断开',superseded:'已被新的授权替代',exchanging:'正在确认授权'};
async function pollAuth(){
  clearTimeout(authTimer);const flow=authFlow;if(!flow)return;
  try{const result=await platformAuthApi('poll',{id:flow.id});if(authFlow?.id!==flow.id)return;authFlow={...flow,...result};
    if(['pending','scanned','exchanging'].includes(result.status))authTimer=setTimeout(pollAuth,(result.interval||3)*1000);
    else {if(result.status==='authorized'){authFlow=null;ctx.toast('平台账号授权已保存');}await browserRefresh();}
  }catch(e){if(authFlow?.id===flow.id)authFlow={...flow,error:e.message,status:'failed'};}
  renderCommerceUI();
}
function platformLoginCards(){return `<section class="cm-panel"><h2>连接你的获客账号</h2><div class="cm-platform-grid">${[['douyin','抖音'],['xiaohongshu','小红书']].map(([key,name])=>{const ready=platformAuth.providers.find(p=>p.platform===key)?.ready;const linked=platformAuth.connections.filter(c=>c.platform===key&&c.customerId===businessId&&c.status==='authorized');return `<article class="cm-platform-card"><h3>${name}</h3><p>${linked.length?'已授权 '+linked.length+' 个账号':ready?'扫码后自动保存账号':'扫码授权待开通'}</p>${key==='douyin'?`<label class="cm-check"><input type="checkbox" data-video-scope ${videoScopePreferences.get(businessId)?'checked':''}> 同时申请作品列表权限（应用需已获批 video.list）</label>`:''}<button type="button" class="btn" data-cm="platform-connect" data-id="${key}" ${ready?'':'disabled'}>${linked.length?'连接另一个账号':'扫码连接'+name}</button>${!ready?'':''}</article>`;}).join('')}</div></section>`;}
function authConnectionsView(){const flow=authFlow?.customerId===businessId?authFlow:null;return platformLoginCards()+`${flow?`<section class="cm-panel cm-auth-flow" aria-live="polite"><h2>${esc(authLabels[flow.status]||'连接平台')}</h2>${['pending','scanned'].includes(flow.status)?`${flow.qrDataUrl?`<img src="${esc(flow.qrDataUrl)}" width="256" height="256" alt="使用小红书 App 扫码授权 Harta"><p>核对授权码：${esc(flow.userCode)}</p>`:'<p>使用抖音扫码授权，完成后自动更新。</p>'}${anchor(flow.authorizeUrl,'打开平台授权页')}<p class="meta">有效至 ${stamp(flow.expiresAt)}</p>${button('platform-cancel','取消本次连接',flow.id)}`:''}<p>${esc(flow.error||'')}</p>${flow.status==='authorized'?'':''}</section>`:''}<section class="cm-panel"><h2>已授权的平台账号</h2>${platformAuth.connections.filter(c=>c.customerId===businessId&&c.tokenExpiresAt&&['authorized','expired'].includes(c.status)).map(c=>`<article class="cm-message"><strong>${esc(c.name)} · ${esc(authLabels[c.status])}</strong><p class="meta">授权有效至 ${stamp(c.tokenExpiresAt)}</p><p>发布 · 评论采集 · 回复 · 私信：尚未接通官方执行通道</p>${c.platform==='douyin'?c.scopes?.includes('video.list')?`${button('platform-sync-videos','同步授权账号作品',c.id)}${(douyinVideoCursors.has(c.id)||c.videoNextCursor!=null)?`<button type="button" class="btn ghost" data-cm="platform-sync-videos" data-id="${esc(c.id)}" data-cursor="${esc(douyinVideoCursors.get(c.id)??c.videoNextCursor)}">继续同步下一批</button>`:''}<p class="meta">仅明确标为公开视频的作品自动进入复盘；状态未知的作品需人工核对。列表指标为读取时快照，不会发送消息或发布内容。</p>`:'<p class="meta">尚未取得作品列表权限，可重新连接并申请。</p>':''}${button('platform-disconnect','从 Harta 断开',c.id)}</article>`).join('')||'<p>暂无已连接账号。</p>'}<p class="meta">断开会清除本地凭证；平台授权请在对应 App 中撤销。</p></section>`;}
function connectionsView(){return heading('渠道管理','')+`<section class="cm-panel"><h2>搜索与评论采集</h2><button type="button" class="btn" data-acq-page="settings">管理抖音与小红书数据源</button></section>`+wechatConnectionsView(businessId)+hostedConnectionsView(businessId)+`<details class="cm-support" data-cm-detail="${businessId}:official-auth"><summary>官方应用授权（需要平台应用资质）</summary>${authConnectionsView()}</details><details class="cm-support" data-cm-detail="${businessId}:browser-advanced"><summary>浏览器连接器（已有连接与测试接入）</summary><section class="cm-panel"><h2>首次连接，按这三步完成</h2><ol><li><a href="/api/browser-extension">下载浏览器连接器</a>，解压后在 Chrome 的扩展程序页面开启开发者模式，选择「加载已解压的扩展程序」。</li><li>在同一个浏览器中登录你自己的抖音或小红书账号。不同账号建议使用不同 Chrome 个人资料。</li><li>在下方登记账号并生成配对码，打开连接器，填写 Harta 地址 <code>${esc(location.origin)}</code> 和配对码。</li></ol><p class="meta">配对仅用于读取，不授予发布或私信权限。登录状态保留在你的浏览器。</p></section>${panel('browser-account','登记我的平台账号',form('browser-account',`${select('platform','平台',['抖音','小红书'])}${field('name','账号名称（请与浏览器当前登录账号对应）','',true)}${submit('保存账号')}`))}<section class="cm-panel"><h2>我的账号</h2>${rows('accounts').filter(a=>['抖音','小红书'].includes(a.platform)).map(a=>`<article class="cm-row"><div><strong>${esc(a.name)}</strong><p>${esc(a.platform)} · ${browserState.connections.some(c=>c.accountId===a.id&&c.status==='paired')?'浏览器已配对，平台登录需在浏览器核对':'尚未连接浏览器'}</p></div>${button('browser-pair','生成配对码',a.id)}</article>`).join('')||'<p>先登记一个你自己使用的平台账号。</p>'}${pairing&&pairing.customerId===businessId?`<div class="cm-notice"><strong>一次性配对码 · 有效至 ${stamp(pairing.expiresAt)}</strong><textarea readonly aria-label="一次性配对码">${esc(pairing.code)}</textarea><p>仅粘贴到你安装的 Harta 连接器中。</p></div>`:''}</section><section class="cm-panel"><h2>已配对的浏览器</h2>${button('browser-refresh','刷新连接与任务')}${browserState.connections.filter(c=>c.customerId===businessId).map(c=>`<article class="cm-row"><div><strong>${esc(c.name)} · ${esc(c.deviceName)}</strong><p>${esc({paired:'已配对',revoked:'已断开',expired:'已过期'}[c.status])} · 最近连接 ${stamp(c.lastSeenAt)}</p></div>${c.status==='paired'?button('browser-revoke','断开连接',c.id):''}</article>`).join('')||'<p>配对后点击刷新，确认连接状态。</p>'}</section>${browserJobs()}</details><div class="cm-convergence">${button('go-content-home','去内容获客')}${button('go-prospecting','去主动获客')}</div>`;}
function contactPanel(){return contactPreview&&contactPreview.customerId===businessId?`<section class="cm-panel" aria-label="平台联系指引"><h2>在${esc(contactPreview.platform)}联系 ${esc(contactPreview.authorName)}</h2><p>${esc(contactPreview.note)}</p><blockquote>${esc(contactPreview.originalText)}</blockquote>${contactPreview.text?`<p class="cm-quote">${esc(contactPreview.text)}</p><p>发送前核对账号与接收人。</p>`:''}${anchor(contactPreview.url,contactPreview.channel==='私信'?'打开评论者主页':'打开原作品并找到这条评论')}<p class="meta">尚未发送。请在平台发送后登记；无法私信时可回复原评论。</p></section>`:'';}
function semanticEvidence(s){
  const r=s.openfindSemantic;if(!r)return '';
  const verdict={purchase:'购买咨询',service:'服务咨询',interest:'一般关注',discussion:'讨论交流',resolved:'需求可能已结束'}[r.verdict]||r.verdict;
  return `<details class="cm-support"><summary>模型复核 · ${esc(verdict)}</summary><p class="meta">${esc(r.providerName)} · ${esc(r.model)} · ${stamp(r.reviewedAt)} · 模型建议，业务适配和联系决定仍需人工核实</p><p>${esc(r.reason)}</p>${r.quotes.map(q=>`<blockquote>${esc(q)}</blockquote>`).join('')}${r.limitations.length?`<p class="meta">待核实：${r.limitations.map(esc).join('；')}</p>`:''}</details>`;
}
function comment(s,depth=0,includeReplies=true){
  const sourceWork=s.workId?rows('works').find(w=>w.id===s.workId):null;if(!isRealEvidence(s) || (s.workId && !isRealEvidence(sourceWork)))return `<article class="cm-comment"><strong>演示或来源不可用</strong><p class="cm-quote">${esc(s.text)}</p><p class="meta">此评论不能作为真实线索或选题。</p></article>`;
  const evidence=demandEvidence(s,Date.now(),sourceWork,rows('signals'));
  const parent=s.parentRecordId&&rows('signals').find(r=>r.workId===s.workId&&r.recordId===s.parentRecordId);
  const children=includeReplies?rows('signals').filter(r=>r.workId===s.workId&&r.parentRecordId&&r.parentRecordId===s.recordId):[];
  const matches=matchingPublications(s,rows('works'),rows('publications'));
  const choices=matches.map(p=>[p.id,`${p.platform} · ${p.accountName || '账号'} · ${p.content?.title || '已发布作品'}`]);
  const attribution=s.publicationAttribution;
  const attributionPanel=s.leadId && !s.isAuthorReply ? attribution?`<p class="meta">已人工关联发布：${esc(attribution.publicationTitle || '作品')} · ${esc(attribution.note)} ${anchor(attribution.publicationUrl,'关联时的作品')}</p>${panel(`unlink-publication-${s.id}`,'撤销内容来源关联',form('signal-publication',`${area('note','撤销原因','',true)}<input type="hidden" name="action" value="unlink"><label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对撤销原因</label>${submit('撤销关联')}`,s.id))}`:choices.length?panel(`link-publication-${s.id}`,'关联自己的已发布作品',form('signal-publication',`${select('publicationId','确认评论来自哪篇作品',[['','请选择'],...choices])}${area('note','核对依据','',true)}<input type="hidden" name="action" value="link"><label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对作品与评论来源</label><p class="meta">已有主动发现来源会保留；不会自动发送消息。</p>${submit('关联发布记录')}`,s.id)):'':'';
  return `<article tabindex="-1" data-signal-id="${esc(s.id)}" class="cm-comment ${depth?'cm-reply':''}"><header><strong>${esc(s.authorName||'昵称未知')}</strong><span class="cm-tag">${s.isAuthorReply?'视频作者':s.status==='confirmed'?'已保存':s.status==='excluded'?'已排除':'待核实'}</span></header><p class="cm-quote">${esc(s.text)}</p>${semanticEvidence(s)}${!includeReplies&&parent?`<p class="meta">回复的原评论：${esc(parent.text.slice(0,220))}</p>`:''}<p class="meta">${esc(s.publishedAt?stamp(s.publishedAt):s.publishedText||'发表时间未知')} · ${s.sourceType==='browser_visible'?'浏览器读取':s.sourceType==='openfind_live'?'平台实时采集':s.sourceType==='openfind_import'?'文件导入':'导入资料'} ${s.parentRecordId&&!rows('signals').some(r=>r.workId===s.workId&&r.recordId===s.parentRecordId)?' · 父评论未在当前范围内':''}</p><p class="meta">${esc(evidence.reason)}${s.ipRegion?' · 页面属地：'+esc(s.ipRegion):''}</p><div class="acts">${anchor(s.url,'原作品')}${anchor(s.authorUrl,'评论者主页')}${s.leadId&&!evidence.blocked?button('browser-contact','联系此人',s.leadId):''}${s.leadId?button('open-contact','查看跟进',s.leadId):''}</div>${s.review?`<details class="cm-support"><summary>核实记录 · ${stamp(s.review.at)}</summary><p>${esc(s.review.note)}</p></details>`:''}${attributionPanel}${!s.isAuthorReply?panel(`research-use-${s.id}`,'内容研究用途',form('problem-observation',`<input type="hidden" name="operation" value="research-use"><input type="hidden" name="expectedUse" value="${esc(s.researchUse||'')}">${select('use','研究用途',[['include','保留为问题素材'],['exclude','排除研究依据']],s.researchUse||(isResearchComment(s,rows('works'))?'include':'exclude'))}${area('note','依据','',true)}${submit('保存研究用途')}`,s.id)):''}${(isResearchComment(s)&&s.sourceType!=='search_summary')||(customer()?.demandTopics||[]).some(t=>t.kind==='comment'&&t.evidenceId===s.id)?demandTopicEditor(null,'comment',s.id,isResearchComment(s)&&s.sourceType!=='search_summary'):''}${!s.leadId&&!s.isAuthorReply?panel(`review-${s.id}`,'核实或排除',form('review',`${area('note','核实依据或排除理由','',true)}${select('researchUse','内容研究用途',[['','沿用原处理'],['include','保留为问题素材'],['exclude','不作为内容研究依据']])}${s.sourceType==='search_summary'?`<p class="meta">搜索摘要可能不是用户原话；保存前请打开原文，填写真实需求。排除时无需填写。</p>${area('sourceQuote','回源核对的真实需求原文','',false,6000)}${field('sourceAuthorName','原文作者昵称（选填）','',false,'text',100)}${field('sourceAuthorId','原文作者 ID（选填）','',false,'text',200)}<label class="cm-check"><input type="checkbox" name="sourceVerified">我已回源核对原话及所填写的身份</label>`:''}${choices.length?select('publicationId','确认来自自己的已发布作品（选填）',[['','不关联发布记录'],...choices]):''}${select('action','处理方式',evidence.blocked?[['exclude','排除此需求']]:[['confirm','保存为值得跟进的线索'],['triage','保存线索，地点或业务适配待核实'],['exclude','排除此需求']])}${select('leadId','关联已有联系人（可选，需核实身份）',[['','按稳定身份匹配或新建'],...rows('leads').filter(l=>isRealEvidence(l)&&l.platform===s.platform&&(!l.authorId||!s.authorId||l.authorId===s.authorId)).map(l=>[l.id,l.authorName+' · '+(l.authorId?'已有平台身份':'身份待核实')])])}${submit('保存核实结果')}`,s.id)):''}${depth<20?children.map(r=>comment(r,depth+1)).join(''):children.length?'<p>更多回复请从原评论查看。</p>':''}</article>`;
}
function demandQueue(){
  const candidates=recentDemandQueue(data().signals||[],businessId,Date.now(),rows('works')),page=actionPage(candidates,demandPages.get(businessId)||0,12);
  return `<section class="cm-panel" aria-label="近7天需求核实"><h2>近 7 天需求核实 · ${candidates.length} 条</h2><p class="meta">按评论时间筛选。核实地点和当前需求后再跟进。</p>${page.items.map(s=>{const work=rows('works').find(w=>w.id===s.workId);return `<div><p class="meta">${esc(s.platform)} · ${esc(work?.title||'原作品')}</p>${comment(s,0,false)}</div>`;}).join('')||'<p>已读评论中暂未找到符合条件的需求；可更换具体服务关键词继续采样。</p>'}${page.total?`<nav class="cm-gallery-controls" aria-label="需求分页">${page.page>0?button('demand-page','上一页需求',String(page.page-1)):''}<span role="status">第 ${page.page+1} / ${page.pages} 页 · ${page.total} 条需求</span>${page.page+1<page.pages?button('demand-page','下一页需求',String(page.page+1)):''}</nav>`:''}</section>`;
}
function discoveryPanel(){
  const tab=discoveryTabs.get(businessId)||'works';
  const filters=discoveryFilters.get(businessId)||{sort:'latest'}, all=rows('works').filter(isRealEvidence);
  const list=discoveryWorks(all,rows('signals'),filters);
  const pages=Math.max(1,Math.ceil(list.length/24)),page=Math.min(discoveryPages.get(businessId)||0,pages-1);
  const tabs=[['works','作品库 · '+all.length],['needs','需求核实'],['search','实时搜索与任务']];
  const reportTask=rows('tasks').filter(t=>t.importReport).at(-1),report=reportTask?.importReport;
  return `<section class="cm-panel cm-discovery" aria-label="作品发现"><div class="cm-discovery-heading"><div><h2>作品发现</h2></div><button type="button" class="btn ghost" data-acq-page="discover">实时搜索</button></div>
    <div class="cm-discovery-tabs" role="tablist" aria-label="作品与需求视图">${tabs.map(([id,label])=>`<button type="button" role="tab" id="cm-tab-${id}" aria-controls="cm-discovery-content" aria-selected="${tab===id}" tabindex="${tab===id?0:-1}" data-cm="discovery-tab" data-id="${id}">${label}</button>`).join('')}</div>
    <div id="cm-discovery-content" role="tabpanel" aria-labelledby="cm-tab-${tab}">
    ${tab==='search'?openFindPanel(businessId,customer()):''}
    ${tab==='needs'?demandQueue():''}
    ${tab==='works'?`
    ${panel('openfind-import','导入作品与评论',form('openfind-import',`${select('kind','导入内容',[['notes','作品导出 JSON'],['comments','评论导出 JSON'],['snapshot','完整快照（notes / comments）']])}<label>选择 JSON 文件<input type="file" name="file" accept=".json,application/json"></label>${area('json','或粘贴 JSON','',false,1800000)}${field('source','来源说明（采集日期或文件说明）','',true)}<p class="meta">先导入作品，再导入评论；也可一次导入快照。单次最多 100 条作品、1000 条评论，文件小于 1.8 MB。演示数据会跳过，评论需核实后才进入客户跟进。</p>${submit('导入当前业务')}`))}
    ${report?`<details class="cm-support"><summary>最近同步记录</summary><p class="cm-import-result">${reportTask.sourceType==='openfind_live'?'最近自动同步':'最近导入'}：新增 ${report.worksAdded} 条作品、${report.commentsAdded} 条评论；补全 ${report.commentsEnriched||0} 条评论；重复 ${report.worksExisting+report.commentsDuplicate-(report.commentsEnriched||0)} 条；跳过 ${report.skippedDemo} 条演示数据。</p></details>`:''}
    ${form('discovery-filter',`${field('query','筛选已保存作品',filters.query||'')}${select('platform','平台',[['','全部平台'],['小红书','小红书'],['抖音','抖音']],filters.platform||'')}${select('type','内容形式',[['','全部形式'],['image','图文'],['video','视频']],filters.type||'')}${select('sort','排序与需求筛选',[['latest','作品最新'],['popular','互动量最高'],['demand','近 7 天有需求表达']],filters.sort||'latest')}${submit('应用筛选')}${button('clear-discovery','重置')}`)}
    <p class="meta">${list.length} / ${all.length} 条作品 · 需求统计限已采集评论。</p>
    <div class="cm-discovery-grid">${list.slice(page*24,(page+1)*24).map(w=>`<article class="cm-discovery-card">${nativeWorkCover(w)}<p class="cm-eyebrow">${esc(w.platform)} · ${w.type==='image'?'图文':w.type==='video'?'视频':'形式未记录'}</p><h3><button type="button" class="cm-work-title" data-native-preview="${esc(w.id)}">${esc(w.title)}</button></h3><p class="cm-card-description">${esc((w.description||'').slice(0,180))}</p><p class="meta">${esc(w.authorName||'作者未记录')} · ${esc(w.publishedAt?stamp(w.publishedAt):'发表时间未知')}</p><p>互动 ${w.engagement===null?'未记录':w.engagement.toLocaleString('zh-CN')} · 已读评论 ${w.savedComments} · 近期需求表达 ${w.recentDemand}</p><div class="acts">${button('open-source','查看原文与评论',w.id)}${button('reference-work','参考创作',w.id)}${openFindWorkActions(w)}${anchor(w.url,'原作品')}</div></article>`).join('')||empty(all.length?'没有符合条件的作品':'先带入一批参考作品',all.length?'尝试重置筛选，时间未知的评论不会计入近期需求。':'在上方连接平台并实时搜索，也可一键搜索并采集评论。',all.length?button('clear-discovery','清除筛选'):'')}</div>${pages>1?`<nav class="cm-gallery-controls" aria-label="作品分页"><button type="button" class="btn ghost" data-cm="discovery-page" data-id="${page-1}" ${page===0?'disabled':''}>上一页作品</button><span role="status">第 ${page+1} / ${pages} 页 · ${list.length} 条作品</span><button type="button" class="btn ghost" data-cm="discovery-page" data-id="${page+1}" ${page===pages-1?'disabled':''}>下一页作品</button></nav>`:''}`:''}</div>
  </section>`;
}
function referenceFields(){
  return panel('content-references','选择参考作品（选填，最多 3 条）',`<p>以当前业务资料创作，保留参考链接；粘贴样本需核对来源。</p><div class="cm-reference-grid">${rows('works').filter(isRealEvidence).map(w=>`<article class="cm-reference-card">${nativeWorkCover(w)}<label class="cm-check"><input type="checkbox" name="referenceWorkIds" value="${esc(w.id)}">${esc(w.platform)} · ${esc(w.title)}</label></article>`).join('')}</div>${rows('works').some(isRealEvidence)?'':'<p>先在主动获客中导入或读取作品。</p>'}`);
}
function referenceHistory(c){
  const packs=(c.drops||[]).filter(p=>p.workReferences?.length);
  const current=actionPage(packs,referencePages.get(c.id)||0,8);
  return packs.length?panel('reference-history','内容批次的参考来源',current.items.map(p=>`<article><h3>${esc(p.title||'内容批次')}</h3>${p.workReferences.map(r=>`<p>${r.url?anchor(r.url,r.title):esc(r.title)}${r.sourceState?` · ${esc(r.sourceState)}`:''}</p>`).join('')}</article>`).join('')+`<div class="acts" aria-label="参考来源分页">${current.page>0?button('reference-page','上一页',String(current.page-1)):''}<span class="meta">第 ${current.page+1} / ${current.pages} 页 · 共 ${current.total} 个批次</span>${current.page+1<current.pages?button('reference-page','下一页',String(current.page+1)):''}</div>`):'';
}
function prospecting(){
  const targets=rows('targets');if(!targets.some(t=>t.id===targetId))targetId=targets[0]?.id||'';
  const targetSearch=targetSearches.get(businessId)||'', targetMatches=targets.filter(t=>`${t.name||''} ${t.platform||''}`.toLocaleLowerCase().includes(targetSearch.toLocaleLowerCase()));
  const targetPage=actionPage(targetMatches,targetPages.get(businessId)||0,10);
  const t=targets.find(t=>t.id===targetId), works=rows('works').filter(w=>w.targetId===targetId&&isRealEvidence(w)),w=works.find(w=>w.id===workId),signals=rows('signals').filter(s=>s.workId===workId&&isRealEvidence(s));
  const targetForm=panel('target','添加目标账号',form('target',`${select('platform','平台',['抖音','小红书','视频号','B站','知乎','其他'])}${field('name','目标账号名称','',true)}${field('url','账号主页链接','',true,'url')}${field('recordId','平台账号 ID（可核对作者回复）')}${submit('保存目标账号')}`));
  const worksForm=t?panel(`work-${t.id}`,'添加这个账号的视频',form('work',`<input type="hidden" name="targetId" value="${t.id}">${field('title','视频标题','',true)}${field('url','原视频链接','',true,'url')}${field('recordId','平台视频 ID（选填）')}${area('description','视频内容与语境（选填）')}${submit('保存视频记录')}`,t.id)):'';
  const intake=w?panel(`comments-${w.id}`,'导入真实评论',form('comments',`<input type="hidden" name="workId" value="${w.id}">${area('json','评论 JSON 数组','',true,55000)}<details class="ui-info"><summary aria-label="评论导入格式" title="评论导入格式"><span aria-hidden="true">ⓘ</span></summary><div>每条填写 text、url；可填 recordId、authorId、authorName、parentRecordId、isAuthorReply、publishedAt。最多 100 条，保留楼中楼关系。</div></details>${field('source','资料取得方式或来源','',true)}${submit('导入并去重')}`,w.id)):'';
  const targetList=`<label>搜索目标账号<input type="search" data-target-search value="${esc(targetSearchDrafts.get(businessId)??targetSearch)}" placeholder="账号名或平台"></label><div class="acts">${button('filter-targets','搜索账号')}${targetSearch?button('clear-targets','清除搜索'):''}</div><p class="meta" role="status">${targetPage.total} 个账号${targetSearch?'符合搜索条件':''}${targetPage.total?` · 第 ${targetPage.page+1} / ${targetPage.pages} 页`:''}</p>${t&&!targetPage.items.some(row=>row.id===t.id)?`<p class="meta">当前查看：${esc(t.name)} · ${esc(t.platform)}</p>`:''}${targetPage.items.map(t=>`<button type="button" class="cm-list-item ${t.id===targetId?'selected':''}" data-cm="select-target" data-id="${esc(t.id)}" ${t.id===targetId?'aria-current="true"':''}><strong>${esc(t.name)}</strong><small>${esc(t.platform)}</small></button>`).join('')||`<p>${targets.length?'没有匹配账号，请调整搜索。':'添加你希望研究的公开账号主页。'}</p>`}${targetPage.pages>1?`<nav class="cm-gallery-controls" aria-label="目标账号分页">${targetPage.page>0?button('target-page','上一页账号',String(targetPage.page-1)):''}${targetPage.page+1<targetPage.pages?button('target-page','下一页账号',String(targetPage.page+1)):''}</nav>`:''}`;
  return heading('历史资料与目标账号','')+`<div class="acts"><button type="button" class="btn ghost" data-acq-page="discover">返回主动获客</button></div>`+contactPanel()+`<section class="cm-next"><div><h2>${w?'作品评论':t?'目标作品':'查找需求'}</h2><p>${w?`已保存 ${signals.length} 条评论`:'搜索作品，或选择目标账号。'}</p></div>${t&&(w||t.url)?button('read-current',w?(signals.length?'补充读取评论':'读取这条作品的评论'):'读取这个账号的作品','',true):button('search','查找公开需求','',true)}</section><div class="acts">${t?button('search','查找公开需求'):''}${button('import-needs','导入已有需求')}${button('go-conversations','查看已核实客户')}</div><div class="acts">${button('go-connections','连接平台账号')}${button('browser-refresh','刷新读取结果')}</div>${browserJobs()}${w?'':discoveryPanel()}<div class="cm-targets"><aside class="cm-panel"><h2>目标账号</h2>${targetList}${targetForm}</aside><section class="cm-panel">${w?`<div class="acts">${button('back-videos','返回视频列表')}</div><h2>${esc(w.title)}</h2>${nativeWorkGallery(w)}<p>${esc(t.name)} · ${esc(w.platform)} · ${esc(w.description)}</p>${anchor(w.url,'在平台打开视频')}<p class="meta">已保存 ${signals.length} 条，其中 ${signals.filter(s=>s.parentRecordId).length} 条回复；仅本次取得范围。</p><div class="acts">${openFindWorkActions(w)}</div>${collectionForm('comments',w)}${intake}${signals.filter(s=>!s.parentRecordId||!signals.some(p=>p.recordId&&p.recordId===s.parentRecordId)).map(s=>comment(s)).join('')||empty('还没有这个视频的评论','导入带原文和链接的评论，不把视频标题当作买家需求。')}`:`<h2>${esc(t?.name||'选择目标账号')}</h2>${t?anchor(t.url,'打开主页'):''}${collectionForm('works',t)}${worksForm}${works.map(w=>`<article class="cm-video">${nativeWorkCover(w)}<div><h3>${esc(w.title)}</h3><p>${rows('signals').filter(s=>s.workId===w.id).length} 条已保存评论</p>${button('open-video','查看评论',w.id)}</div>${anchor(w.url,'原视频')}</article>`).join('')||'<p>添加视频链接，再导入评论。</p>'}`}</section></div>`;
}
function reviewSignal(){
  const w=rows('works').find(w=>w.id===workId), selected=rows('signals').find(s=>s.workId===workId&&s.id===reviewSignalId);
  return heading('核实线索','')+`<div class="acts"><button type="button" class="btn ghost" data-acq-page="leads">返回线索</button>${button('go-conversations','客户跟进')}</div>`+(w?`<section class="cm-panel"><h2>${esc(w.title)}</h2>${nativeWorkGallery(w)}${selected?comment(selected,0,false):'<p>请选择需要核实的评论。</p>'}</section>`:'');
}
function opportunityForm(lead,op){return form('opportunity',`<input type="hidden" name="leadId" value="${lead.id}"><input type="hidden" name="baseRevision" value="${op?.revision||0}">${field('title','这次购买需求',op?.title||'',true)}${scopeFields(op,true)}${select('stage','本次需求阶段',['待核实','了解需求','比较中','询价中','已成交','已结束'],op?.stage||'待核实')}<label>成交金额（元，选填）<input name="amount" type="number" min="0" max="9999999999.99" step="0.01" value="${esc(op?.amount??'')}" placeholder="未知留空"></label><p class="meta">人工记录的金额不自动计入收入，也不代表已收款。</p>${area('note','本次判断或跟进依据','',true)}${field('nextStep','下一步',op?.nextStep||'')}${field('nextAt','下次跟进时间',followupLocalTime(op?.nextAt),false,'datetime-local')}<fieldset><legend>关联需求证据</legend>${rows('signals').filter(s=>lead.signalIds?.includes(s.id)).map(s=>`<label class="cm-check"><input type="checkbox" name="signalIds" value="${s.id}" ${(op?.signalIds||lead.signalIds).includes(s.id)?'checked':''}>${esc(s.text.slice(0,70))}</label>`).join('')}</fieldset>${submit(op?'保存本次跟进':'建立购买需求')}`,op?.id||lead.id);}
function liveSourceEditor(lead,message){
  if(message.direction!=='inbound'||message.source!=='manual'||message.publicationId)return '';
  const options=[['','来源未知'],...liveSources(customer(),lead.platform).map(item=>[item.id,`${item.title} · ${item.time?item.time.replace('T',' '):'未排期'}`])];
  return panel(`live-source-${message.id}`,'更正直播来源',form('live-source',`${select('liveSource','咨询来自哪个场次',options,message.liveSource?.id||'')}<input type="hidden" name="leadId" value="${esc(lead.id)}"><input type="hidden" name="expectedLiveSource" value="${esc(message.liveSource?.id||'')}">${area('note','更正原因或核对依据','',true)}<label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对来源</label><p class="meta">原咨询不变；更正会保留历史并更新场次统计。</p>${submit('保存来源更正')}`,message.id));
}
function publicationSourceEditor(lead,message){
  if(message.direction!=='inbound'||message.source!=='manual'||message.liveSource)return '';
  const options=[['','来源未知'],...rows('publications').filter(p=>isRealEvidence(p) && p.status==='published' && p.platform===lead.platform && p.accountId===message.accountId).map(p=>[p.id,`${p.content?.title || p.content?.cover || '已发布作品'} · ${p.accountName || '账号'}`])];
  return panel(`publication-source-${message.id}`,'更正作品来源',form('publication-source',`${select('publicationId','咨询来自哪篇作品',options,message.publicationId||'')}<input type="hidden" name="leadId" value="${esc(lead.id)}"><input type="hidden" name="expectedPublicationId" value="${esc(message.publicationId||'')}">${area('note','更正原因或核对依据','',true)}<label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对来源</label><p class="meta">只显示同一接收账号、平台和业务的已发布作品；原咨询不变。</p>${submit('保存作品来源更正')}`,message.id));
}
function inquirySource(message){
  if(message.direction!=='inbound')return '';
  if(message.liveSource){
    const current=liveSources(customer()).find(item=>item.id===message.liveSource.id);
    return `<div class="cm-inquiry-source"><p class="meta">人工关联直播：${esc(message.liveSource.title || '直播场次')}${current?'':' · 场次已不可用'}</p>${current?button('open-live','查看直播场次',current.id):''}</div>`;
  }
  if(message.publicationId){
    const current=rows('publications').find(p=>p.id===message.publicationId && p.status==='published' && p.url && !p.demo && p.source!=='demo' && p.sourceType!=='demo'),snapshot=message.publicationSnapshot;
    const title=current?.content?.title || current?.content?.cover || snapshot?.title || '已发布作品';
    return `<div class="cm-inquiry-source"><p class="meta">人工关联作品：${esc(title)}${current?'':' · 发布记录已不可用'}</p>${current?button('open-publication-review','查看作品回看',current.id):anchor(snapshot?.url,'打开登记时的作品链接')}</div>`;
  }
  return '';
}
function topicRevisionForm(t,leadId){
 return form('demand-topic-revise',`<input type="hidden" name="leadId" value="${esc(leadId)}"><input type="hidden" name="expectedTitle" value="${esc(t.title)}">${field('topic','已保存的匿名选题',t.title,false,'text',160)}<label class="cm-check"><input type="checkbox" name="removeDirection" checked>同时移除当前创作方向中未修改的原选题（如有）</label><label class="cm-check"><input type="checkbox" name="confirmed" required>我已核对更正内容和隐私</label><p class="meta">更正后需重新采用新选题；已生成内容和历史备份不会自动修改。若方向已被手工修改，请先自行检查。</p><button class="btn" type="submit" data-operation="update">保存更正</button><button class="btn ghost" type="submit" data-operation="remove">移除选题</button>`,t.id);
}
function anonymousTopicForm(leadId,kind,evidenceId,context=''){
  return form('demand-topic',`<input type="hidden" name="leadId" value="${esc(leadId)}"><input type="hidden" name="kind" value="${esc(kind)}"><input type="hidden" name="evidenceId" value="${esc(evidenceId)}">${field('topic','自己改写成匿名的选题','',true,'text',160)}<p class="meta">只把你填写的选题加入内容创作，不复制客户原话。请去掉昵称、联系方式、地址、订单号等身份信息。</p><label class="cm-check"><input type="checkbox" name="confirmed" required>我已去除客户身份和隐私</label><div class="acts"><button type="submit" class="btn ghost">保存到需求选题</button><button type="submit" class="btn" value="create">保存并创作</button></div>`,evidenceId,'',JSON.stringify([kind,leadId,context]));
}
function demandTopicEditor(lead,kind,evidenceId,canCreate=true){
  const leadId=lead?.id || '',existing=(customer()?.demandTopics||[]).filter(t=>(t.leadId||'')===leadId&&t.kind===kind&&t.evidenceId===evidenceId);
  if(kind==='signal')canCreate=isResearchComment(rows('signals').find(s=>s.id===evidenceId&&s.leadId===leadId),rows('works'));
  if(!canCreate&&!existing.length)return '';
  const create=canCreate?anonymousTopicForm(leadId,kind,evidenceId):'<p class="meta">这条评论已不适合新建选题，可检查或移除已保存的选题。</p>';
  const edits=existing.map(t=>topicRevisionForm(t,leadId)+(canCreate?button('write-topic','用这条创作',t.id):'')).join('');
  return panel(`demand-topic-${kind}-${evidenceId}`,'提炼为内容选题',create+edits);
}

function intentTrackPanel(lead){
  const kinds=Object.entries(LEAD_INTENTS).map(([kind,labels])=>[kind,...labels]);
  const tracks=lead.intentTracks||[];
  const workIds=new Set(rows('works').filter(isRealEvidence).map(w=>w.id));
  const texts=[...rows('signals').filter(s=>lead.signalIds?.includes(s.id)&&verifiedLeadSignal(s,workIds)).map(s=>s.text),...(lead.messages||[]).filter(m=>m.direction==='inbound'&&isRealEvidence(m)).map(m=>m.text)],suggested=suggestedLeadIntents(texts).map(kind=>kinds.find(k=>k[0]===kind)?.[1]).filter(Boolean);
  return panel(`intent-tracks-${lead.id}`,'咨询类型与进展',`<p class="meta">同一联系人可有多种咨询，分别记录；此处不会修改购买需求阶段或成交统计。“已回复”仅为人工记录，不会登记发送或清除待回复。</p>${suggested.length?`<p class="meta">原话可能涉及：${esc(suggested.join('、'))}。仅按词句提示，请自行核对；不会自动记录。</p>`:''}${kinds.map(([kind,label,done])=>{const track=tracks.find(t=>t.kind===kind),statuses=[['noted','已记下'],['replied','已回复'],['won',done],['dropped','暂不跟进']],statusLabel=statuses.find(([value])=>value===track?.status)?.[1]||'未记录';return `<article><p><strong>${esc(label)}</strong> · ${esc(statusLabel)}${track?.note?`<br><span class="meta">${esc(track.note)}</span>`:''}</p>${panel(`intent-track-${lead.id}-${kind}`,track?'更新进展':'记录此类咨询',form('intent-track',`<input type="hidden" name="kind" value="${kind}"><input type="hidden" name="baseRevision" value="${track?.revision||0}">${select('status','进展',statuses,track?.status||'noted')}${area('note','实际情况或依据','',true,2000)}${submit('保存咨询进展')}`,lead.id,'',kind))}</article>`;}).join('')}${(lead.events||[]).some(e=>e.type==='intent-track')?`<details data-cm-detail="${esc(`${businessId}:intent-history-${lead.id}`)}"><summary>咨询进展历史</summary>${(lead.events||[]).filter(e=>e.type==='intent-track').slice(-30).reverse().map(e=>`<p><span class="meta">${stamp(e.at)} · ${esc(leadIntentEventLabel(e.kind,e.status))}</span><br>${esc(e.note)}</p>`).join('')}</details>`:''}`);
}
function contactFollowup(l){
  const evidence=rows('signals').filter(s=>l.signalIds?.includes(s.id));
  const nextLocal=followupLocalTime(l.nextAt),basis=followupBasis(l);
  return `<section aria-label="线索核实与跟进"><h3>跟进</h3>${l.openfindSales?`<p><button type="button" class="btn ghost" data-cm="sales-record" data-id="${esc(l.openfindSales.id)}">查看沟通记录</button></p>`:''}<p>${esc(l.platform)} · ${esc(l.stage)}${l.nextAt?' · 计划 '+stamp(l.nextAt):''}</p>${(l.messages||[]).filter(m=>m.direction==='inbound').map(m=>`<blockquote class="cm-evidence"><p>${esc(m.text)}</p><p class="meta">${esc(m.evidence)}</p>${inquirySource(m)}${!m.liveSource&&!m.publicationId?'<p class="meta">咨询来源未知</p>':''}${demandTopicEditor(l,'message',m.id)}${publicationSourceEditor(l,m)}${liveSourceEditor(l,m)}${m.publicationSourceHistory?.length?`<details><summary>作品来源更正记录（${m.publicationSourceHistory.length}）</summary>${m.publicationSourceHistory.map(h=>`<p>${stamp(h.at)} · ${esc(h.before?.title||'来源未知')} → ${esc(h.after?.title||'来源未知')} · ${esc(h.note)}</p>`).join('')}</details>`:''}${m.liveSourceHistory?.length?`<details><summary>来源更正记录（${m.liveSourceHistory.length}）</summary>${m.liveSourceHistory.map(h=>`<p>${stamp(h.at)} · ${esc(h.before?.title||'来源未知')} → ${esc(h.after?.title||'来源未知')} · ${esc(h.note)}</p>`).join('')}</details>`:''}</blockquote>`).join('')}${evidence.map(s=>`<blockquote class="cm-evidence"><p>${esc(s.text)}</p>${semanticEvidence(s)}${s.publicationAttribution?`<p class="meta">已人工关联作品：${esc(s.publicationAttribution.publicationTitle || '已发布作品')} · ${esc(s.publicationAttribution.note)}</p>${anchor(s.publicationAttribution.publicationUrl,'关联时的作品')}`:''}<p class="meta">评论时间：${stamp(s.publishedAt)}</p>${s.review?.note?`<details class="cm-support"><summary>核实依据</summary><p>${esc(s.review.note)}</p></details>`:''}${anchor(s.url,'回查原始需求')}${s.workId?`<button type="button" class="btn ghost" data-cm="open-source" data-id="${esc(s.workId)}" data-signal="${esc(s.id)}">查看原文与评论</button>`:''}${s.status==='confirmed'?demandTopicEditor(l,'signal',s.id):''}</blockquote>`).join('')}<p>${esc(l.nextStep||'下一步尚未记录')}</p><details data-cm-detail="${businessId}:followup-edit:${l.id}"><summary>更新跟进</summary>${form('contact-followup',`<input type="hidden" name="basis" value="${esc(basis)}">${select('stage','线索阶段',['待核实','值得跟进','已联系','沟通中','已成交','暂不跟进'],l.stage)}${area('note','实际进展或阶段变化依据','',true)}${field('nextStep','下一步',l.nextStep||'')}${field('nextAt','下次跟进时间',nextLocal,false,'datetime-local')}${submit('保存跟进记录')}`,l.id,'',basis)}</details><details><summary>核实与跟进时间线 · ${(l.events||[]).length}</summary>${(l.events||[]).slice().reverse().map(e=>`<article class="cm-followup-event"><p class="meta">${stamp(e.at)} · ${esc(e.type==='intent-track'?leadIntentEventLabel(e.kind,e.status):e.type==='manual-created'?'手工建档':e.type==='qualification'?'线索分级':e.stage||'核实记录')}</p>${e.note?.length>180?`<details class="cm-support"><summary>展开完整记录</summary><p>${esc(e.note)}</p></details>`:`<p>${esc(e.note)}</p>`}</article>`).join('')}</details></section>`;
}
function duplicateContacts(lead){
 const similar=rows('leads').filter(other=>other.id!==lead.id&&other.authorName&&other.authorName===lead.authorName);
 if(!similar.length)return '';
 return `<details class="cm-support"><summary>同名联系人 ${similar.length} 条（身份未确认）</summary><p>昵称相同不能证明同一人；跨平台记录保留独立，不自动合并。</p>${similar.map(other=>button('open-contact',`${other.platform} · ${other.authorName}`,other.id)).join('')}</details>`;
}
const contactsPerPage=10;
function matchingContacts(contacts,query,filters={}){
  const term=query.toLocaleLowerCase();
  return [...contacts.values()].filter(({lead,summary,scopes})=>{
    const gradeMatches=!filters.grade || (filters.grade==='review'?scopes.some(s=>s.review):summary.code===filters.grade);
    const intentMatches=!filters.intent || (lead.intentTracks||[]).some(track=>track.kind===filters.intent);
    return gradeMatches && intentMatches && `${lead.authorName||''} ${lead.platform||''} ${lead.authorId||''} ${lead.owner||''}`.toLocaleLowerCase().includes(term);
  }).map(row=>row.lead);
}
function selectContact(id){
  const {contacts}=qualificationDirectory(data(),businessId);
  if(!contacts.has(id))return;
  let index=matchingContacts(contacts,contactSearches.get(businessId)||'',contactFilters.get(businessId)).findIndex(item=>item.id===id);
  if(index<0){
    contactSearches.delete(businessId);contactSearchDrafts.delete(businessId);contactFilters.delete(businessId);
    index=[...contacts.keys()].indexOf(id);
  }
  contactId=id;
  contactPages.set(businessId,Math.floor(index/contactsPerPage));
}
function focusCustomer(messageId){
  const person=document.querySelector('#cm-conversations .hub-person');
  const target=messageId&&person?.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`)||person;
  if(!target)return;
  target.focus({preventScroll:true});
  if(target.getBoundingClientRect().top>innerHeight*.42||target.getBoundingClientRect().top<70)
    target.scrollIntoView({block:'start'});
}
function receiptPanel(lead,scope,accounts){
  const target=scope.opportunity||lead;
  const trail=[];
  for(const item of [...(lead.messages||[]).filter(m=>(m.opportunityId||'')===scope.scopeId),...(target.events||[])]){
    if(!isRealEvidence(item))continue;
    const r=item.receipt;
    if(r){
      const detail=[r.reference,r.scheduledAt?'预约 '+stamp(r.scheduledAt):'',r.amountFen?'实付 ¥'+(r.amountFen/100).toFixed(2):'',item.text];
      const source=[...rows('intakes'),...rows('channelSources')].find(x=>x.id===r.entryId);
      trail.push({at:r.occurredAt,title:r.channel+' · '+receiptLabels[r.type],detail,
        basis:[source?.title,({'wecom-kf':'微信客服直连','xhs-service':'小程序客服推送',csv:'CSV 导入'})[r.method]||'授权系统回传','接待账号 '+r.accountId,r.operatorId&&'接待员工 '+r.operatorId,'会话 '+r.threadId,'事件 '+r.eventId,'接收于 '+stamp(r.recordedAt)]});
    }else if(item.type==='platform-recall'){
      trail.push({at:item.at,title:'微信客服 · 撤回已同步',detail:[item.note],basis:[item.sourceTitle,'消息时间 '+stamp(item.originalAt)]});
    }else if(item.source==='openfind_inbox'){
      const account=accounts.find(a=>a.id===item.accountId);
      trail.push({at:item.receivedAt||item.sentAt,title:lead.platform+' · '+(item.direction==='inbound'?'客户来信':'已发送'),
        detail:[item.text],basis:[account?.name,'平台私信','会话 '+item.threadId,'消息 '+item.platformMessageId,
          item.openfindEventId && '记录 '+item.openfindEventId,'同步于 '+stamp(item.openfindSyncedAt||item.createdAt)]});
    }
  }
  const sale=target.openfindSales;
  if(sale?.saleVerified)trail.push({at:sale.wonAt,title:'销售登记成交',detail:[sale.orderReference,'金额 '+sale.amount],basis:['沟通记录 '+sale.id,'版本 '+sale.revision]});
  if(!trail.length && !scope.scopeId)return '';
  const line=list=>esc(list.filter(Boolean).join(' · '));
  const html=trail.sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0)).map(r=>
    `<article class="hub-message"><strong>${esc(r.title)}</strong> · ${esc(stamp(r.at))}<p>${line(r.detail)}</p><small>${line(r.basis)}</small></article>`).join('');
  return panel('receipts-'+lead.id+'-'+scope.scopeId,trail.length?'跟进凭证 · '+trail.length:'回传所需的购买需求 ID',
    (scope.scopeId?'<p>购买需求 ID · '+esc(scope.scopeId)+'</p>':'')+html);
}
function progressPanel(lead,scope,policy,accounts,guidance){
  const p=followupProgress(lead,scope,policy,Date.now(),guidance);
  const trail=receiptPanel(lead,scope,accounts)+(scope.scopeId?receiptPanel(lead,{scopeId:''},accounts):'');
  if(scope.code==='blocked')return trail;
  const target=scope.opportunity||lead;
  const bookings=activeReceipts(target,'booked').map(r=>r.channel+' · '+stamp(r.scheduledAt));
  const stages=[p.sent&&'已触达',p.effective?'有效回复':p.responded&&'收到回复',p.appointment&&'已确认预约',p.won&&'已成交'].filter(Boolean);
  const status=(stages.length?`<p class="meta" aria-label="跟进进度">${stages.join(' · ')}</p>`:'')+
    (bookings.length?'<p>'+esc(bookings.join(' / '))+'</p>':'')+trail;
  if(!p.active){
    const renewed=renewedInquiry(lead,scope);
    return status+(renewed?button('progress-renew','核实新需求并恢复跟进',target.id):'');
  }
  const key=lead.id+'-'+scope.scopeId;
  const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
  const basis=hidden('opportunityId',scope.scopeId)+hidden('opportunityRevision',scope.opportunity?.revision||0)+hidden('evidenceVersion',scope.evidenceVersion);
  const draftKey=[scope.scopeId,scope.evidenceVersion,scope.opportunity?.revision,lead.operationRevision,scope.assessment?.revision,policy.revision].join('-');
  const clock=(name,label)=>field(name,label,'',true,'datetime-local')+button('progress-now','填入当前时间',name);
  let actions='';
  const touchFields=(repeat=false)=>
    button('sales-fill',repeat?'填入跟进建议':'填入开场建议')+
    (repeat?'':'<small class="meta" data-opening-hint role="status"></small>')+
    area('text','草稿或已发送原文','',true)+button('touch-copy','复制草稿')+clock('sentAt','实际发送时间')+
    '<label class="cm-check"><input type="checkbox" name="confirmed" required>已由本人发送，账号与内容无误</label>'+
    submit(repeat?'登记已跟进':'登记首次触达');
  if(p.canStart){
    const senders=accounts.filter(a=>isRealEvidence(a)&&!['inbox','intake'].includes(a.mode));
    const send=senders.length?form('first-touch',basis+hidden('revision',lead.operationRevision||0)+
      select('accountId','发送账号',[...(senders.length>1?[['','请选择发送账号']]:[]),...senders.map(a=>[a.id,a.name])])+select('channel','发送渠道',['私信','评论','其他'],lead.route==='私信可用'?'私信':'评论')+
      touchFields(),lead.id,'',draftKey)
      :form('review-account',hidden('platform',lead.platform)+field('name',lead.platform+'账号名称','',true,'text',200)+submit('保存账号'),lead.id);
    actions+=panel('first-'+key,senders.length?'登记首次触达':'添加发送账号',send);
  }
  const moment=p.moment;
  if(moment.phase==='followup'){
    const prior=moment.last;
    const sender=accounts.find(a=>a.id===prior.accountId && isRealEvidence(a));
    if(sender)actions+=panel('revisit-'+key,'补充一次跟进',form('follow-up',basis+hidden('revision',lead.operationRevision||0)+
      hidden('priorId',prior.id)+hidden('accountId',sender.id)+hidden('channel',prior.channel)+
      '<p class="meta">'+esc(sender.name)+' · '+esc(prior.channel)+' · '+esc(stamp(prior.sentAt))+'</p>'+
      (moment.suggestion?'<p>'+esc(moment.suggestion)+(moment.suggestedAt>Date.now()?' · '+esc(stamp(moment.suggestedAt))+' 再提醒':'')+'</p>':'')+
      '<blockquote>'+esc(prior.text.slice(0,160))+'</blockquote>'+touchFields(true),lead.id,'',draftKey+prior.id));
  }else if(moment.phase==='wait'){
    actions+='<p class="meta">'+esc(moment.reason)+' · '+esc(stamp(moment.dueAt))+'</p>';
  }else if(moment.phase==='hold' && p.sent && !p.appointment){
    actions+='<p class="meta">'+esc(moment.reason)+'</p>';
  }
  const prior=p.awaiting;
  if(prior){
    const sender=accounts.find(a=>a.id===prior.accountId&&isRealEvidence(a));
    if(sender)actions+=panel('response-'+key,'补录客户回复',form('record-response',
      hidden('inResponseTo',prior.id)+'<p>'+esc(sender.name)+' · '+esc(prior.channel)+'</p><blockquote>'+esc(prior.text.slice(0,160))+'</blockquote>'+
      area('text','客户回复原文','',true,6000)+clock('receivedAt','实际收到时间')+submit('核对并保存回复'),lead.id,'',prior.id));
  }
  const m=p.confirm;
  if(m){
    const evidence=basis+hidden('productBasis',scope.productBasis)+hidden('messageId',m.id)+hidden('baseRevision',scope.assessment?.revision||0)+
      hidden('policyRevision',policy.revision)+hidden('sourceQuote',m.text);
    const fields='<blockquote class="cm-quote">'+esc(m.text)+'</blockquote><p class="meta">'+esc(policy.fitCriteria)+'</p>';
    const submitFor=(kind,label,extra='')=>form('confirm-progress',evidence+hidden('result',kind)+fields+extra+submit(label),lead.id,'',draftKey+kind+m.id);
    if(p.canVerify)actions+=panel('effective-'+key,'核实有效回复',submitFor('effective','确认业务匹配且需求具体'));
    if(!p.appointment){
      const requested=m.intake?.kind==='consultation' && Date.parse(m.intake.preferred)>Date.now()?followupLocalTime(m.intake.preferred):'';
      const time=target.nextAt||target.nextStep?'<p class="meta">保留已有跟进安排</p>':field('nextAt','预约时间（选填，同步到跟进）',requested,false,'datetime-local');
      actions+=panel('appointment-'+key,'登记预约',submitFor('appointment','确认需求匹配且双方已约定',time));
    }
  }
  if(p.sent||p.confirm||p.appointment)actions+=button('progress-sale','登记成交',target.id);
  return status+actions;
}

function conversations({contacts,policy},incoming,guidance){
  const filters=contactFilters.get(businessId)||{};
  const badge=document.getElementById('hub-reply-count');
  if(badge){
    badge.textContent=incoming.length||'';
    badge.hidden=!incoming.length;
    badge.parentElement.setAttribute('aria-description',incoming.length?incoming.length+' 条待回复':'暂无待回复');
  }
  const contactSearch=contactSearches.get(businessId)||'',contactMatches=matchingContacts(contacts,contactSearch,filters);
  const contactPage=actionPage(contactMatches,contactPages.get(businessId)||0,contactsPerPage);
  if(!contactMatches.some(l=>l.id===contactId)){
    const first=incoming.find(item=>contactPage.items.includes(item.lead));
    contactId=first?.lead.id||contactPage.items[0]?.id||'';
  }
  const contact=contacts.get(contactId),l=contact?.lead,ops=(contact?.scopes||[]).map(s=>s.opportunity).filter(Boolean);
  if(!ops.some(o=>o.id===opId))opId=(filters.grade==='review'?contact?.scopes.find(s=>s.review)?.scopeId:'')||contact?.summary.scopeId||'';
  const scope=contact?.scopes.find(s=>s.scopeId===opId),op=scope?.opportunity;
  const needTabs=(contact?.scopes || []).filter(s=>s.opportunity).map(s=>{
    const o=s.opportunity,level=gradeLabel(s);
    return `<button type="button" class="cm-list-item ${o.id===opId?'selected':''}" data-cm="select-op" data-id="${esc(o.id)}" aria-pressed="${o.id===opId}"><strong>${esc(o.title)}</strong><small><span>${esc(o.stage)}</span>${level!==o.stage?' · '+esc(level):''}</small></button>`;
  }).join('');
  const gradeControls=`<div class="cm-grade-filters"><label>线索等级<select data-contact-filter="grade">${opts([['','全部等级'],['review','待复核'],...Object.entries(LEVEL)],filters.grade)}</select></label><label>咨询类型<select data-contact-filter="intent">${opts([['','全部类型'],...Object.entries(LEAD_INTENTS).map(([key,[label]])=>[key,label])],filters.intent)}</select></label></div>`;
  const accounts=rows('accounts').filter(a=>a.platform===l?.platform),agents=rows('agents').filter(a=>a.status==='enabled'&&a.versions.at(-1).config.duties.includes('接待'));
  const messages=(l?.messages||[]).filter(m=>m.opportunityId===opId);
  const manualContact=panel('manual-contact','手工添加联系人',form('manual-contact',`${field('authorName','联系人名称','',true,'text',100)}${select('platform','来源平台',['小红书','抖音','视频号','公众号','TikTok','B站','知乎','其他'])}${field('authorId','平台用户 ID（选填）','',false,'text',200)}${area('note','情况备注（选填）','',false,2000)}<p class="meta">仅创建待核实联系人；不会生成咨询、需求或已联系记录。昵称相同不会自动合并，填写平台 ID 时会检查重复。</p>${submit('保存联系人')}`));
  const contactList=`${gradeControls}<label><span class="hub-sr">搜索联系人</span><input type="search" data-contact-search value="${esc(contactSearchDrafts.get(businessId)??contactSearch)}" placeholder="名称、平台、负责人或用户 ID"></label><div class="acts">${button('filter-contacts','搜索联系人')}${contactSearch?button('clear-contacts','清除搜索'):''}</div><p class="meta" role="status">${contactPage.total} 位联系人${contactSearch?'符合搜索条件':''}${contactPage.total?` · 第 ${contactPage.page+1} / ${contactPage.pages} 页`:''}</p>${l&&!contactPage.items.some(row=>row.id===l.id)?`<p class="meta">当前查看：${esc(l.authorName)} · ${esc(l.platform)}</p>`:''}${contactPage.items.map(l=>`<button type="button" class="cm-list-item ${l.id===contactId?'selected':''}" data-cm="open-contact" data-id="${esc(l.id)}" ${l.id===contactId?'aria-current="true"':''}><strong>${esc(l.authorName)}</strong><small>${esc(l.platform)} · ${esc(gradeLabel(contacts.get(l.id).summary))}${(l.intentTracks||[]).length?' · '+esc(l.intentTracks.map(t=>leadIntentEventLabel(t.kind,t.status)).join(' / ')):''}</small></button>`).join('')||`<p>${contacts.size?'没有匹配联系人，请调整搜索。':'先核实评论里的需求，或登记真实咨询。'}</p>`}${contactPage.pages>1?`<nav class="cm-gallery-controls" aria-label="联系人分页">${contactPage.page>0?button('contact-page','上一页联系人',String(contactPage.page-1)):''}${contactPage.page+1<contactPage.pages?button('contact-page','下一页联系人',String(contactPage.page+1)):''}</nav>`:''}`;
  const toolbar=`<div class="acts hub-actions">
    ${contacts.size?button('hub-directory','联系人 · '+contacts.size):button('go-prospecting','去找需求')}
    ${button('new-inquiry','登记收到的咨询','',!contacts.size)}
    ${button('customer-sync','连接跟进渠道')}
    ${button('hub-connect-results','接入跟进回执')}
  </div>`;
  return heading('客户','')+toolbar+contactPanel()+`<div class="cm-conversations">
  ${hub.inbox(incoming,l?.id)}
  <aside class="cm-panel" tabindex="-1" id="hub-directory"><h2>联系人</h2>${contactList}</aside>
  <section class="cm-panel hub-person" tabindex="-1">${l?`<h2>${esc(l.authorName)}</h2>${progressPanel(l,scope,policy,accounts,guidance)}${hub.contact(l,contacts,scope,policy,demandScopeMatcher(data(),customer()))}${intentTrackPanel(l)}${duplicateContacts(l)}${panel(`block-${l.id}`,contact.blocked?'恢复联系':'禁止联系',form(contact.blocked?'unblock':'block',`${area('note','对方意愿或操作依据','',true)}<p class="meta">${contact.blocked?'恢复后可重新安排跟进。':'停止此联系人的营销跟进，并取消尚未发送的草稿。'}</p>${submit(contact.blocked?'记录恢复依据':'停止联系')}`,l.id))}${!contact.blocked&&l.platform!=='其他'?button('browser-contact','打开平台联系',l.id):''}<div class="cm-op-tabs">${needTabs}</div>${qualificationView(l,scope,policy,qualificationUI)}${ops.length&&l.qualification?panel(`grade-before-needs-${l.id}`,'建立购买需求前的分级',qualificationHistory(l,'',qualificationUI)):''}${panel(`new-op-${l.id}`,'新增一次购买需求',opportunityForm(l,null))}${op?`<h3>${esc(op.title)} <span class="cm-tag">${esc(op.stage)}</span></h3><p>${esc(op.productIds?.length?scopeNames(op):'产品待确认')} · ${op.skuIds?.length?op.skuIds.map(id=>esc(rows('skus').find(s=>s.id===id)?.name||'历史规格')).join('、'):'规格未确定'}</p><p>${op.amount==null?'成交金额未记录':`人工记录成交金额：${esc(op.amount)} 元`}</p><p>${esc(op.nextStep||'下一步尚未记录')}</p>${panel(`op-${op.id}`,'更新阶段、产品与下一步',opportunityForm(l,op))}${(op.signalIds||[]).map(id=>rows('signals').find(s=>s.id===id)).filter(Boolean).map(s=>`<blockquote class="cm-evidence">${esc(s.text)}${s.publicationAttribution?`<p class="meta">已人工关联作品：${esc(s.publicationAttribution.publicationTitle || '已发布作品')} · ${esc(s.publicationAttribution.note)}</p>`:''}<div>${anchor(s.url,'原始需求')}${s.workId?button('open-source','查看视频上下文',s.workId):''}</div>${s.status==='confirmed'?demandTopicEditor(l,'signal',s.id):''}</blockquote>`).join('')}
<div class="cm-messages">${messages.map(m=>`<article class="cm-message ${m.direction==='outbound'?'outbound':''}"><header>${m.direction==='inbound'?'收到咨询':m.status==='sent_platform'?'已发送 · 平台回读':m.status==='sent_manual'?'已发送 · 人工登记':m.status==='cancelled'?'已取消':'待审阅草稿'} · ${esc(m.channel)} <small>${m.source==='openfind_inbox'&&!m.receivedAt&&!m.sentAt?'同步于 ':''}${stamp(m.receivedAt||m.sentAt||m.createdAt)}</small></header><p class="cm-quote">${esc(m.text)}</p>${salesPlanView(m.salesPlan,m.method)}${m.direction==='inbound'?demandTopicEditor(l,'message',m.id):''}${inquirySource(m)}${liveSourceEditor(l,m)}${m.liveSourceHistory?.length?`<details><summary>来源更正记录（${m.liveSourceHistory.length}）</summary>${m.liveSourceHistory.map(h=>`<p>${stamp(h.at)} · ${esc(h.before?.title||'来源未知')} → ${esc(h.after?.title||'来源未知')} · ${esc(h.note)}</p>`).join('')}</details>`:''}${m.stale?`<p class="cm-notice">${esc(m.staleReason)}</p>`:''}${m.direction==='outbound'&&['draft','copied'].includes(m.status)?`<p class="meta">发送账号：${esc(accounts.find(a=>a.id===m.accountId)?.name||'历史账号')} · 接收对象：${esc(m.recipient)}</p><div class="acts">${!m.stale&&!contact.blocked&&l.route!=='无法联系'?button('copy-message','复制草稿',m.id)+button('execution-messages','在平台实际发送')+button('browser-message','打开平台联系',m.id):''}</div>${panel(`sent-${m.id}`,'登记实际发送',form('sent',`${field('sentAt','实际发送时间','',true,'datetime-local')}${area('note','平台发送凭证或核对依据','',true)}<label class="cm-check"><input type="checkbox" name="confirmed" required>我已在平台实际发送上述内容</label>${submit('登记已发送')}`,m.id))}`:''}</article>`).join('')||'<p>这个购买需求还没有会话记录。</p>'}</div>
${contact.blocked?'<p class="cm-notice">对方已拒绝联系，不能生成或复制联系草稿。</p>':`<section class="cm-agent-box"><h3>销售沟通</h3><p>草稿需审阅后复制到官方平台发送。</p><div class="acts">${button('execution-messages','人工发送说明')}</div>${['已成交','已结束'].includes(op.stage)?'<p>本次需求已结束。可新增需求或手动回复。</p>':op.manualTakeover||l.manualTakeover?'<p>已人工接管，智能体不会继续起草。</p>':form('outreach',`${select('agentId','使用智能体',[['','请选择已启用接待职责的智能体'],...agents.map(a=>[a.id,a.versions.at(-1).config.name])])}${select('accountId','发送账号',[['','请选择'],...accounts.map(a=>[a.id,a.name])])}${select('channel','联系渠道',['评论','私信'])}${select('signalId','公开回复的原评论',[['','私信可不选'],...rows('signals').filter(s=>op.signalIds?.includes(s.id)).map(s=>[s.id,s.text.slice(0,60)])])}${submit('结合上下文起草')}`,op.id)}${l.manualTakeover?panel(`resume-contact-${l.id}`,'恢复该联系人的智能体建议',form('resume-contact',`${area('note','恢复依据','',true)}${submit('恢复建议')}`,l.id)):panel(`control-${op.id}`,op.manualTakeover?'恢复建议':'人工接管',form(op.manualTakeover?'resume':'handoff',`${area('note','操作原因','',true)}${submit(op.manualTakeover?'恢复智能体建议':'接管本次需求')}`,op.id))}</section>`}
${panel(`inbound-${op.id}`,'登记收到的新消息',form('inquiry',`${select('accountId','接收账号',[['','请选择'],...accounts.map(a=>[a.id,a.name])])}${select('channel','渠道',['评论','私信'])}${area('text','消息原文','',true,6000)}${field('messageId','平台消息 ID（选填）')}${field('receivedAt','实际收到时间','',true,'datetime-local')}${field('evidence','来源或核对依据','',true)}${submit('保存消息')}`,op.id))}
${panel(`manual-${op.id}`,'写回复或生成建议',form('manual-draft',`${!contact.blocked?button('suggest-manual','帮我起草回复',op.id):''}${select('accountId','发送账号',[['','请选择'],...accounts.map(a=>[a.id,a.name])])}${select('channel','渠道',['评论','私信'])}${field('recipient','接收对象或原评论链接','',true)}${area('text','回复正文','',true)}${submit('保存人工草稿')}`,op.id))}
${rows('outreachRuns').filter(r=>r.opportunityId===op.id).slice(-4).reverse().map(r=>`<p class="cm-run">智能体 v${r.version} · ${esc({running:'正在起草',completed:'已生成草稿',limited:'模型未配置，已提供澄清模板',failed:'失败',interrupted:'已中断'}[r.status]||r.status)} · ${esc(r.error||r.basis||'')} </p>`).join('')}
${panel(`events-${op.id}`,'跟进历史',(op.events||[]).map(e=>`<p>${stamp(e.at)} · ${esc(e.stage||e.type)} · ${esc(e.note)}${e.amount===undefined?'':e.amount===null?' · 金额未记录':` · 金额 ${esc(e.amount)} 元`}</p>`).join(''))}`:contactFollowup(l)+(l.messages?.some(m=>!m.intake&&m.channel!=='表单')?button('old-leads','查看咨询并回复','',true):'')}`:contacts.size?empty('没有匹配的联系人','调整等级、咨询类型或搜索条件。'):empty('还没有客户','核实需求或收到咨询后，客户会出现在这里。')}</section></div>
  <div class="hub-settings">${manualContact}${qualificationSettings(policy,qualificationUI)}<details class="cm-support"><summary>账号与历史会话</summary><div class="acts">${button('go-connections','连接平台账号')}${button('old-leads','未关联需求的历史会话')}</div></details></div>`;
}
function creationQuestion(c) {
  const choices=reviewedAngles(c);
  const question=area('readerQuestion','这篇要回答客户的哪个问题？（选填）','',false,300);
  if(!choices.length)return '<input type="hidden" name="problemKey" value="">'+question;
  return `<label>从已核对的问题开始<select name="problemKey">${choices.map(({p,a,key})=>`<option value="${esc(key)}" data-basis="${esc(p.angleBasis?.[a.id]||'')}">${esc(a.title)}</option>`).join('')}<option value="">自拟问题</option></select></label>${choices.map(({p,key},i)=>{const quote=p.evidence.find(e=>['customer','own','external'].includes(e.kind))||p.evidence[0],answer=p.answerEvidence[0];return `<div data-creation-proof="${esc(key)}" ${i?'hidden':''}><blockquote>${esc(quote?.quote||p.question)}</blockquote><p>答案依据 · ${esc(answer.origin)}<br>${esc(answer.quote)}</p></div>`;}).join('')}<div data-creation-proof="" hidden>${question}</div>`;
}
function syncCreationForm(f) {
  if(!f)return;
  const selected=f.elements.problemKey?.value||'';
  const c=ctx.getContentCustomer?.()||customer();
  if(!selected && c?.id===f.dataset.id)checkDemandSource(f,c);
  f.elements.readerQuestion.disabled=!!selected;
  for(const node of f.querySelectorAll('[data-creation-proof]')) node.hidden=node.dataset.creationProof!==selected;
  const platform=f.elements.creationPlatform?.value,format=f.elements.creationFormat;
  if(!format)return;
  for(const o of format.options)o.disabled=!!o.value&&(!platform||platform==='朋友圈'||(platform==='视频号'&&o.value!=='video'));
  if(platform==='视频号')format.value='video';
  else if(!platform||platform==='朋友圈')format.value='';
  syncCreationPreview(f,c);
}
function creationReadiness(){
  if(ctx.modelReady?.()!==false)return '';
  const setup=ctx.isAdmin?.()?'<a class="btn ghost" href="/admin#models" target="_blank" rel="noopener">配置模型 ↗</a>':'请联系管理员配置。';
  return `<div class="cm-notice" role="status">创作模型未配置。${setup} ${button('manual-content','先手动建稿')}</div>`;
}
function contentScope(){
  const c=ctx.getContentCustomer?.()||customer();if(!c)return '';
  const saved=businessId;businessId=c.id;
  const last=(c.drops||[]).find(p=>p.origin?.creationEntry)?.origin||{};
  const html=`<div class="cm-panel cm-content-scope creation-brief">${c.painClusters?.staleReason?`<p class="cm-notice">${esc(c.painClusters.staleReason)} 旧归集已暂停进入选题池；请在创作方向中检查此前已采用的内容。</p>`:''}${(c.benchmarkTeardowns||[]).some(t=>t.staleReason)?'<p class="cm-notice">部分对标拆解依据已变化，旧拆解已暂停进入选题池；请在创作方向中检查此前已采用的内容。</p>':''}<div class="acts">${button('go-content-home','返回内容创作')}${c.keywordLibraries?.length?button('compare-from-keywords','用词库做选型对照'):''}</div><details data-cm-detail="${c.id}:create-content"><summary>${c.drops?.length?'创作新一批内容':'开始创作第一篇内容'}</summary><div class="creation-brief-grid">${creationPreview(c)}${form('generate',`${creationReadiness()}${demandSourceFields}${creationQuestion(c)}${select('goal','这篇内容希望带来什么？',Object.entries(SIMPLE_GOALS),growthGoal(c))}<details class="cm-optional" data-cm-detail="${c.id}:creation-settings"><summary>平台、形式与传播用途</summary>${select('creationEntry','创作入口',Object.entries(CREATION_ENTRIES),last.creationEntry||'platform')}${select('distributionIntent','传播用途',Object.entries(DISTRIBUTION_INTENTS),last.distributionIntent||'natural')}${select('creationPlatform','发布平台',[['','自动选择'],['小红书','小红书'],['抖音','抖音'],['视频号','视频号'],['朋友圈','朋友圈']],last.requestedPlatform||'')}${select('creationFormat','内容形式',[['','自动选择'],['image','图文'],['video','短视频']],last.requestedFormat||'')}</details><details class="cm-optional" data-cm-detail="${c.id}:content-method"><summary>查看 Harta 内容方法</summary><p class="meta">处境 → 切口 → 兑现 → 承接 → 验证：先弄清读者的问题，用可信依据提供具体价值，再按传播、获客或成交目标设计合适的下一步。发布后用同口径数据检验假设，不保证流量或转化。</p></details><details class="cm-optional" data-cm-detail="${c.id}:content-products"><summary>选择具体产品（选填，默认使用业务介绍）</summary>${scopeFields()}</details>${referenceFields()}<button class="btn" type="submit" ${c.job?'disabled':''}>${c.job?'正在生成，请稍候…':ctx.modelReady?.()===false?'检查模型并生成':'生成获客内容'}</button>`,c.id)}</div></details>${referenceHistory(c)}${[...(c.drops||[]),...(c.packs||[])].filter(p=>p.productReview?.required).map(p=>`<div class="cm-notice"><strong>${esc(p.title||'历史内容')}：资料已更新</strong><p>核对价格、参数和承诺后确认。</p>${p.productReview.currentHash?form('content-review',`${area('note','已核对的修改与依据','',true)}<label class="cm-check"><input type="checkbox" name="confirmed" required>已核对当前文案与最新产品资料</label>${submit('保存核对记录')}`,p.id,`data-business="${c.id}"`):'<p>原产品已停止推广，请使用有效产品重新创作。</p>'}</div>`).join('')}</div>`;if(!c.drops?.length)openDetails.add(`${c.id}:create-content`);businessId=saved;return html;
}
export function renderCommerceUI(background=false){
  if(!ctx||busy)return;
  const focused=document.activeElement,ff=focused?.closest('[data-cm-form]'),focus=ff&&focused.name?{key:ff.dataset.key,name:focused.name,start:focused.selectionStart,end:focused.selectionEnd}:null;
  const targetFocus=focused?.matches?.('[data-target-search]')?{start:focused.selectionStart,end:focused.selectionEnd}:null;
  const contactFocus=focused?.matches?.('[data-contact-search]')?{start:focused.selectionStart,end:focused.selectionEnd}:null;
  stash();if(ctx.getBusiness?.()&&ws().customers.some(c=>c.id===ctx.getBusiness()))businessId=ctx.getBusiness();
  if(!ws().customers.some(c=>c.id===businessId))businessId=ws().customers.find(c=>c.id===ws().usingId)?.id||ws().customers[0]?.id||'';
  const no=`<header class="cm-heading"><div><h1>添加业务</h1></div></header><section class="cm-onboarding">${form('business',`${field('name','业务名称','',true)}${field('pitch','你提供什么，主要帮助谁？','',true)}${field('hunt','行业（选填）')}${submit('保存，选择获客方式')}`)}</section>`;
  const updatePanel=(host,html)=>{if(!host)return;if(!background||renderedPanels.get(host)!==html)host.innerHTML=html;renderedPanels.set(host,html);};
  const currentView=businessId?opportunityView(data(),businessId,Date.now(),customer()):{};
  const {queue,directory,calibration}=currentView;
  const incoming=directory?hub.pendingReplies(directory.contacts):[];
  for(const [view,render]of Object.entries({workbench:()=>today(currentView,incoming),opportunities:()=>opportunityHome(queue,calibration),'content-home':()=>contentHome(calibration),products,prospecting,review:reviewSignal,conversations:()=>conversations(directory,incoming,calibration.guidance),connections:connectionsView,delivery:deliveryView})){updatePanel(document.getElementById(`cm-${view}`),businessId?render():no);}
  mountOpenFindWorkbench(customer(), ws().customers);
  refreshNativeWorkPreview();
  updatePanel(document.getElementById('cm-content-scope'),contentScope());restore();
  if(focus){const f=[...document.querySelectorAll('[data-cm-form]')].find(f=>f.dataset.key===focus.key),el=f?.elements.namedItem(focus.name);if(el?.focus){el.focus({preventScroll:true});try{el.setSelectionRange(focus.start,focus.end);}catch{}}}
  if(targetFocus){const input=document.querySelector('#cm-prospecting [data-target-search]');if(input){input.focus({preventScroll:true});try{input.setSelectionRange(targetFocus.start,targetFocus.end);}catch{}}}
  if(contactFocus){const input=document.querySelector('#cm-conversations [data-contact-search]');if(input){input.focus({preventScroll:true});try{input.setSelectionRange(contactFocus.start,contactFocus.end);}catch{}}}
}
async function api(action,payload){const r=await fetch(`/api/acquisition/${action}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const result=await r.json();if(!r.ok)throw new Error(result.error||'操作失败');if(result.workspace)ctx.setWorkspace(result.workspace);return result;}
async function refresh(){try{const r=await fetch('/api/acquisition'),result=await r.json();if(!r.ok)throw new Error(result.error||'读取失败');ctx.setWorkspace(result.workspace);renderCommerceUI();}catch(e){ctx.toast(e.message);}clearTimeout(poll);if((data().outreachRuns||[]).some(r=>r.status==='running'))poll=setTimeout(refresh,2000);}
export async function resumeOpenFindHandoff() {
  if (!pendingOpenFindHandoff) return;
  const payload = pendingOpenFindHandoff; pendingOpenFindHandoff = null;
  await performOpenFindHandoff(payload);
}
async function openLiveProduction(target) {
  if(!await ctx.openContent(businessId,target.packId))return;
  const findBox=()=>[...document.querySelectorAll('[data-production-mode]')].find(el=>el.dataset.growthCustomer===businessId && el.dataset.growthPack===target.packId && el.dataset.growthPlatform===target.platform && Number(el.dataset.growthIndex)===target.index);
  let box=findBox();
  if(!box){ctx.toast('未找到直播制作区，请在作品中打开');return;}
  const mode=box.querySelector('[name=production-live]');
  if(mode && mode.value!=='live'){mode.value='live';mode.dispatchEvent(new Event('change',{bubbles:true}));box=findBox();}
  if(box){for(let parent=box.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;const details=box.querySelector('details');if(details)details.open=true;box.scrollIntoView({block:'start'});}
}
export function installCommerceUI(context){
  ctx=context;
  installAcquisitionShell(context);
  installShortFinder(context);
  document.body.addEventListener('input',event=>{
    const f=event.target.form;
    if(f?.dataset.cmForm==='creation-start')syncCreationPreview(f,customer());
    if((f?.dataset.cmForm==='generate' && event.target.name==='readerQuestion') ||
       (f?.dataset.cmForm==='production-create' && event.target.name==='title')){
      if(!event.target.value.trim() || event.target.validity.customError){
        setDemandSource(f);
        event.target.setCustomValidity('');
        f.querySelector('.cm-error').textContent='';
      }
      if(f.dataset.cmForm==='generate')syncCreationPreview(f,ctx.getContentCustomer?.()||customer());
    }
    const orderForm=event.target.closest('[data-cm-form=orders-preview]');
    if(!orderForm) return;
    clearOrderPreview(businessId);
    orderForm.parentElement.querySelector('[data-cm-form=orders-import]')?.remove();
  });
  document.body.addEventListener('input',event=>{if(event.target.matches('[data-target-search]'))targetSearchDrafts.set(businessId,event.target.value.slice(0,200));if(event.target.matches('[data-contact-search]'))contactSearchDrafts.set(businessId,event.target.value.slice(0,200));});
  document.body.addEventListener('keydown',event=>{
    if(event.key==='Enter' && event.target.matches('[data-target-search]')){event.preventDefault();document.querySelector('#cm-prospecting [data-cm="filter-targets"]')?.click();return;}
    if(event.key==='Enter' && event.target.matches('[data-contact-search]')){event.preventDefault();document.querySelector('#cm-conversations [data-cm="filter-contacts"]')?.click();return;}
    const tab=event.target.closest('[data-content-tab]');if(!tab || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const tabs=[...tab.parentElement.querySelectorAll('[data-content-tab]')],i=tabs.indexOf(tab),target=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[target].click();
  });
  window.addEventListener('harta-demand-topic-changed',event=>{const id=event.detail?.customerId;if(id)topicPools.delete(id);});
  document.body.addEventListener('change',async event=>{
    if(event.target.matches('[data-review-goal]')){
      reviewGoals.set(businessId,event.target.value);renderCommerceUI();
      document.querySelector('#content-review [data-review-goal]')?.focus({preventScroll:true});return;
    }
    if(event.target.closest?.('[data-cm-form=generate]'))syncCreationForm(event.target.form);
    const filter=event.target.closest?.('[data-radar-filter]');if(filter){stash();radarFilters.set(businessId,filter.value);renderCommerceUI();document.querySelector('[data-radar-filter]')?.focus({preventScroll:true});return;}
    const field=event.target.closest?.('[data-radar-work]');if(!field)return;
    const previous=field.dataset.previous, action=field.value, customerId=field.dataset.radarCustomer;
    if(action===previous)return;
    if(radarBusy){field.value=previous;ctx.toast('上一项安排正在保存');return;}
    radarBusy=true;document.querySelectorAll('[data-radar-work]').forEach(el=>el.disabled=true);stash();
    try {const response=await fetch('/api/radar-decision',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId,workId:field.dataset.radarWork,action})});const result=await response.json();if(!response.ok)throw new Error(result.error||'保存失败');ctx.setWorkspace(result.workspace);renderCommerceUI();ctx.toast('参考作品安排已保存');}
    catch(error){field.value=previous;ctx.toast(error.message);}finally{radarBusy=false;document.querySelectorAll('[data-radar-work]').forEach(el=>el.disabled=false);}
  });
  async function handoff(payload) {
    try {
      const response = await fetch('/api/acquisition'); const result = await response.json();
      if (!response.ok) throw new Error(result.error || '读取 Harta 数据失败');
      ctx.setWorkspace(result.workspace);
      const work = (result.workspace.acquisition?.works || []).find(w => w.id === payload.workId && w.customerId === payload.customerId);
      if (!work) throw new Error('找不到当前业务的作品');
      businessId = work.customerId; ctx.setBusiness?.(businessId); workId = work.id; targetId = work.targetId;
      const signal = (result.workspace.acquisition?.signals || []).find(s => s.id === payload.signalId && s.customerId === businessId && s.workId === workId);
      if (payload.intent === 'reference') {
        await ctx.openContent(businessId);
        openDetails.add(`${businessId}:create-content`); openDetails.add(`${businessId}:content-references`); restore();
        const form = document.querySelector('#cm-content-scope [data-cm-form=generate]');
        if (form) { for (const el of form.querySelectorAll('[name=referenceWorkIds]')) el.checked = el.value === workId; stash(); form.scrollIntoView({block:'center'}); }
      } else if (payload.intent==='topic') {
        if(!signal)throw new Error('找不到已同步的评论');
        reviewSignalId=signal.id;ctx.nav('review');renderCommerceUI();
        openDetails.add(`${businessId}:demand-topic-comment-${signal.id}`);restore();
        const editor=[...document.querySelectorAll('[data-cm-detail]')].find(el=>el.dataset.cmDetail===`${businessId}:demand-topic-comment-${signal.id}`);
        if(editor)editor.scrollIntoView({block:'center'});else ctx.toast('这条评论当前不能新建选题');
      } else if (signal?.leadId) { selectContact(signal.leadId); opId = ''; ctx.nav('conversations'); renderCommerceUI(); }
      else if (!signal && work.openfindIds?.[0]) { openAcquisitionPage('comments',{note:work.openfindIds[0]}); }
      else { reviewSignalId=signal?.id||''; ctx.nav(signal?'review':'prospecting-archive'); renderCommerceUI(); if(signal){openDetails.add(`${businessId}:review-${signal.id}`);restore();} }
    } catch (error) { ctx.toast(error.message); }
  }
  window.addEventListener('message', event => {
    const frame = document.querySelector('#cm-openfind iframe');
    if (event.origin !== location.origin || event.source !== frame?.contentWindow || event.data?.customerId !== frame.dataset.customer) return;
    if(event.data.type==='harta-studio-synced'){void refresh();return;}
    if(event.data.type==='harta-studio-return'){
      if(typeof event.data.packId!=='string' || !canLeaveAcquisition())return;
      void (async()=>{await refresh();await ctx.openContent(event.data.customerId,event.data.packId);
        const s=event.data.creativeSource;
        if(s?.customerId===event.data.customerId&&s.packId===event.data.packId){
          const {openCreativeLab}=await import('./creative-lab.js');
          openCreativeLab({customerId:s.customerId,packId:s.packId,index:s.index,platform:s.platform},'versions');
        }})();return;
    }
    if(event.data.type!=='harta-openfind-handoff')return;
    if(canLeaveAcquisition()) void handoff(event.data);
  });
  performOpenFindHandoff = handoff;
  const params = new URLSearchParams(location.search);
  if (params.get('openfindWork')) {
    const payload = { customerId: params.get('openfindCustomer'), workId: params.get('openfindWork'), signalId: params.get('openfindSignal'), intent: params.get('openfindIntent') };
    history.replaceState(null, '', location.pathname);
    pendingOpenFindHandoff = payload;
  }
  initNativeWorkMedia({getWorks:()=>rows('works'),refresh:refreshOpenFindWork});
  initOpenFindUI({getBusiness:()=>businessId,getWorkspace:ctx.getWorkspace,isBusy:()=>busy||[...document.querySelectorAll('[data-cm-form=hub-import] input[type=file]')].some(el=>el.files.length&&el.getClientRects().length),setWorkspace:ctx.setWorkspace,render:renderCommerceUI,renderBackground:()=>renderCommerceUI(true),toast:ctx.toast});
  initWechatUI({render:renderCommerceUI,setWorkspace:space=>ctx.setWorkspace(space)});
  initHostedUI({businessId:()=>businessId,toast:message=>ctx.toast(message),refresh:browserRefresh,render:renderCommerceUI});
  document.body.addEventListener('keydown',event=>{
    const tab=event.target.closest('[data-cm="discovery-tab"]');
    if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const tabs=['works','needs','search'],index=tabs.indexOf(tab.dataset.id);
    const next=event.key==='Home'?'works':event.key==='End'?'search':tabs[(index+(event.key==='ArrowRight'?1:2))%3];
    discoveryTabs.set(businessId,next);renderCommerceUI();document.querySelector(`[data-cm="discovery-tab"][data-id="${next}"]`)?.focus();
  });
  document.body.addEventListener('change',e=>{const field=e.target,form=field.closest('[data-cm-form]');
    if(form?.dataset.cmForm==='hub-intake'&&field.name==='kind'&&field.value!=='企微')form.elements.wecomUrl.value='';
    if(form?.dataset.cmForm==='qualify-lead'){syncQualificationSource(form);return;}
    if(field.matches('[data-contact-filter]')){
      stash();const key=field.dataset.contactFilter;
      contactFilters.set(businessId,{...contactFilters.get(businessId),[key]:field.value});contactPages.set(businessId,0);opId='';
      renderCommerceUI();document.querySelector(`#cm-conversations [data-contact-filter="${key}"]`)?.focus();return;
    }
    if(field.matches('[data-video-scope]'))videoScopePreferences.set(businessId,field.checked);if(form?.dataset.cmForm==='sales-document'&&field.name==='productId'){form.querySelector('[name=skuId]').innerHTML=opts([['','产品所有规格通用'],...rows('skus').filter(s=>s.productId===field.value&&s.status==='active').map(s=>[s.id,s.name])],'');}if(form&&field.name==='skuIds'&&field.checked){const sku=rows('skus').find(s=>s.id===field.value);const parent=[...form.querySelectorAll('[name=productIds]')].find(p=>p.value===sku?.productId);if(parent)parent.checked=true;}if(form&&field.name==='productIds'&&!field.checked)for(const el of form.querySelectorAll('[name=skuIds]'))if(rows('skus').some(s=>s.id===el.value&&s.productId===field.value))el.checked=false;if(e.target.matches('[data-cm-business]')){if(e.target.value!==businessId&&!canLeaveAcquisition()){e.target.value=businessId;return;}stash();businessId=e.target.value;ctx.setBusiness?.(businessId);targetId=workId=contactId=opId=editProduct=editSku='';renderCommerceUI();}});
  for(const eventName of ['input','change'])document.body.addEventListener(eventName,e=>{const f=e.target.closest('[data-cm-form=works-import-preview]');if(!f)return;f.dataset.importRevision=String(Number(f.dataset.importRevision||0)+1);const key=`${f.dataset.key.split(':')[0]}:${f.elements.kind.value}`;if(workImportPreviews.delete(key))f.closest('#content-review,#content-radar')?.querySelector('[aria-label=\"作品导入预览\"]')?.remove();});
  document.body.addEventListener('keydown',event=>{
    const row=event.target.closest('.today-row');
    if(!row||!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    event.preventDefault();
    const target={ArrowUp:row.previousElementSibling,ArrowDown:row.nextElementSibling,
      Home:row.parentElement.firstElementChild,End:row.parentElement.lastElementChild}[event.key];
    target?.click();
  });
  document.body.addEventListener('input',e=>{
    const f=e.target.form;
    if(['first-touch','follow-up','hub-reply'].includes(f?.dataset.cmForm)&&['accountId','channel','text'].includes(e.target.name))
      f.elements.confirmed.checked=false;
  });
  document.body.addEventListener('submit',async e=>{
    const f=e.target.closest('[data-cm-form]');if(!f)return;e.preventDefault();if(f.dataset.busy)return;
    if(f.dataset.cmForm==='creation-start'){f.querySelector('[data-cm=content-platform]').click();return;}
    const fd=interactionFormData(f),value=Object.fromEntries(fd);for(const name of ['productIds','skuIds','signalIds','assetIds','referenceWorkIds'])value[name]=fd.getAll(name);
    if(value.baseRevision)value.baseRevision=Number(value.baseRevision);value.confirmed=fd.has('confirmed');
    const fromInbox=Boolean(f.closest('.today-inbox')) && e.submitter?.value!=='follow';
    const action=f.dataset.cmForm, cId=f.dataset.business||f.dataset.key.split(':')[0],payload={...value,customerId:cId,id:f.dataset.id||undefined};
    const l=rows('leads').find(l=>l.id===contactId),op=rows('opportunities').find(o=>o.id===opId);
    const btn=e.submitter,label=btn?.textContent;let notification='',createNow=false;f.dataset.busy='true';busy++;if(btn){btn.disabled=true;btn.textContent='处理中…';}f.querySelector('.cm-error').textContent='';
    try{
      if(action==='business-scope'){
        const split=s=>s.split(/[,，、;；\n]+/).map(x=>x.trim()).filter(Boolean);
        const fields=[...f.elements];fields.forEach(el=>el.disabled=true);
        try{
          await api('commerce',{customerId:cId,action,baseRevision:value.baseRevision,areas:split(value.areas),services:split(value.services),excluded:split(value.excluded)});
          const frame=document.querySelector('#cm-openfind iframe');
          if(frame?.dataset.customer===cId)frame.contentWindow.postMessage({type:'harta-scope-changed',customerId:cId},location.origin);
        }finally{fields.forEach(el=>el.disabled=false);}
        notification='已保存本业务的承接范围';
      }else if(action.startsWith('hub-')){
        const kind=action.slice(4),fields=Object.fromEntries(fd);
        if(kind==='verify'||kind==='reject'){
          const q=opportunityQueue(data(),cId,Date.now(),customer());
          const row=[...q.ready,...q.review,...q.research].find(s=>s.id===f.dataset.id);
          if(!row)throw new Error('需求已变化，请刷新后重试');
          if(kind==='verify'&&!fields.note?.trim())fields.note=fields.action==='confirm'?'已核对原话并确认业务适配':'已核对原话，条件待核实';
          if(kind==='reject'&&!fields.reason)throw new Error('请选择排除原因');
          await api('review',{customerId:cId,signalId:row.id,fromQueue:true,sourceQuote:row.text,sourceAuthorId:row.authorId,
            ...fields,...(kind==='reject'?{action:'exclude',note:fields.reason}:{})});
          if(kind==='reject')topicPools.delete(cId);
          if(kind==='verify'&&!fromInbox){
            const created=rows('signals').find(s=>s.id===row.id)?.leadId;
            if(created){selectContact(created);opId='';}
          }
        }else if(kind==='repair'){
          await api('intake',{customerId:cId,repair:f.dataset.id,...fields,version:Number(fields.version),confirmed:fd.has('confirmed')});
          notification='已恢复原咨询链接';
        }else if(kind==='bind'){
          if(!fields.publicationId)throw new Error('请选择已发布作品');
          await api('intake',{customerId:cId,bind:f.dataset.id,publicationId:fields.publicationId});
          notification='新咨询将归到这篇作品';
        }else if(kind==='import'||kind==='receipts'){
          if(!fields.file?.size||fields.file.size>128*1024)throw new Error('请选择非空 CSV 文件，最大 128 KB');
          const csv=await fields.file.text();
          if(csv.includes('\uFFFD'))throw new Error('请另存为 UTF-8 CSV 再导入');
          const batch={customerId:cId,entryId:f.dataset.id,csv};
          const preview=await api('channel-import',batch);
          if(Boolean(preview.results)!==(kind==='receipts'))throw new Error('请使用当前入口对应的 CSV 模板');
          const summary=Object.entries(preview.types).map(([key,n])=>key+' '+n+' 条').join('，');
          if(preview.added){
            if(!confirm(preview.results?`新增 ${preview.added} 条跟进回执，跳过 ${preview.skipped} 条重复记录。\n${summary}\n确认后会更新客户进度、预约及成交记录。请核对来源及授权。`:`新增 ${preview.added} 条咨询，跳过 ${preview.skipped} 条重复记录。\n${summary}\n请确认已获授权，仅用于回复本次咨询。`))return;
            await api('channel-import',{...batch,confirm:preview.receipt});
          }
          notification=`已导入 ${preview.added} 条，跳过重复 ${preview.skipped} 条`;
        }else if(kind==='intake'){
          if(fields.kind!=='企微')delete fields.wecomUrl;
          const result=await api('intake',{customerId:cId,...fields});
          if(result.secret)hub.secrets.set(result.workspace.acquisition.intakes.at(-1).id,result.secret);
          notification='已创建咨询入口';
        }else{
          if(kind==='reply')fields.confirmed=fd.has('confirmed');
          if(kind==='spend')fields.id=f.dataset.requestId ||= crypto.randomUUID();
          await api('operations',{customerId:cId,action:kind,leadId:f.dataset.id,...fields});
        }
      }
      else if(action==='discovery-filter'){discoveryPages.delete(cId);discoveryFilters.set(cId,{query:value.query,platform:value.platform,type:value.type,sort:value.sort});}
      else if(action==='openfind-import'){
        let raw=value.json?.trim();const file=fd.get('file');
        if(!raw&&file?.size){if(file.size>1800000)throw new Error('文件超过 1.8 MB，请分批导出');raw=await file.text();}
        if(!raw)throw new Error('请选择文件或粘贴 JSON');
        await api('openfind-import',{customerId:cId,kind:value.kind,source:value.source,data:JSON.parse(raw)});
      }
      else if(action.startsWith('delivery-')){if(action==='delivery-asset'){const data=new FormData();data.append('customerId',cId);data.append('file',fd.get('file'));const r=await fetch('/api/delivery/asset',{method:'POST',body:data}),v=await r.json();if(!r.ok)throw new Error(v.error||'上传失败');}else await deliveryApi(action==='delivery-identity'?'identity':action==='delivery-rule'?'rule':'queue',{...payload,kind:action==='delivery-publish'?'publish':payload.kind});delivery=await deliveryApi();if(['delivery-publish','delivery-send'].includes(action))deliveryTab='jobs';browserPoll=setTimeout(browserRefresh,3000);}
      else if(action==='browser-account'){await api('account',payload);}
      else if(action==='manual-contact'){
        const prior=new Set((ws().acquisition?.leads||[]).map(item=>item.id)),fields=[...f.querySelectorAll('input,select,textarea')];fields.forEach(field=>field.disabled=true);
        try{await api('manual-contact',payload);}finally{fields.forEach(field=>field.disabled=false);}
        const added=(ws().acquisition?.leads||[]).findLast(item=>item.customerId===cId&&!prior.has(item.id)&&item.platform===value.platform&&item.authorName===value.authorName.trim()&&item.authorId===(value.authorId||'').trim());if(added&&businessId===cId){selectContact(added.id);opId='';}notification='联系人已保存，来源与需求待核实';
      }
      else if(action==='browser-collect'){await browserApi('collect',payload);browserState=await browserApi();browserPoll=setTimeout(browserRefresh,3000);}
      else if(['product','sku','business','target','work','opportunity','handoff','resume','sales-document'].includes(action)){
        if(['opportunity'].includes(action)&&!rows('opportunities').some(o=>o.id===payload.id))delete payload.id;
        if(['handoff','resume'].includes(action))payload.opportunityId=f.dataset.id;
        await api('commerce',{...payload,action});
        if(action==='opportunity')opId=payload.id||rows('opportunities').filter(o=>o.leadId===payload.leadId).at(-1)?.id||'';
        if(action==='business'){businessId=ws().usingId;ctx.setBusiness?.(businessId);}
      }else if(action==='comments'){
        const work=rows('works').find(w=>w.id===value.workId),items=JSON.parse(value.json);
        if(!Array.isArray(items))throw new Error('请提供 JSON 数组');
        await api('import',{customerId:cId,workId:work.id,source:value.source,rows:items.map(r=>({...r,platform:work.platform}))});
      }else if(action==='review'){
        await api('review',{customerId:cId,signalId:f.dataset.id,action:value.action,note:value.note,researchUse:value.researchUse,leadId:value.leadId||undefined,publicationId:value.publicationId||undefined,sourceQuote:value.sourceQuote,sourceAuthorName:value.sourceAuthorName,sourceAuthorId:value.sourceAuthorId,sourceVerified:fd.has('sourceVerified')});
        if(value.action==='exclude'||value.researchUse)topicPools.delete(cId);
      }
      else if(action==='signal-publication')await api('signal-publication',{signalId:f.dataset.id,publicationId:value.publicationId||undefined,action:value.action,note:value.note,confirmed:value.confirmed});
      else if(action==='publication-review'){await api('publication-review',{customerId:cId,publicationId:f.dataset.id,expectedUrl:value.expectedUrl,expectedPublishedAt:value.expectedPublishedAt,expectedAccountId:value.expectedAccountId,note:value.note,confirmed:value.confirmed});notification='已记录人工回看，不会自动创建线索';}
      else if(action==='live-source')await api('live-source',{leadId:value.leadId,messageId:f.dataset.id,liveSource:value.liveSource,expectedLiveSource:value.expectedLiveSource,note:value.note,confirmed:value.confirmed});
      else if(action==='publication-source')await api('publication-source',{leadId:value.leadId,messageId:f.dataset.id,publicationId:value.publicationId,expectedPublicationId:value.expectedPublicationId,note:value.note,confirmed:value.confirmed});
      else if(action==='demand-topic'){await api('demand-topic',{customerId:cId,leadId:value.leadId,kind:value.kind,evidenceId:value.evidenceId,topic:value.topic,confirmed:value.confirmed});topicPools.delete(cId);notification='已保存匿名选题，可在内容创作中使用';createNow=btn?.value==='create' && f.getClientRects().length>0;}
      else if(action==='demand-topic-revise'){await api('demand-topic-revise',{customerId:cId,leadId:value.leadId,topicId:f.dataset.id,expectedTitle:value.expectedTitle,action:e.submitter?.dataset.operation,topic:value.topic,removeDirection:fd.has('removeDirection'),confirmed:value.confirmed});topicPools.delete(cId);notification='选题已更新，请在「选题与雷达」中检查';}
      else if(action==='account-audience'){
        if(!/^\d+$/.test(value.followers||''))throw new Error('粉丝数须为非负整数');
        const response=await fetch('/api/account-audience',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...payload,followers:Number(value.followers)})}),result=await response.json();if(!response.ok)throw new Error(result.error||'保存粉丝快照失败');ctx.setWorkspace(result.workspace);
        if(['followers','observedAt','source'].some(key=>f.elements[key].value!==value[key])){const nextRevision=String(Number(value.baseRevision)+1);f.elements.baseRevision.value=nextRevision;const pending=drafts.get(f.dataset.key);if(pending?.values)pending.values.baseRevision=nextRevision;ctx.toast('已保存提交时的快照，后续修改仍在表单中');return;}
        notification='粉丝快照已保存';
      }
      else if(action==='radar-hook'){const response=await fetch('/api/radar-hook-save',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,workId:f.dataset.id,text:value.text,basis:value.basis,version:Number(value.version)})}),result=await response.json();if(!response.ok)throw new Error(result.error||'保存失败');ctx.setWorkspace(result.workspace);radarHookNotices.delete(`${cId}:${f.dataset.id}`);notification='开头已保存，后续创作会检查资料是否变化';}
      else if(action==='radar-import'){const response=await fetch('/api/radar-import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,platform:value.platform,text:value.text})}),result=await response.json();if(!response.ok)throw new Error(result.error||'导入失败');ctx.setWorkspace(result.workspace);notification=`已导入 ${result.added} 条，重复 ${result.duplicates} 条`; }
      else if(action==='works-import-preview'){
        const revision=f.dataset.importRevision||'0';let raw=typeof value.text==='string'?value.text.trim():'';const file=fd.get('file'),directory=fd.getAll('directory').filter(item=>item?.size&&item.name.toLowerCase().endsWith('.json'));const sourceUrl=String(value.sourceUrl||'').trim(),sourceKey=String(value.sourceKey||'');if([!!raw,!!file?.size,!!directory.length,!!sourceUrl].filter(Boolean).length>1)throw new Error('请只选择一种来源：文本、文件、目录或数据接口');if(!sourceUrl&&sourceKey)throw new Error('填写接口密钥时还需填写接口地址');if(sourceUrl){const response=await fetch('/api/works-source-read',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url:sourceUrl,token:sourceKey})}),result=await response.json();if(!response.ok)throw new Error(result.error||'读取失败');raw=result.text;}if(!raw&&file?.size){if(file.size>500000)throw new Error('文件不能超过 500 KB');raw=await file.text();}if(!raw&&directory.length){if(directory.length>80||directory.reduce((sum,item)=>sum+item.size,0)>500000)throw new Error('目录最多 80 个 JSON 文件，合计不能超过 500 KB');const found=[];function collect(item,depth=0){if(depth>8||!item||typeof item!=='object')return;if(Array.isArray(item)){for(const child of item)collect(child,depth+1);return;}if(['title','displayTitle','item_title','标题','body','desc','content'].some(k=>item[k])){found.push(item);return;}for(const k of ['payload','data','item_list','video_list','list','contents','works','items','result'])if(item[k])collect(item[k],depth+1);}for(const item of directory){try{collect(JSON.parse(await item.text()));}catch{throw new Error(`目录中的 ${item.name} 不是有效 JSON，请移除或改正后重试`);}}if(!found.length)throw new Error('所选目录没有识别到作品，请选择采集结果目录');raw=JSON.stringify(found);}if(!raw)throw new Error('请选择文件或目录、填写接口地址，或粘贴作品数据');
        const input={customerId:cId,kind:value.kind,accountId:value.accountId,platform:value.platform,text:raw,start:value.start,end:value.end,source:value.source,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone};const response=await fetch('/api/works-bulk',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...input,action:'preview'})}),result=await response.json();if(!response.ok)throw new Error(result.error||'预览失败');if(!f.isConnected||(f.dataset.importRevision||'0')!==revision)throw new Error('输入已变化，请按当前内容重新预览');workImportPreviews.set(`${cId}:${value.kind}`,{...result,input});notification='预览已生成，请逐条核对';
      }
      else if(action==='works-import-confirm'){
        const key=`${cId}:${value.kind}`,preview=workImportPreviews.get(key);if(!preview||preview.rows.some(r=>r.errors.length))throw new Error('预览无效，请重新预览');
        const response=await fetch('/api/works-bulk',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...preview.input,action:'import',confirmed:value.confirmed,expectedAccountName:preview.accountName,expectedAccountPlatform:preview.accountPlatform})}),result=await response.json();if(!response.ok)throw new Error(result.error||'导入失败，请重新预览');ctx.setWorkspace(result.workspace);workImportPreviews.delete(key);notification=`已导入 ${result.count} 条作品`;
      }
      else if(action.startsWith('orders-')) notification=await handleOrderReview(action,{cId,value,fd,ctx});
      else if(action==='owned-csv-preview'){
        let raw=typeof value.csv==='string'?value.csv.trim():'';const file=fd.get('file');if(!raw&&file?.size){if(file.size>1000000)throw new Error('文件不能超过 1 MB');raw=await file.text();}if(!raw)throw new Error('请选择文件或粘贴 CSV');
        const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone,found=previewAccountCsv(raw,ws().acquisition?.publications||[],cId),carryExisting=fd.has('carryExisting'),c=ws().customers.find(c=>c.id===cId);for(const r of found){const pub=(ws().acquisition?.publications||[]).find(p=>p.id===r.publicationId),previous=carryExisting?priorPublicationOutcome(c,pub,value.start,value.end):null;if(beforePublication({end:value.end,timeZone},pub?.publishedAt))r.errors.push('统计结束早于作品发布');if(previous&&!previous.id)r.errors.push('旧记录缺少标识，不能沿用');r.priorId=previous?.id||'';r.carried=carriedCsvMetrics(previous,r.metrics);r.priorSources=Object.fromEntries(Object.keys(r.carried).map(k=>[k,previous.metricSources?.[k]||previous.source]));try{r.criteria=csvCriteria(previous,r.metrics,r.carried,value.criteria);}catch(error){r.errors.push(error.message);}}accountCsvPreviews.set(cId,{rows:found,start:value.start,end:value.end,source:value.source,timeZone,carryExisting});notification='已生成预览，请核对匹配作品';
      }
      else if(action==='owned-csv-confirm'){
        const preview=accountCsvPreviews.get(cId);if(!preview || preview.rows.some(r=>r.errors.length))throw new Error('预览已失效，请重新检查');
        const records=preview.rows.map(r=>({publicationId:r.publicationId,version:r.version,revision:r.revision,accountId:r.accountId,url:r.url,metrics:r.metrics,criteria:r.criteria||'',priorId:r.priorId||'',start:preview.start,end:preview.end,source:preview.source}));
        const response=await fetch('/api/owned-outcomes-import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,timeZone:preview.timeZone,confirmed:value.confirmed,carryExisting:preview.carryExisting,rows:records})}),result=await response.json();if(!response.ok)throw new Error(result.error||'导入失败');ctx.setWorkspace(result);accountCsvPreviews.delete(cId);notification=`已保存 ${records.length} 条效果快照`;
      }
      else if(action==='review-account')await api('account',{customerId:cId,name:value.name,platform:value.platform});
      else if(action==='account-review-memory'){
        const selection=JSON.parse(value.selection),c=ws().customers.find(c=>c.id===cId),group=comparableOutcomes(c,selection.filterGoal).find(g=>sameReviewGroup(g,selection));
        if(!group || !globalThis.crypto?.subtle)throw new Error('无法校验当前对照，请刷新页面后重试');
        if(value.basis!==comparisonEvidence(group))throw new Error('对照数据已变化，请核对新数据与输入框中的假设，再点击「我已重新核对当前对照」后保存');
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value.basis)),fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
        const response=await fetch('/api/account-review-memory',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,selection,fingerprint,text:value.text})}),result=await response.json();if(!response.ok)throw new Error(result.error||'保存失败');ctx.setWorkspace(result);notification='已采用为创作记忆，可查看依据或停用';
      }
      else if(action==='retire-account-memory'){
        const response=await fetch('/api/creator-memory',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,action:'retire',memoryId:f.dataset.id})}),result=await response.json();if(!response.ok)throw new Error(result.error||'停用失败');ctx.setWorkspace(result);notification='记忆已停用';
      }
      else if(action==='owned-publication' || action==='owned-correct' || action==='owned-outcome'){
        const metrics=Object.fromEntries(Object.keys(METRICS).filter(k=>value[`metric-${k}`]!=='' && value[`metric-${k}`]!==undefined).map(k=>[k,Number(value[`metric-${k}`])]));
        const body=action==='owned-publication'?{customerId:cId,accountId:value.accountId,title:value.title,body:value.body,url:value.url,publishedAt:value.publishedAt,goal:value.goal,confirmed:value.confirmed}:action==='owned-correct'?{customerId:cId,publicationId:f.dataset.id,accountId:value.accountId,version:Number(value.version),title:value.title,body:value.body,url:value.url,publishedAt:value.publishedAt,confirmed:value.confirmed}:{customerId:cId,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,publicationId:f.dataset.id,start:value.start,end:value.end,source:value.source,trafficSource:value.trafficSource,workFormat:value.workFormat,offer:value.offer,audienceEvidence:value.audienceEvidence,criteria:value.criteria,note:value.note,metrics};
        if(action==='owned-correct')body.timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
        const response=await fetch(action==='owned-publication'?'/api/owned-publication':action==='owned-correct'?'/api/owned-publication-correct':'/api/owned-publication-outcome',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),result=await response.json();if(!response.ok)throw new Error(result.error||'记录失败');ctx.setWorkspace(result);notification=action==='owned-publication'?'已登记作品，平台归属仍需自行核对':action==='owned-correct'?'作品信息已更正，历史效果快照保留':'效果记录已保存';
      }
      else if(action==='calendar-schedule'){
        const item=JSON.parse(value.item), isLive=item.kind==='live';
        const body=isLive?{customerId:cId,packId:item.packId,platform:item.platform,index:item.index,version:item.version,time:value.time}:{customerId:cId,packId:item.packId,keys:item.keys,expectedStatus:item.status,expectedDate:item.date,plannedAt:value.time};
        const response=await fetch(isLive?'/api/live-schedule':'/api/content-schedule',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),result=await response.json();
        if(!response.ok)throw new Error(result.error||'排期保存失败');if(isLive)reconcileLiveScheduleInput(cId,item.packId,item.platform,item.index,item.time);ctx.setWorkspace(isLive?result:result.workspace);notification=value.time?'排期已保存':'已取消排期';
      }
      else if(action==='problem-observation'){
        const operation=value.operation,target=String(value.target||'').split('|'),body={...payload,action:operation,version:Number(value.version),profileVersion:Number(value.profileVersion),targetId:target[0],targetVersion:Number(target[1]),answerIds:fd.getAll('answerIds'),answerQuotes:Object.fromEntries(fd.getAll('answerIds').filter(id=>fd.has('quote-'+id)).map(id=>[id,fd.get('quote-'+id)])),angleTitles:Object.fromEntries([...fd].filter(([k])=>k.startsWith('angle-')).map(([k,v])=>[k.slice(6),v])),confirmed:fd.has('confirmed')};
        for(const key of Object.keys(body))if(key.startsWith('quote-')||key.startsWith('angle-'))delete body[key];
        const response=await fetch('/api/problem-observation',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),result=await response.json();if(!response.ok)throw new Error(result.error||'保存失败');ctx.setWorkspace(result.workspace);notification='问题观察已保存';
        if(operation==='research-use')topicPools.delete(cId);
      }
      else if(action==='topic-plan'){
        const response=await fetch('/api/topic-board',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...payload,action:value.action,version:Number(value.version)})}),result=await response.json();if(!response.ok)throw new Error(result.error||'选题保存失败');ctx.setWorkspace(result.workspace);topicBoardStates.set(cId,{...(topicBoardStates.get(cId)||{}),bucket:value.bucket||result.workspace.customers.find(c=>c.id===cId)?.topicBoard?.find(p=>p.id===payload.id)?.bucket||'parked',page:0});notification='选题已保存，可安排本周或生成制作稿';
      }
      else if(action==='production-create'){
        const response=await fetch('/api/production-create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,title:value.title,platform:value.platform,demandTopicId:value.demandTopicId,demandTopicBasis:value.demandTopicBasis})}),result=await response.json();if(!response.ok)throw new Error(result.error||'新建失败');ctx.setWorkspace(result.workspace);openProductionEditor(cId,result.packId,value.platform);await ctx.openContent(cId,result.packId);
      }
      else if(action==='quick-cover'){
        const line=String(value.coverLine||'').trim();if(!line||Array.from(line).length>28)throw new Error('封面文字需为1至28字');
        const title=Array.from(line).slice(0,value.platform==='公众号'?64:20).join(''),fields=[...f.querySelectorAll('input,select,textarea')];fields.forEach(field=>field.disabled=true);
        try{const response=await fetch('/api/production-create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,title,platform:value.platform,coverLine:line})}),result=await response.json();if(!response.ok)throw new Error(result.error||'新建封面失败');ctx.setWorkspace(result.workspace);openProductionEditor(cId,result.packId,value.platform,0,'cover');await ctx.openContent(cId,result.packId);}finally{fields.forEach(field=>field.disabled=false);}
      }
      else if(action==='generate'){
        const current=ws().customers.find(c=>c.id===f.dataset.id);
        if(current?.job)throw new Error('已有生成任务正在运行，请稍候');
        f.inert=true;
        try{
        if(ctx.modelReady?.()===false && !await ctx.checkModel()){
          throw new Error('尚未连接创作模型，已保留本次选择。可先手动建稿。');
        }
        if(!f.isConnected || ctx.getBusiness()!==f.dataset.id || !f.getClientRects().length)throw new Error('已离开本次创作，未提交生成任务');
        if(value.goal!==growthGoal(current)){const gr=await fetch('/api/growth-goal',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:f.dataset.id,goal:value.goal,criteria:current?.growthCriteria||''})});const saved=await gr.json();if(!gr.ok)throw new Error(saved.error||'目标保存失败');ctx.setWorkspace(saved);}
        const r=await fetch('/api/today',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...payload,...(value.problemKey?{readerQuestion:'',demandTopicId:'',demandTopicBasis:''}:{}),customerId:f.dataset.id,problemBasis:f.elements.problemKey?.selectedOptions?.[0]?.dataset.basis})}),s=await r.json();if(!r.ok)throw new Error(s.error||'生成失败');ctx.setWorkspace(s);ctx.watchJob(f.dataset.id);
        }finally{f.inert=false;}
      }else if(action==='content-review'){
        const c=ws().customers.find(c=>c.id===cId),pack=[...(c.drops||[]),...(c.packs||[])].find(p=>p.id===f.dataset.id);
        await api('commerce',{...payload,action,packId:pack.id,scopeHash:pack.productReview.currentHash,contentHash:pack.productReview.contentHash});
      }else if(action==='outreach')await api('outreach',{...payload,opportunityId:f.dataset.id});
      else if(action==='inquiry')await api('inquiry',{...payload,opportunityId:f.dataset.id,leadId:l.id,platform:l.platform,authorId:l.authorId,authorName:l.authorName});
      else if(action==='first-touch'||action==='follow-up'){
        await api('lead',{...payload,action,leadId:f.dataset.id,revision:Number(value.revision),opportunityRevision:Number(value.opportunityRevision)});
        notification=action==='first-touch'?'首次触达已登记':'已登记跟进，等待客户回复';
      }
      else if(action==='record-response')await api('inquiry',{...payload,leadId:f.dataset.id});
      else if(action==='manual-draft')await api('lead',{...payload,action:'draft',opportunityId:f.dataset.id,leadId:l.id});
      else if(['qualify-lead','clear-qualification','qualification-policy','confirm-progress'].includes(action)){
        const request={...payload,action,leadId:f.dataset.id,policyRevision:Number(value.policyRevision),opportunityRevision:Number(value.opportunityRevision)};
        if(action==='qualification-policy'){request.actions=fd.getAll('actions');request.reviewDays=Number(value.reviewDays);}
        if(action==='qualify-lead'){
          request.sourceQuote=f.elements.sourceKey.selectedOptions[0]?.dataset.quote||'';
        }
        const fields=[...f.querySelectorAll('input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')];fields.forEach(el=>el.disabled=true);
        try{await api('commerce',request);}finally{fields.forEach(el=>el.disabled=false);}
        notification=action==='qualification-policy'?'本业务分级标准已保存':action==='clear-qualification'?'已撤销评定，分级记录已保留':'线索评定已保存';
      }
      else if(action==='intent-track'){await api('lead',{...payload,action:'intent-track',leadId:f.dataset.id});if(f.elements.status.value!==value.status || f.elements.note.value!==value.note){const nextRevision=String(value.baseRevision+1);f.elements.baseRevision.value=nextRevision;const pending=drafts.get(f.dataset.key);if(pending?.values)pending.values.baseRevision=nextRevision;ctx.toast('已保存提交时的进展；后续修改仍在表单中，请再次保存');return;}}
      else if(action==='contact-followup')await api('lead',{...payload,action:'update',leadId:f.dataset.id});
      else if(action==='resume-contact')await api('lead',{...payload,action:'resume-agent',leadId:f.dataset.id});
      else if(['sent','block','unblock'].includes(action))await api('lead',{...payload,action,leadId:l.id,messageId:action==='sent'?f.dataset.id:undefined});
      if(action==='works-import-preview')stash();else drafts.delete(f.dataset.key);const detail=f.closest('[data-cm-detail]');if(detail && !action.startsWith('orders-')){detail.open=false;openDetails.delete(detail.dataset.cmDetail);}f.remove();ctx.toast(notification || (action==='discovery-filter'?'已更新筛选':action==='outreach'?'已开始起草，尚未发送':action==='generate'?'正在生成内容':'已保存'));
    }catch(error){f.querySelector('.cm-error').textContent=error instanceof SyntaxError?'JSON 格式不正确，请核对后重试':error.message;}
    finally{busy--;delete f.dataset.busy;if(btn){btn.disabled=false;btn.textContent=label;}}
    if(!f.isConnected){renderCommerceUI();ctx.render();if(action==='outreach')refresh();}
    if(!f.isConnected&&action==='hub-intake'&&businessId===cId){
      const item=document.querySelector('#cm-content-home .hub-intakes .hub-item');
      item?.querySelector('[data-cm=hub-copy]')?.focus({preventScroll:true});item?.scrollIntoView({block:'center'});
    }
    if(!f.isConnected&&!fromInbox&&action==='hub-verify'&&businessId===cId){ctx.nav('conversations');focusCustomer();}
    if(createNow)await writeSavedTopic(cId,value);
  });
  document.body.addEventListener('click',async e=>{
    const b=e.target.closest('[data-cm]');if(!b||b.disabled)return;stash();const act=b.dataset.cm,id=b.dataset.id;
    if(act==='customer-sync'){
      openCustomerSync({business:customer(),current:()=>businessId,esc,stamp,refresh,douyin:()=>openAcquisitionPage('inbox',{platform:'douyin'})});
      return;
    }
    if(act==='sales-fill'){
      const f=b.form,fields=f.elements,error=f.querySelector('.cm-error');
      const leadId=f.dataset.id,cId=businessId;
      const phase={'first-touch':'opening','follow-up':'followup','hub-reply':'reply'}[f.dataset.cmForm];
      const messageId=fields.messageId?.value;
      const original=fields.text.value;
      if(original.trim()&&!window.confirm('用建议替换当前草稿？'))return;
      const basis=()=>[fields.channel?.value,fields.accountId?.value,fields.opportunityId?.value].join('/');
      const selection=basis();
      const incoming=rows('leads').find(l=>l.id===leadId)?.messages?.find(m=>m.id===messageId);
      b.disabled=true;error.textContent='';
      try{
        const result=await api('suggestion',{templateOnly:true,customerId:cId,phase,leadId,messageId,
          accountId:incoming?.accountId||fields.accountId?.value,channel:incoming?.channel||fields.channel?.value,
          opportunityId:incoming?.opportunityId||fields.opportunityId?.value});
        if(!f.isConnected||businessId!==cId||selection!==basis()||original!==fields.text.value)return;
        fields.text.value=result.text;
        fields.text.dispatchEvent(new Event('input',{bubbles:true}));
        const hint=result.salesPlan?.openingHint,notice=f.querySelector('[data-opening-hint]');
        if(notice && hint){
          notice.textContent='同类开场 · '+hint.label+' · 24 小时内'+hint.reason;
          f.addEventListener('input',()=>{notice.textContent='';},{once:true});
        }
        fields.text.focus();
      }catch(err){error.textContent=err.message;}
      finally{b.disabled=false;}
      return;
    }
    if(act==='today-copy'||act==='touch-copy'){
      const f=b.form,text=f.elements.text.value.trim(),error=f.querySelector('.cm-error');
      if(!text){f.elements.text.focus();error.textContent='请先写下回复内容';return;}
      const touch=act==='touch-copy';
      const snapshot=()=>JSON.stringify([...new FormData(f)]);
      const before=snapshot();
      const payload={customerId:businessId,leadId:f.dataset.id,revision:Number(f.elements.revision.value),text,
        ...(touch?{action:'check-touch',channel:f.elements.channel.value,accountId:f.elements.accountId.value,
          opportunityId:f.elements.opportunityId.value,opportunityRevision:Number(f.elements.opportunityRevision.value),
          evidenceVersion:f.elements.evidenceVersion.value,priorId:f.elements.priorId?.value}:
          {action:'check-reply',messageId:f.elements.messageId.value})};
      b.disabled=true;error.textContent='';
      try{
        await api('lead',payload);
        if(!f.isConnected||!f.getClientRects().length||businessId!==payload.customerId)return;
        if(before!==snapshot())throw new Error('草稿已改动，请重新复制');
        await navigator.clipboard.writeText(text);
        ctx.toast('已复制，发送后请登记');
      }catch(err){error.textContent=err.name==='NotAllowedError'?'无法访问剪贴板，请手动复制':err.message;}
      finally{b.disabled=false;}
      return;
    }
    if(act.startsWith('today-')){
      if(busy)return;
      inbox.change(businessId,act,id,()=>{
        const view=opportunityView(data(),businessId,Date.now(),customer());
        const host=document.getElementById('cm-workbench');
        const html=today(view,hub.pendingReplies(view.directory.contacts));
        host.innerHTML=html;
        renderedPanels.set(host,html);
        restore();
      });
      return;
    }
    if(act==='open-scope'){
      ctx.nav('prospecting');
      const form=document.querySelector('#cm-opportunities [data-cm-form=business-scope]');
      form.closest('details').open=true;
      form.elements.areas.focus({preventScroll:true});form.scrollIntoView({block:'center'});return;
    }
    if(act==='scope-suggest'){
      const values=inferBusinessScope(customer(),data());
      for(const key of ['areas','services','excluded'])b.form.elements[key].value=values[key].join('、');
      b.form.elements.areas.focus();return;
    }
    if(act==='manual-content'||act==='manual-start'){
      const {starter,readerQuestion,problemKey,creationPlatform,demandTopicId,demandTopicBasis}=b.form.elements;
      if(!problemKey?.value && readerQuestion?.validity.customError){readerQuestion.reportValidity();return;}
      const question=problemKey?.value?problemKey.selectedOptions[0].textContent:(starter||readerQuestion)?.value.trim();
      const platform=creationPlatform?.value;
      setContentWorkspaceTab('library');openDetails.add(businessId+':production-create');
      ctx.nav('content-home');renderCommerceUI();
      const form=document.querySelector('#content-production [data-cm-form=production-create]');
      if(form){
        form.closest('details').open=true;
        if(!form.elements.title.value || (question && question!==form.elements.title.value && window.confirm('已有未保存的手动标题，替换为本次问题？'))){
          if(platform && [...form.elements.platform.options].some(o=>o.value===platform))form.elements.platform.value=platform;
          if(question){
            const limit=form.elements.platform.value==='公众号'?64:20;
            const title=Array.from(question).slice(0,limit).join('');
            form.elements.title.value=title;
            form.elements.title.setCustomValidity('');
            setDemandSource(form,problemKey?.value?'':demandTopicId?.value,problemKey?.value?'':demandTopicBasis?.value);
            if(title!==question)ctx.toast('已带入问题开头，请核对标题后再建稿');
          }
        }
        form.elements.title.focus();form.scrollIntoView({block:'center'});
      }
      return;
    }
    if(act==='complete-publication'){
      const [packId,platform,index]=JSON.parse(id);
      ctx.openPublication(businessId,packId,platform,index);return;
    }
    if(act.startsWith('hub-')){
      try{
        if(act==='hub-intakes'||act==='hub-connect-results'){
          if(id||act==='hub-connect-results'){setContentWorkspaceTab('library');ctx.nav('content-home');renderCommerceUI();}
          else if(contentWorkspaceTab()!=='library')document.getElementById('content-tab-library')?.click();
          const area=document.querySelector('#cm-content-home .hub-intakes');
          const create=area.querySelector('[data-cm-form="hub-intake"]').closest('details');
          if(act==='hub-connect-results'){
            const connected=area.querySelector('[data-cm-form=hub-receipts]')?.closest('.hub-item');
            if(connected){
              connected.tabIndex=-1;connected.focus({preventScroll:true});connected.scrollIntoView({block:'center'});return;
            }
            create.open=true;
            const select=create.querySelector('[name=kind]');
            if(!create.querySelector('[name=title]').value)select.value='小红书';
            select.focus({preventScroll:true});area.scrollIntoView({block:'start'});return;
          }
          if(id){
            const item=[...area.querySelectorAll('[data-intake-publication]')].find(el=>el.dataset.intakePublication===id);
            if(item){item.tabIndex=-1;item.focus({preventScroll:true});item.scrollIntoView({block:'center'});return;}
            create.querySelector('[name=publicationId]').value=id;create.open=true;
          }else if(!area.querySelector('.hub-item'))create.open=true;
          create.querySelector('summary').focus({preventScroll:true});area.scrollIntoView({block:'start'});return;
        }
        if(act==='hub-directory'){
          const directory=document.getElementById('hub-directory');
          directory.scrollIntoView({block:'start'});directory.querySelector('[data-contact-search]')?.focus({preventScroll:true});return;
        }
        if(act==='hub-focus-grade'||act==='hub-focus-route'){
          if(id!==contactId)return;
          const name=act==='hub-focus-grade'?'qualify-lead':'hub-route';
          const editor=document.querySelector('#cm-conversations .hub-person [data-cm-form="'+name+'"]');
          if(!editor)return;
          const detail=editor.closest('details');
          detail.open=true;openDetails.add(detail.dataset.cmDetail);
          editor.querySelector('select').focus({preventScroll:true});editor.scrollIntoView({block:'center'});return;
        }
        if(act==='hub-copy-contact'){
          const selected=qualificationDirectory(data(),businessId).contacts.get(contactId);
          const value=selected?.lead.messages?.find(m=>m.id===id)?.intake?.contact;
          if(!value||selected.blocked)throw new Error('请重新核对咨询授权');
          const customerId=businessId,leadId=contactId;
          b.disabled=true;
          try{
            await api('lead',{action:'check-contact',customerId,leadId,messageId:id,contact:value,revision:selected.lead.operationRevision||0});
            if(!b.isConnected||!b.getClientRects().length||businessId!==customerId||contactId!==leadId)return;
            await navigator.clipboard.writeText(value);
            ctx.toast('已复制，仅用于回复本次咨询');
          }finally{b.disabled=false;}
          return;
        }
        if(act==='hub-template'||act==='hub-receipt-template'){
          const receipts=act==='hub-receipt-template';
          const content=receipts?'\uFEFF'+Object.values(receiptColumns).join(',')+'\r\n':'\uFEFF事件编号,称呼,联系方式,咨询原文,咨询时间,已授权,渠道用户ID,希望预约时间\r\n';
          const link=document.createElement('a');
          link.href=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
          link.download=receipts?'Harta-跟进回执.csv':'Harta-授权咨询.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);return;
        }
        if(act==='hub-copy'){await navigator.clipboard.writeText(id);ctx.toast('已复制咨询链接');return;}
        if(act==='hub-disable'){
          if(!confirm('停用后，已有链接和回传密钥立即失效，历史咨询保留。确认停用？'))return;
          await api('intake',{customerId:businessId,disable:id});hub.secrets.delete(id);
        }
        hub.click(act,id,businessId);renderCommerceUI();
        if(['hub-days','hub-metric','hub-tab'].includes(act))document.querySelector(`[data-cm="${act}"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
        if(act==='hub-page')document.querySelector('.hub-work')?.scrollIntoView({block:'start'});
      }catch(error){ctx.toast(error.message);}
      return;
    }
    if(act==='write-topic'){await writeSavedTopic(businessId,{id});return;}
    if(act==='observe-problems'){
      const customerId=businessId;b.disabled=true;b.textContent='正在整理已有材料…';
      try{const response=await fetch('/api/problem-observation/discover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId,action:'discover'})}),result=await response.json();if(!response.ok)throw new Error(result.error||'问题整理未完成');ctx.setWorkspace(result.workspace);ctx.toast(result.observation.runs[0]?.result||'已整理');renderCommerceUI();}
      catch(error){ctx.toast(error.message);const status=document.querySelector('#problem-observation-status');if(status)status.textContent=error.message;}finally{b.disabled=false;b.textContent='帮我找值得讲的问题';}return;
    }
    if(act==='observe-collect'){
      const customerId=businessId;b.disabled=true;
      try{const response=await fetch('/api/topic-board',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId,action:'create',kind:'problem',sourceKey:id,bucket:'parked'})}),result=await response.json();if(!response.ok)throw new Error(result.error||'加入选题库失败');ctx.setWorkspace(result.workspace);topicBoardStates.set(customerId,{bucket:'parked',page:0,notice:result.notice||'已保留问题与所选角度，可生成制作稿'});renderCommerceUI();}
      catch(error){ctx.toast(error.message);}finally{b.disabled=false;}return;
    }
    if(act==='observe-search'){try{await navigator.clipboard.writeText(id||'');ctx.toast('观察词已复制；到作品发现搜索并按需读取评论');}catch{ctx.toast('请在作品发现搜索：'+(id||''));}ctx.nav('prospecting');return;}
    if(act.startsWith('topic-board-')||act==='collect-topic'){
      const customerId=businessId,state=topicBoardStates.get(customerId)||{},operation=act.slice('topic-board-'.length);
      if(operation==='reload'){const f=b.closest('[data-cm-form]');try{const response=await fetch('/api/acquisition'),result=await response.json();if(!response.ok)throw new Error(result.error||'重新载入失败');ctx.setWorkspace(result.workspace);drafts.delete(f.dataset.key);f.remove();renderCommerceUI();}catch(error){f.querySelector('.cm-error').textContent=error.message;}return;}
      if(operation==='filter'||operation==='page'){topicBoardStates.set(customerId,{...state,...(operation==='filter'?{bucket:id,page:0}:{page:Math.max(0,Number(id)||0)})});renderCommerceUI();return;}
      if(state.busy)return;
      topicBoardStates.set(customerId,{...state,busy:true,notice:'正在处理选题…'});renderCommerceUI();
      try{const payload=act==='collect-topic'?{action:'create',kind:'pool',sourceKey:id,bucket:'parked'}:{action:operation,id,version:Number(b.dataset.version),basis:b.dataset.basis,bucket:b.dataset.bucket};
        if(operation==='generate-week')payload.selection=(customer()?.topicBoard||[]).filter(p=>p.bucket==='now').map(p=>({id:p.id,basis:p.basis}));
        const response=await fetch(['generate','generate-week','generate-new'].includes(payload.action)?'/api/topic-board/generate':'/api/topic-board',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...payload,customerId})}),result=await response.json();if(!response.ok)throw new Error(result.error||'选题操作未完成');ctx.setWorkspace(result.workspace);
        const results=result.results||[],notice=results.length?results.map(r=>r.error?'未完成：'+r.error+(r.packId?'；制作稿已保留，可打开后重试':''):'制作建议已保存，请打开制作稿核对'+(r.warnings?.length?'；'+r.warnings.join('；'):'')).join('；'):result.notice||'选题安排已保存';
        topicBoardStates.set(customerId,{...state,busy:false,page:0,bucket:results.some(r=>r.packId)?'drafts':act==='collect-topic'?'parked':payload.bucket||state.bucket||'now',notice});
      }catch(error){topicBoardStates.set(customerId,{...state,busy:false,notice:error.message});}finally{renderCommerceUI();}return;
    }
    if(act==='audience-refresh'){
      const f=b.closest('[data-cm-form=account-audience]'),customerId=businessId;if(!f)return;b.disabled=true;
      try{const response=await fetch('/api/acquisition'),result=await response.json();if(!response.ok)throw new Error(result.error||'重新载入失败');if(businessId!==customerId||!f.isConnected){ctx.toast('业务已切换，请回到原业务核对');return;}const current=result.workspace.customers.find(c=>c.id===customerId);if(!current||(result.workspace.acquisition?.accounts||[]).every(a=>a.id!==id||a.customerId!==customerId))throw new Error('账号已不可用，请重新选择');ctx.setWorkspace(result.workspace);f.elements.baseRevision.value=String((current.accountAudience||[]).filter(r=>r.accountId===id).length);const pending=drafts.get(f.dataset.key);if(pending?.values)pending.values.baseRevision=f.elements.baseRevision.value;f.querySelector('.cm-error').textContent='';renderCommerceUI();ctx.toast('已载入最新记录，请核对后再保存');}catch(error){f.querySelector('.cm-error').textContent=error.message;}finally{b.disabled=false;}return;
    }
    if(act==='owned-review-export'){
      const payload={version:1,exportedAt:new Date().toISOString(),business:customer().name,publications:rows('publications').filter(p=>p.origin==='manual_external'),outcomes:customer().accountReviewOutcomes || [],orderLedger:customer().orderLedger||[],orderReviewWindows:customer().orderReviewWindows||[]};
      const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='harta-own-account-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
    }
    if(act==='calendar-month'){calendarMonthOffset=id==='0'?0:Math.max(-119,Math.min(119,calendarMonthOffset+Number(id)));renderCommerceUI();document.querySelector(`[data-cm=calendar-month][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});return;}
    if(act==='calendar-day'){const offset=calendarWeekOffset(id);if(offset===null||offset < -520||offset > 520)return;calendarOffset=offset;renderCommerceUI();document.querySelector(`[data-calendar-day="${CSS.escape(id)}"]`)?.focus();return;}
    if(act==='calendar-week'){calendarOffset=id==='0'?0:Math.max(-520,Math.min(520,calendarOffset+Number(id)));renderCommerceUI();return;}
    if(act==='works-import-cancel'){workImportPreviews.delete(`${businessId}:${id}`);renderCommerceUI();return;}
    if(act==='owned-csv-cancel'){accountCsvPreviews.delete(businessId);renderCommerceUI();return;}
    if(act==='carry-owned-outcome'){
      try{const f=b.closest('form'),snapshot=(customer().accountReviewOutcomes||[]).find(r=>isRealEvidence(r)&&r.publicationId===id&&!beforePublication(r)),pub=rows('publications').find(p=>p.id===id);if(snapshot && (snapshot.publicationVersion||1)!==(pub?.metadataVersion||1))throw new Error('作品信息已更正，请重新核对并手工填写');if(!f)throw new Error('找不到效果表单');const current=Object.fromEntries(new FormData(f));const values=carryOutcome(snapshot,current,{metricPrefix:'metric-'});for(const [key,value] of Object.entries(values)){const el=f.elements.namedItem(key);if(el){el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));}}f.querySelector('.cm-error').textContent='已填入空白项，请核对日期、来源和口径后保存。';}catch(error){ctx.toast(error.message);}return;
    }
    if(act==='filter-targets'||act==='clear-targets'){const input=document.querySelector('#cm-prospecting [data-target-search]'),value=act==='clear-targets'?'':String(input?.value||'').trim().slice(0,200);targetSearches.set(businessId,value);targetSearchDrafts.set(businessId,value);targetPages.set(businessId,0);renderCommerceUI();document.querySelector('#cm-prospecting [data-target-search]')?.focus();return;}
    if(act==='target-page'){const page=Number(id);if(Number.isSafeInteger(page)&&page>=0){targetPages.set(businessId,page);renderCommerceUI();document.querySelector('#cm-prospecting [data-target-search]')?.focus();}return;}
    if(act==='filter-contacts'||act==='clear-contacts'){const input=document.querySelector('#cm-conversations [data-contact-search]'),value=act==='clear-contacts'?'':String(input?.value||'').trim().slice(0,200);contactSearches.set(businessId,value);contactSearchDrafts.set(businessId,value);contactPages.set(businessId,0);renderCommerceUI();document.querySelector('#cm-conversations [data-contact-search]')?.focus();return;}
    if(act==='progress-now'){
      b.closest('form').elements[id].value=followupLocalTime(new Date(),true);return;
    }
    if(['schedule-qualified','progress-sale','progress-renew'].includes(act)){
      const kind=rows('opportunities').some(o=>o.id===id)?'opportunity':'contact-followup';
      const editor=[...document.querySelectorAll('#cm-conversations [data-cm-form]')].find(f=>f.dataset.cmForm===kind && f.dataset.id===id);
      const details=editor?.closest('details');
      if(details){
        details.open=true;openDetails.add(details.dataset.cmDetail);
        if(act==='progress-sale'||act==='progress-renew'){
          editor.elements.stage.value=act==='progress-sale'?'已成交':kind==='opportunity'?'了解需求':'沟通中';
          editor.elements.note.focus();editor.scrollIntoView({block:'center'});return;
        }
        const step=editor.elements.nextStep;
        if(b.dataset.step&&!step.value){step.value=b.dataset.step;step.dispatchEvent(new Event('input',{bubbles:true}));}
        step.focus();editor.scrollIntoView({block:'center'});
      }
      return;
    }
    if(act==='grade-contacts'){
      contactFilters.set(businessId,{grade:id});contactSearches.delete(businessId);contactSearchDrafts.delete(businessId);contactPages.set(businessId,0);opId='';ctx.nav('conversations');renderCommerceUI();return;
    }
    if(act==='contact-page'){const page=Number(id);if(Number.isSafeInteger(page)&&page>=0){contactPages.set(businessId,page);renderCommerceUI();document.querySelector('#cm-conversations [data-contact-search]')?.focus();}return;}
    if(act==='demand-page'){const page=Number(id);if(Number.isSafeInteger(page)&&page>=0){demandPages.set(businessId,page);renderCommerceUI();}return;}
    if(act==='review-measure'){
      const panel=b.closest('.review-decision');
      for(const toggle of panel.querySelectorAll('[data-cm="review-measure"]'))toggle.setAttribute('aria-pressed',String(toggle===b));
      for(const chart of panel.querySelectorAll('[data-measure]'))chart.hidden=chart.dataset.measure!==id;
      return;
    }
    if(act==='review-open-form'){
      if(contentWorkspaceTab()!=='review')ctx.nav('account-review');
      const target=document.querySelector('#content-review [data-cm-detail="'+CSS.escape(businessId+':'+id)+'"]');
      if(target){
        for(let el=target;el;el=el.parentElement.closest('details')){el.open=true;if(el.dataset.cmDetail)openDetails.add(el.dataset.cmDetail);}
        const field=target.querySelector('input:not([type=hidden]),select,textarea');
        (field||target).scrollIntoView({block:'center'});field?.focus({preventScroll:true});
      }
      return;
    }
    if(act==='review-window'){const value=id==='all'?'all':Number(id);if(value==='all'||[7,30,90].includes(value)){reviewWindows.set(businessId,value);renderCommerceUI();document.querySelector(`[data-cm=review-window][data-id="${id}"]`)?.focus({preventScroll:true});}return;}
    if(act==='content-pack-page'){const page=Number(id);if(Number.isSafeInteger(page)&&page>=0){contentPackPages.set(businessId,page);renderCommerceUI();}return;}
    if(act==='reference-page'){const page=Number(id);if(Number.isSafeInteger(page)&&page>=0){referencePages.set(businessId,page);renderCommerceUI();}return;}
    if(act==='followup-page'){const page=Number(id);if(Number.isSafeInteger(page)&&page>=0){followupPages.set(businessId,page);renderCommerceUI();}return;}
    if(act.startsWith('platform-')){
      b.disabled=true;const popup=act==='platform-connect'&&id==='douyin'?window.open('about:blank','_blank'):null;
      if(popup)popup.opener=null;
      try{
        if(act==='platform-connect'){
          clearTimeout(authTimer);
          if(authFlow&&['pending','scanned','exchanging'].includes(authFlow.status))await platformAuthApi('cancel',{id:authFlow.id});
          authFlow=await platformAuthApi('start',{platform:id,customerId:businessId,includeVideos:id==='douyin'&&!!b.closest('.cm-platform-card')?.querySelector('[data-video-scope]')?.checked});
          if(popup)popup.location.replace(authFlow.authorizeUrl);
          authTimer=setTimeout(pollAuth,(authFlow.interval||3)*1000);
        }else if(act==='platform-sync-videos'){const result=await platformAuthApi('sync-videos',{id,cursor:b.dataset.cursor||0});ctx.setWorkspace(result.workspace);if(result.hasMore)douyinVideoCursors.set(id,result.nextCursor);else douyinVideoCursors.delete(id);platformAuth=await platformAuthApi();ctx.toast(`新增 ${result.added} 篇，更新快照 ${result.updated} 篇，待核对 ${result.pending} 篇，跳过 ${result.skipped} 篇${result.hasMore?'；可继续同步下一批':''}`);
        }else if(act==='platform-cancel'){clearTimeout(authTimer);const result=await platformAuthApi('cancel',{id});authFlow={...authFlow,...result};}
        else if(act==='platform-disconnect'){await platformAuthApi('disconnect',{id});await browserRefresh();}
      }catch(e){popup?.close();ctx.toast(e.message);}finally{b.disabled=false;}renderCommerceUI();return;
    }
    if(act.startsWith('execution-')){deliveryTab=act.slice(10);ctx.nav('delivery');renderCommerceUI();return;}
    if(act.startsWith('delivery-')){try{if(act==='delivery-cancel')await deliveryApi('cancel',{jobId:id});if(act==='delivery-pause'){const rule=delivery.rules.find(r=>r.id===id);await deliveryApi('rule',{id,connectionId:rule.connectionId,action:'pause'});}await browserRefresh();}catch(e){ctx.toast(e.message);}return;}
    if(act.startsWith('browser-')){b.disabled=true;try{if(act==='browser-pair')pairing={...await browserApi('pair',{accountId:id}),customerId:businessId};else if(act==='browser-revoke')await browserApi('revoke',{connectionId:id});else if(act==='browser-cancel')await browserApi('cancel',{jobId:id});else if(['browser-contact','browser-message'].includes(act)){contactPreview={...await browserApi('contact',{leadId:act==='browser-contact'?id:contactId,messageId:act==='browser-message'?id:undefined,channel:'私信'}),customerId:businessId};}await browserRefresh();}catch(e){ctx.toast(e.message);}finally{b.disabled=false;}renderCommerceUI();return;}
    if(act==='suggest-manual'){
      const f=b.closest('form'),field=f.querySelector('[name=text]'),before=manualDraftScope(f),cId=businessId,currentLead=contactId;
      b.disabled=true;try{const r=await api('suggestion',{leadId:currentLead,opportunityId:id,accountId:f.querySelector('[name=accountId]').value||undefined,channel:f.querySelector('[name=channel]').value});if(businessId!==cId||contactId!==currentLead||!field.isConnected||manualDraftScope(f)!==before){ctx.toast('草稿已生成，但当前输入已改变，请按最新内容重试');return;}field.value=r.text;stash();ctx.toast(r.basis);}catch(e){ctx.toast(e.message);}finally{b.disabled=false;}return;
    }
    if(['load-topics','topic-page','topic-status','use-topic','skip-topic','reset-topic'].includes(act)){
      const cId=businessId,current=topicPools.get(cId),decision={'use-topic':'use','skip-topic':'skip','reset-topic':'reset'}[act],status=act==='topic-status'?id:(current?.status||'候选'),page=act==='topic-page'?Number(id):decision?(current?.page||0):0;b.disabled=true;
      try{const r=await fetch(decision?'/api/topic-decide':'/api/topic-pool',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,page,status,...(decision?{key:id,action:decision,expectedStatus:current?.status||'候选'}:{})})});const value=await r.json();if(!r.ok)throw new Error(value.error||'选题读取失败');topicPools.set(cId,value.pool);ctx.setWorkspace(value.workspace);if(businessId===cId&&act==='use-topic')await ctx.openContent(cId);renderCommerceUI();}catch(e){ctx.toast(e.message);}finally{b.disabled=false;}return;
    }
    if(['plan-experiment','use-account-suggestion','refresh-account-evidence'].includes(act)){
      const basis=b.closest('[data-review-selection]')?.dataset.reviewSelection;
      const f=basis?[...document.querySelectorAll('#content-review [data-cm-form=account-review-memory]')].find(f=>f.elements.selection.value===basis):
        b.closest('.review-period')?.querySelector('[data-cm-form=account-review-memory]');
      if(!f)return;
      if(act==='plan-experiment')f.closest('details').open=true;
      const selection=JSON.parse(f.elements.selection.value),group=comparableOutcomes(customer(),selection.filterGoal).find(g=>sameReviewGroup(g,selection));
      const error=f.querySelector('.cm-error');
      if(!group){error.textContent='当前对照已不可用，请补充数据后重新查看';return;}
      if(act==='refresh-account-evidence'){f.elements.basis.value=comparisonEvidence(group);error.textContent='';ctx.toast('已按当前对照更新依据，请核对假设后保存');return;}
      if(f.elements.basis.value!==comparisonEvidence(group)){error.textContent='对照数据已变化，请核对新数据，再点击「我已重新核对当前对照」';return;}
      const suggestion=reviewEvidence(customer(),rows('publications')).suggestions(group).find(s=>s.id===id);if(!suggestion)return;
      if(f.elements.text.value.trim() && f.elements.text.value!==suggestion.hypothesis && !window.confirm('替换还没保存的复盘假设？'))return;
      f.elements.text.value=suggestion.hypothesis;error.textContent='';f.elements.text.focus();ctx.toast('已填入待验证建议，修改并保存后才会用于创作');return;
    }
    if(act==='calendar-topics'){document.getElementById('content-tab-ideas')?.click();document.getElementById('topic-board')?.scrollIntoView({block:'start'});return;}
    if(act==='content-tab'){
      if(!['library','schedule','review','ideas'].includes(id))return;
      const previous=document.querySelector('.cm-content-tab-panel:not([hidden])'),bar=document.querySelector('.cm-content-tabs'),scrolled=previous && bar && previous.getBoundingClientRect().top<bar.getBoundingClientRect().bottom-4;
      contentTabs.set(businessId,id);
      const home=document.getElementById('cm-content-home');
      home.querySelector('.creation-tools').hidden=id==='review';
      home.querySelector('h1').textContent=id==='review'?'获客分析':'内容获客';
      document.dispatchEvent(new CustomEvent('harta-content-tab',{detail:id}));
      document.querySelectorAll('[data-content-tab]').forEach(tab=>{const selected=tab.dataset.contentTab===id;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;});
      document.querySelectorAll('.cm-content-tab-panel').forEach(panel=>panel.hidden=panel.id!==`content-panel-${id}`);
      document.getElementById(`content-tab-${id}`)?.focus({preventScroll:true});if(scrolled)document.getElementById(`content-panel-${id}`)?.scrollIntoView({block:'start'});return;
    }
    if(act==='new-business'){openDetails.add(`${businessId}:business-new`);openDetails.add(`${businessId}:business-support`);ctx.nav('workbench');renderCommerceUI();const f=document.querySelector('#cm-workbench [data-cm-form=business]');if(f){const detail=f.closest('[data-cm-detail]');if(detail)detail.open=true;const support=f.closest('.cm-support');if(support)support.open=true;f.scrollIntoView({block:'center'});f.querySelector('input')?.focus();}return;}
    if(act==='read-current'){const key=`${businessId}:collect-${workId?'comments':'works'}-${workId||targetId}`;openDetails.add(key);renderCommerceUI();const detail=[...document.querySelectorAll('#cm-prospecting [data-cm-detail]')].find(d=>d.dataset.cmDetail===key);detail?.scrollIntoView({block:'center',behavior:'smooth'});return;}
    if(act==='discovery-tab'){discoveryTabs.set(businessId,id);renderCommerceUI();return;}
    if(act==='discovery-page'){discoveryPages.set(businessId,Math.max(0,Number(id)||0));renderCommerceUI();document.querySelector('.cm-discovery-heading')?.scrollIntoView({block:'start'});return;}
    if(act==='clear-discovery'){discoveryPages.delete(businessId);discoveryFilters.delete(businessId);drafts.delete(`${businessId}:discovery-filter:`);document.querySelector('#cm-prospecting [data-cm-form=discovery-filter]')?.remove();renderCommerceUI();document.querySelector('#cm-prospecting [data-cm-form=discovery-filter] [name=query]')?.focus({preventScroll:true});return;}
    if(act==='radar-hook-generate'){
      const key=`${businessId}:${id}`,form=b.closest('details')?.querySelector('[data-cm-form=radar-hook]');if(!form||radarHookGenerating.has(key))return;
      const initial=form.elements.text.value,customerId=businessId;radarHookGenerating.add(key);b.disabled=true;
      try{const response=await fetch('/api/radar-hook-generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId,workId:id})}),result=await response.json();if(!response.ok)throw new Error(result.error||'生成失败');
        if(!form.isConnected || businessId!==customerId || form.elements.text.value!==initial)throw new Error('生成期间页面或开头已变化，请重新生成');
        form.elements.text.value=result.hook;form.elements.basis.value=result.basis;form.elements.version.value=String(result.version);radarHookNotices.set(key,result.warnings?.length?result.warnings.join('；'):'AI 建议尚未保存；请修改、核对后保存。');renderCommerceUI();
      }catch(error){ctx.toast(error.message);}finally{radarHookGenerating.delete(key);b.disabled=false;}return;
    }
    if(act==='reference-work'){
      const work=rows('works').find(w=>w.id===id);if(!work)return;
      await ctx.openContent(businessId);
      openDetails.add(`${businessId}:create-content`);openDetails.add(`${businessId}:content-references`);
      restore();
      const f=document.querySelector('#cm-content-scope [data-cm-form=generate]');
      if(f){for(const el of f.querySelectorAll('[name=referenceWorkIds]'))el.checked=el.value===id;if(shortTechnique(work.shortTechnique)){if(f.elements.creationPlatform.value==='朋友圈')f.elements.creationPlatform.value='抖音';f.elements.creationFormat.value='video';}stash();f.scrollIntoView({block:'center'});}
      return;
    }
    if(act==='comment-insights'){if(canLeaveAcquisition())ctx.openLegacy(businessId,'insights');return;}
    if(act==='import-needs'){if(canLeaveAcquisition())ctx.openLegacy(businessId,'import');return;}
    if(act==='raw-signal'){if(canLeaveAcquisition())ctx.openLegacy(businessId,'pending',id);return;}
    if(act==='creation-options'){
      setContentWorkspaceTab('library');
      ctx.nav('content-home');
      const options=document.querySelector('#cm-content-home .studio-creation-entries');
      options.querySelector('[data-cm="content-feed"]').focus({preventScroll:true});
      options.scrollIntoView({block:'center'});
      return;
    }
    if(act==='pending-needs'){
      const ready=opportunityQueue(data(),businessId,Date.now(),customer()).ready;
      if(!hub.selectCandidate(ready,id,businessId)){ctx.toast('需求已变化，请重新查看');renderCommerceUI();return;}
      ctx.nav('prospecting');
      const card=[...document.querySelectorAll('[data-candidate]')].find(el=>el.dataset.candidate===id);
      if(card){
        const verify=card.querySelector('[data-cm-form="hub-verify"]')?.closest('details');
        if(verify){verify.open=true;verify.querySelector('summary').focus({preventScroll:true});}
        card.scrollIntoView({block:'start'});
      }
      return;
    }
    if(act==='public-search'){if(canLeaveAcquisition())ctx.openLegacy(businessId,'search');return;}
    if(act.startsWith('go-')){if(act==='go-content-home')setContentWorkspaceTab('library');ctx.nav(act.slice(3));}
    else if(act==='select-target'){targetId=id;workId='';}
    else if(act==='open-video')workId=id;
    else if(act==='sales-record'){openAcquisitionPage('followup',{lead:id});}
    else if(act==='open-source'){const w=rows('works').find(w=>w.id===id);if(w){workId=id;targetId=w.targetId;ctx.nav('prospecting-archive');const signalId=b.dataset.signal;if(signalId){const comment=[...document.querySelectorAll('#cm-prospecting [data-signal-id]')].find(el=>el.dataset.signalId===signalId);if(comment){comment.scrollIntoView({block:'center'});comment.focus({preventScroll:true});}else ctx.toast('已打开来源作品；原评论当前不可用');}}return;}
    else if(act==='back-videos')workId='';
    else if(act==='comparison-source'){
      const customer=b.closest('[data-growth-customer]')?.dataset.growthCustomer;
      if(!customer||customer!==businessId){ctx.toast('请回到原业务查看资料');return;}
      const option=b.dataset.option,kind=option.slice(0,option.indexOf(':')),optionId=option.slice(option.indexOf(':')+1),recordId=b.dataset.record,field=b.dataset.field;
      const doc=field==='body'?rows('salesDocuments').find(r=>r.id===recordId):null;
      const sku=kind==='sku'?rows('skus').find(r=>r.id===optionId):null;
      const product=rows('products').find(r=>r.id===(sku?.productId||optionId));
      if(!product||(field==='body'&&!doc)){ctx.toast('原记录已移除，制作页保留了引用时的原文');return;}
      editProduct=product.id;editSku=sku?.id||'';
      if(doc){openDetails.add(businessId+':sales-library');openDetails.add(businessId+':document-'+doc.id);}
      ctx.nav('products');restore();
      const formName=doc?'sales-document':sku?'sku':'product';
      const form=[...document.querySelectorAll('#cm-products [data-cm-form]')].find(el=>el.dataset.cmForm===formName&&el.dataset.id===recordId);
      const control=form?.elements.namedItem(field);
      if(control){
        control.focus({preventScroll:true});control.scrollIntoView({block:'center'});
        const lines=control.value.split('\n'),line=Number(b.dataset.line)-1;
        if(lines[line]!==undefined){const offset=lines.slice(0,line).reduce((n,t)=>n+t.length+1,0);control.setSelectionRange(offset,offset+lines[line].length);}
      }
      return;
    }
    else if(act==='select-product'){editProduct=id;editSku='';}
    else if(act==='select-sku'){const s=rows('skus').find(s=>s.id===id);editProduct=s.productId;editSku=id;}
    else if(act==='add-sku'){editProduct=id;editSku='new';}
    else if(act==='new-product')editProduct=editSku='';
    else if(act==='open-publication-review'){contentTabs.set(businessId,'review');openDetails.add(`${businessId}:publication-review-${id}`);ctx.nav('content-home');renderCommerceUI();const item=[...document.querySelectorAll('#cm-content-home [data-cm-detail]')].find(el=>el.dataset.cmDetail===`${businessId}:publication-review-${id}`);if(item){item.open=true;item.scrollIntoView({block:'center'});}return;}
    else if(act==='open-graded-contact'){businessId=b.dataset.business;ctx.setBusiness?.(businessId);selectContact(id);opId='';ctx.nav('conversations');}
    else if(act==='open-contact'||act==='open-contact-history'){
      selectContact(id);opId='';ctx.nav('conversations');
      focusCustomer(b.dataset.message);return;
    }
    else if(act==='select-op')opId=id;
    else if(act==='open-need'){const o=rows('opportunities').find(o=>o.id===id);if(o){opId=o.id;selectContact(o.leadId);ctx.nav('conversations');focusCustomer(b.dataset.message);return;}}
    else if(act==='open-live'){
      const target=liveSources(customer()).find(item=>item.id===id);
      if(!target){ctx.toast('直播场次已变化，请刷新后重试');return;}
      await openLiveProduction(target);return;
    }
    else if(act==='duplicate-live'){
      const cId=businessId;b.disabled=true;
      try {
        const [packId,platform,index,version]=JSON.parse(id);
        const response=await fetch('/api/live-duplicate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:cId,packId,platform,index,version})}),result=await response.json();
        if(!response.ok)throw new Error(result.error||'无法复制直播场次');
        ctx.setWorkspace(result.workspace);if(businessId!==cId){ctx.toast('新直播场次已创建，请回到原业务查看');return;}
        await openLiveProduction({packId:result.packId,platform:result.platform,index:result.index});ctx.toast('已创建新场次，请填写时间并核对脚本');
      }catch(error){ctx.toast(error.message);}finally{b.disabled=false;}return;
    }
    else if(act==='benchmark-groups'){ctx.openLegacy(businessId,'benchmark');return;}
    else if(act==='compare-from-keywords'){
      if(!await ctx.openContent(businessId))return;
      document.querySelector('[data-workspace-view=research]')?.click();
      const filter=document.getElementById('keyword-filter');filter.closest('.workspace-context').open=true;
      filter.focus();filter.scrollIntoView({block:'center'});return;
    }
    else if(act==='keyword-scope'){
      const [type,name]=JSON.parse(id);if(!await ctx.openContent(businessId))return;
      document.querySelector('[data-workspace-view=research]')?.click();
      const panel=document.getElementById('keyword-import-panel');panel.closest('.workspace-context').open=true;panel.open=true;
      const scope=document.getElementById('keyword-scope-type');scope.value=type;scope.dispatchEvent(new Event('change',{bubbles:true}));
      const names=document.getElementById('keyword-scope-name');names.value=[...names.options].some(o=>o.value===name)?name:'__new__';names.dispatchEvent(new Event('change',{bubbles:true}));if(names.value==='__new__')document.getElementById('keyword-scope-new').value=name;
      panel.scrollIntoView({block:'start'});document.getElementById('keyword-files').focus({preventScroll:true});return;
    }
    else if(act==='review-home'){ctx.nav('account-review');return;}
    else if(act==='calendar-home'){setContentWorkspaceTab('schedule');ctx.nav('content-home');return;}
    else if(['content','content-feed','content-platform','start-problem'].includes(act)){
      const cId=businessId;
      const starter=b.closest('#cm-content-home') && contentWorkspaceTab()==='library'
        ? document.querySelector('[data-cm-form=creation-start]') : null;
      const source=act==='start-problem' && reviewedAngles(customer()).find(row=>row.key===id);
      if(!await ctx.openContent(cId) || ctx.getBusiness()!==cId)return;
      openDetails.add(cId+':create-content');
      restore();
      const creation=document.querySelector('#cm-content-scope [data-cm-form=generate]');
      if(creation?.dataset.id!==cId)return;
      const {creationEntry,problemKey,readerQuestion}=creation.elements;
      const prompt=act!=='start-problem' && starter?.elements.starter.value.trim();
      if(act==='start-problem'){
        const option=[...(problemKey?.options||[])].find(o=>o.value===id);
        if(!option?.dataset.basis || option.dataset.basis!==source?.p.angleBasis?.[source.a.id])return ctx.toast('问题依据已变化，请重新选择');
        problemKey.value=id;
      }else if(prompt){
        if(readerQuestion.value.trim() && readerQuestion.value!==prompt && !window.confirm('替换本篇未提交的问题？取消将保留两个问题。'))return;
        if(problemKey)problemKey.value='';
        readerQuestion.value=prompt;
        readerQuestion.setCustomValidity('');
        setDemandSource(creation);
        drafts.delete(starter.dataset.key);
        document.querySelector('[data-cm-form=creation-start]')?.reset();
      }
      if(act==='content-feed'||act==='content-platform')creationEntry.value=act==='content-feed'?'feed':'platform';
      syncCreationForm(creation);
      stash();
      creation.closest('details')?.scrollIntoView({block:'start'});
      (prompt?readerQuestion:creation.querySelector('select')).focus({preventScroll:true});
    }
    else if(['write-product','open-pack','creator-profile','contact-entry','creation-standards'].includes(act)){
      if(!await ctx.openContent(businessId,act==='open-pack'?id:''))return;
      if(act==='open-pack'){openDetails.delete(`${businessId}:create-content`);restore();document.querySelector('[data-workspace-view=content]')?.click();const editor=document.querySelector('[data-production-editor]');if(editor){editor.open=true;editor.scrollIntoView({block:'start'});}}
      if(['creator-profile','contact-entry','creation-standards'].includes(act)){
        document.querySelector('[data-workspace-view=research]')?.click();
        const preferences=document.getElementById('growth-edit-panel'),profile=document.querySelector(act==='creation-standards'?'[data-creation-standards]':'[data-creator-profile]');
        if(preferences)preferences.open=true;if(profile){profile.open=true;profile.scrollIntoView({block:'start'});profile.querySelector('summary')?.focus({preventScroll:true});if(act==='contact-entry'){const entry=profile.querySelector('[name=profile-contactEntry]');entry?.closest('section')?.scrollIntoView({block:'center'});entry?.focus({preventScroll:true});}}return;
      }
      if(act==='write-product'){openDetails.add(`${businessId}:create-content`);openDetails.add(`${businessId}:content-products`);const key=`${businessId}:generate:${businessId}`;drafts.set(key,{values:{},checks:[...document.querySelectorAll('#cm-content-scope input[type=checkbox]')].map(el=>[el.name,el.value,el.name==='productIds'&&el.value===id])});restore();}
    }else if(act==='knowledge'){await ctx.openContent(businessId);document.querySelector('[data-workspace-view=materials]')?.click();}
    else if(act==='reports')ctx.nav('pack');
    else if(act==='new-inquiry')ctx.openLegacy(businessId,'inquiry');
    else if(act==='new-live-inquiry')ctx.openLegacy(businessId,'live-inquiry',id);
    else if(act==='new-publication-inquiry')ctx.openLegacy(businessId,'publication-inquiry',id);
    else if(act==='old-leads')ctx.openLegacyLead(businessId,contactId);
    else if(['legacy','search','accounts'].includes(act))ctx.openLegacy(businessId,act);
    else if(act==='copy-message'){
      const lead=rows('leads').find(l=>l.id===contactId),m=lead.messages.find(m=>m.id===id);b.disabled=true;
      const payload={customerId:businessId,leadId:lead.id,messageId:id};
      try{
        await api('lead',{...payload,action:'check-copy'});
        if(!b.isConnected||!b.getClientRects().length||contactId!==lead.id||businessId!==payload.customerId)return;
        await navigator.clipboard.writeText(m.text);
        await api('lead',{...payload,action:'copy'});
        ctx.toast('已复制，请在平台核对后发送');
      }catch(error){ctx.toast(error.message);}finally{b.disabled=false;}
    }
    renderCommerceUI();
  });
  browserRefresh();renderCommerceUI();if((data().outreachRuns||[]).some(r=>r.status==='running'))refresh();
}
