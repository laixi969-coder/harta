import { followupBasis, followupProgress } from '../js/followup-progress.js';
import { qualificationDirectory } from '../js/lead-qualification.js';
import { channelEntry, contactIdentity, leadMarketingBlocked } from '../js/contact-boundaries.js';
import { commentTime, publicationPrecedes } from '../js/publication-attribution.js';
import { LEAD_INTENTS } from '../js/lead-intent.js';
import {isResearchComment} from '../js/evidence-kind.js';
import {contentJob} from '../js/content-job.js';
import { creationIntentSnapshot } from '../js/creation-intent.js';
import { isRealEvidence } from '../js/evidence-kind.js';
import { withBusinessModelBudget, RequestBudgetError } from './model-budget.mjs';
import { assessSavedSignal, intentScore } from '../js/demand-assessment.js';
import { demandScopeMatcher } from '../js/demand-scope.js';
import { demandLanguage } from '../js/demand-rules.js';
import { salesTiming, repeatsTouch } from '../js/sales-timing.js';
import { confirmedSentAt, unansweredMessages, threadKey } from '../js/conversation-state.js';
import crypto from 'node:crypto';
import {requireCurrentAgentTrial} from './agent-eligibility.mjs';
import { productScope, isScopeCurrent } from './product-scope.mjs';
import { readWorkspace, writeWorkspace, customerMaterialText } from './workspace.mjs';
import { chat, llmReady } from './llm.mjs';
import { businessMaterialContext } from './content-context.mjs';
import { reviewContentFacts } from './content-review.mjs';
import { readResearchConfig, queryWeb, querySearxng, safeSourceUrl } from './research.mjs';
import { packAsSent, shellKey } from './pack-edits.mjs';
import { checkPack, hasHardBlock, checkRedline, checkSensitiveFields } from './check.mjs';
import { CONTENT_FIELDS } from '../js/platform-content.js';
import { standardHits, standardRuleChecks, automaticStandardBlocks, standardReviewBasis } from '../js/creation-standards.js';
import { agentKnowledge } from './agent-knowledge.mjs';
import { salesDraftRequest } from './sales-request.mjs';
import { salesKnowledge, isSalesKnowledgeCurrent } from './sales-knowledge.mjs';
import { salesTemplate, buildSalesPlan, salesStopReason, SALES_STRATEGY_VERSION } from './sales-strategy.mjs';
import { generateSalesDraft } from './sales-draft.mjs';
import { opportunities, opportunityView } from '../js/opportunity-queue.js';
import { rejectedReasons } from '../js/acquisition-report.js';
import { checkProductionDelivery } from './growth-workspace.mjs';
import { publicationIdentity, matchingPublications } from './publication-identity.mjs';
import { liveSources } from '../js/live-sources.js';
import { buildTopicPool, directionTextFor } from './topic-pool.mjs';

export const PLATFORMS = ['小红书', '抖音', '视频号', '公众号', 'TikTok', 'B站', '知乎', '其他'];
export const LEAD_STAGES = ['待核实', '值得跟进', '已联系', '沟通中', '已成交', '暂不跟进'];
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex');
const active = new Set();
const searchControllers = new Map();
export const hasAcquisitionJobs = () => active.size > 0;
const taskKey = (email, taskId) => `${email.toLowerCase()}:${taskId}`;
function str(value, label, max = 2000, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error(`${label}${required ? '不能为空，' : ''}最多 ${max} 字`);
  return value.trim();
}
function url(value, required = true) {
  const raw = str(value, '原始链接', 2000, required);
  if (!raw && !required) return '';
  const safe = safeSourceUrl(raw);
  if (!safe) throw new Error('请填写有效的 http 或 https 原始链接');
  return safe;
}
function platform(value) { if (!PLATFORMS.includes(value)) throw new Error('请选择有效平台'); return value; }
function timestamp(value, label, required = false) {
  if (!value && !required) return '';
  const raw = str(value, label, 40, true);
  if (!Number.isFinite(Date.parse(raw)) || Date.parse(raw) > Date.now() + 60000) throw new Error(`${label}需为有效时间，不能在未来`);
  return new Date(raw).toISOString();
}
function load(email) {
  const space = readWorkspace(email);
  space.acquisition ||= {};
  for (const key of ['tasks', 'signals', 'leads', 'publications', 'accounts', 'logs']) space.acquisition[key] ||= [];
  return space;
}
function customer(space, customerId, expectedId) {
  if (expectedId!==undefined && expectedId!==customerId) throw new Error('业务不匹配，请重新选择联系人');
  const found = space.customers.find(c => c.id === customerId);
  if (!found) throw new Error('找不到你名下的业务客户');
  return found;
}
function find(rows, key, label) { const row = rows.find(r => r.id === key); if (!row) throw new Error(`找不到${label}`); return row; }
function log(a, type, objectId, detail = '') { a.logs.push({ id: id(), at: now(), type, objectId, detail }); }
function snapshot(c) { return { name: c.name, hunt: c.hunt || '', city: c.city || '', pitch: c.pitch || '', growthGoal: c.growthGoal || 'leads', growthCriteria: c.growthCriteria || '' }; }
const eventTime = m => Date.parse(m.receivedAt || m.sentAt || m.createdAt) || 0;
export const incomingByTime = messages => messages.filter(m=>m.direction==='inbound').sort((a,b)=>eventTime(a)-eventTime(b));
export function acquisitionWorkspace(email) {
  const space = load(email); let changed = false;
  for (const task of space.acquisition.tasks) {
    if (task.status === 'running' && !active.has(taskKey(email, task.id))) {
      task.status = 'interrupted'; task.finishedAt = now(); task.error = '服务已重启，本次未完成；已保存的证据仍在，可重新运行。';
      log(space.acquisition, 'task-interrupted', task.id); changed = true;
    }
  }
  if (changed) writeWorkspace(email, space);
  return space;
}
export function acquisitionCapabilities() {
  const config = readResearchConfig();
  return { searchSummary: Boolean(config.searchKey || config.searxngUrl), platforms: PLATFORMS.map(name => ({ platform: name, search: false, comments: false, publish: false, receive: false, send: false, status: 'unverified', reason: '尚未完成账号级连接验证；可导入真实资料、人工发布与记录咨询。' })) };
}
export function assessSignal(row, business, config = {}) {
  const excluded = String(config.exclusions || '').split(/[，、,\n]/).map(s=>s.trim()).filter(Boolean).find(s=>row.text.includes(s));
  if (excluded) return { priority:'相关性低', reason:`原文包含已设置的排除词“${excluded}”，请人工核实。`, method:'规则辅助，待人工核实' };
  if (row.isAuthorReply) return { priority: '相关性低', reason: '作者自己的回复，不计作新的潜在线索。', method: '规则辅助，待人工核实' };
  if (/推广|招代理|招商加盟|专业承接/.test(row.text)) return { priority: '相关性低', reason: '包含营销或同行供给表达，请核对是否为真实需求。', method: '规则辅助，待人工核实' };
  const result=intentScore(row.text,row.publishedAt);
  if(result.exclusions.length)return {priority:'相关性低',reason:result.reason,method:'规则辅助，待人工核实'};
  const language=demandLanguage(row.text);
  const fit=demandScopeMatcher({},business)(language.text);
  // A text-only assistant preview can rate the wording. Imported evidence
  // has a publication field and must pass the same recency check as the queue.
  const wants = result.stage==='demand' && (!Object.hasOwn(row,'publishedAt') || result.withinSevenDays);
  const matches = Boolean(fit.tier && !fit.unmatchedService && !fit.review);
  return { priority: wants && matches ? '优先核实' : '可能相关', reason: fit.review?fit.reason:wants && matches ? '原文有明确需求且提到业务相关词，仍需核实时间和服务条件。' : '请核对原文、时间和业务匹配。', method: '规则辅助，待人工核实' };
}
function normalizeSignal(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('每条需求需为一个对象');
  return { platform: platform(raw.platform), text: str(raw.text, '需求原文', 6000, true), url: url(raw.url), recordId: str(raw.recordId, '内容或评论 ID', 200), authorId: str(raw.authorId, '平台用户 ID', 200), authorName: str(raw.authorName, '昵称', 100), authorUrl: url(raw.authorUrl,false), identitySource: str(raw.identitySource,'身份来源',40), publishedText: str(raw.publishedText,'页面显示时间',100), publishedAt: timestamp(raw.publishedAt, '发表时间'), ipRegion: str(raw.ipRegion, '平台 IP 属地', 100), isAuthorReply: raw.isAuthorReply === true, parentRecordId: str(raw.parentRecordId, '父评论 ID', 200), workId: str(raw.workId, '视频记录', 100) };
}
function signalKey(row, sourceType) {
  if (row.recordId) return JSON.stringify([row.platform, 'id', row.recordId]);
  if (sourceType === 'search_summary') {
    const original = row.searchVerification;
    return JSON.stringify([row.platform, 'summary', original?.summaryUrl || row.url, original?.summary || row.text]);
  }
  // Same wording under a post is common. Never collapse two authors or two
  // separately dated comments. Anonymous duplicates are paired by occurrence.
  return JSON.stringify([row.platform, 'comment', publicationIdentity(row.platform,row.url), row.text,
    row.authorId || [row.authorUrl || '', row.authorName || ''], row.parentRecordId || '', row.publishedAt || '']);
}

function enrichSignal(a, business, saved, row) {
  if ((saved.workId && saved.workId !== row.workId) || (saved.parentRecordId || '') !== row.parentRecordId ||
      (saved.authorId && row.authorId && saved.authorId !== row.authorId))
    throw new Error('同一评论 ID 的来源或身份冲突，请核对原记录');
  if (!saved.workId && publicationIdentity(saved.platform,saved.url)!==publicationIdentity(row.platform,row.url))
    throw new Error('同一评论 ID 的来源链接不一致，请核对原记录');
  if (saved.text !== row.text) throw new Error('同一评论 ID 的原文不一致，请核对原记录');
  let changed = false;
  if (!saved.authorId && row.authorId && saved.leadId) {
    const lead = find(a.leads || [], saved.leadId, '原联系人');
    reconcileLeadIdentity(a,lead,row.authorId);
  }
  if (!saved.publishedAt && row.publishedAt && saved.publicationAttribution) {
    const pub = find(a.publications || [],saved.publicationAttribution.publicationId,'已关联作品');
    if (!publicationPrecedes(pub.publishedAt,row.publishedAt)) throw new Error('补录的评论时间早于已关联作品，请先核对来源');
  }
  if (row.isAuthorReply && !saved.isAuthorReply) {
    if (saved.leadId) throw new Error('已核实的线索与作品作者身份冲突，请核对原记录');
    saved.isAuthorReply = true;
    saved.status = 'excluded';
    saved.analysis = assessSignal(saved,business);
    changed = true;
  }
  for (const field of ['workId','authorId','authorName','authorUrl','identitySource','publishedAt','publishedText','ipRegion']) {
    if (!saved[field] && row[field]) {
      saved[field] = row[field];
      changed = true;
    }
  }
  return changed;
}

function insertSignals(a, business, rows, taskId, sourceType) {
  let added = 0, duplicate = 0, enriched = 0;
  const index = new Map(), occurrences = new Map();
  // Rebuild keys from the saved evidence, including records with the older
  // author-blind fingerprint. No destructive data migration is needed.
  for (const saved of a.signals) {
    if (saved.customerId !== business.id || !isRealEvidence(saved) || saved.sourceType === 'request_post') continue;
    const key = signalKey(saved,saved.sourceType);
    if (!index.has(key)) index.set(key,[]);
    index.get(key).push(saved);
  }
  for (const row of rows) {
    const key = signalKey(row,sourceType);
    const offset = occurrences.get(key) || 0;
    if (!row.recordId && !row.authorId && sourceType !== 'search_summary') occurrences.set(key,offset+1);
    const saved = index.get(key)?.[offset];
    if (saved) {
      if (row.recordId && enrichSignal(a,business,saved,row)) enriched++;
      duplicate++;
      continue;
    }
    const signal = { ...row, id: id(), customerId: business.id, taskId, sourceType, collectedAt: now(), status: row.isAuthorReply ? 'excluded' : 'pending', analysis: assessSignal(row, business) };
    a.signals.push(signal);
    if (!index.has(key)) index.set(key,[]);
    index.get(key).push(signal);
    added++;
  }
  return { added, duplicate, enriched, read: rows.length };
}
export function importSignals(email, input) {
  const space = load(email), c = customer(space, input.customerId), a = space.acquisition;
  for (const key of ['signals', 'tasks', 'logs']) a[key] ||= [];
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 100) throw new Error('每次导入 1 至 100 条真实需求');
  const source = str(input.source, '资料来源', 500, true);
  const task = { id: id(), customerId: c.id, sourceType: 'manual_import', source, status: 'completed', createdAt: now(), finishedAt: now(), snapshot: snapshot(c), runs: [] };
  const rows = input.rows.map(raw => ({...raw, workId: input.workId || raw.workId}));
  task.coverage = insertImportedSignals(a, c, rows, task);
  task.runs.push({ at: task.createdAt, status: task.status, coverage: task.coverage }); a.tasks.push(task); log(a, 'signals-imported', task.id, source);
  return writeWorkspace(email, space);
}

// Both manual and platform imports attach the normalized rows to their own task.
export function insertImportedSignals(a, c, input, task) {
  const rows = input.map(normalizeSignal);
  task.platforms ||= [...new Set(rows.map(r => r.platform))];
  for(const row of rows) {
    if(!row.workId) {
      const identity=publicationIdentity(row.platform,row.url);
      if (!/^(?:douyin|xhs|tiktok):/.test(identity)) continue;
      const matches=(a.works||[]).filter(w=>w.customerId===c.id && isRealEvidence(w) &&
        w.platform===row.platform && publicationIdentity(w.platform,w.url)===identity);
      if(matches.length!==1)continue;
      row.workId=matches[0].id;
    }
    const work=(a.works||[]).find(w=>w.id===row.workId&&w.customerId===c.id&&w.platform===row.platform);
    if(!work)throw new Error('评论必须属于当前业务和平台的视频');
    // Only reject a provable mismatch: short links and other URLs may need
    // manual inspection and cannot safely be equated or disambiguated here.
    const workIdentity=publicationIdentity(row.platform,work.url),commentIdentity=publicationIdentity(row.platform,row.url);
    if(/^(?:xhs|douyin):/.test(workIdentity) && /^(?:xhs|douyin):/.test(commentIdentity) && workIdentity!==commentIdentity)throw new Error('评论链接与关联作品不一致，请核对原始作品');
    const target=(a.targets||[]).find(t=>t.id===work.targetId);
    if(row.authorId && (row.authorId===target?.recordId || row.authorId===work.authorId))row.isAuthorReply=true;
  }
  const all=[...a.signals.filter(r=>r.customerId===c.id),...rows];
  for(const row of rows) {
    if(row.parentRecordId&&!row.workId)throw new Error('楼中楼需要关联视频');
    const seen=new Set(row.recordId?[row.recordId]:[]);let parent=row.parentRecordId;
    while(parent){if(seen.has(parent))throw new Error('评论回复关系不能形成循环');seen.add(parent);parent=all.find(r=>r.workId===row.workId&&r.recordId===parent)?.parentRecordId;}
  }
  return insertSignals(a, c, rows, task.id, task.sourceType);
}
function onSearchDomain(row,domain) {
  if(!row || typeof row!=='object')return false;
  if(!domain)return true;
  try{const host=new URL(row.url).hostname;return host===domain||host.endsWith(`.${domain}`);}catch{return false;}
}
// Fall back only when the configured first source fails or has no matching
// platform results. Calls remain distinct and the task records which was used.
export async function searchPublicSource(query,domain,config,{searx=querySearxng,brave=queryWeb,signal}={}) {
  signal?.throwIfAborted();
  let primary=null,primaryFailed=false;
  if(config.searxngUrl){try{primary=await searx(query,config.searxngUrl,fetch,{limit:20,diagnostics:true,signal});signal?.throwIfAborted();if(!primary || !Array.isArray(primary.rows))throw new Error('invalid search response');}catch{signal?.throwIfAborted();primaryFailed=true;}}
  signal?.throwIfAborted();
  if(primary && (primary.rows.some(row=>onSearchDomain(row,domain) && typeof (row.excerpt||row.title)==='string' && Boolean((row.excerpt||row.title).trim())) || !config.searchKey))return {...primary,provider:'SearXNG'};
  if(config.searchKey){
    try{signal?.throwIfAborted();const rows=await brave(query,config.searchKey,fetch,{limit:20,signal});signal?.throwIfAborted();if(!Array.isArray(rows))throw new Error('invalid search response');return {rows,provider:'Brave',fallbackUsed:Boolean(config.searxngUrl),primaryFailed,unresponsiveCount:primary?.unresponsiveCount||0,failureCategories:primary?.failureCategories||{}};}
    catch{signal?.throwIfAborted();if(primary)return {...primary,provider:'SearXNG',fallbackFailed:true};throw new Error('公开搜索数据源均不可用');}
  }
  throw new Error('公开搜索数据源不可用');
}
export function startSearch(email, input, searchFn) {
  const space = acquisitionWorkspace(email), c = customer(space, input.customerId), a = space.acquisition;
  let agentSnapshot = null;
  if (input.agentId) {
    const role = (a.agents || []).find(r => r.id === input.agentId && r.customerId === c.id);
    if (!role || role.status !== 'enabled') throw new Error('请选择当前业务已启用的智能体');
    const version = role.versions.at(-1);
    if (version.knowledgeHash !== agentKnowledge(email,c).hash) throw new Error('智能体引用的业务资料已更新，请保存新版本并重新试运行');
    requireCurrentAgentTrial(role,a.agentRuns);
    if (!version.config.duties.includes('找客')) throw new Error('此智能体未启用找客职责');
    agentSnapshot = { id: role.id, version: version.number, config: structuredClone(version.config), knowledgeHash: version.knowledgeHash };
  }
  const config = readResearchConfig();
  if (!searchFn && !config.searchKey && !config.searxngUrl) throw new Error('公开搜索尚未配置，请管理员在设置中连接 SearXNG 或 Brave；也可以导入真实需求。');
  if (a.tasks.some(t => t.customerId === c.id && t.status === 'running')) throw new Error('该业务已有找客任务在运行');
  if (active.size >= 8) throw new Error('找客任务较多，请稍后重试');
  const platforms = input.platforms || ['小红书', '抖音'];
  if (!Array.isArray(platforms) || !platforms.length || platforms.length > 6) throw new Error('选择 1 至 6 个平台');
  const chosen = [...new Set(platforms.map(platform))];
  if (agentSnapshot && chosen.some(p => !agentSnapshot.config.platforms.includes(p))) throw new Error('搜索平台超出智能体适用范围，请调整任务平台');
  const query = str(input.query || agentSnapshot?.config.keywords || [c.city, c.hunt, c.pitch].filter(Boolean).join(' ').slice(0, 200), '搜索词', 300, true);
  const task = { id: id(), customerId: c.id, sourceType: 'search_summary', source: '公开搜索摘要，待回源核实', status: 'running', createdAt: now(), snapshot: snapshot(c), agentSnapshot, query, platforms: chosen, results: [], runs: [], rerunOf: '' };
  if (input.rerunOf) { const old = find(a.tasks, input.rerunOf, '原任务'); if (old.customerId !== c.id) throw new Error('原任务与业务不一致'); task.rerunOf = old.id; }
  const key=taskKey(email,task.id),controller=new AbortController();
  a.tasks.push(task); active.add(key);searchControllers.set(key,controller);
  try { writeWorkspace(email, space); } catch (error) { active.delete(key);searchControllers.delete(key);throw error; }
  const runSearch = searchFn || ((q,domain,options) => searchPublicSource(q,domain,config,options));
  const completion = (async () => {
    try {
      for (const name of chosen) {
        if (find(load(email).acquisition.tasks, task.id, '任务').status !== 'running') break;
        const domain = { 小红书: 'xiaohongshu.com', 抖音: 'douyin.com', 视频号: 'channels.weixin.qq.com', 公众号:'mp.weixin.qq.com', B站: 'bilibili.com', 知乎: 'zhihu.com' }[name];
        let rows, error, warning, provider;
        try {
          const response = await runSearch(`${query} ${domain ? `site:${domain}` : ''}`,domain,{signal:controller.signal});
          const results=Array.isArray(response)?response:response?.rows;if(!Array.isArray(results))throw new Error('搜索结果格式不正确');
          if(!Array.isArray(response) && Number.isInteger(response.unresponsiveCount) && response.unresponsiveCount>0){const parts=['超时','限流','验证','拒绝访问','其他'].flatMap(k=>Number.isSafeInteger(response.failureCategories?.[k]) && response.failureCategories[k]>0?[`${k} ${Math.min(response.failureCategories[k],100)}`]:[]);warning=`${Math.min(response.unresponsiveCount,100)} 个搜索引擎无响应${parts.length?`（${parts.join('、')}）`:''}，覆盖不完整；零结果不代表没有需求。`;}
          provider=Array.isArray(response)?'':response.provider || '';if(response.primaryFailed)warning=[warning,'首选搜索不可用，已使用备用数据源；覆盖范围可能不同。'].filter(Boolean).join(' ');if(response.fallbackFailed)warning=[warning,'备用搜索失败，保留首选来源的结果。'].filter(Boolean).join(' ');
          rows=[];let skipped=0;const sample=results.slice(0,20),offDomain=sample.filter(r=>!onSearchDomain(r,domain)).length;
          for(const result of sample.filter(r=>onSearchDomain(r,domain))){try{rows.push({...normalizeSignal({platform:name,text:result.excerpt||result.title,url:result.url}),searchProvider:provider});}catch{skipped++;}}
          if(offDomain)warning=[warning,`${offDomain} 条搜索结果不属于所选平台或缺少有效链接，已排除；搜索可能未遵守平台范围，零结果不代表没有需求。`].filter(Boolean).join(' ');
          if(skipped)warning=[warning,`${skipped} 条摘要缺少可用原文或链接，已跳过；其余结果已保留。`].filter(Boolean).join(' ');
        } catch { error = '该平台公开搜索失败，请检查数据源后重试；失败不代表没有需求。'; }
        const latest = load(email), current = find(latest.acquisition.tasks, task.id, '任务');
        if (current.status !== 'running') break;
        const coverage = error ? null : insertSignals(latest.acquisition, { ...task.snapshot, id: c.id }, rows, task.id, 'search_summary');
        if (agentSnapshot && !error) for (const signal of latest.acquisition.signals.filter(s=>s.taskId===task.id)) signal.analysis = assessSignal(signal, task.snapshot, agentSnapshot.config);
        current.results.push({ platform: name, status: error ? 'failed' : warning ? 'partial' : 'completed', coverage, error: error || '', warning:warning || '', provider:provider || '', scope: '搜索摘要，未读取站内评论' });
        writeWorkspace(email, latest);
      }
      const latest = load(email), current = find(latest.acquisition.tasks, task.id, '任务');
      if (current.status === 'running') {
        const failed = current.results.filter(r => r.status === 'failed').length;
        current.status = failed === chosen.length ? 'failed' : (failed || current.results.some(r=>r.status==='partial')) ? 'partial' : 'completed'; current.finishedAt = now();
        current.runs.push({ at: current.createdAt, finishedAt: current.finishedAt, status: current.status, results: current.results });
        log(latest.acquisition, 'search-finished', task.id, current.status); writeWorkspace(email, latest);
      }
    } catch {
      const latest = load(email), current = find(latest.acquisition.tasks, task.id, '任务');
      if (current.status === 'running') { current.status = 'failed'; current.error = '任务未完成，可保留已有结果重新运行。'; current.finishedAt = now(); writeWorkspace(email, latest); }
    } finally { active.delete(key);searchControllers.delete(key); }
  })();
  return { workspace: space, completion };
}
export function stopSearch(email, input) {
  const space = load(email), task = find(space.acquisition.tasks, input.taskId, '任务');
  if (task.status !== 'running') throw new Error('该任务已停止或完成');
  task.status = 'stopped'; task.finishedAt = now(); log(space.acquisition, 'task-stopped', task.id);
  const saved=writeWorkspace(email, space);searchControllers.get(taskKey(email,task.id))?.abort(new Error('用户已停止搜索'));return saved;
}
function newLead(a, c, identity, sourcePath) {
  const lead = { id: id(), customerId: c.id, platform: identity.platform, authorId: identity.authorId || '', authorName: identity.authorName || '身份待核实', sourcePaths: [sourcePath], signalIds: [], stage: '待核实', doNotContact: false, messages: [], events: [], nextStep: '', nextAt: '', createdAt: now(), updatedAt: now() };
  a.leads.push(lead); return lead;
}
export function createManualContact(email, input) {
  const space=load(email),a=space.acquisition,c=customer(space,input.customerId),p=platform(input.platform);
  const authorName=str(input.authorName,'联系人名称',100,true),authorId=str(input.authorId,'平台用户 ID',200),note=str(input.note,'情况备注',2000);
  if(authorId && a.leads.some(l=>isRealEvidence(l)&&l.customerId===c.id&&l.platform===p&&l.authorId===authorId))throw new Error('该平台用户 ID 已有联系人，请查看已有记录');
  const lead=newLead(a,c,{platform:p,authorName,authorId},'unknown');
  lead.events.push({id:id(),at:now(),type:'manual-created',note:note||'手工创建，来源与需求待核实',source:'manual'});
  log(a,'manual-contact-created',lead.id);return writeWorkspace(email,space);
}
function reconcileLeadIdentity(a, lead, authorId) {
  const identities = new Set([lead.authorId, authorId, ...a.signals.filter(signal =>
    signal.customerId === lead.customerId && signal.platform === lead.platform &&
    (signal.leadId === lead.id || lead.signalIds.includes(signal.id))).map(signal => signal.authorId)].filter(Boolean));
  if (identities.size > 1) throw new Error('已有证据包含不同稳定身份，不能合并为同一联系人');
  const stableId = [...identities][0];
  if (!stableId) return;
  if (a.leads.some(other => isRealEvidence(other) && other.id !== lead.id && other.customerId === lead.customerId && other.platform === lead.platform && other.authorId === stableId)) throw new Error('该稳定身份已有联系人，请关联已有记录，不能创建重复身份');
  lead.authorId = stableId;
}
export function reviewSignal(email, input) {
  const space=load(email),a=space.acquisition;
  if(String(input.signalId).startsWith('post:')){
    const c=customer(space,input.customerId);
    const q=opportunities(a,c.id,Date.now(),c);
    const post=[...q.ready,...q.review].find(s=>s.id===input.signalId);
    if(!post || post.text!==input.sourceQuote || post.authorId!==input.sourceAuthorId)throw new Error('求助原帖已变化，请重新核对');
    const {id:postKey,customerId,platform,authorId,authorName,text,workId,url,publishedAt,collectedAt,sourceType}=post;
    a.signals.push({id:postKey,customerId,platform,authorId,authorName,text,workId,url,publishedAt,collectedAt,sourceType,status:'pending'});
  }
  const signal=find(a.signals,input.signalId,'需求证据'),c=customer(space,signal.customerId);
  if(input.customerId && input.customerId!==c.id)throw new Error('业务不匹配');
  if(input.fromQueue && (signal.status!=='pending'||signal.text!==input.sourceQuote||signal.authorId!==input.sourceAuthorId))throw new Error('原文或状态已变化，请重新核对');
  if(input.reason){
    if(!rejectedReasons.includes(input.reason)||input.action!=='exclude')throw new Error('排除原因无效');
    signal.exclusionReason=input.reason;
  }
  if (!['confirm', 'triage', 'exclude'].includes(input.action)) throw new Error('请选择核实或排除');
  const note = str(input.note, '核实依据', 2000, true);
  if(input.researchUse!==undefined && !['include','exclude',''].includes(input.researchUse))throw new Error('研究用途不正确');
  if (signal.leadId) throw new Error('此需求已关联线索，请在线索详情中继续处理');
  const sourceWork=signal.workId?(a.works||[]).find(w=>w.id===signal.workId && w.customerId===signal.customerId):null;
  if(input.action!=='exclude' && (!isRealEvidence(signal) || (signal.workId && !isRealEvidence(sourceWork))))throw new Error('演示数据或缺少真实来源的评论不能保存为线索');
  if(signal.sourceType==='search_summary' && input.action!=='exclude') {
    if(input.sourceVerified!==true)throw new Error('搜索摘要不能直接作为线索，请先回源核对并确认');
    const quote=str(input.sourceQuote,'回源核对的真实需求原文',6000,true),authorName=str(input.sourceAuthorName,'原文作者昵称',100),authorId=str(input.sourceAuthorId,'原文作者 ID',200);
    signal.searchVerification={summary:signal.text,summaryUrl:signal.url,verifiedAt:now(),note,source:'manual'};
    signal.text=quote;signal.authorName=authorName;signal.authorId=authorId;signal.identitySource=authorId?'manual_verified':'';signal.analysis=assessSignal(signal,c);
  }

  if(input.action!=='exclude' && signal.sourceType!=='request_post'){
    const assessment=assessSavedSignal(signal,sourceWork,a.signals);
    if(assessment.stage==='restricted')throw new Error('涉及敏感内容或诊疗求助，仅限人工处理或匿名研究');
    if(signal.isAuthorReply || (sourceWork && signal.authorId && signal.authorId===sourceWork.authorId))
      throw new Error('作者回复不能作为新的潜在线索');
    if(assessment.stage==='resolved')throw new Error('本人已结束需求或拒绝联系，请重新核实');
    if(assessment.exclusions.length)throw new Error('原文缺少本人需求或属于供给方，不能建立购买线索');
    if(input.fromQueue && !signal.searchVerification) {
      const q=opportunities(a,c.id,Date.now(),c);
      if(![...q.ready,...q.review,...q.research].some(row=>row.id===signal.id))
        throw new Error('原文或状态已变化，请重新核对');
    }
  }
  if(input.researchUse==='include' && !isResearchComment({...signal,researchUse:'include'},a.works||[]))throw new Error('请先核实真实评论来源');
  if(input.researchUse)signal.researchUse=input.researchUse;
  const publication=input.publicationId ? matchingPublications(signal,a.works || [],a.publications || []).find(p=>p.id===input.publicationId) : null;
  if(input.publicationId && (!publication || input.action==='exclude'))throw new Error('请选择与该评论来源一致的已发布作品');
  if(publication && !publicationPrecedes(publication.publishedAt,commentTime(signal)))throw new Error('评论早于作品发布或缺少时间，请核对来源和时间');
  if(publication)account(a,publication.accountId,c.id,signal.platform);
  if (input.action !== 'exclude') {
    let lead = signal.authorId ? a.leads.find(l => isRealEvidence(l) && l.customerId === c.id && l.platform === signal.platform && l.authorId === signal.authorId) : null;
    if (input.leadId) {
      lead = find(a.leads, input.leadId, '合并目标');
      if (!isRealEvidence(lead) || lead.customerId !== c.id || lead.platform !== signal.platform || (lead.authorId && signal.authorId && lead.authorId !== signal.authorId)) throw new Error('不能合并不同业务、平台或不同稳定身份的线索');
    }
    const path=publication?'content':'active';lead ||= newLead(a, c, signal, path);
    reconcileLeadIdentity(a, lead, signal.authorId);
    if(publication && !(lead.messages||[]).some(m=>m.direction==='inbound'&&!m.publicationId&&!m.liveSource))lead.sourcePaths=(lead.sourcePaths||[]).filter(p=>p!=='unknown');
    lead.sourcePaths = [...new Set([...lead.sourcePaths, path])]; lead.signalIds.push(signal.id);
    if(publication)signal.publicationAttribution={publicationId:publication.id,accountId:publication.accountId,publicationTitle:publication.content?.title || '',publicationUrl:publication.url,workId:signal.workId,confirmedAt:now(),note,source:'manual'};
    if (lead.stage === '待核实' && input.action === 'confirm') lead.stage = '值得跟进';
    lead.events.push({ id: id(), at: now(), type: 'verified', note, signalId: signal.id }); lead.updatedAt = now(); signal.leadId = lead.id;
  }
  if(((input.action==='exclude' && signal.researchUse!=='include') || input.researchUse==='exclude') && c.painClusters && (!Array.isArray(c.painClusters.sourceSignalIds) || c.painClusters.sourceSignalIds.includes(signal.id)))c.painClusters.staleReason='归集使用的评论已被排除，请重新归集；已写入的创作方向需人工核对。';
  if(((input.action==='exclude' && signal.researchUse!=='include') || input.researchUse==='exclude'))for(const item of c.painClusterHistory||[])if(!Array.isArray(item.sourceSignalIds)||item.sourceSignalIds.includes(signal.id))item.staleReason='归集使用的评论已被排除，此历史结果仅供核对。';
  if(((input.action==='exclude' && signal.researchUse!=='include') || input.researchUse==='exclude')){
    if(c.huntCalibration)c.huntCalibration.staleReason='评论依据已变化，请重新校准；旧校准不会用于新内容。';
    for(const batch of c.keywordLibraries||[])if(batch.expansion && (!Array.isArray(batch.corpusSignalIds) || batch.corpusSignalIds.includes(signal.id)))batch.corpusStaleReason='语料包含的评论已被排除，历史命中次数需重新扩展核对；下拉建议仍可查看。';
    for(const t of c.benchmarkTeardowns||[])if(Array.isArray(t.sourceSignalIds)?t.sourceSignalIds.includes(signal.id):Boolean(signal.workId && t.workId===signal.workId))t.staleReason='拆解使用的评论已被排除，请重新拆解；已写入的创作方向需人工核对。';
    for(const t of c.accountTeardowns||[])if(Array.isArray(t.sourceSignalIds)?t.sourceSignalIds.includes(signal.id):Boolean(sourceWork && sourceWork.authorId && t.authorId===sourceWork.authorId && t.platform===sourceWork.platform))t.staleReason='账号拆解使用的评论已被排除，请重新拆解；历史结论需人工核对。';
  }
  signal.status = input.action !== 'exclude' ? 'confirmed' : 'excluded';
  signal.review = { at: now(), note, action:input.action, source: 'manual', ...(signal.leadId ? {sourcePath:publication?'content':'active'} : {}) };
  log(a, 'signal-reviewed', signal.id, signal.status);
  if(c.firstResults && isRealEvidence(c) && isRealEvidence(signal) && !signal.isAuthorReply && (!signal.workId || isRealEvidence(sourceWork))) {
    c.firstResults.reviewedAt ||= signal.review.at;
  }
  return writeWorkspace(email, space);
}
export function attributeSignalPublication(email,{signalId,publicationId,action,confirmed,note}={}) {
  const space=load(email),a=space.acquisition,signal=find(a.signals,signalId,'需求证据'),c=customer(space,signal.customerId),lead=(a.leads||[]).find(l=>l.id===signal.leadId && l.customerId===c.id);
  if(!lead || signal.status!=='confirmed' || signal.isAuthorReply)throw new Error('请先核实评论并关联联系人');
  if(confirmed!==true)throw new Error('请确认已核对评论与作品来源');
  lead.sourcePaths ||= [];
  const explanation=str(note,'核对依据',2000,true);let linkedId='';
  if(action==='link') {
    if(signal.publicationAttribution)throw new Error('该评论已有发布来源，请先撤销原关联');
    const pub=matchingPublications(signal,a.works||[],a.publications||[]).find(p=>p.id===publicationId);
    if(!pub)throw new Error('请选择与该评论来源一致的已发布作品');
    if(!publicationPrecedes(pub.publishedAt,commentTime(signal)))throw new Error('评论早于作品发布或缺少时间，请核对来源和时间');
    account(a,pub.accountId,c.id,signal.platform);linkedId=pub.id;
    signal.publicationAttribution={publicationId:pub.id,accountId:pub.accountId,publicationTitle:pub.content?.title || '',publicationUrl:pub.url,workId:signal.workId,confirmedAt:now(),note:explanation,source:'manual'};
    if(!(lead.messages||[]).some(m=>m.direction==='inbound'&&!m.publicationId&&!m.liveSource))lead.sourcePaths=(lead.sourcePaths||[]).filter(p=>p!=='unknown');
    lead.sourcePaths=[...new Set([...(lead.sourcePaths||[]),'content'])];
  } else if(action==='unlink') {
    if(!signal.publicationAttribution)throw new Error('该评论尚无发布来源');
    linkedId=signal.publicationAttribution.publicationId;signal.publicationAttributionHistory=[{...signal.publicationAttribution,removedAt:now(),removalNote:explanation},...(signal.publicationAttributionHistory||[])].slice(0,50);delete signal.publicationAttribution;
    const otherSignals=a.signals.some(s=>s.id!==signal.id && s.customerId===c.id && s.leadId===lead.id && s.publicationAttribution);
    const otherMessages=(lead.messages||[]).some(m=>m.direction==='inbound' && (m.publicationId || m.liveSource));
    if(!otherSignals && !otherMessages)lead.sourcePaths=(lead.sourcePaths||[]).filter(p=>p!=='content');
    if(!lead.sourcePaths.length)lead.sourcePaths=['unknown'];
  } else throw new Error('请选择关联或撤销');
  lead.events ||= [];lead.events.push({id:id(),at:now(),type:'publication-attribution',action,note:explanation,signalId:signal.id,publicationId:linkedId});lead.updatedAt=now();
  log(a,`signal-publication-${action}`,signal.id);return writeWorkspace(email,space);
}
export function saveAccount(email, input) {
  const space = load(email), a = space.acquisition, c = customer(space, input.customerId);
  const name = str(input.name, '发布账号标识', 200, true), p = platform(input.platform);
  if (a.accounts.some(v => isRealEvidence(v) && v.customerId === c.id && v.platform === p && v.name === name)) throw new Error('此业务已经登记该账号');
  a.accounts.push({ id: id(), customerId: c.id, platform: p, name, mode: 'manual', status: 'unverified', capabilities: [], lastSuccessAt: null, createdAt: now() });
  return writeWorkspace(email, space);
}
function account(a, accountId, cId, p) {
  const row = find(a.accounts, accountId, '账号');
  if (row.customerId !== cId || row.platform !== p) throw new Error('账号的业务或平台不匹配');
  return row;
}
function ownedPost(space, input) {
  const c = customer(space, input.customerId), pack = [...(c.drops || []), ...(c.packs || [])].find(p => p.id === input.packId);
  if (!isRealEvidence(pack) || !Number.isInteger(input.index) || input.index < 0 || !Object.hasOwn(pack.shells || {}, input.platform) || !pack.shells[input.platform][input.index]) throw new Error('找不到该业务的真实内容');
  if (hasHardBlock(checkPack(pack, c.hunt))) throw new Error('该批次尚有发布硬问题，请先在内容库处理检查项');
  return { c, pack, content: packAsSent(pack).shells[input.platform][input.index] };
}
export function preparePublication(email, input) {
  const space = load(email), a = space.acquisition, { c, pack, content } = ownedPost(space, input);
  checkProductionDelivery(email,c,pack,input.platform,input.index,false,{...content,script:content.body},pack.origin?.format);
  if(!isScopeCurrent(space,c.id,pack.productScope))throw new Error('产品资料已变化，请核对内容后再准备发布');
  const hits = standardHits(content, c.creationStandards);
  if (hits.length) throw new Error(`内容命中业务禁用词：${hits.join('、')}。请修改后重新准备发布`);
  const ruleChecks=standardRuleChecks(content,c.creationStandards),blocks=automaticStandardBlocks(content,c.creationStandards);
  if(blocks.length)throw new Error(blocks.join('；'));
  const reviewRules=ruleChecks.filter(r=>r.mode==='manual'&&r.severity==='block');
  const basis=standardReviewBasis(content,c.creationStandards);
  if(reviewRules.length && (input.standardReviewBasis!==basis || !Array.isArray(input.standardConfirmations) || reviewRules.some(r=>!input.standardConfirmations.includes(r.id))))throw new Error('请逐项核对当前内容的人工创作规则；内容或标准变化后需重新确认');
  const standardReview={version:c.creationStandards?.version||0,basis,checks:ruleChecks,confirmedRuleIds:reviewRules.map(r=>r.id),checkedAt:now()};
  const acc = account(a, input.accountId, c.id, input.platform);
  if(!isRealEvidence(acc))throw new Error('请选择真实发布账号');
  const revision = hash(content),appliedJob=pack.appliedContentJobs?.[`${input.platform}|${input.index}`],job=appliedJob?.contentHash===revision?contentJob(appliedJob.job):'',creatorPack=appliedJob?(appliedJob.contentHash===revision?appliedJob.creatorPack||null:null):pack.creatorPacks?.[input.index]||null;
  const existing = a.publications.find(p => isRealEvidence(p) && p.customerId === c.id && p.packId === pack.id && p.platform === input.platform && p.index === input.index && p.accountId === acc.id && p.revision === revision && (p.contentJob||'')===job && JSON.stringify(p.creatorPack||null)===JSON.stringify(creatorPack) && p.status === 'pending_confirmation' && (!ruleChecks.length || p.standardReview?.basis===basis));
  if (existing) return writeWorkspace(email, space);
  a.publications.push({ id: id(), customerId: c.id, packId: pack.id, platform: input.platform, index: input.index, accountId: acc.id, accountName: acc.name, content, revision, standardReview, contentJob:job, goal:pack.origin?.goal || c.growthGoal || 'leads',creatorPack,creationIntent:creationIntentSnapshot(pack.origin),businessSnapshot: snapshot(c), productScope: pack.productScope || null, status: 'pending_confirmation', createdAt: now(), confirmationSource: null });
  log(a, 'publication-prepared', a.publications.at(-1).id); return writeWorkspace(email, space);
}
export function recordPublicationReview(email, input) {
  const space=load(email), a=space.acquisition, c=customer(space,input.customerId);
  const pub=find(a.publications,input.publicationId,'发布记录');
  if(pub.customerId!==c.id || pub.status!=='published')throw new Error('发布记录不属于当前业务或尚未发布');
  if(input.confirmed!==true)throw new Error('请确认已回看该作品的评论和咨询');
  if(input.expectedUrl!==pub.url || input.expectedPublishedAt!==pub.publishedAt || input.expectedAccountId!==pub.accountId)throw new Error('作品来源已变化，请重新核对后记录');
  if(!Number.isFinite(Date.parse(pub.publishedAt)) || Date.parse(pub.publishedAt)>Date.now())throw new Error('发布时间不正确，请先更正');
  const note=str(input.note,'回看备注',1000), review={checkedAt:now(),url:pub.url,publishedAt:pub.publishedAt,accountId:pub.accountId,note};
  if(pub.commentReview){pub.commentReviewHistory ||= [];pub.commentReviewHistory.push(pub.commentReview);if(pub.commentReviewHistory.length>30)pub.commentReviewHistory.shift();}
  pub.commentReview=review;log(a,'publication-comments-reviewed',pub.id);return writeWorkspace(email,space);
}
export function confirmPublication(email, input) {
  const space = load(email), a = space.acquisition, pub = find(a.publications, input.publicationId, '发布记录');
  if (pub.status !== 'pending_confirmation') throw new Error('该发布记录已处理，请勿重复登记');
  if (input.action === 'cancel') { pub.status = 'cancelled'; log(a, 'publication-cancelled', pub.id); return writeWorkspace(email, space); }
  if(!isRealEvidence(pub))throw new Error('示例发布记录不能登记为真实发布');
  const sourceAccount=(a.accounts||[]).find(item=>item.id===pub.accountId && item.customerId===pub.customerId);
  if(sourceAccount && !isRealEvidence(sourceAccount))throw new Error('示例账号不能登记真实发布');
  const sourceCustomer=customer(space,pub.customerId),sourcePack=[...(sourceCustomer.drops||[]),...(sourceCustomer.packs||[])].find(item=>item.id===pub.packId);
  if(sourcePack && !isRealEvidence(sourcePack))throw new Error('示例内容不能登记真实发布');
  if (input.confirmed !== true) throw new Error('请确认已使用此账号实际发布该版本');
  const link = url(input.url), publishedAt = timestamp(input.publishedAt, '实际发布时间', true);
  const duplicate = a.publications.find(p => isRealEvidence(p) && p.customerId === pub.customerId && p.platform === pub.platform && p.status === 'published' && publicationIdentity(p.platform,p.url) === publicationIdentity(pub.platform,link));
  if (duplicate) throw new Error('这个发布链接已经登记，请使用已有记录关联咨询');
  Object.assign(pub, { status: 'published', url: link, publishedAt, recordedAt: now(), platformContentId: str(input.platformContentId, '平台内容 ID', 200), confirmationSource: 'manual' });
  // Only mark the matching current version; edits must not rewrite historical publication snapshots.
  const c = customer(space, pub.customerId), pack = [...(c.drops || []), ...(c.packs || [])].find(p => p.id === pub.packId);
  if (pack && hash(packAsSent(pack).shells?.[pub.platform]?.[pub.index]) === pub.revision) {
    space.contentStates ||= {};
    const value = typeof pub.content === 'string' ? { title: pub.content } : pub.content;
    for (const field of CONTENT_FIELDS.filter(f => value?.[f])) {
      const key = `${pub.packId}::${shellKey(pub.platform, pub.index, field)}`;
      space.contentStates[key] = { ...space.contentStates[key], status: 'published', publishedAt, publicationId: pub.id };
    }
  }
  log(a, 'publication-confirmed-manually', pub.id); return writeWorkspace(email, space);
}
export function recordInquiry(email, input) {
  const space=load(email);
  if(input.inResponseTo){
    const {contacts,policy}=qualificationDirectory(space.acquisition,input.customerId);
    const contact=contacts.get(input.leadId);
    const prior=contact?.lead.messages?.find(m=>m.id===input.inResponseTo);
    const scope=prior && contact.scopes.find(s=>s.scopeId===(prior.opportunityId||''));
    const receivedAt=timestamp(input.receivedAt,'实际收到时间',true);
    if(!scope || followupProgress(contact.lead,scope,policy).awaiting!==prior || Date.parse(receivedAt)>Date.now() || Date.parse(receivedAt)<=Date.parse(prior.sentAt))
      throw new Error('请核对发送后的来信时间及最新会话');
    const lead=contact.lead;
    appendInquiry(space,{customerId:lead.customerId,leadId:lead.id,platform:lead.platform,authorId:lead.authorId,authorName:lead.authorName,
      accountId:prior.accountId,channel:prior.channel,opportunityId:scope.scopeId,text:input.text,receivedAt,evidence:'本人核对与已发送消息同一会话的来信'});
    if(!scope.opportunity && ['待核实','值得跟进','已联系'].includes(lead.stage))lead.stage='沟通中';
    return writeWorkspace(email,space);
  }
  return writeWorkspace(email, appendInquiry(space,input));
}
function publicationSnapshot(pub) {
  if(!pub)return null;
  return {id:pub.id,title:pub.content?.title||pub.content?.cover||'已发布作品',url:pub.url||'',
    accountId:pub.accountId,accountName:pub.accountName||'',metadataVersion:pub.metadataVersion||1};
}
export function appendInquiry(space,input,origin) {
  const a = space.acquisition, c = customer(space, input.customerId), p = platform(input.platform);
  const text = str(input.text, '咨询原文', 6000, true), evidence = str(input.evidence, '消息来源或核对依据', 1000, true);
  const authorId = str(input.authorId, '平台用户 ID', 200), authorName = str(input.authorName, '昵称', 100, true), messageId = str(input.messageId, '平台消息 ID', 200);
  const receivedAt = timestamp(input.receivedAt, '咨询时间', true), acc = account(a, input.accountId, c.id, p);
  if (!isRealEvidence(acc)) throw new Error('咨询需要使用真实账号');
  const channel = str(input.channel, '渠道', 50, true);
  if (!['评论', '私信', '表单', '其他'].includes(channel)) throw new Error('请选择真实消息渠道');
  const op = input.opportunityId ? (a.opportunities||[]).find(o=>o.id===input.opportunityId&&o.customerId===c.id) : null;
  if(input.opportunityId&&(!op || !isRealEvidence(op)))throw new Error('找不到当前业务的真实购买需求');
  if(op&&input.leadId!==op.leadId)throw new Error('咨询与购买需求的联系人不匹配');
  const pub = input.publicationId ? find(a.publications, input.publicationId, '发布内容') : null;
  if (pub && (!isRealEvidence(pub) || pub.customerId !== c.id || pub.platform !== p || pub.status !== 'published' || pub.accountId !== acc.id)) throw new Error('咨询必须关联同一业务、平台和账号已发布的真实内容');
  if (pub && !publicationPrecedes(pub.publishedAt,receivedAt)) throw new Error('咨询早于作品发布，请核对来源和时间');
  if (input.liveSource && pub) throw new Error('请选择一个已发布作品或直播场次作为来源');
  if (input.liveSource && (typeof input.liveSource !== 'string' || input.liveSource.length > 1000)) throw new Error('直播来源格式不正确');
  const live = input.liveSource ? liveSources(c, p).find(source => source.id === input.liveSource) : null;
  if (input.liveSource && !live) throw new Error('请选择当前业务和平台已保存的直播场次');

  // Only trusted channel events can follow the same entry across a change of
  // publication. Preserve the contact's original platform and each message's own account.
  const entry=origin?.kind==='channel_event' && origin.entryId;
  const sameSource=l=>entry ? channelEntry(l)===entry : l.platform===p;
  let lead = input.leadId ? find(a.leads, input.leadId, '线索') : authorId ? a.leads.find(l => isRealEvidence(l) && l.customerId === c.id && l.authorId===authorId && sameSource(l)) : null;
  if (lead && (!isRealEvidence(lead) || lead.customerId !== c.id || !sameSource(lead) || (authorId && lead.authorId && authorId !== lead.authorId))) throw new Error('线索身份或业务不匹配，不能使用演示线索');
  if (messageId) {
    const owner = a.leads.find(l => isRealEvidence(l) && l.customerId === c.id && l.platform === p && (l.messages||[]).some(m => m.platformMessageId === messageId && m.accountId === acc.id && m.channel === channel));
    const existing = owner?.messages.find(m => m.platformMessageId === messageId && m.accountId === acc.id && m.channel === channel);
    if (existing) {
      if ((lead && lead.id !== owner.id) || (authorId && owner.authorId !== authorId) || (existing.opportunityId||'') !== (op?.id||'') || (existing.publicationId||'') !== (pub?.id||'') || (existing.liveSource?.id||'') !== (live?.id||'') || existing.text !== text) throw new Error('平台消息 ID 已用于另一条咨询，请核对联系人、需求与原文');
      return space;
    }
  }
  lead ||= newLead(a, c, { platform: p, authorId, authorName }, (pub || live) ? 'content' : 'unknown');
  reconcileLeadIdentity(a, lead, authorId);
  lead.sourcePaths = [...new Set([...(lead.sourcePaths||[]), (pub || live) ? 'content' : 'unknown'])];
  lead.messages.push({ id: id(), direction: 'inbound', platform:p, text, receivedAt, createdAt: now(), evidence, source: origin?.kind || 'manual', ...(origin?{intake:origin}:{}), platformMessageId: messageId, accountId: acc.id, channel, publicationId: pub?.id || '', ...(pub ? {publicationSnapshot:publicationSnapshot(pub)} : {}), ...(live ? {liveSource:{...live,confirmedAt:now()}} : {}), status: 'received', opportunityId: op?.id || '' });
  for (const message of lead.messages) {
    if (message.direction === 'outbound' && ['draft','copied'].includes(message.status) && message.accountId === acc.id && message.channel === channel && (message.opportunityId||'') === (op?.id||'')) {
      message.stale = true; message.staleReason = '有新消息，请按最新会话重新起草';
    }
  }
  if(op){op.updatedAt=now();}
  lead.needsReply = true; lead.updatedAt = now(); log(a, 'inquiry-recorded', lead.id);
  return space;
}
// A customer question is a private source; only the user's own anonymized
// wording enters the creative topic pool. Raw conversation is never copied.
export function saveDemandTopic(email,{customerId,leadId,kind,evidenceId,topic,confirmed}={}) {
  const space=load(email),a=space.acquisition,lead=kind==='comment'?null:find(a.leads,leadId,'联系人'),c=customer(space,lead?.customerId || customerId,customerId);
  if(confirmed!==true)throw new Error('请确认选题已去除客户身份和隐私');
  const title=str(topic,'匿名化选题',160,true).replace(/\s+/g,' ').trim();
  if(!['message','signal','comment'].includes(kind))throw new Error('请选择真实客户问题或评论');
  const evidence=kind==='message'?(lead.messages||[]).find(m=>m.id===evidenceId&&m.direction==='inbound'):
    a.signals.find(s=>s.id===evidenceId&&s.customerId===c.id&&isResearchComment(s,a.works||[])&&
      (kind==='signal'?s.leadId===lead.id&&s.status==='confirmed':s.sourceType!=='search_summary'));
  if(!isRealEvidence(evidence) || (lead && !isRealEvidence(lead)))throw new Error('找不到当前业务的真实咨询、已核实需求或可用评论，请核对研究用途');
  const ownerId=lead?.id || '';
  c.demandTopics ||= [];
  if(c.demandTopics.some(t=>t.title===title&&t.leadId===ownerId&&t.evidenceId===evidenceId))throw new Error('这条问题已保存相同的选题');
  if(c.demandTopics.length>=200)throw new Error('客户问题选题已达上限，请先整理已有选题');
  c.demandTopics.unshift({id:id(),title,leadId:ownerId,evidenceId,kind,createdAt:now()});
  if(lead){lead.events ||= [];lead.events.push({id:id(),at:now(),type:'demand-topic',note:'已将人工匿名化的问题保存到选题池'});lead.updatedAt=now();}
  log(a,'demand-topic-saved',ownerId || evidenceId);return writeWorkspace(email,space);
}
export function reviseDemandTopic(email,{customerId,leadId,topicId,expectedTitle,action,topic,removeDirection=false,confirmed}={}) {
  const space=load(email),a=space.acquisition,lead=leadId?find(a.leads,leadId,'联系人'):null,c=customer(space,lead?.customerId || customerId,customerId);
  if(confirmed!==true)throw new Error('请确认已核对选题和隐私');
  if(!['update','remove'].includes(action) || typeof removeDirection!=='boolean')throw new Error('请选择有效操作');
  const record=(c.demandTopics||[]).find(t=>t.id===topicId && (lead?t.leadId===lead.id:t.kind==='comment' && !t.leadId));
  if(!record)throw new Error('找不到该联系人的选题');
  if(typeof expectedTitle!=='string'||record.title!==expectedTitle)throw new Error('选题已变化，请刷新后重新核对');
  const next=action==='update'?str(topic,'匿名化选题',160,true).replace(/\s+/g,' ').trim():'';
  if(action==='update' && next===record.title)throw new Error('选题没有变化');
  if(action==='update' && c.demandTopics.some(t=>t.id!==topicId&&t.leadId===(lead?.id || '')&&t.evidenceId===record.evidenceId&&t.title===next))throw new Error('这条问题已保存相同的选题');
  const topicSource=record.kind==='comment'?'评论灵感':'客户提问';
  const row=buildTopicPool(c,{limit:10000}).topics.find(t=>(t.source===topicSource || t.alsoFrom?.includes(topicSource)) && t.angle===record.title);
  let removed=false;
  if(removeDirection && c.growthDirection){
    const lines=String(c.growthDirection).split('\n'),header=`【本批选题】${record.title}`,positions=lines.flatMap((v,i)=>v===header?[i]:[]);
    if(positions.length){
      const block=row?directionTextFor(row).split('\n'):[];
      if(positions.length!==1 || !block.length || !block.every((line,i)=>lines[positions[0]+i]===line))throw new Error('已采用的方向或选题依据已变化，请先到创作方向手工检查并移除原选题');
      lines.splice(positions[0],block.length);c.growthDirection=lines.join('\n');c.directionUpdatedAt=now();removed=true;
    }
  }
  if(action==='remove')c.demandTopics=c.demandTopics.filter(t=>t.id!==record.id);else {record.title=next;record.updatedAt=now();}
  if(row && (removed || !buildTopicPool(c,{limit:10000}).topics.some(t=>t.key===row.key)) && c.topicDecisions)delete c.topicDecisions[row.key];
  if(lead){lead.events ||= [];lead.events.push({id:id(),at:now(),type:'demand-topic-revised',note:action==='remove'?'已移除人工提炼选题':'已更正人工提炼选题'});lead.updatedAt=now();}
  log(a,'demand-topic-revised',lead?.id || record.evidenceId);return writeWorkspace(email,space);
}
export function correctInquiryPublicationSource(email,{leadId,messageId,publicationId='',expectedPublicationId='',note,confirmed}={}) {
  const space=load(email),a=space.acquisition,lead=find(a.leads,leadId,'联系人'),c=customer(space,lead.customerId);
  const message=(lead.messages||[]).find(m=>m.id===messageId && m.direction==='inbound' && m.source==='manual');
  if(!message)throw new Error('找不到手工登记的咨询');
  if(confirmed!==true)throw new Error('请确认已核对咨询来源');
  const reason=str(note,'更正依据',2000,true);
  if(typeof publicationId!=='string' || publicationId.length>200 || typeof expectedPublicationId!=='string' || expectedPublicationId.length>200)throw new Error('发布来源格式不正确');
  if((message.publicationId||'')!==expectedPublicationId)throw new Error('咨询来源已变更，请刷新后重新核对');
  if(message.liveSource)throw new Error('该咨询已关联直播，不能同时关联发布作品');
  const target=publicationId ? (a.publications||[]).find(p=>isRealEvidence(p) && p.id===publicationId && p.customerId===c.id && p.platform===lead.platform && p.accountId===message.accountId && p.status==='published') : null;
  if(publicationId && !target)throw new Error('请选择同一业务、平台和接收账号的已发布作品');
  if(target && !publicationPrecedes(target.publishedAt,message.receivedAt))throw new Error('咨询早于作品发布，请核对来源和时间');
  if((message.publicationId||'')===publicationId)throw new Error('来源没有变化');
  const old=(a.publications||[]).find(p=>p.id===message.publicationId && p.customerId===c.id),before=message.publicationSnapshot||publicationSnapshot(old)||(message.publicationId?{id:message.publicationId}:null),after=publicationSnapshot(target);
  message.publicationSourceHistory=[{before,after,at:now(),note:reason},...(message.publicationSourceHistory||[])].slice(0,50);
  message.publicationId=publicationId;if(after)message.publicationSnapshot=after;else delete message.publicationSnapshot;
  lead.sourcePaths ||= [];
  const contentEvidence=(lead.messages||[]).some(m=>m.direction==='inbound'&&(m.publicationId||m.liveSource)) || (a.signals||[]).some(s=>s.customerId===c.id&&s.leadId===lead.id&&s.publicationAttribution);
  lead.sourcePaths=lead.sourcePaths.filter(p=>p!=='content');if(contentEvidence)lead.sourcePaths.push('content');
  if((lead.messages||[]).some(m=>m.direction==='inbound'&&!m.publicationId&&!m.liveSource))lead.sourcePaths=[...new Set([...lead.sourcePaths,'unknown'])];
  else if(after)lead.sourcePaths=lead.sourcePaths.filter(p=>p!=='unknown');
  if(!lead.sourcePaths.length)lead.sourcePaths=['unknown'];
  lead.events ||= [];lead.events.push({id:id(),at:now(),type:'publication-source-correction',messageId,note:reason,before:before?.id||'',after:after?.id||''});lead.updatedAt=now();
  log(a,'publication-source-corrected',message.id);return writeWorkspace(email,space);
}
export function correctInquiryLiveSource(email,{leadId,messageId,liveSource='',expectedLiveSource='',note,confirmed}={}) {
  const space=load(email),a=space.acquisition,lead=find(a.leads,leadId,'联系人'),c=customer(space,lead.customerId);
  const message=(lead.messages||[]).find(m=>m.id===messageId && m.direction==='inbound' && m.source==='manual');
  if(!message)throw new Error('找不到手工登记的咨询');
  if(confirmed!==true)throw new Error('请确认已核对咨询来源');
  const reason=str(note,'更正依据',2000,true);
  if(typeof liveSource!=='string' || liveSource.length>1000 || typeof expectedLiveSource!=='string' || expectedLiveSource.length>1000)throw new Error('直播来源格式不正确');
  if((message.liveSource?.id||'')!==expectedLiveSource)throw new Error('咨询来源已变更，请刷新后重新核对');
  if(message.publicationId)throw new Error('该咨询已关联发布作品，不能同时关联直播');
  const target=liveSource ? liveSources(c,lead.platform).find(item=>item.id===liveSource) : null;
  if(liveSource && !target)throw new Error('请选择当前业务和平台已保存的直播场次');
  if((message.liveSource?.id||'')===liveSource)throw new Error('来源没有变化');
  const before=message.liveSource||null,after=target?{...target,confirmedAt:now()}:null;
  message.liveSourceHistory=[{before,after,at:now(),note:reason},...(message.liveSourceHistory||[])].slice(0,50);
  if(after)message.liveSource=after;else delete message.liveSource;
  lead.sourcePaths ||= [];
  const contentEvidence=(lead.messages||[]).some(m=>m.direction==='inbound'&&(m.publicationId||m.liveSource)) || (a.signals||[]).some(s=>s.customerId===c.id&&s.leadId===lead.id&&s.publicationAttribution);
  lead.sourcePaths=lead.sourcePaths.filter(p=>p!=='content');if(contentEvidence)lead.sourcePaths.push('content');
  if((lead.messages||[]).some(m=>m.direction==='inbound'&&!m.publicationId&&!m.liveSource))lead.sourcePaths=[...new Set([...lead.sourcePaths,'unknown'])];
  else if(after)lead.sourcePaths=lead.sourcePaths.filter(p=>p!=='unknown');
  if(!lead.sourcePaths.length)lead.sourcePaths=['unknown'];
  lead.events ||= [];lead.events.push({id:id(),at:now(),type:'live-source-correction',messageId,note:reason,before:before?.id||'',after:after?.id||''});lead.updatedAt=now();
  log(a,'live-source-corrected',message.id);return writeWorkspace(email,space);
}
function checkedText(text, c) {
  const value = str(text, '回复草稿', 3000, true);
  const risks = checkRedline(value, c.hunt);
  if (risks.length || checkSensitiveFields([value], c.hunt).length) throw new Error('草稿命中现有行业或敏感信息限制，请修改后保存');
  return value;
}
export function leadAction(email, input) {
  const space = load(email), a = space.acquisition, lead = find(a.leads, input.leadId, '线索'), c = customer(space, lead.customerId, input.customerId);
  const note = str(input.note, '跟进说明', 2000);
  // A previous tab may still display an address or draft after a route change.
  if(lead.route==='无法联系' && ['check-contact','check-reply','check-copy','copy'].includes(input.action))
    throw new Error('当前不可联系，请核对联系条件');
  if(input.action==='check-reply'||input.action==='check-contact'){
    if(input.customerId!==c.id||!isRealEvidence(c)||!isRealEvidence(lead)||input.revision!==(lead.operationRevision||0))
      throw new Error('客户记录已变化，请刷新后重试');
    if(leadMarketingBlocked(a,lead))throw new Error('当前不可联系，请核对联系条件');
    const incoming=unansweredMessages(lead.messages).find(m=>m.id===input.messageId);
    if(!incoming||
       lead.messages.some(m=>m.replyTo===input.messageId&&['sent_manual','sent_platform'].includes(m.status)&&isRealEvidence(m)))
      throw new Error('会话已变化，请重新核对最新来信');
    if(input.action==='check-contact'){
      if(!incoming.intake?.contact || incoming.intake.contact!==input.contact)throw new Error('请重新核对咨询授权');
    }else checkedText(input.text,c);
    return space;
  }
  if(input.action==='intent-track'){
    if(!Object.hasOwn(LEAD_INTENTS,input.kind) || !['noted','replied','won','dropped'].includes(input.status))throw new Error('请选择有效的咨询类型和进展');
    if(!note)throw new Error('请填写本次进展依据');
    const current=(lead.intentTracks||[]).find(t=>t.kind===input.kind);
    if(!Number.isSafeInteger(input.baseRevision) || input.baseRevision!==(current?.revision||0))throw new Error('该咨询事项已变化，请重新载入后核对');
    const track={kind:input.kind,status:input.status,revision:(current?.revision||0)+1,note,updatedAt:now()};
    lead.intentTracks=[...(lead.intentTracks||[]).filter(t=>t.kind!==input.kind),track];
    lead.events ||= [];lead.events.push({id:id(),at:track.updatedAt,type:'intent-track',kind:track.kind,status:track.status,note,source:'manual'});
  } else if (['first-touch','follow-up','check-touch'].includes(input.action)) {
    const {contacts,policy}=qualificationDirectory(a,c.id);
    const scope=contacts.get(lead.id)?.scopes.find(s=>s.scopeId===(input.opportunityId||''));
    const check=input.action==='check-touch';
    const repeat=check?!!input.priorId:input.action==='follow-up';
    if(input.customerId!==c.id || !isRealEvidence(c) || !scope || input.evidenceVersion!==scope.evidenceVersion ||
       input.revision!==(lead.operationRevision||0) || input.opportunityRevision!==(scope.opportunity?.revision||0))
      throw new Error('客户已有沟通或需求已变化，请刷新核对');
    const {active,canStart,moment}=followupProgress(lead,scope,policy);
    if(!active || !(repeat ? moment.phase==='followup' && moment.last.id===input.priorId : canStart))
      throw new Error(moment.reason||'请先核实最新会话，避免重复联系');
    const prior=repeat?moment.last:null;
    const sender=account(a,prior?.accountId||input.accountId,c.id,lead.platform);
    const channel=prior?.channel||input.channel;
    if(!isRealEvidence(sender)||sender.mode==='intake'||(!repeat&&sender.mode==='inbox')||(!check&&input.confirmed!==true)||
       !['评论','私信','其他'].includes(channel))throw new Error('请核对实际发送账号和渠道');
    const text=str(input.text,'沟通内容',3000,true);
    if(repeat&&repeatsTouch(text,prior.text))throw new Error('与上一条内容重复，请补充有用的新信息');
    if(check){
      checkedText(text,c);
      return space;
    }
    const sentAt=confirmedSentAt(input.sentAt,null,input.sentPrecision);
    if(repeat && Date.parse(sentAt)<moment.dueAt)throw new Error('实际发送时间早于可跟进时间，请重新核对');
    if(!repeat && Date.parse(sentAt)<Date.parse(scope.sources[0].at))throw new Error('发送时间早于客户需求');
    const message={id:id(),accountId:sender.id,channel,opportunityId:scope.scopeId,text,
      ...(prior?{followupOf:prior.id,threadId:prior.threadId||''}:{}),
      direction:'outbound',status:'sent_manual',source:'manual',sentAt,createdAt:now(),sentPrecision:input.sentPrecision==='minute'?'minute':'second',
      evidence:'本人确认已在平台发送，已核对内容、账号和时间'};
    (lead.messages||=[]).push(message);
    if(!scope.opportunity && ['待核实','值得跟进'].includes(lead.stage))lead.stage='已联系';
    lead.operationRevision=(lead.operationRevision||0)+1;
    (lead.events||=[]).push({id:id(),at:now(),type:input.action,messageId:message.id,note:message.evidence});
  } else if (input.action === 'update') {
    if (input.basis!==undefined && input.basis!==followupBasis(lead)) throw new Error('跟进安排或会话已变化，请刷新核对后再保存');
    if (!LEAD_STAGES.includes(input.stage)) throw new Error('请选择有效线索阶段');
    if (!note) throw new Error('请填写本次跟进事实或阶段变化依据');
    const nextAt = str(input.nextAt, '下次跟进时间', 40);
    if (nextAt && !Number.isFinite(Date.parse(nextAt))) throw new Error('下次跟进时间无效');
    lead.stage = input.stage; lead.nextStep = str(input.nextStep, '下一步', 1000); lead.nextAt = nextAt ? new Date(nextAt).toISOString() : '';
    lead.events.push({ id: id(), at: now(), type: 'followup', stage: lead.stage, note, source: 'manual', nextStep: lead.nextStep, nextAt: lead.nextAt });
  } else if (input.action === 'block' || input.action === 'unblock') {
    if (!note) throw new Error('请填写拒绝联系或恢复联系的依据');
    const key=contactIdentity(lead),at=now();
    for(const peer of a.leads.filter(l=>l.customerId===c.id && isRealEvidence(l) && contactIdentity(l)===key)) {
      peer.doNotContact=input.action==='block';
      (peer.events||=[]).push({id:id(),at,type:input.action,note});
      if(peer.doNotContact) for(const m of peer.messages||[]) if(['draft','copied'].includes(m.status)) m.status='cancelled';
      peer.updatedAt=at;
    }
  } else if (input.action === 'takeover' || input.action === 'resume-agent') {
    if(input.action==='resume-agent'&&(!note||lead.doNotContact))throw new Error('恢复建议需填写依据，且联系人不能处于禁止联系状态');
    lead.manualTakeover = input.action==='takeover'; lead.events.push({id:id(),at:now(),type:input.action,note});
    for(const m of lead.messages)if(m.agentId&&['draft','copied'].includes(m.status)){m.stale=true;m.staleReason='人工接管状态已变化，请重新起草';}
    log(a, `conversation-${input.action}`, lead.id);
  } else if (['draft', 'check-copy', 'copy', 'sent'].includes(input.action)) {
    if (leadMarketingBlocked(a,lead)) throw new Error('该对象已禁止联系，不能生成、复制或登记发送');
    if (input.action === 'draft') {
      const op=input.opportunityId?(a.opportunities||[]).find(o=>o.id===input.opportunityId&&o.customerId===c.id&&o.leadId===lead.id):null;
      if(input.opportunityId&&!op)throw new Error('购买需求不属于当前联系人');
      const scope=op?productScope(space,c.id,op):null;
      const text = checkedText(input.text, c), acc = account(a, input.accountId, c.id, lead.platform);
      const channel = str(input.channel, '联系渠道', 50, true);
      if (!['评论', '私信', '表单', '其他'].includes(channel)) throw new Error('请选择真实联系渠道');
      const recipient = str(input.recipient, '接收对象或原帖链接', 1000, true);
      const replyTo = incomingByTime(lead.messages).filter(m => m.accountId === acc.id && m.channel === channel && (m.opportunityId||'') === (op?.id||'')).at(-1)?.id || '';
      lead.messages.push({ id: id(), direction: 'outbound', text, status: 'draft', accountId: acc.id, channel, recipient, replyTo, createdAt: now(), source: 'manual_draft', opportunityId:op?.id||'', opportunityRevision:op?.revision, productScope:scope });
    } else {
      const message = find(lead.messages, input.messageId, '草稿');
      if (!['draft', 'copied'].includes(message.status)) throw new Error('该草稿已发送或取消');
      account(a,message.accountId,c.id,lead.platform);
      if(['check-copy','copy'].includes(input.action)) {
        if(!isScopeCurrent(space,c.id,message.productScope))throw new Error('产品资料已变化，请重新起草');
        if(message.salesPlan&&message.salesPlan.version!==SALES_STRATEGY_VERSION)throw new Error('销售策略已更新，请重新起草');
        if(message.salesPlan&&!isSalesKnowledgeCurrent(space,c.id,message.productScope,message.salesPlan.knowledgeHash))throw new Error('销售资料已变化或到期，请重新起草');
        if(message.opportunityId){
          const op=(a.opportunities||[]).find(o=>o.id===message.opportunityId&&o.leadId===lead.id);
          if(!op||op.revision!==message.opportunityRevision)throw new Error('购买需求已变化，请重新起草');
          if(message.agentId&&(op.manualTakeover||lead.manualTakeover))throw new Error('人工已接管，请核对后另存人工草稿');
          if(message.salesPlan){const stop=salesStopReason({lead,op,evidence:a.signals.filter(s=>op.signalIds.includes(s.id)&&!s.isAuthorReply)});if(stop)throw new Error(stop);}
        }
        if(message.agentId){const agent=(a.agents||[]).find(r=>r.id===message.agentId);const v=agent?.versions.at(-1);
          requireCurrentAgentTrial(agent,a.agentRuns);
          if(agent?.status!=='enabled'||v.number!==message.agentVersion||v.knowledgeHash!==agentKnowledge(email,c).hash||!v.config.bindings.some(b=>b.accountId===message.accountId&&b.enabled))throw new Error('智能体配置已变化或已暂停，请重新核对');}
      }
      if (message.stale && ['check-copy','copy'].includes(input.action)) throw new Error('草稿之后有新消息，请按最新会话重新起草');
      checkedText(message.text, c);
      if (input.action === 'check-copy') return space;
      if (input.action === 'copy') message.status = 'copied';
      else {
        if (input.confirmed !== true || !note) throw new Error('请核对实际发送后填写记录依据');
        const incoming=message.replyTo ? lead.messages.find(m=>m.id===message.replyTo && m.direction==='inbound') : null;
        message.sentAt = confirmedSentAt(input.sentAt,incoming,input.sentPrecision);
        if(input.sentPrecision==='minute')message.sentPrecision='minute';
        message.status = 'sent_manual'; message.evidence = note;
        lead.needsReply = unansweredMessages(lead.messages).length > 0;
        if (!message.opportunityId && ['待核实', '值得跟进'].includes(lead.stage)) lead.stage = '已联系';
      }
    }
  } else throw new Error('不支持的线索操作');
  lead.updatedAt = now(); log(a, `lead-${input.action}`, lead.id); return writeWorkspace(email, space);
}
// Scope every draft to a purchasing need, channel and account; legacy unscoped records remain usable.
function draftContext(email, space, lead, input) {
  const c=customer(space,lead.customerId,input.customerId),a=space.acquisition;
  const op=input.opportunityId?(a.opportunities||[]).find(o=>o.id===input.opportunityId&&o.customerId===c.id&&o.leadId===lead.id):null;
  if(input.opportunityId&&!op)throw new Error('找不到当前联系人的购买需求');
  if(input.messageId){
    // The inbox may contain several independent unanswered threads. Only
    // the selected incoming message supplies the account and channel.
    const pending=unansweredMessages(lead.messages).find(m=>m.id===input.messageId && (m.opportunityId||'')===(op?.id||''));
    if(!pending)throw new Error('会话已变化，请先查看最新来信');
    lead={...lead,messages:lead.messages.filter(m=>threadKey(m)===threadKey(pending))};
  }else if(input.accountId)account(a,input.accountId,c.id,lead.platform);
  const scope=op?productScope(space,c.id,op):null;
  const context={...snapshot(c),salesMaterial:scope?.text||c.salesMaterial||'',factCards:scope?.products.length?[]:c.factCards||[],sourceMaterial:scope?.products.length?'':customerMaterialText(email,c)};
  const ids=op?op.signalIds:lead.signalIds;
  if(input.signalId&&!ids.includes(input.signalId))throw new Error('原评论不属于当前购买需求');
  const selected=a.signals.filter(s=>s.customerId===c.id&&isRealEvidence(s)&&s.status==='confirmed'&&ids.includes(s.id)&&!s.isAuthorReply&&(!input.signalId||s.id===input.signalId))
    .sort((a,b)=>Date.parse(a.publishedAt)-Date.parse(b.publishedAt));
  const evidence=selected.map(s=>({text:s.text,publishedAt:s.publishedAt,sourceType:s.sourceType,review:s.review?.note||'',video:(a.works||[]).find(w=>w.id===s.workId)?.description||'',parent:a.signals.find(p=>p.workId===s.workId&&p.recordId&&p.recordId===s.parentRecordId)?.text||''}));
  const timing=salesTiming({lead,op,evidence});
  if(timing.reason)throw new Error(timing.reason);
  const anchor=timing.message||timing.last;
  if(input.messageId && timing.message?.id!==input.messageId)throw new Error('会话已变化，请先查看最新来信');
  if(anchor && ((input.accountId && input.accountId!==anchor.accountId)||(input.channel && input.channel!==anchor.channel)))
    throw new Error('请回到客户当前的账号和渠道跟进，避免重复联系');
  const conversation=lead.messages.filter(m=>isRealEvidence(m)&&(m.direction==='inbound'||['sent_manual','sent_platform'].includes(m.status))&&
    (m.opportunityId||'')===(op?.id||'') && anchor && threadKey(m)===threadKey(anchor))
    .sort((a,b)=>eventTime(a)-eventTime(b)).slice(-12).map(m=>({direction:m.direction,text:m.text,channel:m.channel}));
  if(input.phase && timing.phase!==input.phase)throw new Error('跟进状态已变化，请刷新核对');
  const query=[op?.title||'',...evidence.map(e=>e.text),...conversation.filter(m=>m.direction==='inbound').slice(-2).map(m=>m.text)].join('\n');
  const knowledge=salesKnowledge(space,c.id,scope,query);
  const openingHint=timing.phase==='opening' && input.accountId && input.channel &&
    opportunityView(a,c.id,Date.now(),c).calibration.guidance(lead.id,op?.id||'',input);
  const salesPlan=buildSalesPlan({lead,op,scope,evidence,conversation,knowledge,openingHint});
  return {c,context,op,scope,evidence,conversation,knowledge,salesPlan};
}
export function contactSuggestion(email,input){
  const space=load(email),lead=find(space.acquisition.leads,input.leadId,'线索');
  if(leadMarketingBlocked(space.acquisition,lead))throw new Error('该对象已禁止联系，请停止营销');
  const {c,scope,salesPlan}=draftContext(email,space,lead,input);
  if(salesPlan.stopReason)throw new Error(salesPlan.stopReason);
  const text=salesTemplate(salesPlan,scope,c.name);
  return {text:checkedText(text,c),basis:'基础回复模板，不承诺未知价格或条件；发送前补齐具体答复并核对接收对象。',salesPlan};
}
export async function generateContactSuggestion(email,input,{ready=llmReady,chatFn=chat,review=reviewContentFacts}={}){
  const fallback=contactSuggestion(email,input);
  if(input.templateOnly===true)return {...fallback,method:'template'};
  if(!ready())return {...fallback,basis:`模型尚未配置，先提供基础回复模板。${fallback.basis}`,method:'template'};
  const space=load(email),lead=find(space.acquisition.leads,input.leadId,'线索');
  const scoped=draftContext(email,space,lead,input),{c,context,evidence,conversation}=scoped;
  const original=hash([scoped,lead.doNotContact,lead.manualTakeover]);
  const safeChat=async request=>{try{return await chatFn(request);}catch(error){if(error instanceof RequestBudgetError)throw error;throw new Error('模型调用未完成，请检查连接后重试');}};
  const reviewContext={...context,businessScope:scoped.knowledge.businessScope,sourceMaterial:[context.sourceMaterial||'',...scoped.knowledge.chunks.map(r=>`补充资料（不作为报价依据） ${r.title} / ${r.source}: ${r.text}`)].join('\n')};
  const text=await withBusinessModelBudget(email,c.id,'sales-draft',()=>generateSalesDraft({request:salesDraftRequest({business:snapshot(c),material:businessMaterialContext(context).text,...scoped,agentConfig:input.agentConfig,channel:input.channel}),scope:scoped.scope,salesPlan:scoped.salesPlan,question:[...conversation].reverse().find(m=>m.direction==='inbound')?.text||evidence.map(e=>e.text).join('\n'),reviewContext,platform:lead.platform,chatFn:safeChat,review,validate:value=>checkedText(value,c)}));
  const latest=load(email),current=find(latest.acquisition.leads,lead.id,'线索');
  if(leadMarketingBlocked(latest.acquisition,current)||hash([draftContext(email,latest,current,input),current.doNotContact,current.manualTakeover])!==original)throw new Error('生成期间业务资料或会话已变化，请按最新情况重新生成');
  return {text,basis:`${scoped.salesPlan.name}：${scoped.salesPlan.goal}。已完成模型事实核对，仍需审阅。`,method:'model_assisted',salesPlan:scoped.salesPlan};
}
