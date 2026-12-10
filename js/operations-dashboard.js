const root = document.querySelector('[data-view="operations"]');
const panel = root.querySelector('#ops-panel');
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const dollars = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
const number = value => value == null ? '—' : format.format(value);
const usd = value => value == null ? '未计价' : dollars.format(value);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const total = (rows, key) => rows.reduce((n, r) => n + (r[key] || 0), 0);
const pct = (a, b) => b ? number(100 * a / b) + '%' : '—';
const palette = ['var(--ops-primary)', 'var(--ops-secondary)', 'var(--ops-third)', 'var(--ops-muted)', 'var(--down)'];
let data, request, section = 'cost';
const selections = { cost: 'estimatedUsd', resources: 'apiRequests', growth: 'reviews' };
const customerFilter = { segment: 'all', query: '', page: 0 };

function tile(title, value, detail) {
  return `<div><dt>${title}</dt><dd>${value}</dd><small>${detail}</small></div>`;
}
function card(title, subtitle, content, wide = false) {
  return `<section class="ops-card${wide ? ' ops-wide' : ''}"><header><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</header>${content}</section>`;
}
function table(headers, rows, caption) {
  return `<div class="ops-scroll" tabindex="0" role="region" aria-label="${caption}"><table><caption class="ops-sr">${caption}</caption><thead><tr>${headers.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map((v, i) => i ? `<td>${escape(v)}</td>` : `<th scope="row">${escape(v)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const empty = label => `<p class="ops-empty">${label}</p>`;
function bars(rows, label = '条') {
  const max = Math.max(0, ...rows.map(r => r.value)) || 1;
  return `<ul class="ops-bars">${rows.map((r, i) => `<li><div><span>${escape(r.name)}</span><strong>${(label === 'USD' ? usd(r.value) : number(r.value))} <small>${label === 'USD' ? '' : label}</small></strong></div><div class="ops-track" aria-hidden="true"><i style="width:${100 * r.value / max}%;background:${palette[i % palette.length]}"></i></div></li>`).join('')}</ul>`;
}
function distribution(items, unit) {
  const count = items.reduce((n, r) => n + r.value, 0);
  let offset = 0;
  const stops = items.map((r, i) => {
    const before = offset;
    offset += count ? 100 * r.value / count : 0;
    return `${palette[i % palette.length]} ${before}% ${offset}%`;
  });
  return `<div class="ops-distribution"><div aria-hidden="true" class="ops-ring" style="--ring:${count ? 'conic-gradient(' + stops.join(',') + ')' : 'var(--border)'}"><div><b>${number(count)}</b><small>${unit}</small></div></div><ul>${items.map((r, i) => `<li><span class="ops-dot" style="background:${palette[i % palette.length]}"></span><span>${escape(r.name)}</span><strong>${number(r.value)}</strong></li>`).join('')}</ul></div>`;
}
const series = {
  calls: ['调用尝试', '次'], estimatedUsd: ['按费率估算', 'USD'], cents: ['保护预留', 'USD'],
  apiRequests: ['数据源请求', '次'], modelRequests: ['业务模型请求', '次'],
  users: ['业务活跃', '个账号'], reviews: ['已核实需求', '条'], publications: ['登记发布', '条'],
  inquiries: ['登记来信', '条'], batches: ['内容批次', '批'],
};
function amount(row, key) {
  if (key === 'estimatedUsd') return row.estimatedUsd ?? null;
  if (key === 'cents') return (row.cents || 0) / 100;
  return row[key] || 0;
}
const display = (value, key) => series[key][1] === 'USD' ? usd(value) : number(value);

function trend(keys, selected, style = 'bars') {
  const values = data.daily.map(row => amount(row, selected));
  const highest = Math.max(0, ...values.filter(v => v != null));
  const n = values.length, width = 720, height = 132, slot = width / n;
  const scale = value => highest ? height - height * value / highest : height;
  const points = values.map((v, i) => [slot * (i + 0.5), scale(v || 0)]);
  const drawable = style === 'line' && highest
    ? `<polygon fill="var(--ops-fill)" points="${slot/2},${height} ${points.map(p => p.join(',')).join(' ')} ${width-slot/2},${height}"/><polyline points="${points.map(p => p.join(',')).join(' ')}" stroke="var(--ops-primary)" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/>`
    : values.map((v, i) => v > 0 ? `<rect x="${slot*(i+.15)}" y="${scale(v)}" width="${slot*.7}" height="${height-scale(v)}" rx="2" fill="var(--ops-primary)"/>` : '').join('');
  const missing = selected === 'estimatedUsd' ? values.map((value, i) => {
    if (value != null || !data.daily[i].calls) return '';
    return `<path d="M${slot*(i+.2)} 132l${slot*.6} -5" stroke="var(--ops-muted)" vector-effect="non-scaling-stroke"/>`;
  }).join('') : '';
  const emptyText = selected === 'estimatedUsd' && values.every(v => v == null) ? '本期暂无可计价调用' : '本期无非零记录';
  const chart = `<div class="ops-chart">
    <div class="ops-chart-unit">${series[selected][1]}</div>
    <div class="ops-chart-y"><span>${display(highest, selected)}</span><span>0</span></div>
    <div class="ops-plot" data-ops-trend="${selected}" role="slider" tabindex="0"
      aria-label="${series[selected][0]}，按左右键查看逐日数据" aria-valuemin="1" aria-valuemax="${n}"
      aria-valuenow="${n}" aria-valuetext="${data.end} ${display(values[n-1], selected)}">
      <output class="ops-point" hidden></output>
      <svg aria-hidden="true" viewBox="0 -3 720 138" preserveAspectRatio="none">
        <path d="M0 0h720M0 66h720M0 132h720" stroke="var(--rule)" fill="none" vector-effect="non-scaling-stroke"/>
        ${drawable}${missing}
      </svg>
      ${highest ? '' : `<span class="ops-no-points" aria-hidden="true">${emptyText}</span>`}
    </div>
    <div class="ops-axis"><span>${data.start.slice(5)}</span><span>${data.daily[Math.floor(n/2)].day.slice(5)}</span><span>${data.end.slice(5)}</span></div>
  </div>`;
  const picker = keys.length > 1 ? `<div class="ops-picker" role="group" aria-label="趋势指标">${keys.map(k => `<button type="button" data-ops-series="${k}" aria-pressed="${k === selected}">${series[k][0]}</button>`).join('')}</div>` : '';
  const includesCost = keys.includes('estimatedUsd');
  const headers = ['日期', ...keys.map(k => series[k][0] + '（' + series[k][1] + '）')];
  if (includesCost) headers.push('可计价 / 调用');
  const rows = [...data.daily].reverse().map(row => {
    const cells = [row.day, ...keys.map(k => display(amount(row, k), k))];
    if (includesCost) cells.push((row.priced || 0) + ' / ' + (row.calls || 0));
    return cells;
  });
  const gaps = selected === 'estimatedUsd' && data.daily.some(r => r.calls && r.estimatedUsd == null);
  return picker + chart + (gaps ? '<p class="ops-foot">斜线标记有调用但整日未计价的日期。</p>' : '') + `<details class="ops-details"><summary>逐日明细</summary>${table(headers, rows, '每日趋势明细')}</details>`;
}

function costComparison(c) {
  const p = c.previous;
  if (!p) return '';
  const signed = (n, formatter) => (n > 0 ? '+' : n < 0 ? '−' : '') + formatter(Math.abs(n));
  const complete = period => period.calls > 0 && period.priced === period.calls && period.detailed === period.calls;
  const average = period => period.priced ? usd(period.estimatedUsd / period.priced) : '—';
  const previousEnd = new Date(Date.parse(data.start) - 86400000).toISOString().slice(0,10);
  return card('与上期相比', `上期 ${data.previousStart} 至 ${previousEnd}。本期含尚未结束的今天。`, table(
    ['指标', '上期', '本期', '变化'], [
      ['调用尝试', number(p.calls), number(c.calls), signed(c.calls - p.calls, number)],
      ['预算预留', usd(p.reservedCents / 100), usd(c.reservedCents / 100), signed((c.reservedCents - p.reservedCents) / 100, usd)],
      ['计价覆盖', p.priced + ' / ' + p.calls, c.priced + ' / ' + c.calls,
        p.calls && c.calls ? signed(100 * (c.priced / c.calls - p.priced / p.calls), number) + ' 个百分点' : '—'],
      ['已计价金额', usd(p.estimatedUsd), usd(c.estimatedUsd),
        complete(c) && complete(p) ? signed(c.estimatedUsd - p.estimatedUsd, usd) : '计价覆盖不足'],
      ['已计价样本均价 / 次', average(p), average(c), '—'],
    ], '模型费用与上期比较'));
}
function costCoverage(c) {
  const reported = total(c.models, 'usageReports');
  const legacy = Math.max(0, c.calls - c.detailed);
  const missingTokens = c.detailed - reported, unpriced = reported - c.priced;
  const gaps = [
    {name:'仅有预留记录', value:legacy}, {name:'用量回传不完整', value:missingTokens},
    {name:'已有用量待计价', value:unpriced}, {name:'已计价', value:c.priced},
  ];
  const tips = [];
  if (legacy) tips.push('仅有预留的历史调用可通过供应商账单核对。');
  if (missingTokens) tips.push('用量缺失时，查看调用响应状态和模型的 Token 回传。');
  if (unpriced) tips.push('已有用量的未计价调用，需核对模型费率和缓存计费。');
  if (c.detailed > c.calls) tips.push('逐次明细多于同期预留，需核对台账。');
  return card('计价覆盖与缺口', '', distribution(gaps, '次调用') +
    (tips.length ? '<p class="ops-foot">' + tips.join(' ') + '</p>' : ''));
}
function operationalCosts(c) {
  const cards = [];
  if (c.dailyLimits) {
    const today = data.daily.at(-1);
    const meters = [['调用尝试', today.calls || 0, c.dailyLimits.calls, number], ['预算预留', (today.cents || 0) / 100, c.dailyLimits.cents / 100, usd]]
      .map(([label, used, limit, formatter]) => `<label class="ops-meter"><span>${label}<strong>${formatter(used)} / ${formatter(limit)}</strong></span><progress value="${used}" max="${limit}">${pct(used, limit)}</progress></label>`).join('');
    cards.push(card('今日模型额度', '全站共用额度，每日 UTC 00:00 重置。', meters));
  }
  const b = data.batchCosts;
  if (b) {
    const unitCost = b.fullyPriced ? usd(b.estimatedUsd / b.fullyPriced) : '—';
    cards.push(card('每批内容的模型成本', '按本期保存日期统计。均价只取有调用快照且快照内全部调用已计价的批次。',
      `<p class="ops-stat">${unitCost}<small>每批平均估算费用 · USD</small></p>` + bars([
        {name:'本期保存', value:b.saved}, {name:'已关联模型调用', value:b.linked}, {name:'完整计价样本', value:b.fullyPriced},
      ], '批')));
  }
  return cards.join('');
}
function costPanel() {
  const c = data.costs;
  if (!c) return empty('费用与用量暂不可用');
  const modelRows = c.models.map(r => [r.model || '未记录模型', number(r.attempts),
    number(r.inputTokens), number(r.outputTokens), r.usageReports + ' / ' + r.attempts,
    usd(r.estimatedUsd), r.priced + ' / ' + r.attempts, r.priced ? usd(r.estimatedUsd / r.priced) : '—', r.timed ? number(r.avgMs / 1000) + ' 秒' : '—']);
  const states = new Map(c.states.map(r => [r.state, r.count]));
  const statusRows = [
    { name: '已读取响应', value: states.get('completed') || 0 },
    { name: '已收到响应头', value: states.get('responded') || 0 },
    { name: 'HTTP 错误', value: states.get('http_error') || 0 },
    { name: '读取错误', value: states.get('read_error') || 0 },
    { name: '结果待确认', value: (states.get('unknown') || 0) + (states.get('sent') || 0) },
  ];
  const pricedModels = c.models.filter(r => r.priced > 0).sort((a,b) => b.estimatedUsd - a.estimatedUsd).slice(0, 8)
    .map(r => ({ name:r.model || '未记录模型', value:r.estimatedUsd }));
  const tokens = ['inputTokens','outputTokens'].map((key, i) => ({
    name: i ? '已上报输出' : '已上报输入', value:total(c.models,key),
  }));
  const ranking = c.accounts.map(r => [r.account, number(r.calls), usd(r.cents / 100)]);
  const accountCosts = c.accountCosts.map(r => [r.account, usd(r.estimatedUsd), r.priced + ' / ' + r.attempts]);
  const billRows = c.bills.map(r => [r.currency, number(r.count), number(r.cents / 100)]);
  const billCharts = c.bills.map(b => {
    const months = c.monthlyBills.filter(r => r.currency === b.currency).map(r => ({ name:r.month, value:r.cents / 100 }));
    return `<h3>${b.currency} 账期金额</h3>` + bars(months, b.currency);
  }).join('');
  return [
    card('成本与调用趋势', '保护预留按请求上限累计。费用估算只计入有用量和适用费率的调用。', trend(['estimatedUsd','cents','calls'], selections.cost), true),
    costComparison(c), costCoverage(c), operationalCosts(c),
    card('调用响应状态', `有逐次记录 ${number(c.detailed)} 次，全站预留调用 ${number(c.calls)} 次。`, distribution(statusRows, '次明细')),
    card('账号费用排名', '按可计价调用的估算金额排序，显示前 10 个账号。', (accountCosts.length ? table(['账号','估算 USD','计价 / 明细'], accountCosts, '账号费用排名') : empty('本期暂无可计价的账号调用')) +
      `<details class="ops-details"><summary>按预算预留查看</summary>${ranking.length ? table(['账号','调用次数','预留 USD'], ranking, '预算预留排名') : empty('本期暂无账号预留记录')}</details>`),
    card('模型用量与计价', '均价只含已计价调用。耗时取已记录耗时的调用。', modelRows.length ? table(['模型','调用次数','输入 Token','输出 Token','用量覆盖','估算 USD','计价覆盖','均价 / 次','平均耗时'], modelRows, '模型用量与计价') : empty('本期暂无逐模型调用明细'), true),
    card('模型估算费用排名', '按已计价调用金额排序，显示前 8 个模型。', pricedModels.length ? bars(pricedModels, 'USD') : empty('本期暂无可计价调用')),
    card('输入与输出 Token', '仅累计供应商返回的用量。', c.models.some(r => r.inputTokens != null || r.outputTokens != null) ? bars(tokens, 'Token') : empty('本期暂无 Token 用量回传')),
    card('供应商账单', '按账期结束日汇总账号手工登记金额，各币种独立展示。', billRows.length ? billCharts + table(['币种','登记笔数','登记金额'], billRows, '供应商账单') : empty('本期暂无登记账单'), true),
  ].join('');
}
const purposeNames = {
  'content-generation':'内容生成', 'sales-draft':'销售草稿', 'agent-trial':'智能体试运行',
  'harta-qualification-model':'Harta 评论复核', 'qualification-model':'评论复核',
};
function resourcePanel() {
  const rows = data.resources.slice(0, 10).map(r => ({ name:purposeNames[r.name] || r.name, value:r.value }));
  return [
    card('业务请求趋势', '按普通成员业务的请求台账统计，含翻页和重试。业务模型请求也可能计入全站模型调用。', trend(['apiRequests','modelRequests'], selections.resources), true),
    card('请求类型', '本期已记入业务预算的尝试次数', distribution([
      { name:'数据源请求', value:total(data.daily, 'apiRequests') }, { name:'业务模型请求', value:total(data.daily, 'modelRequests') },
    ], '次请求')),
    card('来源与用途排名', '按业务台账中的数据源或模型用途汇总，显示前 10 项。', rows.length ? bars(rows, '次') : empty('本期暂无业务请求记录')),
  ].join('');
}
const segmentNames = {
  lapsed:'上期活跃、本期未回访', awaitingSetup:'待建业务档案', awaitingActivity:'已建档待首次业务动作',
  dormant:'连续两期无业务动作', active:'本期活跃', reset:'待重设激活', disabled:'已停用', unreadable:'工作区暂不可读',
};
const segmentActions = {
  lapsed:'回访上次使用情况', awaitingSetup:'协助建立首个业务档案', awaitingActivity:'引导完成首次业务动作',
  dormant:'确认是否仍有使用需求', reset:'协助恢复登录',
};
const callsWithoutActivity = member => member.access === 'enabled' && member.activeDays === 0 && member.calls > 0;
function customerRows() {
  const { segment, query } = customerFilter;
  const rows = data.members.filter(m => (segment === 'all' || (segment === 'callsOnly' ? callsWithoutActivity(m) : m.segment === segment))
    && m.email.toLowerCase().includes(query.trim().toLowerCase()));
  const order = Object.keys(segmentNames);
  rows.sort((a, b) => order.indexOf(a.segment) - order.indexOf(b.segment) || (b.calls || 0) - (a.calls || 0) || a.email.localeCompare(b.email));
  if (!rows.length) return empty('没有符合当前条件的客户账号');
  const size = 25, pages = Math.ceil(rows.length / size);
  customerFilter.page = Math.min(customerFilter.page, pages - 1);
  const offset = customerFilter.page * size;
  const current = rows.slice(offset, offset + size);
  const pager = pages > 1 ? `<div class="ops-pager"><button type="button" class="btn ghost" data-ops-page="-1" ${offset === 0 ? 'disabled' : ''}>上一页</button>
    <span role="status">${offset + 1}–${offset + current.length} / ${rows.length} 个账号</span>
    <button type="button" class="btn ghost" data-ops-page="1" ${customerFilter.page + 1 === pages ? 'disabled' : ''}>下一页</button></div>` : '';
  return table(['客户账号','运营状态','跟进建议','最近业务动作（UTC）','本期活跃天数','本期计价 / 调用','本期估算 USD','有效 / 全部联系人','已成交联系人'],
    current.map(m => [m.email, segmentNames[m.segment], segmentActions[m.segment] || '—', m.lastActive || '—', number(m.activeDays),
      m.calls == null ? '—' : m.priced + ' / ' + m.calls, m.calls || m.priced ? usd(m.estimatedUsd) : '—',
      m.outcomes ? m.outcomes.qualified + ' / ' + m.outcomes.contacts : '—', number(m.outcomes?.wonContacts)]), '平台客户运营明细') + pager;
}
function customerCards() {
  if (!data.members) return '';
  const eligible = data.members.filter(m => m.access === 'enabled');
  const segments = ['lapsed','awaitingSetup','awaitingActivity','dormant','active'];
  const options = [['all','全部客户'], ...Object.entries(segmentNames), ['callsOnly','有调用且本期无业务动作']];
  const filters = `<div class="ops-filters"><div><label for="ops-member-segment">运营状态</label><select id="ops-member-segment" data-ops-segment>${options.map(([key, label]) =>
    `<option value="${key}"${customerFilter.segment === key ? ' selected' : ''}>${label}</option>`).join('')}</select></div>
    <div><label for="ops-member-query">客户账号</label><input id="ops-member-query" type="search" data-ops-query placeholder="搜索邮箱" value="${escape(customerFilter.query)}"></div></div>`;
  return card('客户运营分层', '统计可登录且工作区可读的成员。业务动作按已保存的记录判断。', bars(segments.map(key =>
    ({ name:segmentNames[key], value:eligible.filter(m => m.segment === key).length })), '个账号')) +
    card('客户运营明细', '用量与活跃按所选周期统计。联系人和成交人数为客户各业务当前记录的合计。', filters + '<div data-ops-members>' + customerRows() + '</div>', true);
}
function userPanel() {
  const a = data.audience, access = data.access;
  const plans = data.openings.map(r => ({ name: r.plan, value: r.count }));
  const previousEnd = new Date(Date.parse(data.start) - 86400000).toISOString().slice(0,10);
  const returnRate = pct(a.returning, a.previous);
  return [
    card('业务活跃趋势', '按成员账号逐日去重。计入已保存内容批次、核实需求、登记发布和手工登记来信。', trend(['users'], 'users', 'line'), true),
    card('跨期回访', `上期 ${data.previousStart} 至 ${previousEnd}。本期截至当前。`,
      `<p class="ops-stat">${returnRate}<small>上期活跃账号本期回访率</small></p>` + bars([
        { name:'上期活跃', value:a.previous }, { name:'两期均活跃', value:a.returning }, { name:'仅本期活跃', value:a.current-a.returning },
      ], '个')),
    customerCards(),
    card('账号状态', '当前快照 · 普通成员账号', distribution([
      { name:'已开通可登录', value:access.enabled }, { name:'已邀请待注册', value:access.invited },
      { name:'待重设激活', value:access.reset }, { name:'已停用', value:access.disabled },
    ], '个账号')),
    card('业务建档', '当前快照 · 普通成员工作区', bars([{name:'有业务档案的账号',value:a.withBusiness},{name:'已建业务档案',value:a.businesses}], '个')),
    card('待处理开通申请', '当前快照 · 按申请套餐', (plans.length ? bars(plans, '份') : empty('当前没有待处理申请')) + '<button type="button" class="btn ghost" data-nav="settings" data-ops-applications>查看开通名单</button>'),
  ].join('');
}
function growthPanel() {
  const s = data.sources;
  const activity = ['reviews','publications','batches','inquiries'].map(k => ({ name:series[k][0], value:total(data.daily,k) }));
  return [
    card('两条获客路径的产出趋势', '按业务记录日期统计。来信按手工登记条数计算。', trend(['reviews','batches','publications','inquiries'], selections.growth), true),
    card('本期业务动作', '各环节按记录计数，同一联系人可有多条记录。', bars(activity, '笔')),
    data.members ? card('客户业务的联系与成交', '当前快照，按业务内联系人去重。各项可重叠。', bars([
      ['contacts','全部联系人'], ['qualified','有效联系人'], ['contacted','已联系'], ['wonContacts','已成交'],
    ].map(([key,name]) => ({name, value:data.members.reduce((n, m) => n + (m.outcomes?.[key] || 0), 0)})), '人')) : '',
    card('联系人来源', '当前快照 · 各业务内按身份去重后汇总', distribution([
      { name:'仅主动截流', value:s.active }, { name:'仅内容获客', value:s.content },
      { name:'两路均有', value:s.both }, { name:'来源未明', value:s.unknown },
    ], '位联系人') + `<p class="ops-foot">按各业务核实标准，当前有效联系人 <strong>${number(s.qualified)}</strong> 位。</p>`),
  ].join('');
}
function render() {
  root.querySelectorAll('[data-ops-panel]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.opsPanel === section)));
  if (!data) return;
  const c = data.costs;
  root.querySelector('#ops-period').textContent = data.start + ' 至 ' + data.end + ' · UTC';
  root.querySelector('#ops-kpis').innerHTML = `<dl class="ops-kpis">${[
    tile('模型调用尝试', c ? number(c.calls) : '—', '全站 · 含重试'),
    tile('模型费用估算', c ? usd(c.estimatedUsd) : '—', c ? `可计价 ${number(c.priced)} / ${number(c.calls)} 次` : '台账暂不可用'),
    tile('业务活跃账号', number(data.audience.current), '本期去重 · 普通成员'),
    tile('待处理开通申请', number(total(data.openings, 'count')), '当前待办'),
  ].join('')}</dl>`;
  const panels = { cost:costPanel, resources:resourcePanel, users:userPanel, growth:growthPanel };
  panel.innerHTML = panels[section]();
}
export async function openOperationsDashboard() {
  request?.abort();
  const current = new AbortController();
  request = current;
  const status = root.querySelector('#ops-status');
  data = null;
  panel.replaceChildren();
  root.querySelector('#ops-kpis').replaceChildren();
  root.querySelector('#ops-period').textContent = '';
  status.textContent = '正在读取运营数据…';
  try {
    const response = await fetch('/api/admin/operations?days=' + root.querySelector('#ops-window').value, { signal: current.signal });
    if (!response.ok) throw Error(response.status === 403 || response.status === 401 ? '需要超级管理员权限' : '运营数据读取失败，请刷新重试');
    const report = await response.json();
    if (current !== request) return;
    data = report;
    status.textContent = data.issues.join(' ');
    render();
  } catch (error) {
    if (current !== request || current.signal.aborted) return;
    status.textContent = error.message;
  }
}
root.querySelector('#ops-window').addEventListener('change', openOperationsDashboard);
root.querySelector('#ops-refresh').addEventListener('click', openOperationsDashboard);
panel.addEventListener('input', event => {
  if (!event.target.matches('[data-ops-query]')) return;
  customerFilter.query = event.target.value;
  customerFilter.page = 0;
  panel.querySelector('[data-ops-members]').innerHTML = customerRows();
});
panel.addEventListener('change', event => {
  if (!event.target.matches('[data-ops-segment]')) return;
  customerFilter.segment = event.target.value;
  customerFilter.page = 0;
  panel.querySelector('[data-ops-members]').innerHTML = customerRows();
});
root.addEventListener('click', event => {
  const pageButton = event.target.closest('[data-ops-page]');
  if (pageButton) {
    const direction = pageButton.dataset.opsPage;
    customerFilter.page += Number(direction);
    const list = panel.querySelector('[data-ops-members]');
    list.innerHTML = customerRows();
    (list.querySelector(`[data-ops-page="${direction}"]:enabled`) || list.querySelector('[data-ops-page]:enabled'))?.focus();
  }
  const tab = event.target.closest('[data-ops-panel]');
  if (tab) { section = tab.dataset.opsPanel; render(); }
  const button = event.target.closest('[data-ops-series]');
  if (button) {
    selections[section] = button.dataset.opsSeries;
    render();
    panel.querySelector('[data-ops-series][aria-pressed=true]')?.focus({ preventScroll:true });
  }
});

function inspectDay(plot, index) {
  if (!data) return;
  const i = Math.max(0, Math.min(data.daily.length - 1, index));
  const day = data.daily[i], key = plot.dataset.opsTrend, value = amount(day, key);
  let text = day.day + ' · ' + display(value, key) + (value == null || series[key][1] === 'USD' ? '' : ' ' + series[key][1]);
  if (key === 'estimatedUsd') text += ' · 可计价 ' + (day.priced || 0) + ' / ' + (day.calls || 0);
  plot.setAttribute('aria-valuenow', i + 1);
  plot.setAttribute('aria-valuetext', text);
  const output = plot.querySelector('output');
  output.textContent = text;
  output.hidden = false;
  plot.style.setProperty('--cursor', ((i + 0.5) * 100 / data.daily.length) + '%');
}
for (const type of ['pointermove', 'pointerdown']) panel.addEventListener(type, event => {
  const plot = event.target.closest('[data-ops-trend]');
  if (!plot || !data) return;
  const box = plot.getBoundingClientRect();
  inspectDay(plot, Math.floor((event.clientX - box.left) * data.daily.length / box.width));
});
panel.addEventListener('focusin', event => {
  if (event.target.matches('[data-ops-trend]')) inspectDay(event.target, Number(event.target.getAttribute('aria-valuenow')) - 1);
});
panel.addEventListener('keydown', event => {
  const plot = event.target.closest('[data-ops-trend]');
  if (!plot || !data) return;
  const i = Number(plot.getAttribute('aria-valuenow')) - 1;
  const next = { ArrowRight:i+1, ArrowLeft:i-1, Home:0, End:data.daily.length-1 }[event.key];
  if (next == null) return;
  event.preventDefault();
  inspectDay(plot, next);
});
for (const type of ['pointerout','focusout']) panel.addEventListener(type, event => {
  const plot = event.target.closest('[data-ops-trend]');
  if (plot && !plot.contains(event.relatedTarget) && (type === 'focusout' || document.activeElement !== plot)) plot.querySelector('output').hidden = true;
});
