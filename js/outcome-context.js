// Measured distribution belongs to a particular reporting window. Never
// promote a plan, a filename or an unlinked historical note to evidence.
export const trafficSources = {natural:'自然流量',paid:'付费流量',mixed:'混合流量'};
export const workFormats = {image:'图文',video:'短视频',article:'文章',live:'直播'};

// Reports use calendar dates. Persist the reporting zone so that a later
// review in another browser or on a UTC server reaches the same result.
let calendar, calendarZone;
export function reportingDay(instant, timeZone='Asia/Shanghai') {
  if (typeof timeZone!=='string' || !timeZone || timeZone.length>100) throw new Error('请核对统计时区');
  if (timeZone!==calendarZone) {
    try { calendar=new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}); }
    catch { throw new Error('请核对统计时区'); }
    calendarZone=timeZone;
  }
  return calendar.format(new Date(instant));
}
export function beforePublication(row, publishedAt=row?.publishedAt) {
  if (!row?.end || !publishedAt) return false;
  return !Number.isFinite(Date.parse(publishedAt)) || row.end < reportingDay(publishedAt,row.timeZone);
}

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
