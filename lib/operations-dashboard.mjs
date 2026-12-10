import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { listUsersPublic, listWhitelist, workspaceId } from './auth.mjs';
import { businessStoreDirectory } from './model-budget.mjs';
import { globalModelDailyLimits } from './model-spend.mjs';
import { openingRequests } from './opening-requests.mjs';
import { businessResults } from '../js/business-results.js';
import { isRealEvidence } from '../js/evidence-kind.js';
import { verifiedLeadSignal } from '../js/contact-boundaries.js';

export const reportWindows = [7, 30, 90];
const DAY = 86400000;
const dayKey = value => new Date(value).toISOString().slice(0, 10);
const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);

async function readModelLedger(base, start, end, previousStart, users) {
  const empty = { daily: [], models: [], states: [], bills: [], monthlyBills: [], accounts: [], accountCosts: [],
    memberUsage: new Map(), previous: { calls: 0, reservedCents: 0, detailed: 0, priced: 0, estimatedUsd: null } };
  const file = path.join(base, 'data', 'model-spend.sqlite');
  try { await stat(file); }
  catch (error) { if (error.code === 'ENOENT') return empty; throw error; }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=3000; BEGIN');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
    const range = 'day BETWEEN ? AND ?';
    const query = sql => db.prepare(sql).all(start, end);
    const daily = tables.has('spend') ? query(`SELECT day, calls, cents FROM spend WHERE owner='*' AND ${range} ORDER BY day`) : [];
    const report = { ...empty, daily };
    const knownOwners = new Map(users.map(user => [
      createHash('sha256').update(user.email.toLowerCase()).digest('hex'), user.email,
    ]));
    if (tables.has('spend')) {
      const owners = query(`SELECT owner, SUM(cents) cents, SUM(calls) calls FROM spend
        WHERE owner<>'*' AND ${range} GROUP BY owner ORDER BY cents DESC, owner`);
      report.accounts = owners.slice(0, 10).map(({ owner, calls, cents }) => ({ account: knownOwners.get(owner) || '系统或未匹配账号', calls, cents }));
      for (const row of owners) {
        if (knownOwners.has(row.owner)) report.memberUsage.set(knownOwners.get(row.owner), { calls: row.calls });
      }
      Object.assign(report.previous, db.prepare(`SELECT COALESCE(SUM(calls),0) calls, COALESCE(SUM(cents),0) reservedCents
        FROM spend WHERE owner='*' AND day>=? AND day<?`).get(previousStart, start));
    }
    if (tables.has('model_calls')) {
      report.models = query(`SELECT model, COUNT(*) attempts, SUM(input_tokens) inputTokens, SUM(output_tokens) outputTokens,
        COUNT(CASE WHEN input_tokens IS NOT NULL AND output_tokens IS NOT NULL THEN 1 END) usageReports,
        SUM(estimated_usd) estimatedUsd, COUNT(estimated_usd) priced, COUNT(elapsed_ms) timed,
        AVG(elapsed_ms) avgMs FROM model_calls WHERE ${range} GROUP BY model ORDER BY attempts DESC, model`);
      report.states = query(`SELECT state, COUNT(*) count FROM model_calls WHERE ${range} GROUP BY state`);
      const byAccount = query(`SELECT owner, COUNT(*) attempts, COUNT(estimated_usd) priced, SUM(estimated_usd) estimatedUsd
        FROM model_calls WHERE ${range} GROUP BY owner ORDER BY estimatedUsd DESC, owner`);
      report.accountCosts = byAccount.filter(row => row.priced).slice(0, 10).map(({ owner, ...row }) => ({ ...row, account:knownOwners.get(owner) || '系统或未匹配账号' }));
      for (const {owner, priced, estimatedUsd} of byAccount) {
        const email = knownOwners.get(owner);
        if (email) report.memberUsage.set(email, { ...report.memberUsage.get(email), priced, estimatedUsd });
      }
      Object.assign(report.previous, db.prepare(`SELECT COUNT(*) detailed, COUNT(estimated_usd) priced, SUM(estimated_usd) estimatedUsd
        FROM model_calls WHERE day>=? AND day<?`).get(previousStart, start));
      const measured = query(`SELECT day, COUNT(estimated_usd) priced, SUM(estimated_usd) estimatedUsd
        FROM model_calls WHERE ${range} GROUP BY day`);
      const byDay = new Map(daily.map(row => [row.day, row]));
      for (const row of measured) byDay.set(row.day, { ...byDay.get(row.day), ...row });
      report.daily = [...byDay.values()];
    }
    if (tables.has('statements')) {
      report.bills = query(`SELECT currency, SUM(cents) cents, COUNT(*) count
        FROM statements WHERE periodEnd BETWEEN ? AND ? GROUP BY currency ORDER BY currency`);
      report.monthlyBills = query(`SELECT substr(periodEnd, 1, 7) month, currency, SUM(cents) cents FROM statements
        WHERE periodEnd BETWEEN ? AND ? GROUP BY month, currency ORDER BY month, currency`);
    }
    return report;
  } finally { db.close(); }
}

async function businessUsage(email, customerId, base, start, end) {
  const file = path.join(businessStoreDirectory(email, customerId, base), 'openfind.sqlite');
  try { await stat(file); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=2000');
    const rows = db.prepare("SELECT id, value FROM entities WHERE kind='requestUsage' AND id BETWEEN ? AND ?")
      .all('day:' + start, 'day:' + end);
    return rows.map(row => ({ ...JSON.parse(row.value), day: row.id.slice(4) }));
  } finally { db.close(); }
}

const contactSources = () => ({ active: 0, content: 0, both: 0, unknown: 0, qualified: 0 });
const batchSample = () => ({ saved: 0, linked: 0, fullyPriced: 0, estimatedUsd: 0 });

function workspaceMetrics(space, member, start, previousStart, lastTime) {
  const customers = (space.customers || []).filter(isRealEvidence);
  const ids = new Set(customers.map(customer => customer.id));
  const acquisition = space.acquisition || {};
  const rows = key => (acquisition[key] || []).filter(row => ids.has(row.customerId) && isRealEvidence(row));
  const daily = new Map(), sources = contactSources(), batchCosts = batchSample();
  function action(value, kind) {
    const time = typeof value === 'number' ? new Date(value).getTime() : Date.parse(value);
    if (!Number.isFinite(time) || time > lastTime) return;
    const day = dayKey(time);
    if (!member.lastActive || day > member.lastActive) member.lastActive = day;
    if (day < start) {
      if (day >= previousStart) member.previous = true;
      return false;
    }
    if (!daily.has(day)) daily.set(day, { users: 1, batches: 0, reviews: 0, publications: 0, inquiries: 0 });
    daily.get(day)[kind]++;
    return true;
  }
  for (const customer of customers) {
    for (const batch of (customer.drops || []).filter(isRealEvidence)) {
      if (!action(batch.createdAt || batch.date, 'batches')) continue;
      batchCosts.saved++;
      const usage = batch.modelUsage;
      if (!Number.isSafeInteger(usage?.attempts) || usage.attempts <= 0) continue;
      batchCosts.linked++;
      if (usage.pricedCalls !== usage.attempts || !Number.isFinite(usage.estimatedUsd) || usage.estimatedUsd < 0) continue;
      batchCosts.fullyPriced++;
      batchCosts.estimatedUsd += usage.estimatedUsd;
    }
    const result = businessResults(acquisition, customer.id);
    const active = result.paths.active.contacts, content = result.paths.content.contacts, both = result.overlapContacts;
    sources.active += active - both;
    sources.content += content - both;
    sources.both += both;
    sources.unknown += result.contacts - active - content + both;
    sources.qualified += result.qualified;
    for (const key of ['contacts', 'qualified', 'contacted', 'wonContacts']) member.outcomes[key] += result[key];
  }
  const works = new Map();
  for (const work of rows('works')) {
    if (!works.has(work.customerId)) works.set(work.customerId, new Set());
    works.get(work.customerId).add(work.id);
  }
  const noWorks = new Set();
  for (const signal of rows('signals')) {
    if (verifiedLeadSignal(signal, works.get(signal.customerId) || noWorks)) action(signal.review?.at, 'reviews');
  }
  for (const publication of rows('publications')) {
    if (publication.status === 'published') action(publication.recordedAt || publication.createdAt, 'publications');
  }
  for (const lead of rows('leads')) {
    for (const message of (lead.messages || []).filter(isRealEvidence)) {
      if (message.direction === 'inbound' && message.source === 'manual') action(message.createdAt, 'inquiries');
    }
  }
  member.activeDays = daily.size;
  return { daily, sources, batchCosts, customers };
}

function addCounts(target, counts) {
  for (const [key, value] of Object.entries(counts)) target[key] += value;
}

function customerSegment(member) {
  if (member.access !== 'enabled') return member.access;
  if (member.activeDays === null) return 'unreadable';
  if (member.activeDays > 0) return 'active';
  if (member.previous) return 'lapsed';
  if (member.lastActive) return 'dormant';
  return member.businesses ? 'awaitingActivity' : 'awaitingSetup';
}

export async function operationsDashboard(length, {
  base = process.cwd(), now = new Date(), users = listUsersPublic(), whitelist = listWhitelist(), openings = openingRequests(),
} = {}) {
  if (!reportWindows.includes(length)) throw new RangeError('不支持的统计周期');
  const today = Date.parse(dayKey(now) + 'T00:00:00Z');
  const start = dayKey(today - (length - 1) * DAY);
  const previousStart = dayKey(today - (2 * length - 1) * DAY);
  const days = new Map();
  for (let i = length - 1; i >= 0; i--) {
    const day = dayKey(today - i * DAY);
    days.set(day, { day, users: 0, batches: 0, reviews: 0, publications: 0, inquiries: 0, apiRequests: 0, modelRequests: 0 });
  }
  const issues = [];
  let costs = null;
  try { costs = await readModelLedger(base, start, dayKey(today), previousStart, users); }
  catch { issues.push('模型台账读取失败，费用与调用数据暂不可用。'); }
  const allowed = new Set(whitelist);
  const registered = new Set(users.map(user => user.email));
  const access = { enabled: 0, invited: whitelist.filter(email => !registered.has(email)).length, reset: 0, disabled: 0 };
  const sources = contactSources();
  const audience = { current: 0, previous: 0, returning: 0, businesses: 0, withBusiness: 0 };
  const members = [];
  const batchCosts = batchSample();
  let missing = 0, unreadBudgets = 0;
  const providers = new Map();
  for (const user of users.filter(user => user.role !== 'admin')) {
    const accountAccess = !allowed.has(user.email) ? 'disabled' : user.hasPassword ? 'enabled' : 'reset';
    access[accountAccess]++;
    const usage = costs?.memberUsage.get(user.email);
    const member = { email: user.email, access: accountAccess, activeDays: 0, previous: false, lastActive: null, businesses: 0,
      outcomes: { contacts: 0, qualified: 0, contacted: 0, wonContacts: 0 },
      calls: costs ? usage?.calls ?? 0 : null, priced: costs ? usage?.priced ?? 0 : null, estimatedUsd: usage?.estimatedUsd ?? null };
    members.push(member);
    let metrics;
    try {
      const space = JSON.parse(await readFile(path.join(base, 'data', 'workspaces', workspaceId(user.email) + '.json'), 'utf8'));
      if (!space || typeof space !== 'object' || Array.isArray(space)) throw Error('无效工作区');
      metrics = workspaceMetrics(space, member, start, previousStart, now.getTime());
    } catch (error) {
      if (error.code !== 'ENOENT') {
        missing++;
        Object.assign(member, { activeDays: null, previous: false, lastActive: null, businesses: null, outcomes: null });
      }
      continue;
    }
    addCounts(sources, metrics.sources);
    addCounts(batchCosts, metrics.batchCosts);
    for (const [day, counts] of metrics.daily) addCounts(days.get(day), counts);
    const businesses = metrics.customers;
    member.businesses = businesses.length;
    audience.businesses += businesses.length;
    if (businesses.length) audience.withBusiness++;
    for (const customer of businesses) {
      try {
        const usage = await businessUsage(user.email, customer.id, base, start, dayKey(today));
        for (const row of usage) {
          const day = days.get(row.day);
          day.apiRequests += row.api;
          day.modelRequests += row.model;
          for (const [key, count] of Object.entries(row.providers || {})) providers.set(key, (providers.get(key) || 0) + count);
        }
      } catch { unreadBudgets++; }
    }
    if (member.activeDays) audience.current++;
    if (member.previous) audience.previous++;
    if (member.activeDays && member.previous) audience.returning++;
  }
  if (missing) issues.push(`${missing} 个成员工作区无法读取，用户和获客图表只含可读记录。`);
  if (unreadBudgets) issues.push(`${unreadBudgets} 个业务的请求台账无法读取，资源使用仅含可读记录。`);
  const resources = [...providers].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const plans = new Map();
  for (const row of openings) plans.set(row.planName, (plans.get(row.planName) || 0) + 1);
  if (costs) {
    for (const row of costs.daily) Object.assign(days.get(row.day), row);
    try { costs.dailyLimits = globalModelDailyLimits(); }
    catch { issues.push('全站模型每日额度配置无效，暂时无法比较今日额度。'); }
    costs.calls = sum(costs.daily, 'calls');
    costs.reservedCents = sum(costs.daily, 'cents');
    costs.detailed = sum(costs.models, 'attempts');
    costs.priced = sum(costs.models, 'priced');
    costs.estimatedUsd = costs.priced ? sum(costs.models, 'estimatedUsd') : null;
    delete costs.daily;
    delete costs.memberUsage;
  }
  for (const member of members) member.segment = customerSegment(member);
  return { start, end: dayKey(today), previousStart, daily: [...days.values()], costs, resources, audience, access, sources, issues, members, batchCosts,
    openings: [...plans].map(([plan, count]) => ({ plan, count })).sort((a, b) => b.count - a.count) };
}
