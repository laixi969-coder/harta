import { accountReviewSuggestions, reviewExperiment } from './account-review-suggestions.js';
import { filterReviewWindows } from './account-review-window.js';
import { latestOutcomes, publicationVersionChanged } from './creator-review.js';
import { isRealEvidence } from './evidence-kind.js';
import { comparisonKey, reportingDay, trafficSources, workFormats } from './outcome-context.js';
import { GROWTH_GOALS, METRICS } from './growth-metrics.js';

// An exact measurement period alone does not make two posts the same age.
// Resolve the publication version and reporting calendar for each snapshot.
export function reviewEvidence(customer, publications) {
  const published=new Map(publications.filter(p=>p.customerId===customer.id && p.status==='published' && isRealEvidence(p)).map(p=>[p.id,p]));
  const shops=new Map((customer.orderLedger||[]).map(o=>['ledger:'+o.shop,o.timeZone]));
  const byId=new Map();
  for(const {row,identity} of latestOutcomes(customer,{includeSuperseded:true})){
    const pub=published.get(row.publicationId);
    if(!pub || !row.accountId || !row.start || !row.end)continue;
    const zone=(row.seriesId?shops.get(row.seriesId):row.timeZone)||'Asia/Shanghai';
    const posted=Number.isFinite(Date.parse(pub.publishedAt))?reportingDay(pub.publishedAt,zone):'';
    const stale=row.publicationSuperseded || row.publicationUnavailable || pub.accountId!==row.accountId || pub.platform!==row.platform || publicationVersionChanged(row,pub);
    const context=comparisonKey(row);
    const cohort=!stale && posted && posted<=row.end && row.source && context ? JSON.stringify([context,zone,posted]) : '';
    byId.set(identity,{...row,posted,zone,stale,cohort,pub});
  }
  const canAdopt=group=>!group.pendingAttribution &&
    new Set(group.rows.map(r=>r.outcomeId)).size===group.rows.length &&
    new Set(group.rows.map(r=>r.publicationId)).size===group.rows.length &&
    group.rows.every(r=>{
      const current=byId.get(r.id);
      return current && !current.stale && current.posted && current.posted<=group.end && current.source &&
        current.id && current.id===r.outcomeId && current.publicationId===r.publicationId;
    });
  return {published,rows:[...byId.values()],canAdopt,suggestions:group=>accountReviewSuggestions(group,r=>byId.get(r.id)?.cohort)};
}

const title=row=>row.content?.title||row.content?.cover||'未命名作品';
const definition=key=>['qualifiedLeads','orders'].includes(key);
const primary=row=>GROWTH_GOALS[row.goal]?.metric;
const measures=row=>GROWTH_GOALS[row.goal]?.metrics||[primary(row)];
function missing(row){
  if(row.stale)return '作品信息已更正，请按当前版本核对效果';
  if(!row.posted)return '缺少发布时间';
  if(!primary(row))return '缺少发布目标';
  const items=[];
  if(!row.source)items.push('统计来源');
  const flow=['natural','paid'].includes(row.trafficSource);
  if(!flow)items.push('自然或付费流量');
  if(!row.workFormat)items.push('作品形式');
  if(!row.offer?.trim() || (flow && row.workFormat && !comparisonKey(row)))items.push('产品或服务');
  for(const key of measures(row)){
    if(!Number.isFinite(row.metrics?.[key]))items.push(METRICS[key]);
    if(definition(key)&&!row.criteria?.trim())items.push(key==='orders'?'订单归因口径':'客资去重口径');
  }
  return items.length?'待补 '+items.join('、'):'';
}

// The result is a single, editable experiment, or the concrete observation
// that prevents one. Never invent a second sample, spend or denominator.
export function reviewDecision(evidence, groups, focus, days, spend=[]) {
  const rows=filterReviewWindows(evidence.rows.filter(r=>!focus||r.goal===focus),days)
    .sort((a,b)=>b.end.localeCompare(a.end));
  if(!rows.length){
    if(days!=='all')return null;
    const pub=[...evidence.published.values()].filter(p=>!focus||p.goal===focus)
      .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))[0];
    return pub?{pub,issue:'还没有这篇作品的效果记录'}:null;
  }
  const samples=new Map(rows.map(r=>[r.id,r]));
  for(const group of [...groups].sort((a,b)=>b.end.localeCompare(a.end))){
    const trial=reviewExperiment(group,evidence.suggestions(group));
    if(!trial || group.pendingAttribution)continue;
    const sample=trial.evidenceIds.map(id=>samples.get(id));
    if(sample.length<2 || sample.some((r,i)=>!r||missing(r)||r.publicationId!==trial.publicationIds[i] ||
      r.accountId!==group.accountId||r.platform!==group.platform||r.start!==group.start||r.end!==group.end||(r.seriesId||'')!==group.seriesId))continue;
    const row=sample[0],metric=primary(row);
    if(!['views','dual','leads','shares','orders'].includes(trial.id.split(':')[0]))continue;
    const keys=[...new Set([metric,'qualifiedLeads','views'])].filter(k=>
      sample.every(r=>Number.isFinite(r.metrics[k])) && (!definition(k) ||
      (row.criteria?.trim() && sample.every(r=>r.criteria?.trim()===row.criteria.trim()))));
    if(keys[0]!==metric)continue;
    const minutes=new Map();
    for(const x of spend){
      if(x.customerId!==row.pub.customerId||!isRealEvidence(x)||!Number.isFinite(x.minutes)||!Number.isFinite(Date.parse(x.at)))continue;
      const day=reportingDay(x.at,row.zone);
      if(day>=row.start && day<=row.end)minutes.set(x.sourceKey,(minutes.get(x.sourceKey)||0)+x.minutes);
    }
    const result=sample.map(r=>({...r,minutes:minutes.get('p:'+r.publicationId)??null}));
    return {group,trial,keys,sample:result,row,canEdit:group.rows.length<=200 && evidence.canAdopt(group)};
  }
  const first=rows[0],peers=rows.filter(r=>r.accountId===first.accountId && r.platform===first.platform &&
    r.start===first.start && r.end===first.end && r.seriesId===first.seriesId && r.publicationId!==first.publicationId);
  const row=[first,...peers].find(r=>missing(r))||first;
  let issue=missing(row);
  if(!issue){
    if(!peers.length && !first.seriesId){
      const pub=[...evidence.published.values()].find(p=>p.id!==first.publicationId && p.accountId===first.accountId && p.platform===first.platform &&
        p.goal===first.goal && p.origin==='manual_external' && Number.isFinite(Date.parse(p.publishedAt)) && reportingDay(p.publishedAt,first.zone)===first.posted);
      if(pub)return {pub,issue:'还缺同窗口的效果记录（'+first.start+' 至 '+first.end+'）'};
    }
    const differences=[['goal','发布目标'],['offer','产品或服务'],['workFormat','作品形式'],['trafficSource','实际流量来源'],
      ['zone','统计时区'],['posted','发布后的观察天数'],...(definition(primary(row))?[['criteria','统计口径']]:[])];
    const mismatch=differences.filter(([key])=>peers.some(p=>p[key]!==row[key])).map(([,label])=>label);
    issue=mismatch.length?mismatch.join('、')+'不同，暂不比较':'还缺另一篇同账号、同条件、同窗口的作品';
    if(groups.some(g=>g.pendingAttribution && g.rows.some(r=>r.outcomeId===row.id)))issue='还有订单来源待确认，先核对订单归属';
  }
  return {row,pub:row.pub,issue,canUpdate:Boolean(missing(row))};
}

const label={qualifiedLeads:'有效客资',views:'阅读 / 播放',shares:'分享',orders:'归因订单'};
const unit={qualifiedLeads:'人',views:'次',shares:'次',orders:'笔'};
const number=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:2});
const amount=(n,unit)=>Number.isFinite(n)?number(n)+unit:'未记';
export function reviewDecisionPanel(decision,{esc,button,selection}){
  if(!decision)return '';
  const {group,trial,keys,sample,row,pub,issue,canUpdate}=decision;
  if(issue){
    const key=primary(row||pub),value=row?.metrics?.[key];
    const manual=pub.origin==='manual_external';
    const action=row?.seriesId?button('review-open-form','核对订单','orders-review'):
      !manual?button('review-open-form','导入效果记录','owned-csv'):!row||canUpdate?button('review-open-form','补录这篇效果','owned-metrics:'+pub.id,true):
      button('review-open-form','登记另一篇作品','owned-import');
    return `<section class="review-gap" aria-label="复盘待核实"><div>
      <small>${esc([pub.accountName,pub.platform,row&&row.start+' 至 '+row.end].filter(Boolean).join(' · '))}</small>
      <h3>${esc(title(row||pub))}${Number.isFinite(value)?' · '+label[key]+' '+number(value)+unit[key]:''}</h3>
      <p>${esc(issue)}</p></div>${action}</section>`;
  }
  const scope=[group.accountName,group.platform,workFormats[row.workFormat],trafficSources[row.trafficSource],group.seriesId?'订单对账':''].filter(Boolean).join(' · ');
  const tabs=keys.map((key,i)=>`<button type="button" data-cm="review-measure" data-id="${key}" aria-pressed="${!i}">${label[key]}</button>`).join('');
  const chart=(key,i)=>{
    const max=Math.max(...sample.map(r=>r.metrics[key]));
    const item=r=>`<li><div><strong>${esc(title(r))}</strong><b>${number(r.metrics[key])} ${unit[key]}</b></div>
      <span aria-hidden="true"><i style="width:${max?r.metrics[key]/max*100:0}%"></i></span>
      <small>${[...keys.filter(k=>k!==key).map(k=>label[k]+' '+number(r.metrics[k])+unit[k]),
        ...(key==='orders'?['退款 '+amount(r.metrics.refunds,' 元')]:[]),
        '制作成本 '+amount(r.metrics.cost,' 元'),'登记用时 '+amount(r.minutes,' 分钟')].join(' · ')}</small></li>`;
    return `<div data-measure="${key}" ${i?'hidden':''}><ul>${sample.slice(0,3).map(item).join('')}</ul>
      ${sample.length>3?`<details><summary>另 ${sample.length-3} 篇</summary><ul>${sample.slice(3).map(item).join('')}</ul></details>`:''}</div>`;
  };
  const canEdit=decision.canEdit;
  const audience=keys.includes('views')&&sample.some(r=>!r.audienceEvidence)?' · 目标人群待验证':'';
  const leading=key=>{
    const max=Math.max(...sample.map(r=>r.metrics[key])),leaders=sample.filter(r=>r.metrics[key]===max);
    return leaders.length===1?leaders[0]:null;
  };
  const views=keys.includes('views')&&leading('views'),leads=keys.includes('qualifiedLeads')&&leading('qualifiedLeads');
  const split=views&&leads&&views!==leads;
  const day=date=>Math.max(1,Math.round((Date.parse(date)-Date.parse(row.posted))/86400000)+1);
  return `<section class="review-decision" aria-label="作品对照与下一步" data-review-selection="${esc(selection(group))}">
    <div><small>${esc(scope)}${audience}</small><h3>${esc(row.offer)} · ${esc(GROWTH_GOALS[row.goal].label)}</h3>
      <div class="review-measures" role="group" aria-label="同一组作品的指标">${tabs}</div>
      ${keys.map(chart).join('')}
      <details><summary>口径与来源</summary><p>${esc(group.start)} 至 ${esc(group.end)} · ${esc(row.zone)}</p>
      ${keys.some(definition)?'<p>'+esc(row.criteria)+'</p>':''}
      ${sample.map(r=>'<p>'+esc(title(r))+' · '+esc([...new Set(keys.map(k=>r.metricSources?.[k]||r.source))].join(' / '))+'</p>').join('')}</details>
    </div>
    <aside><small>${sample.length} 篇 · 发布第 ${day(row.start)} 至 ${day(row.end)} 天</small>
      <h3>${split?(row.workFormat==='video'?'播放':'阅读')+'和有效客资的领先作品不同':'下次只试一件事'}</h3><p>${esc(trial.hypothesis)}</p>
      <small>本次仅供试验，不能判断原因。</small>
      ${canEdit?button('plan-experiment','编辑下次试验',trial.id,true):''}
    </aside></section>`;
}
