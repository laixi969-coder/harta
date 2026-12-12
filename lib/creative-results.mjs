import { randomUUID } from 'node:crypto';
import { safeSourceUrl } from './research.mjs';
import { publicationIdentity } from './publication-identity.mjs';
import { isRealEvidence } from '../js/evidence-kind.js';
import { effectiveContactDirectory, contactIdentity } from '../js/lead-qualification.js';
import { scopeHash } from './product-scope.mjs';

const day = 86400000;
function ensure(ok, message) {
  if (!ok) throw new Error(message);
}
export function resultOptions({ space, customer }) {
  const scoped = (key) =>
    (space.acquisition[key] || []).filter((x) => x.customerId === customer.id && isRealEvidence(x));
  const { policy, effective } = effectiveContactDirectory(space.acquisition, customer.id);
  const contacts = scoped('leads').map((l) => ({
    id: l.id,
    name: l.authorName || l.name || l.author || l.nickname || l.id,
    effective: effective.has(contactIdentity(l)),
    contactId: scopeHash(contactIdentity(l)),
  }));
  const accounts = scoped('accounts').map(({ id, name, platform }) => ({ id, name, platform }));
  return { accounts, contacts, policy };
}
export function recordPublication(ctx, input, v) {
  const { space, customer, lab } = ctx,
    { accounts, policy } = resultOptions(ctx);
  const account = accounts.find((a) => a.id === input.accountId && a.platform === input.channel);
  ensure(account, '请选择本业务的真实平台账号');
  ensure(isRealEvidence(ctx.pack) && isRealEvidence(customer), '示例业务或作品不可登记为真实发布');
  ensure(
    ['paid', 'organic', 'unknown'].includes(input.traffic) &&
      Number.isInteger(input.days) &&
      input.days >= 1 &&
      input.days <= 365,
    '请核对流量和统计窗口',
  );
  const old = input.publicationId
    ? lab.publications.find(
        (p) => p.id === input.publicationId && p.creativeVersionId === v.id && p.status === 'pending',
      )
    : null;
  ensure(!input.publicationId || old, '该登记已变化，请刷新');
  const link = typeof input.url === 'string' ? input.url.trim() : '';
  ensure(!link || (link.length <= 2000 && safeSourceUrl(link)), '请填写有效发布链接');
  const published = Boolean(link && input.confirmed === true);
  const when = Date.parse(input.publishedAt);
  ensure(!published || (Number.isFinite(when) && when <= Date.now() + 60000), '请核对实际发布时间');
  const pubs = (space.acquisition.publications ||= []);
  const existing =
    published &&
    pubs.find(
      (p) =>
        p.customerId === customer.id &&
        isRealEvidence(p) &&
        p.status === 'published' &&
        p.platform === account.platform &&
        publicationIdentity(p.platform, p.url) === publicationIdentity(account.platform, link),
    );
  if (existing)
    ensure(
      existing.content?.title === v.title &&
        existing.content?.body === v.body &&
        !existing.creativeVersionId &&
        existing.accountId === account.id &&
        existing.packId === v.packId &&
        existing.index === v.index &&
        Math.abs(Date.parse(existing.publishedAt) - when) < 60000,
      '该链接已有其他登记，请核对作品、账号和时间',
    );
  const id = existing?.id || old?.id || randomUUID(),
    createdAt = new Date().toISOString();
  const p = {
    id,
    creativeVersionId: v.id,
    experimentId: v.experimentId,
    accountId: account.id,
    accountName: account.name,
    platform: account.platform,
    goal: v.goal,
    traffic: input.traffic,
    days: input.days,
    url: link,
    status: published ? 'published' : 'pending',
    publishedAt: published ? new Date(when).toISOString() : '',
    end: published ? new Date(when + input.days * day).toISOString() : '',
    createdAt,
    policy,
    verified: false,
    views: null,
    spend: null,
    complete: false,
    snapshot: {
      parentId: v.parentId,
      title: v.title,
      body: v.body,
      locks: v.config.locks,
      files: v.files,
      motionAssetId: v.motionAssetId,
      version: v.version,
      sourceRevision: v.sourceRevision,
      product: v.product,
      label: v.label,
      variable: v.variable,
    },
  };
  if (old) Object.assign(old, p);
  else lab.publications.push(p);
  if (published) {
    const ref = { experimentId: v.experimentId, creativeVersionId: v.id };
    if (existing) Object.assign(existing, ref);
    else {
      const content = { title: v.title, body: v.body, cover: v.line };
      pubs.push({
        ...ref,
        id,
        customerId: customer.id,
        packId: v.packId,
        index: v.index,
        platform: account.platform,
        accountId: account.id,
        accountName: account.name,
        content,
        revision: scopeHash(content),
        goal: v.goal,
        status: 'published',
        origin: 'creative',
        url: link,
        publishedAt: p.publishedAt,
        createdAt,
        recordedAt: createdAt,
        confirmationSource: 'manual',
      });
    }
  }
  return id;
}
export function recordResult(ctx, input, p) {
  const { lab } = ctx;
  ensure(p?.status === 'published', '请先登记实际发布');
  if (input.action === 'metrics') {
    for (const key of ['views', 'spend']) {
      const val = input[key];
      ensure(
        val === null || (Number.isFinite(val) && val >= 0 && val <= 1e12 && (key === 'spend' || Number.isInteger(val))),
        '曝光须为非负整数，消耗须为非负金额',
      );
      p[key] = val;
    }
    p.complete = input.complete === true;
    p.verified = input.verified === true;
  } else {
    const { contacts, policy } = resultOptions(ctx);
    const contact = contacts.find((c) => c.id === input.leadId);
    ensure(contact, '请选择当前业务的联系人');
    const id = contact.contactId;
    const links = lab.inquiries.filter((r) => r.contactId === id);
    const found = links.find((r) => r.publicationId === p.id);
    if (input.action === 'attribute') {
      ensure(found, '未找到咨询');
      for (const r of links) r.source = input.unresolved ? 'pending' : r === found ? 'primary' : 'secondary';
    } else {
      const at = Date.parse(input.at);
      ensure(
        Number.isFinite(at) && at >= Date.parse(p.publishedAt) && at < Date.parse(p.end) && at <= Date.now() + 60000,
        '咨询时间须在本次发布观测窗口内',
      );
      ensure(!input.qualified || contact.effective, '请先在客户核实中按本业务标准确认有效');
      const data = {
        leadId: contact.id,
        contactId: id,
        publicationId: p.id,
        at: new Date(at).toISOString(),
        qualified: input.qualified === true,
        policy,
        checkedAt: new Date().toISOString(),
      };
      if (found) {
        if (found.qualified && !data.qualified) ensure(input.correct === true, '该联系人已确认为有效，请先确认更正');
        if (found.qualified !== data.qualified) {
          found.history ??= [];
          found.history.push({ qualified: found.qualified, policy: found.policy, checkedAt: found.checkedAt });
          Object.assign(found, data);
        }
      } else lab.inquiries.push({ ...data, source: links.length ? 'pending' : 'primary' });
    }
  }
}
export function creativeReport(lab, experimentIds, now = Date.now()) {
  const rows = lab.publications
    .filter((p) => experimentIds.includes(p.experimentId))
    .map((p) => {
      const links = lab.inquiries.filter((i) => i.publicationId === p.id);
      const count = new Set(links.filter((i) => i.source === 'primary' && i.qualified).map((i) => i.contactId)).size;
      const pending = links.filter((i) => i.source === 'pending').length;
      const missing = [];
      if (p.status !== 'published') missing.push('待登记');
      else if (Date.parse(p.end) > now) missing.push('观测中');
      if (!p.views) missing.push(p.views === 0 ? '零曝光' : '缺曝光');
      if (!p.complete) missing.push('咨询待核对');
      if (p.traffic === 'unknown') missing.push('流量未知');
      if (p.traffic === 'paid' && p.spend == null) missing.push('缺消耗');
      if (pending) missing.push('待归因');
      if (p.snapshot.variable === 'mixed') missing.push('普通素材组');
      const policies = new Set(
        [p.policy, ...links.filter((i) => i.qualified).map((i) => i.policy)].map((x) => x.revision),
      );
      if (policies.size > 1) missing.push('有效标准变化');
      const rate = p.views > 0 && p.complete ? (count * 1000) / p.views : null;
      const cost =
        p.views > 0 && p.traffic === 'paid' && count && p.complete && p.spend != null ? p.spend / count : null;
      return { ...p, count, pending, rate, cost, missing, rank: null };
    });
  // A moving attachment only pairs with its own static parent. Keep that
  // comparison independent of comparisons between different stills.
  const groups = new Map();
  for (const r of rows.filter((r) => !r.missing.length)) {
    const key = JSON.stringify([r.experimentId, r.platform, r.accountId, r.goal, r.traffic, r.days, r.policy.revision]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const group of groups.values()) {
    const stills = group.filter((r) => !r.snapshot.motionAssetId);
    if (new Set(stills.map((r) => r.snapshot.files[0].digest)).size > 1) {
      for (const r of stills) r.rank = 1 + stills.filter((other) => other.rate > r.rate).length;
    }
    for (const clip of group.filter((r) => r.snapshot.motionAssetId)) {
      const matches = stills.filter(
        (r) =>
          r.creativeVersionId === clip.snapshot.parentId &&
          r.snapshot.files[0].digest === clip.snapshot.files[0].digest,
      );
      if (matches.length) {
        const views = matches.reduce((sum, r) => sum + r.views, 0),
          count = matches.reduce((sum, r) => sum + r.count, 0);
        clip.staticRate = (1000 * count) / views;
        clip.motionDelta = clip.rate - clip.staticRate;
      }
    }
  }
  const published = rows.filter((r) => r.status === 'published');
  return {
    rows,
    total: new Set(lab.inquiries.filter((i) => i.qualified).map((i) => i.contactId)).size,
    pending: new Set(lab.inquiries.filter((i) => i.source === 'pending').map((i) => i.contactId)).size,
    verified: published.filter((r) => r.verified).length,
    published: published.length,
  };
}
export function reportCsv(report) {
  const clean = (x) => {
    const s = String(x ?? '');
    return '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
  };
  return (
    '\ufeff' +
    [
      [
        '素材组',
        '版本',
        '平台',
        '账号',
        '流量',
        '链接',
        '开始',
        '截止',
        '曝光',
        '消耗',
        '有效咨询',
        '每千曝光有效咨询',
        '单个有效咨询成本',
        '来源',
        '缺失项',
        '组内排名',
        '同底图静态每千曝光',
        '微动每千曝光增量',
      ],
      ...report.rows.map((r) => [
        r.experimentId,
        r.snapshot.label,
        r.platform,
        r.accountName,
        r.traffic,
        r.url,
        r.publishedAt,
        r.end,
        r.views,
        r.spend,
        r.count,
        r.rate?.toFixed(2),
        r.cost?.toFixed(2),
        r.verified ? '已核实' : '待核实',
        r.missing.join('、'),
        r.rank,
        r.staticRate?.toFixed(2),
        r.motionDelta?.toFixed(2),
      ]),
    ]
      .map((row) => row.map(clean).join(','))
      .join('\r\n')
  );
}
