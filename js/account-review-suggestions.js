import {comparisonKey,reviewContextText} from './outcome-context.js';
// Descriptive comparisons of user-reported observations, never causal scores.
// The caller supplies one exact account/platform/window from comparableOutcomes.
const byGoal = {reach:['views','completion'],spread:['shares'],leads:['leads'],reach_leads:['dual','leads','views','completion'],sales:['orders','revenue','refunds']};

// A single goal can differ from the metric with the most observations.
export function reviewExperiment(group, suggestions) {
  const goals = new Set(group.rows.filter(comparisonKey).map(row=>row.goal));
  const goal = group.filterGoal || (goals.size===1 ? [...goals][0] : '');
  if(!goal && goals.size>1)return null;
  const preferred = byGoal[goal] || ['dual'];
  for(const metric of preferred) {
    const choice = suggestions.find(s=>s.id.split(':')[0]===metric);
    if(choice) return choice;
  }
  return goal ? null : suggestions[0] || null;
}

export function accountReviewSuggestions(group, cohortKey=comparisonKey) {
  if (!group?.accountId || !group.platform || !group.start || !group.end) return [];
  const rows=group.rows || [];
  // Ambiguous duplicated publications are not independent samples.
  const counts=new Map(),observations=new Map();
  for(const row of rows) {
    counts.set(row.publicationId,(counts.get(row.publicationId)||0)+1);
    observations.set(row.outcomeId,(observations.get(row.outcomeId)||0)+1);
  }
  const sample=rows.filter(row=>row.publicationId && counts.get(row.publicationId)===1 && row.outcomeId && observations.get(row.outcomeId)===1);
  const cohorts=new Map();
  for(const row of sample) {
    const key=cohortKey(row);
    if(!key || (group.filterGoal && row.goal!==group.filterGoal))continue;
    if(!cohorts.has(key))cohorts.set(key,[]);
    cohorts.get(key).push(row);
  }
  const eligible=[...cohorts.values()].filter(rows=>rows.length>=2);
  return eligible.flatMap((rows,i)=>compareCohort(group,rows).map(s=>({
    ...s, id:eligible.length>1 ? s.id+':cohort-'+i : s.id,
    observation:reviewContextText({...rows[0],audienceEvidence:'',views:null})+' · '+s.observation
  })));
}

function compareCohort(group,sample) {
  const suggestions=[];
  const valid=(row,key)=>Number.isFinite(row[key]) && row[key]>=0 && (key!=='completionRate' || row[key]<=100);
  const title=row=>`《${String(row.title || '未命名作品').slice(0,100)}》`;
  const compare=(key,eligible,label,id,next)=>{
    const list=eligible.filter(row=>valid(row,key)).sort((a,b)=>b[key]-a[key] || a.publicationId.localeCompare(b.publicationId));
    if(list.length<2)return null;
    const high=list[0],low=list.at(-1);
    const observation=high[key]===low[key]
      ? `${list.length} 篇已记录作品的${label}均为 ${high[key]}${key==='completionRate'?'%':''}，目前无法据此区分表现。`
      : `同一统计窗口，${title(high)}的${label}为 ${high[key]}${key==='completionRate'?'%':''}，${title(low)}为 ${low[key]}${key==='completionRate'?'%':''}；这是记录差异，不代表原因。`;
    const hypothesis=high[key]===low[key]
      ? `先核对这 ${list.length} 篇作品的${label}是否完整、口径一致，再补录下一统计窗口；暂不把任一作品的写法认定为有效规律。`
      : next(high,low);
    suggestions.push({id,label,observation,hypothesis,evidenceIds:list.map(row=>row.outcomeId),publicationIds:list.map(row=>row.publicationId)});
    return {list,high,low};
  };
  const views=compare('views',sample,'阅读 / 播放','views',(high,low)=>`下一篇先对照${title(high)}与${title(low)}的选题和开头，只调整其中一项；在同账号、同口径窗口记录阅读 / 播放及有效客资，验证差异是否重现。`);
  const criteria=[...new Set(sample.filter(row=>valid(row,'qualifiedLeads') && row.criteria?.trim()).map(row=>row.criteria.trim()))].sort();
  for(const definition of criteria) {
    const criterion=definition.length>160?definition.slice(0,157)+'…':definition;
    const leads=compare('qualifiedLeads',sample.filter(row=>row.criteria?.trim()===definition),`有效客资（${criterion}）`,`leads:${definition}`,(high,low)=>`下一篇核对${title(high)}与${title(low)}的受众、业务证据和咨询入口，只修改一个承接问题；继续按「${criterion}」记录有效客资，同时记录阅读 / 播放，不把数量差异当作转化率。`);
    if(!views || !leads)continue;
    // Compare both metrics on exactly the same observed posts, including the
    // non-leading ones. Other criteria and partial observations stay separate.
    const paired=views.list.filter(r=>valid(r,'qualifiedLeads') && r.criteria?.trim()===definition);
    if(paired.length<2)continue;
    const reach=paired[0],lead=paired.reduce((a,b)=>a.qualifiedLeads>b.qualifiedLeads?a:b);
    if(reach===lead || reach.views===paired[1].views || paired.some(r=>r!==lead && r.qualifiedLeads===lead.qualifiedLeads))continue;
    suggestions.push({id:`dual:${definition}`,label:'流量与客资分开看',observation:`${title(reach)}的阅读 / 播放较高（${reach.views}），${title(lead)}的有效客资较高（${lead.qualifiedLeads}，${criterion}）；两项目标的领先作品不同。`,hypothesis:`下一篇同时记录流量和有效客资，先对照${title(reach)}与${title(lead)}的受众及咨询入口，只验证一个改动；保留「${criterion}」口径，不用总播放量代替获客效果。`,evidenceIds:paired.map(r=>r.outcomeId),publicationIds:paired.map(r=>r.publicationId)});
  }
  compare('shares',sample,'分享次数','shares',(high,low)=>`下一篇对照${title(high)}和${title(low)}的读者收获，试着只调整一处值得转给别人的内容，再看同窗口的分享次数。`);
  const salesDefinitions = new Set(sample.filter(row=>
    ['orders','revenue','refunds'].some(key=>valid(row,key)) && row.criteria?.trim()).map(row=>row.criteria.trim()));
  for(const definition of salesDefinitions) {
    const matched=sample.filter(row=>row.criteria?.trim()===definition);
    for(const [key,label] of [['orders','归因订单数'],['revenue','销售额（元）'],['refunds','退款金额（元）']]) {
      compare(key,matched,label,key+':'+definition,(high,low)=>`核对${title(high)}和${title(low)}的产品、价格与售后条件，下一篇只修改一项购买说明，按同一归因口径核对订单与退款。`);
    }
  }
  if(sample[0].workFormat==='video')compare('completionRate',sample,'平台完播率','completion',(high,low)=>`下一条视频仅调整开头的信息顺序，正文与时长尽量保持可比；发布后核对平台完播率定义，在同账号同窗口记录完播率与阅读 / 播放，验证是否改善。现有数据不能判断观众在哪一秒离开。`);
  const allowed=byGoal[group.filterGoal];
  return allowed?suggestions.filter(s=>allowed.includes(s.id.split(':')[0])):suggestions;
}
