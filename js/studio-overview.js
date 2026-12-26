import {reviewContextText} from './outcome-context.js';
import {GROWTH_GOALS,METRICS,growthGoal} from './growth.js';
import {latestOutcomes} from './creator-review.js';
import {opportunities} from './opportunity-queue.js';
import {businessResults} from './business-results.js';
import {isRealEvidence} from './evidence-kind.js';
import {pendingPublicationLinks} from './acquisition.js';
import {packAsSent} from './pack-edits.js';
import {calendarItems,calendarWeek,weeklyCalendarCoverage,weeklyJobSuggestion} from './content-calendar.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const action=(name,label,id='',primary=false)=>`<button type="button" class="btn ${primary?'':'ghost'}" data-cm="${name}" data-id="${esc(id)}">${label}</button>`;
export function studioPackPreview(customerId,pack){
  const entry=Object.entries(packAsSent(pack).shells||{}).find(([,items])=>items?.length);
  const platform=entry?.[0]||'',post=entry?.[1]?.[0]||{},bundle=pack.productionAssets?.[`${platform}|0`];
  const image=bundle?.images?.find(i=>i.name==='cover.png')||bundle?.images?.find(i=>i.name.startsWith('page-'));
  const url=image?'/api/production-assets?'+new URLSearchParams({customerId,packId:pack.id,platform,index:'0',bundleId:bundle.id,name:image.name}):'';
  return {title:post.title||pack.title||'未命名作品',platform,url};
}
export function studioAcquisitionOverview(customer,acquisition={},contentStates={},signals=opportunities(acquisition,customer.id,Date.now(),customer).ready,r=businessResults(acquisition,customer.id,signals.length)){
  const id=customer.id;
  const unlinked=pendingPublicationLinks(customer,acquisition,contentStates);
  const marks=unlinked.length?`<details class="studio-marked-posts"><summary>已标记，待补链接 ${unlinked.length}</summary>
    ${unlinked.map(p=>`<div class="topic-row"><strong>${esc(p.platform)} · ${esc(p.title)}</strong>${action('complete-publication','补登记链接',p.key)}</div>`).join('')}</details>`:'';
  const packs=(customer.drops||[]).filter(isRealEvidence),recent=packs.slice(0,2);
  const goal=growthGoal(customer),metrics=GROWTH_GOALS[goal].metrics||[GROWTH_GOALS[goal].metric];
  const observations=latestOutcomes(customer).map(item=>item.row).filter(row=>row.goal===goal&&row.start&&row.end&&metrics.some(m=>Number.isFinite(row.metrics?.[m]))).sort((a,b)=>b.end.localeCompare(a.end)||String(b.recordedAt||'').localeCompare(String(a.recordedAt||'')));
  const result=observations[0];
  const outcome=result?`<details><summary>${esc(metrics.map(m=>METRICS[m]+' '+(result.metrics[m]??'未登记')).join(' · '))} · ${esc(result.start)} 至 ${esc(result.end)}</summary>
    <p class="studio-outcome-source">${esc([result.content?.title,result.platform,result.accountName||'账号未登记',result.source||'来源未登记',reviewContextText(result)].filter(Boolean).join(' · '))}</p></details>`:'';
  const coverage=weeklyCalendarCoverage(calendarItems(customer,contentStates).items,calendarWeek()),scheduled=coverage.reduce((sum,row)=>sum+row.image+row.video+row.article+row.live+row.unknown,0);
  const summary=(path,name,total)=>`<div class="hub-lane-total">
    <span>当前有效 <b>${path.qualified}</b></span>
    <span>${name} <b>${total}</b></span>
    ${path.contacted?`<span>已联系 <b>${path.contacted}</b></span>`:''}
    ${path.pendingReply?`<span>待回复 <b>${path.pendingReply}</b></span>`:''}
  </div>`;
  const exceptions=[r.overlapContacts&&`两路重叠 ${r.overlapContacts} 位`,r.paths.unknown.contacts&&`来源未明 ${r.paths.unknown.contacts} 位`].filter(Boolean);
  return `${exceptions.length?`<p class="studio-evidence-scope">${exceptions.join(' · ')}</p>`:''}
  <section class="studio-paths" aria-label="两条获客主线">
    <article class="studio-lane studio-lane-active">
      <header><h2>主动找客</h2><span class="studio-path-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg></span></header>
      ${summary(r.paths.active,'待核实',signals.length)}
      <div class="studio-demand-list">${signals.slice(0,2).map(s=>`<div class="studio-demand"><span>${esc([s.platform||'平台待核实',s.reason].filter(Boolean).join(' · '))}</span><blockquote>${esc(String(s.text||'原文待补充').slice(0,80))}</blockquote>${action('pending-needs','核实需求',s.id)}</div>`).join('')}</div>
      <footer>${action('go-prospecting','搜索作品与需求','',true)}${action('import-needs','导入需求')}</footer>
    </article>
    <article class="studio-lane studio-lane-content">
      <header><h2>内容获客</h2><span class="studio-path-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/></svg></span></header>
      ${summary(r.paths.content,'已登记版本',r.published)}
      ${marks}
      ${outcome}
      ${(customer.demandTopics||[]).filter(t=>t.title&&!packs.some(p=>p.origin?.readerQuestion===t.title)).slice(0,1).map(t=>`<div class="studio-topic"><h3>可用选题</h3><div class="topic-row"><strong>${esc(t.title)}</strong>${action('write-topic','用这条创作',t.id)}</div></div>`).join('')}
      <div class="studio-recent-works">${recent.map(p=>{const preview=studioPackPreview(id,p);return `<button type="button" class="studio-work" data-cm="open-pack" data-id="${esc(p.id)}">${preview.url?`<img src="${esc(preview.url)}" width="60" height="80" alt="${esc(preview.title)}的已保存素材">`:'<span class="studio-no-cover" aria-hidden="true">文稿</span>'}<span><strong>${esc(preview.title)}</strong><small>${esc(preview.platform||'平台待选择')}</small></span><span aria-hidden="true">↗</span></button>`;}).join('')}</div>
      ${scheduled?`<section class="studio-week-plan" aria-label="本周内容安排">${esc(weeklyJobSuggestion(coverage))}</section>`:''}
      <footer>${action('go-content-home','内容库与创作','',true)}${action('calendar-home','查看排期')}</footer>
    </article>
  </section>`;
}
export function studioCreationEntrances(){
  return `<section class="studio-creation-entries" aria-label="选择创作入口">
    <button type="button" class="studio-entry" data-cm="content-feed"><span class="studio-entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg></span><span><strong>信息流内容创作</strong><small>付费投放 · 自然推荐 · 兼用</small></span><span aria-hidden="true">→</span></button>
    <button type="button" class="studio-entry" data-cm="content-platform"><span class="studio-entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/></svg></span><span><strong>小红书 / 抖音内容创作</strong></span><span aria-hidden="true">→</span></button>
  </section>`;
}
