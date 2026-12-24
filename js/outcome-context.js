// Measured distribution belongs to a particular reporting window. Never
// promote a plan, a filename or an unlinked historical note to evidence.
export const trafficSources = {natural:'自然流量',paid:'付费流量',mixed:'混合流量'};
export const workFormats = {image:'图文',video:'短视频',article:'文章',live:'直播'};

export function outcomeContext(row) {
  const context = {};
  for (const [key, choices] of [['trafficSource',trafficSources],['workFormat',workFormats]]) {
    const value = row[key];
    if (value == null || value === '') continue;
    if (typeof value !== 'string' || !Object.hasOwn(choices,value)) throw new Error('请核对实际流量来源和作品形式');
    context[key] = value;
  }
  for (const [key,limit] of [['offer',100],['audienceEvidence',300]]) {
    const value = row[key];
    if (value == null) continue;
    if (typeof value !== 'string' || value.length>limit) throw new Error('请核对产品或服务名称与目标人群依据的长度');
    if (value.trim()) context[key] = value.trim();
  }
  return context;
}

export function comparisonKey(row) {
  if (!['natural','paid'].includes(row.trafficSource) || !Object.hasOwn(workFormats,row.workFormat) ||
      !row.goal || !row.offer?.trim() || /^(未知|不详|未核实|待确认|待核实|不确定|混合|多种|[-—/]+)$/.test(row.offer.trim())) return '';
  return JSON.stringify([row.goal,row.trafficSource,row.workFormat,row.offer.trim()]);
}

export function reviewContextText(row) {
  const audience = ['reach','reach_leads'].includes(row.goal) && (row.views!=null || row.metrics?.views!=null);
  return [trafficSources[row.trafficSource] || '流量来源待核实',workFormats[row.workFormat],row.offer,
    row.audienceEvidence || (audience?'目标人群待验证':'')].filter(Boolean).join(' · ');
}
