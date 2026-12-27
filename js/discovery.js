import { assessSavedSignal } from './demand-assessment.js';
import { isRealEvidence } from './evidence-kind.js';
import { demandLanguage, demandTime } from './demand-rules.js';
// Shared presentation rules: counts describe saved evidence, never conversion probability.
export function demandEvidence(signal, now = Date.now(), work, thread = []) {
  const text = String(signal.text || '');
  const { ageDays, recent: inWindow } = demandTime(signal.publishedAt, now);
  const assessment = assessSavedSignal(signal, work, thread, now);
  const excluded = !isRealEvidence(signal) || signal.isAuthorReply || signal.status === 'excluded';
  const blocked = assessment.stage === 'restricted' || assessment.stage === 'resolved' || Boolean(work?.authorId && work.authorId === signal.authorId);
  if (assessment.exclusions.length) return {ageDays, recent:false, excerpt:'', reason:assessment.reason, blocked};
  const match = assessment.inquiry ? [text] : demandLanguage(text).demand;
  const recent = !excluded && Boolean(match) && inWindow;
  return { ageDays, recent, excerpt: excluded ? '' : match?.[0] || '', reason: excluded ? '演示数据、作者回复、已排除或已解决／推广表达' : !match ? '未识别明确需求表达' : ageDays === null ? '有需求表达，时间待核实' : !recent ? '有需求表达，已超过近 7 天' : `近 7 天原文包含「${match[0]}」，业务适配待核实` };
}

export function recentDemandQueue(signals = [],customerId,now=Date.now(),works=null) {
  const byId = new Map((works || []).filter(w=>w.customerId===customerId && isRealEvidence(w)).map(w=>[w.id,w]));
  const threads = new Map();
  for(const s of signals) {
    if(s.customerId!==customerId || !s.workId)continue;
    if(!threads.has(s.workId))threads.set(s.workId,[]);
    threads.get(s.workId).push(s);
  }
  return [...threads].flatMap(([id,thread])=> {
    const work=byId.get(id);
    if(works && !work)return [];
    return thread.filter(s=>demandTime(s.publishedAt,now).recent && demandEvidence(s,now,work,thread).recent);
  })
    .sort((a,b)=>Number(Boolean(a.leadId))-Number(Boolean(b.leadId)) || b.publishedAt.localeCompare(a.publishedAt));
}

export function discoveryWorks(works, signals, filters = {}, now = Date.now()) {
  const query = String(filters.query || '').trim().toLowerCase();
  return works.filter(work=>!work.owned).map(work => {
    const evidence = signals.filter(s => s.workId === work.id && s.customerId === work.customerId && isRealEvidence(s));
    const recent = evidence.filter(s => demandTime(s.publishedAt,now).recent && demandEvidence(s, now, work, evidence).recent);
    const metrics = work.metrics;
    const engagement = metrics && [metrics.likes, metrics.comments, metrics.saves].some(v => Number.isFinite(v))
      ? [metrics.likes, metrics.comments, metrics.saves].reduce((n,v) => n + (Number.isFinite(v) ? v : 0), 0) : null;
    return { ...work, savedComments: evidence.length, recentDemand: recent.length, engagement };
  }).filter(w => (filters.archive==='all'||!!w.organization?.archived===(filters.archive==='archived')) && (!query || `${w.title} ${w.description || ''} ${w.authorName || ''}`.toLowerCase().includes(query))
    && (!filters.platform || w.platform === filters.platform)
    && (!filters.type || w.type === filters.type)
    && (filters.sort !== 'demand' || w.recentDemand > 0))
    .sort((a,b) => filters.sort === 'popular' ? (b.engagement ?? -1) - (a.engagement ?? -1)
      : filters.sort === 'demand' ? b.recentDemand - a.recentDemand
      : (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
}
