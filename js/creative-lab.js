import { GROWTH_GOALS } from './growth.js';
import { COMMITMENT } from './lead-qualification.js';

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const btn = (label, act, id = '', main = false) =>
  `<button type="button" data-do="${act}" data-id="${esc(id)}" class="${main ? 'cl-primary' : ''}">${esc(label)}</button>`;
const field = (label, name, value = '', type = 'text', extra = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const select = (label, name, list, value = '') =>
  `<label>${label}<select name="${name}">${list
    .map((row) => {
      const [id, text, disabled] = Array.isArray(row) ? row : [row, row];
      return `<option value="${esc(id)}" ${value === id ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${esc(text)}</option>`;
    })
    .join('')}</select></label>`;
const check = (label, name, checked = false, value = '1') =>
  `<label class="cl-check"><input type="checkbox" name="${name}" value="${esc(value)}" ${checked ? 'checked' : ''}>${esc(label)}</label>`;
const status = {
  unknown: '供应商待核对',
  queued: '排队中',
  running: '生成中',
  review: '待质检',
  ready: '待采用',
  adopted: '已采用',
  rejected: '未通过',
  cancelled: '已取消',
  failed: '生成失败',
};
const variable = { scene: '场景', framing: '景别', motion: '静态与微动', mixed: '普通素材组' };
const traffic = { organic: '自然', paid: '付费', unknown: '未知' };
const levels = ['保持', '低', '中', '高'],
  permissions = ['仅参考', '可用于生成', '可对外交付'];
const advice = { composition: '构图', light: '光源', camera: '机位', pose: '人物动作', relation: '场景与商品关系' };
const dates = (v) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—');
const number = (v) => (v == null ? '—' : v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }));
const imageName = (a) =>
  a.origins[0].source.name + (a.origins[0].source.position ? ' #' + a.origins[0].source.position : '');
const endpoint = '/api/creative-lab';
const digest = async (f) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
const encode = (f) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(',')[1]);
    r.onerror = () => reject(new Error('图片读取失败'));
    r.readAsDataURL(f);
  });
export function openCreativeLab(source, start = 'create', host, onPublications) {
  document.querySelector('dialog.creative-lab')?.close();
  const dialog = document.createElement('dialog');
  dialog.className = 'creative-lab';
  dialog.setAttribute('aria-label', '获客配图');
  document.body.append(dialog);
  dialog.innerHTML =
    '<header><div><small></small><h2>获客配图</h2></div>' +
    btn('关闭', 'close') +
    '</header><nav aria-label="配图工作区"></nav><div role="status">正在读取作品…</div><main></main>';
  dialog.showModal();
  const $ = (s) => dialog.querySelector(s),
    all = (s) => [...dialog.querySelectorAll(s)],
    main = $('main'),
    notice = (t) => ($('[role=status]').textContent = t);
  const val = (name) => $('[name="' + name + '"]')?.value || '';
  const checked = (name) => !!$('[name="' + name + '"]')?.checked;
  const picks = (name) => all('[name="' + name + '"]:checked').map((el) => el.value);
  let data,
    tab = start,
    busy = false,
    timer,
    config = {},
    motion = {},
    form = {},
    selectedNote = 0,
    permission = permissions[0],
    target = 'subject',
    token = crypto.randomUUID();
  const opened = () => dialog.open && (!host || host.isConnected);
  const guard = setInterval(() => {
    if (!opened()) dialog.close();
  }, 500);
  dialog.onclose = () => {
    clearTimeout(timer);
    clearInterval(guard);
    dialog.remove();
  };
  const api = async (action, body = {}) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...source, ...body, action }),
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || '操作失败');
    return result;
  };
  const url = (kind, id = '', fileId = '') => endpoint + '?' + new URLSearchParams({ ...source, kind, id, fileId });
  const img = (src, alt) =>
    `<button class="cl-photo" type="button" data-do="zoom"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy"></button>`;
  const original = (id) =>
    id && data.assets.some((a) => a.id === id && !a.revoked) ? img(url('asset', id), '原图') : '';
  const version = (id) => data.versions.find((v) => v.id === id);
  const assets = () => data.assets.filter((a) => !a.revoked);
  const choices = () => [['', '请选择'], ...assets().map((a) => [a.id, imageName(a) + ' · ' + a.rights])];
  const preview = (v) => (v && !v.revoked && v.files.length ? img(url('preview', v.id, v.files[0].id), v.label) : '');
  function restore(c) {
    config = { ...c, ...c.locks, ...c.analysis, count: String(c.count), rotate: String(c.rotate || 0) };
    c.scenes?.forEach((id, i) => (config['scene' + i] = id));
    c.descriptions?.forEach((s, i) => (config['description' + i] = s));
    config.ai = !!(c.ai && data.offer);
    token = crypto.randomUUID();
  }
  const inputs = () => Object.fromEntries(all('main [name]').map((el) => [el.name, el.value]));
  const remember = () => {
    if (tab === 'create' && $('[name=name]'))
      config = { ...config, ...inputs(), replace: checked('replace'), ai: checked('ai') };
    if (tab === 'motion' && $('[name=name]')) motion = { ...inputs(), ids: picks('still') };
  };
  function creation() {
    const c = config,
      kind = c.kind || '商品',
      product = data.products.find((p) => p.id === c.productId);
    const count = c.mode === '批量场景' ? Number(c.count || 3) : 2;
    const background = c.background || '中',
      display = c.display || '保持';
    const subject = kind !== '示意',
      hold = background === '保持' && display === '保持';
    const ai = !!(kind !== '实景' && data.offer && c.ai && ['低', '中'].includes(background));
    const factor = background === '保持' ? '景别' : display === '保持' ? '场景' : '多项变化 · 普通素材组';
    const sourceLabel = kind === '商品' ? '商品实拍' : '真实场所';
    const title = c.name ?? (data.line || data.title || '获客配图') + ' · ' + (data.versions.length + 1);
    const picker = (label, key) =>
      `<div class="cl-picker" data-pick-target="${key}">${original(c[key])}${select(label, key, choices(), c[key])}${btn('从图库添加', 'library', key)}</div>`;
    return `<div class="cl-layout"><section>
 <div class="cl-grid">${field('任务名', 'name', title, 'text', 'maxlength="80"')}${select('创作方式', 'mode', ['自由创作', '灵感创作', '批量场景'], c.mode)}
 ${select('素材类型', 'kind', ['商品', '实景', '示意'], kind)}${select('品类', 'category', ['通用', '服饰'], c.category)}
 ${c.mode === '批量场景' ? select('版本数量', 'count', ['2', '3', '4'], String(count)) : ''}</div>
 ${c.mode === '灵感创作' || c.reference || c.replace ? picker('拍法参考', 'reference') : ''}
 ${kind === '商品' ? check('替换商品 · 参考图只核对拍法，另选实拍合成', 'replace', c.replace) : ''}
 ${subject ? picker(sourceLabel, 'subject') : ''}
 ${subject && c.subject ? `<details><summary>旋转、裁切与关注区域</summary><div class="cl-grid">${select('顺时针旋转', 'rotate', ['0', '90', '180', '270'], c.rotate)}${field('裁去比例 %', 'crop', c.crop || 0, 'number', 'min="0" max="45"')}${field('焦点横向 %', 'x', c.x ?? 50, 'number', 'min="0" max="100"')}${field('焦点纵向 %', 'y', c.y ?? 50, 'number', 'min="0" max="100"')}</div><div class="cl-crop"><img src="${esc(url('asset', c.subject))}" alt="裁切范围"><i></i></div><small>框外内容将被裁去，请确认主体与标识完整。</small></details>` : ''}
 <h3>变化设置</h3><div class="cl-grid">${select('背景', 'background', levels, background)}${subject ? select('展示景别', 'display', levels, display) : ''}
 ${kind !== '实景' && data.offer && ['低', '中'].includes(background) ? check('AI 示意背景 · ' + data.offer.model, 'ai', ai) : ''}
 ${ai ? Array.from({ length: count }, (_, i) => field('ABCD'[i] + ' 版示意场景', 'description' + i, c['description' + i])).join('') : Array.from({ length: background === '保持' ? 1 : count }, (_, i) => select('ABCD'[i] + ' 版背景', 'scene' + i, [['', '示意布景 ' + (i + 1)], ...choices().slice(1)], c['scene' + i])).join('')}</div>
 <details><summary>拍法分析与核对记录</summary>${btn('分析原图光线和构图 · 免费', 'analyse')}<div class="cl-grid">${Object.entries(
   advice,
 )
   .map(([key, label]) => field(label, key, c[key]))
   .join('')}</div><small>本地仅分析画幅和亮度，机位与动作请人工核对。</small></details></section>
 <aside><h3>锁定内容 · 草稿 v${esc(data.source.version)}</h3>
 <strong>${esc(data.line)}</strong><p>${esc(data.body)}</p>
 ${data.topic ? `<blockquote>${esc(data.topic)}<br>${esc(data.evidence?.join(' · '))}</blockquote>` : ''}
 ${field('门店 / 业务', 'store', c.store ?? data.customer)}
 ${kind === '商品' ? select('商品', 'productId', [['', '以实拍为准'], ...data.products.map((p) => [p.id, p.name])], c.productId) : ''}
 ${field('报价', 'price', product?.priceTerms || c.price || '', 'text', product?.priceTerms ? 'readonly' : '')}${field('适用条件', 'terms', c.terms)}${field('咨询方式', 'contact', c.contact ?? data.cta)}
 ${field('颜色、材质、款式、数量、Logo 与不可改区域', 'details', c.details)}
 <div class="cl-row">${btn('保存方案', 'plan')}${data.plan ? btn('恢复上次方案', 'restore') : ''}</div>
 <div class="cl-quote"><strong>${hold ? '保持原件' : esc(factor)}</strong>
 <p>${hold ? '不发起合成' : `背景${background} · 展示${display} · 固定文案和行动引导<br>${ai ? 'AI 背景合成' : '本地合成'} ${count} 张 · 900 × 1200 PNG · ${ai ? '内部额度上限 ¥' + ((count * data.offer.cents) / 100).toFixed(2) + '，供应商费用另计' : '费用上限 ¥0'}`}</p>
 ${data.changes.length ? `<p>${esc(data.changes.join('、'))}，请先保存制作草稿</p>` : hold ? original(c.subject) : btn('确认生成 ' + count + ' 版', 'generate', '', true)}</div></aside></div>`;
  }
  function library() {
    const n = data.notes[selectedNote];
    return `<section><div class="cl-grid">${select('使用范围', 'rights', permissions, permission)}${select(
      '选为',
      'target',
      [
        ['subject', '商品或场所实拍'],
        ['reference', '拍法参考'],
        ['scene0', 'A 版背景'],
        ['scene1', 'B 版背景'],
      ],
      target,
    )}</div>
 <label class="cl-drop">拖入或选择 JPG、PNG、WebP 原图<input type="file" name="uploads" accept="image/jpeg,image/png,image/webp" multiple></label>${btn('确认上传入库', 'upload')}
 ${
   data.inventory.length
     ? `<div class="cl-row">${select(
         '当前业务的照片',
         'photoId',
         data.inventory.map((a) => [a.id, a.originalName]),
       )}${btn('确认入库', 'inventory')}</div>`
     : ''
 }
 <div class="cl-row">${field('小红书笔记链接', 'url', n?.url)}${btn('读取已同步图片', 'note')}</div>
 ${
   n
     ? `${select(
         '提图记录',
         'noteIndex',
         data.notes.map((a, i) => [String(i), a.title || a.url]),
         String(selectedNote),
       )}
 ${
   n.count
     ? `<div class="cl-row">${btn('全选', 'all')}${btn('取消全选', 'none')}${btn('确认所选入库', 'import', '', true)}<span data-count></span></div>
 <div class="cl-gallery">${Array.from({ length: n.count }, (_, i) => `<figure><img loading="lazy" alt="第 ${i + 1} 张" src="/api/openfind/media/${encodeURIComponent(source.customerId)}/${encodeURIComponent(n.workId)}?asset=image&index=${i}">${check('原图 ' + (i + 1), 'noteImage', false, String(i))}</figure>`).join('')}</div>`
     : '<p>本业务尚无可读取原图。已保留链接，可改用本地上传或图库。</p>'
 }`
     : ''
 }
 <h3>业务图库 · ${assets().length}</h3><div class="cl-gallery">${data.assets
   .map(
     (
       a,
     ) => `<figure>${a.revoked ? '已撤销' : original(a.id)}<figcaption>${esc(imageName(a))}<br>${a.width} × ${a.height} · ${a.rights}</figcaption>
 ${!a.revoked ? btn('选用', 'pick', a.id, true) : ''}<details><summary>来源与授权</summary>${a.origins.map((o) => `<p>${esc(o.source.url || o.source.name)} ${esc(o.source.position)} · ${dates(o.at)}</p>`).join('')}
 ${!a.revoked ? select('确认权限', 'right' + a.id, permissions, a.rights) + btn('更新授权', 'authorize', a.id) + btn('撤销授权', 'revoke', a.id) : ''}</details></figure>`,
   )
   .join('')}</div>
 ${field('按文件查找来源', 'trace', '', 'file')}<div data-trace></div></section>`;
  }
  function versionCard(v) {
    const parent = version(v.parentId),
      movie = v.files.find((f) => f.name.endsWith('.mp4')),
      bad = v.revoked || v.changes.length;
    const allowed = !bad && v.status === 'adopted';
    return `<article data-version="${v.id}"><div class="cl-row"><strong>${esc(v.label)}</strong><b>${v.revoked ? '授权已撤销' : bad ? '待重新核对' : status[v.status]}</b></div>
 <small>${variable[v.variable]} · 草稿 v${v.version} · ${esc(v.model)} · ${v.offer ? '额度 ¥' + v.cost + ' · 实付待对账' : '¥0'}</small>
 ${bad ? `<p class="cl-warn">${esc(v.changes.join('、'))}</p>` : ''}
 ${v.review?.reason ? `<p>拒收原因 · ${esc(v.review.reason)}</p>` : ''}
 ${v.error ? `<p>${esc(v.error)}</p>` : ''}
 ${v.duplicate ? '<p>与已有图片近似，请核对。</p>' : ''}
 ${
   v.revoked
     ? ''
     : `<div class="cl-pair">${v.returned ? preview(parent) : original(v.config.reference) + original(v.config.subject)}${preview(v)}
 ${movie ? `<video controls muted playsinline loop preload="metadata" src="${esc(url('preview', v.id, movie.id))}"></video>` : ''}</div>`
 }
 ${v.metadata ? `<div class="cl-row">${btn('首帧', 'frame', '0')}${btn('中帧', 'frame', '1.5')}${btn('尾帧', 'frame', '2.95')}</div><small>${v.metadata.width} × ${v.metadata.height} · ${v.metadata.fps} fps · ${v.metadata.seconds} 秒 · 无声 MP4</small>` : ''}
 ${v.returned ? `<p>送回前 · ${esc(parent?.label)}<br>${esc(parent?.title)}<br>${esc(parent?.body)}</p><p>送回后 · ${esc(v.title)}<br>${esc(v.body)}</p>` : ''}
 ${
   !v.revoked && v.files.length > 1 && !movie
     ? `<details><summary>图文内页</summary><div class="cl-gallery">${v.files
         .slice(1)
         .map((f) => img(url('preview', v.id, f.id), f.name))
         .join('')}</div></details>`
     : ''
 }
 <details><summary>版本与来源</summary><p>${esc(v.id)} · ${dates(v.createdAt)}<br>父版本 ${esc(parent?.label || '无')}<br>${esc(v.title)} · ${esc(v.body)}</p>
 ${v.assetIds
   .map((id) => {
     const a = data.assets.find((x) => x.id === id);
     return `<p>${esc(a?.rights)} · ${esc(a?.origins.map((o) => (o.source.url || o.source.name) + ' #' + (o.source.position || '')).join('、'))}</p>`;
   })
   .join('')}
 <p>${esc([v.config.category, v.config.kind, v.config.descriptions?.[v.variant], v.config.background && '背景' + v.config.background, v.config.display && '展示' + v.config.display, ...Object.values(v.config.locks || {}), ...Object.values(v.config.analysis || {}), v.motion?.preset, v.motion?.prompt].filter(Boolean).join(' · '))}</p>
 <p>采用 ${dates(v.adoptedAt)} · 导出 ${dates(v.exportedAt)}</p>
 ${data.report.rows
   .filter((p) => p.creativeVersionId === v.id)
   .map((p) => `<p>${esc(p.url || '待登记')} · ${dates(p.publishedAt)} 至 ${dates(p.end)}</p>`)
   .join('')}</details>
 ${!v.revoked && v.assetIds.some((id) => data.assets.find((a) => a.id === id)?.rights !== '可对外交付') ? '<p class="cl-warn">请在素材库核对关联图片的对外交付授权。</p>' : ''}
 ${v.status === 'review' && !bad && data.enabled ? check(movie ? '已完整回放并检查首中尾帧，无多手、穿模、闪烁、漂移或夸张动作' : '已核对授权、实物颜色、数量、纹理、比例、标识和文案', 'qc' + v.id) : ''}
 <div class="cl-row">
 ${['queued', 'running'].includes(v.status) ? btn('取消任务', 'cancel', v.id) : ''}
 ${!bad && data.enabled ? (!v.offer && ['failed', 'cancelled'].includes(v.status) ? btn('重试该项', 'retry', v.id) : v.status === 'review' ? btn('通过质检', 'pass', v.id, true) + btn('拒收', 'reject', v.id) : v.status === 'ready' ? btn('采用此版', 'adopt', v.id, true) : '') : ''}
 ${allowed ? check('批量下载', 'download', false, v.id) + btn('下载静图', 'still', v.id) + (movie ? btn('下载微动视频', 'video', v.id) : '') + btn('下载整组文件', 'zip', v.id) : ''}
 ${allowed && data.enabled ? btn('登记发布', 'register', v.id, true) + (!movie ? btn('制作微动', 'animate', v.id) + (['小红书', '抖音'].includes(source.platform) ? btn('带入内容工作室', 'handoff', v.id) : '') : '') : ''}
 ${data.enabled && !v.motionAssetId && !v.revoked ? btn('沿用此版方案', 'restore', v.id) : ''}
 ${!bad && data.enabled && v.files.length && !movie && !v.returned && !v.offer ? btn('整图重做', 'redo', v.id) : ''}</div></article>`;
  }
  function versions() {
    return `<div class="cl-row">${btn('下载选中版本 ZIP', 'batch')}${btn('刷新', 'refresh')}</div>
 <div class="cl-grid cl-versions">${data.versions.slice().reverse().map(versionCard).join('') || '<p>还没有版本。</p>'}</div>`;
  }
  function motionView() {
    const list = [
      ...data.versions
        .filter((v) => v.status === 'adopted' && !v.motionAssetId && !v.revoked && !v.changes.length)
        .map((v) => [v.id, v.label, preview(v), 900]),
      ...assets()
        .filter((a) => a.rights === permissions[2])
        .map((a) => [a.id, imageName(a), original(a.id), Math.min(a.width, a.height)]),
    ];
    const ids = motion.ids || [],
      limit = Math.min(...list.filter(([id]) => ids.includes(id)).map((a) => a[3]));
    return `<div class="cl-layout"><section><h3>选择静图</h3><div class="cl-gallery">${list.map(([id, label, pic]) => `<figure>${pic}${check(label, 'still', ids.includes(id), id)}</figure>`).join('')}</div>${btn('上传或从图库选择', 'library', 'motion')}</section>
 <aside>${field('任务名', 'name', motion.name || '镜头微动')}
 ${select(
   '短边清晰度',
   'size',
   [480, 720, 1080].map((size) => [
     String(size),
     size + 'p · ' + (!data.motion ? '未安装编码器' : size > limit ? '原图短边不足' : '¥0'),
     !data.motion || size > limit,
   ]),
   motion.size || '720',
 )}
 ${select('镜头', 'preset', ['通用', '手持手机', '自定义'], motion.preset)}
 ${motion.preset === '自定义' ? field('轻动作', 'prompt', motion.prompt || '镜头缓慢前后轻晃') : ''}
 <p>本地支持镜头推进、轻晃。人物动作与商品反光生成暂不可用。</p><div class="cl-quote">${ids.length} 条 × 3 秒 · 无声 MP4 · 上限 ¥0
 ${data.motion && ids.length && limit >= 480 ? btn('确认生成微动视频', 'motion', '', true) : ''}</div></aside></div>`;
  }
  function register() {
    const v = version(form.creativeVersionId);
    const choices = data.accounts;
    return `<section><h3>登记发布 · ${esc(v.label)}</h3>
 ${
   !choices.length
     ? '<p>请先在当前业务添加真实平台账号。</p>'
     : `<div class="cl-grid">
 ${select(
   '平台 / 账号',
   'accountId',
   choices.map((a) => [a.id, a.platform + ' · ' + a.name]),
   form.accountId,
 )}
 ${select('流量类型', 'traffic', Object.entries(traffic), form.traffic || 'unknown')}
 ${field('发布链接', 'link', form.url, 'url')}${field('发布时间', 'publishedAt', '', 'datetime-local')}
 ${field('观测天数', 'days', form.days || 7, 'number', 'min="1" max="365"')}</div>
 ${check('已在平台实际发布，链接、账号与版本一致', 'confirmed')}${btn('保存待登记', 'pending')}${btn('确认登记发布', 'publish', '', true)}`
 }
 ${btn('取消', 'back')}</section>`;
  }
  function report() {
    if (form.creativeVersionId) return register();
    const r = data.report;
    return `<div class="cl-row"><strong>本业务有效咨询 ${r.total} 人</strong><span>待归因 ${r.pending} 人</span><span>本篇已核实来源 ${r.verified} / ${r.published}</span>${btn('导出内部对照表 CSV', 'csv')}</div>
 ${
   r.rows.length
     ? `<div class="cl-table"><table><thead><tr>${['版本 / 账号', '窗口', '曝光', '消耗 ¥', '有效人数', '每千曝光', '成本 ¥/人', '组内排名'].map((t) => '<th>' + t + '</th>').join('')}</tr></thead><tbody>
 ${r.rows.map((p) => `<tr><th>${esc(p.snapshot.label)}<br><small>${esc(p.platform + ' · ' + p.accountName)} · ${traffic[p.traffic]}</small></th><td>${p.days} 天</td><td>${number(p.views)}</td><td>${number(p.spend)}</td><td>${p.count}</td><td>${number(p.rate)}</td><td>${number(p.cost)}</td><td>${p.motionDelta != null ? '较同底图静态 ' + (p.motionDelta > 0 ? '+' : '') + number(p.motionDelta) : (p.rank ?? esc(p.missing.join('、') || '无可比版本'))}</td></tr>`).join('')}</tbody></table></div>
 <small>同一组内仅比较同平台、账号、目标、流量、有效标准及等长的完整窗口。不同流量不可直接排名，— 表示不可计算。</small>`
     : '<p>暂无发布记录，请从已采用的版本登记。</p>' + btn('查看版本', 'versions')
 }
 ${r.rows
   .map((p) => {
     const v = version(p.creativeVersionId),
       links = data.inquiries.filter((i) => i.publicationId === p.id);
     return `<details data-publication="${p.id}"><summary>${esc(p.snapshot.label + ' · ' + p.accountName)} · ${p.status === 'pending' ? '待登记' : dates(p.publishedAt)}${p.pending ? ' · 待归因 ' + p.pending + ' 人' : ''}</summary>
 <div class="cl-layout"><section><p>${esc(p.url)}<br>${dates(p.publishedAt)} 至 ${dates(p.end)} · ${p.verified ? '来源已核实' : '来源待核实'}</p>
 ${
   p.status === 'pending'
     ? btn('补登记', 'resume', p.id)
     : `<div class="cl-grid">${field('曝光', 'views' + p.id, p.views, 'number', 'min="0"')}${field('实际消耗（元）', 'spend' + p.id, p.spend, 'number', 'min="0" step=".01"')}</div>
 ${check('已核实发布来源', 'verified' + p.id, p.verified)}${check('已核对窗口内全部咨询（含零人）', 'complete' + p.id, p.complete)}${btn('保存效果', 'metrics', p.id, true)}
 <h3>有效咨询 · 当前标准 v${data.policy.revision}</h3><p>${esc(data.policy.fitCriteria)} · 需求明确${data.policy.effectiveCondition !== 'fit-need' ? ' · ' + data.policy.actions.map((a) => COMMITMENT[a]).join(' / ') : ''}</p>
 <div class="cl-row">${data.linked
   .filter((m) => m.publicationId === p.id && !links.some((l) => l.leadId === m.leadId))
   .map((m) => btn('带入已登记咨询 · ' + data.contacts.find((c) => c.id === m.leadId)?.name, 'linked', m.leadId))
   .join('')}</div>
 ${
   data.contacts.length
     ? `${select(
         '联系人',
         'lead' + p.id,
         data.contacts.map((c) => [c.id, c.name + (c.effective ? ' · 有效' : ' · 待核实')]),
       )}
 ${field('咨询时间', 'at' + p.id, '', 'datetime-local', 'step="1"')}${check('按业务标准确认有效', 'qualified' + p.id)}${btn('记录咨询', 'inquiry', p.id)}`
     : '<p>请先在客户跟进中核实联系人。</p>'
 }
 ${links.map((l) => `<div data-lead="${esc(l.leadId)}"><p>${esc(data.contacts.find((c) => c.id === l.leadId)?.name || '历史联系人')} · ${l.qualified ? '有效' : '待核实'} · v${l.policy.revision} · ${{ primary: '主来源', pending: '待归因', secondary: '其他来源' }[l.source]}</p>${data.inquiries.filter((i) => i.contactId === l.contactId).length > 1 ? btn('设为主来源', 'attribute', p.id) + btn('无法确认', 'unresolved', p.id) : ''}</div>`).join('')}`
 }</section>
 <aside><h3>发布快照 · v${p.snapshot.version}</h3>${preview(v)}<p>${esc(p.snapshot.title)}<br>${esc(p.snapshot.body)}</p><p>${esc(Object.values(p.snapshot.locks).filter(Boolean).join(' · '))}</p></aside></div></details>`;
   })
   .join('')}`;
  }
  function render() {
    if (!opened()) return;
    $('header small').textContent = [data.customer, source.platform, GROWTH_GOALS[data.goal]?.label || data.goal].join(
      '  /  ',
    );
    $('nav').innerHTML = Object.entries({
      ...(data.enabled ? { create: '制作方案', assets: '素材库' } : {}),
      versions: '版本核对 · ' + data.versions.length,
      ...(data.enabled ? { motion: '微动附件' } : {}),
      report: '素材对照',
    })
      .map(
        ([id, label]) =>
          `<button type="button" data-do="tab" data-id="${id}" aria-pressed="${tab === id}">${label}</button>`,
      )
      .join('');
    main.innerHTML = { create: creation, assets: library, versions, motion: motionView, report }[tab]();
    updateCrop();
    count();
    clearTimeout(timer);
    if (data.versions.some((v) => ['running', 'queued'].includes(v.status))) timer = setTimeout(poll, 1300);
  }
  async function poll() {
    if (!opened()) return;
    if (busy) {
      timer = setTimeout(poll, 1200);
      return;
    }
    const previous = data;
    try {
      const next = await api('state');
      if (!opened() || previous !== data) return;
      if (busy) {
        timer = setTimeout(poll, 1000);
        return;
      }
      data = next;
      if (tab === 'versions') {
        for (const v of data.versions) {
          const old = previous.versions.find((a) => a.id === v.id);
          if (old?.status !== v.status) {
            const card = $('[data-version="' + v.id + '"]');
            if (card) card.outerHTML = versionCard(v);
          }
        }
      }
      if (next.versions.some((v) => ['running', 'queued'].includes(v.status))) timer = setTimeout(poll, 1300);
    } catch (e) {
      notice(e.message);
    }
  }
  function updateCrop() {
    const box = $('.cl-crop');
    if (!box) return;
    const crop = Math.min(45, Math.max(0, Number(val('crop'))));
    box.querySelector('i').style.cssText =
      `left:${(crop * val('x')) / 100}%;top:${(crop * val('y')) / 100}%;width:${100 - crop}%;height:${100 - crop}%`;
    const rotation = Number(val('rotate'));
    const x = Number(val('x')),
      y = Number(val('y'));
    const [left, top] = { 0: [x, y], 90: [y, 100 - x], 180: [100 - x, 100 - y], 270: [100 - y, x] }[rotation];
    box.querySelector('i').style.left = (crop * left) / 100 + '%';
    box.querySelector('i').style.top = (crop * top) / 100 + '%';
    box.style.transform = 'rotate(' + rotation + 'deg)';
  }
  function count() {
    if ($('[data-count]'))
      $('[data-count]').textContent =
        '已选 ' + picks('noteImage').length + ' / ' + all('[name=noteImage]:not(:disabled)').length;
  }
  async function upload(rows) {
    let success = 0,
      reused = 0;
    const failed = [];
    for (const [i, row] of rows.entries()) {
      if (!opened()) return;
      try {
        if (row.file) {
          if (row.file.size > 8388608) throw new Error('原图超过 8 MB');
          row.name = row.file.name;
          row.data = await encode(row.file);
          delete row.file;
        }
        const result = await api('import', { ...row, rights: permission });
        if (result.reused) reused++;
        else success++;
      } catch (e) {
        failed.push((row.position != null ? '#' + (row.position + 1) : row.name || i + 1) + ' ' + e.message);
      }
    }
    data = await api('state');
    render();
    notice('新增 ' + success + ' · 复用 ' + reused + ' · 失败 ' + failed.length + ' ' + failed.join('，'));
  }
  function go(next) {
    remember();
    notice('');
    form = {};
    tab = next;
    render();
    main.scrollTop = 0;
  }
  async function task(fn) {
    if (busy) return;
    busy = true;
    notice('处理中…');
    main.inert = true;
    try {
      await fn();
      if ($('[role=status]')?.textContent === '处理中…') notice('');
    } catch (e) {
      notice(e.message);
    } finally {
      main.inert = false;
      busy = false;
    }
  }
  dialog.addEventListener(
    'error',
    (e) => {
      const el = e.target.closest?.('figure')?.querySelector('[name=noteImage]');
      if (el) {
        el.disabled = true;
        el.checked = false;
        e.target.alt = '原图读取失败';
        count();
      }
    },
    true,
  );
  dialog.addEventListener('input', (e) => {
    token = crypto.randomUUID();
    if (['crop', 'x', 'y', 'rotate'].includes(e.target.name)) updateCrop();
  });
  dialog.addEventListener('change', (e) => {
    const { name, files, value } = e.target;
    if (name === 'uploads' && files.length) notice('请确认使用范围后入库');
    if (name === 'rights') permission = value;
    if (name === 'target') target = value;
    if (name === 'noteIndex') {
      selectedNote = Number(value);
      render();
    }
    if (name === 'noteImage') count();
    if (
      tab === 'create' &&
      ['mode', 'kind', 'count', 'subject', 'reference', 'background', 'display', 'replace', 'productId', 'ai'].includes(
        name,
      )
    ) {
      remember();
      if (name === 'kind') {
        config.productId = '';
        config.replace = false;
        config.price = '';
        config.subject = '';
      }
      if (name === 'kind' && value === '示意') {
        config.display = '保持';
        config.replace = false;
      }
      if (name === 'productId') config.price = '';
      if (name === 'mode' && value === '自由创作' && !config.replace) config.reference = '';
      render();
    }
    if (tab === 'motion' && ['still', 'preset'].includes(name)) {
      remember();
      render();
    }
    if (name === 'trace' && files[0])
      task(async () => {
        const r = await api('trace', { digest: await digest(files[0]) });
        $('[data-trace]').textContent =
          [r.asset && imageName(r.asset), ...r.versions.map((v) => v.label + ' · ' + v.platform + ' · ' + v.id)]
            .filter(Boolean)
            .join(' / ') || '未找到来源';
      });
  });
  main.ondragover = (e) => e.preventDefault();
  main.ondrop = (e) => {
    e.preventDefault();
    const key = e.target.closest('[data-pick-target]')?.dataset.pickTarget;
    if (key) {
      target = key;
      go('assets');
      permission = permissions[0];
      render();
    }
    if (tab === 'assets' && e.dataTransfer.files.length) {
      const files = [...e.dataTransfer.files];
      const transfer = new DataTransfer();
      files.forEach((f) => transfer.items.add(f));
      $('[name=uploads]').files = transfer.files;
      notice('已选择 ' + files.length + ' 张，请确认使用范围后入库');
    }
  };
  dialog.onclick = (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const { do: act, id } = b.dataset;
    if (act === 'close') return dialog.close();
    if (act === 'zoom') {
      const zoom = document.createElement('dialog');
      zoom.className = 'cl-zoom';
      zoom.innerHTML = '<button type="button">关闭</button>';
      zoom.append(b.querySelector('img').cloneNode());
      dialog.append(zoom);
      zoom.onclick = () => zoom.close();
      zoom.onclose = () => zoom.remove();
      zoom.showModal();
      return;
    }
    if (busy) return;
    if (act === 'tab') return go(id);
    if (act === 'library') {
      target = id;
      return go('assets');
    }
    if (act === 'versions') return go('versions');
    if (act === 'restore') {
      restore(id ? version(id).config : data.plan.config);
      tab = 'create';
      render();
      main.scrollTop = 0;
      notice('已恢复方案，请核对当前草稿和报价');
      return;
    }
    if (act === 'frame') {
      const video = b.closest('article').querySelector('video');
      video.pause();
      video.currentTime = Number(id);
      return;
    }
    if (act === 'linked') {
      const p = b.closest('[data-publication]').dataset.publication;
      const msg = data.linked.find((m) => m.publicationId === p && m.leadId === id);
      const date = new Date(msg.at);
      date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
      $('[name="lead' + p + '"]').value = id;
      $('[name="at' + p + '"]').value = date.toISOString().slice(0, 19);
      $('[name="qualified' + p + '"]').checked = false;
      notice('已带入该联系人与咨询时间，请按标准核对');
      return;
    }
    if (act === 'pick') {
      if (target === 'motion') {
        motion.ids = [id];
        return go('motion');
      }
      config[target] = id;
      if (target === 'reference') config.mode = '灵感创作';
      token = crypto.randomUUID();
      return go('create');
    }
    if (['all', 'none'].includes(act)) {
      all('[name=noteImage]:not(:disabled)').forEach((el) => (el.checked = act === 'all'));
      count();
      return;
    }
    if (act === 'animate') {
      motion.ids = [id];
      token = crypto.randomUUID();
      return go('motion');
    }
    if (act === 'register' || act === 'resume') {
      tab = 'report';
      form = act === 'resume' ? data.report.rows.find((p) => p.id === id) : { creativeVersionId: id };
      render();
      main.scrollTop = 0;
      return;
    }
    if (act === 'back') {
      form = {};
      render();
      return;
    }
    task(async () => {
      let action = act,
        body = { id },
        next = tab;
      if (act === 'refresh') {
        action = 'state';
      }
      if (act === 'note') {
        body.url = val('url');
        selectedNote = 0;
      }
      if (act === 'upload') {
        const files = [...$('[name=uploads]').files];
        if (!files.length) throw new Error('请选择原图');
        return upload(files.map((file) => ({ file })));
      }
      if (act === 'inventory') return upload([{ photoId: val('photoId') }]);
      if (act === 'import')
        return upload(
          picks('noteImage').map((i) => ({ workId: data.notes[selectedNote].workId, position: Number(i) })),
        );
      if (act === 'authorize') {
        body.rights = val('right' + id);
        if (!confirm('确认已获得此范围的授权？更改会影响关联版本的交付。')) return;
      }
      if (act === 'revoke' && !confirm('撤销后，所有关联版本将停止生成与分发，无法恢复此授权。确认撤销？')) return;
      if (act === 'analyse') {
        remember();
        Object.assign(config, await api('analysis', { id: config.reference || config.subject }));
        render();
        $('.cl-grid [name=composition]').closest('details').open = true;
        return;
      }
      if (act === 'generate' || act === 'plan') {
        remember();
        const c = config;
        const count = c.mode === '批量场景' ? Number(c.count) : 2;
        if (
          act === 'generate' &&
          c.ai &&
          !confirm(
            '将发送封面标题、场景和拍法说明生成 ' +
              count +
              ' 张示意背景，内部额度上限 ¥' +
              ((data.offer.cents * count) / 100).toFixed(2) +
              '。供应商按实际调用计费，取消后也可能产生费用。确认提交？',
          )
        )
          return;
        body = {
          source: data.source,
          revision: data.plan?.revision || 0,
          token,
          offer: c.ai ? data.offer : null,
          config: {
            ...c,
            descriptions: c.ai ? Array.from({ length: count }, (_, i) => c['description' + i]) : [],
            count: c.mode === '批量场景' ? Number(c.count) : 2,
            scenes: c.ai
              ? []
              : Array.from({ length: c.mode === '批量场景' ? Number(c.count) : 2 }, (_, i) => c['scene' + i] || ''),
            rotate: Number(c.rotate || 0),
            crop: Number(c.crop || 0),
            x: Number(c.x ?? 50),
            y: Number(c.y ?? 50),
            locks: { store: c.store, price: c.price, terms: c.terms, contact: c.contact, details: c.details },
            analysis: Object.fromEntries(Object.keys(advice).map((k) => [k, c[k] || ''])),
          },
        };
        if (act === 'generate') next = 'versions';
      }
      if (act === 'motion') {
        remember();
        body = { ...motion, source: data.source, token, size: Number(motion.size) };
        next = 'versions';
      }
      if (act === 'redo') {
        if (!confirm('当前不支持局部编辑。整图重做将保留旧版，新增 1 张，费用 ¥0。')) return;
        body = { id, source: data.source, token };
      }
      if (act === 'pass' || act === 'reject') {
        if (act === 'reject') {
          const reason = prompt('拒收后此版将禁止采用。请记录问题（例如错款或闪烁）');
          if (reason === null) return;
          body.reason = reason;
        }
        action = 'review';
        body.pass = act === 'pass';
        body.confirmed = checked('qc' + id);
        body.played = b.closest('article').querySelector('video')?.dataset.played === 'yes';
        if (body.pass && version(id).motionAssetId && !body.played) throw new Error('请先完整播放微动视频');
      }
      if (act === 'handoff') {
        const v = version(id),
          { images } = await api('handoff', { id });
        const { openStudioWithProduction } = await import('./openfind-workbench.js');
        if (!opened()) return;
        if (
          openStudioWithProduction({
            customerId: source.customerId,
            seed: {
              title: v.title,
              body: v.body,
              platform: source.platform === '抖音' ? 'douyin' : 'xiaohongshu',
              kind: data.format,
              images,
              hartaSource: {
                ...source,
                draftVersion: v.version,
                sourceRevision: v.sourceRevision,
                basisRevision: v.basisRevision,
                creativeVersionId: id,
              },
            },
          })
        )
          dialog.close();
        return;
      }
      if (['zip', 'batch', 'csv', 'video', 'still'].includes(act)) {
        const ids = act === 'batch' ? picks('download').join(',') : id;
        if (act === 'batch' && !ids) throw new Error('请先勾选要下载的版本');
        const res = await fetch(url(act === 'batch' ? 'zip' : act, ids));
        if (!res.ok) throw new Error((await res.json()).error);
        const blob = await res.blob();
        if (!opened()) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download =
          (id || (act === 'batch' ? 'Harta配图' : 'Harta素材对照')) +
          '.' +
          ({ video: 'mp4', still: 'png', csv: 'csv' }[act] || 'zip');
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        if (act !== 'csv') {
          data = await api('state');
          render();
        }
        return;
      }
      if (['pending', 'publish'].includes(act)) {
        const account = data.accounts.find((a) => a.id === val('accountId'));
        if (act === 'publish' && (!checked('confirmed') || !val('link') || !val('publishedAt')))
          throw new Error('请确认实际发布并填写链接与时间，或先保存待登记');
        action = 'publish';
        body = {
          id: form.creativeVersionId,
          publicationId: form.id,
          accountId: account.id,
          channel: account.platform,
          traffic: val('traffic'),
          days: Number(val('days')),
          url: val('link'),
          publishedAt: val('publishedAt') ? new Date(val('publishedAt')).toISOString() : '',
          confirmed: act === 'publish',
        };
      }
      if (act === 'metrics')
        body = {
          publicationId: id,
          views: val('views' + id) ? Number(val('views' + id)) : null,
          spend: val('spend' + id) ? Number(val('spend' + id)) : null,
          complete: checked('complete' + id),
          verified: checked('verified' + id),
        };
      if (act === 'inquiry')
        body = {
          publicationId: id,
          leadId: val('lead' + id),
          qualified: checked('qualified' + id),
          at: val('at' + id) ? new Date(val('at' + id)).toISOString() : '',
        };
      if (
        act === 'inquiry' &&
        !body.qualified &&
        data.inquiries.some((i) => i.publicationId === id && i.qualified && i.leadId === body.leadId)
      ) {
        if (!confirm('该联系人已计为有效，更正后本次发布的有效人数将减少。确认更正？')) return;
        body.correct = true;
      }
      if (['attribute', 'unresolved'].includes(act)) {
        action = 'attribute';
        body = { publicationId: id, leadId: b.closest('[data-lead]').dataset.lead, unresolved: act === 'unresolved' };
      }
      data = await api(action, body);
      if (data.publications) onPublications?.(data.publications);
      form = {};
      token = crypto.randomUUID();
      if (act === 'plan') notice('已保存方案 · ' + dates(data.plan.savedAt));
      if (tab !== next) main.scrollTop = 0;
      tab = next;
      render();
      const panel = $('[data-publication="' + id + '"]');
      if (panel) panel.open = true;
    });
  };
  dialog.addEventListener(
    'timeupdate',
    (e) => {
      const v = e.target;
      if (
        v.tagName === 'VIDEO' &&
        v.played.length === 1 &&
        v.played.start(0) < 0.12 &&
        v.played.end(0) > v.duration - 0.2
      )
        v.dataset.played = 'yes';
    },
    true,
  );
  task(async () => {
    data = await api('state');
    if (!data.enabled) tab = 'report';
    if (data.plan && data.plan.version === data.source.version && data.plan.basisRevision === data.source.basisRevision)
      restore(data.plan.config);
    render();
  });
}
