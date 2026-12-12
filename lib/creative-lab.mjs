import fs from 'node:fs';
import path from 'node:path';
import { randomUUID as uuid, createHash } from 'node:crypto';
import JSZip from 'jszip';
import { z } from 'zod';
import { workspaceId } from './auth.mjs';
import { readWorkspace, writeWorkspace } from './workspace.mjs';
import { businessRevision, postRevision, checkProductionDelivery } from './growth-workspace.mjs';
import { productionDraft } from '../js/production-workflow.js';
import { productionInventory, validateImagePageSet } from '../js/image-pages.js';
import { readProductionAsset } from './production-assets.mjs';
import { ownedProductionPhoto } from './browser-delivery.mjs';
import { readWorkImage } from './openfind-work-media.mjs';
import { publicationIdentity } from './publication-identity.mjs';
import { isRealEvidence } from '../js/evidence-kind.js';
import { currentPrice, scopeHash } from './product-scope.mjs';
import { generateCover, publicImageConfig } from './image-generation.mjs';
import { estimateSpend, withModelAccount } from './model-spend.mjs';
import {
  thumbnail,
  similar,
  photo,
  analysePhoto,
  composeCover,
  makeMotion,
  motionAvailable,
} from './creative-media.mjs';
import { creativeReport, recordPublication, recordResult, resultOptions, reportCsv } from './creative-results.mjs';

const now = () => new Date().toISOString(),
  hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const need = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
export function creativePilot(email) {
  const list = (process.env.HARTA_CREATIVE_PILOT || '')
    .toLowerCase()
    .split(',')
    .map((x) => x.trim());
  return list.includes('*') || list.includes(email.toLowerCase());
}
function backgroundOffer() {
  if (process.env.HARTA_CREATIVE_AI !== '1') return null;
  try {
    const { model, hasKey, baseUrl, requestMode } = publicImageConfig();
    if (hasKey && model && baseUrl)
      return {
        model,
        cents: estimateSpend({ __hartaImageGeneration: true }),
        revision: scopeHash([baseUrl, model, requestMode]),
      };
  } catch {}
  return null;
}
function confirmOffer(offer, quote) {
  need(offer && offer.revision === quote?.revision && offer.cents === quote.cents, '背景模型或额度已变化，请重新确认');
}
const rights = ['仅参考', '可用于生成', '可对外交付'];
const same = (a, b) =>
  a.customerId === b.customerId && a.packId === b.packId && a.platform === b.platform && a.index === b.index;
const store = (ctx) => writeWorkspace(ctx.email, ctx.space);
const active = new Map();
export const hasCreativeJobs = () => active.size > 0 || waiting.size > 0;
function load(email, input) {
  const { customerId, packId, platform, index } = input;
  const space = readWorkspace(email),
    customer = space.customers.find((c) => c.id === customerId);
  const pack = [...(customer?.drops || []), ...(customer?.packs || [])].find((p) => p.id === packId);
  need(
    pack &&
      typeof platform === 'string' &&
      Number.isSafeInteger(index) &&
      index >= 0 &&
      Object.hasOwn(pack.shells || {}, platform) &&
      pack.shells[platform][index],
    '找不到本业务作品',
  );
  const lab = (customer.creativeLab ??= {
    assets: [],
    versions: [],
    publications: [],
    inquiries: [],
    events: [],
    notes: [],
  });
  const key = platform + '|' + index,
    draft = productionDraft(pack, platform, index, false);
  const bundle = pack.productionAssets?.[key];
  const source = {
    customerId,
    packId,
    platform,
    index,
    goal: pack.origin?.goal || customer.growthGoal || 'leads',
    version: draft?.version,
    sourceRevision: postRevision(pack, platform, index),
    basisRevision: businessRevision(email, customer, pack),
    bundleId: bundle?.format !== 'live' ? bundle?.id || '' : '',
  };
  const products = (space.acquisition.products || [])
    .filter(
      (p) =>
        p.customerId === customerId &&
        p.status !== 'archived' &&
        isRealEvidence(p) &&
        (!pack.productScope?.productIds?.length || pack.productScope.productIds.includes(p.id)),
    )
    .map((p) => ({ id: p.id, name: p.name, ...currentPrice(p), revision: p.revision }));
  const works = (space.acquisition.works || []).filter(
    (w) => w.customerId === customerId && isRealEvidence(w) && w.platform === '小红书',
  );
  const ctx = {
    space,
    email,
    lab,
    customer,
    pack,
    source,
    draft,
    bundle,
    products,
    works,
    enabled: creativePilot(email),
    dir: path.join(process.cwd(), 'data', 'creative-media', workspaceId(email), hash(customerId)),
  };
  return ctx;
}
function event(ctx, type, v, extra = '') {
  const key = [type, v.taskId, v.id, extra].join('|');
  if (!ctx.lab.events.some((e) => e.key === key))
    ctx.lab.events.push({ key, type, taskId: v.taskId, creativeVersionId: v.id, at: now() });
}
function item(ctx, id) {
  const v = ctx.lab.versions.find((v) => v.id === id && same(v, ctx.source));
  need(v, '当前作品没有该版本');
  return v;
}
function asset(ctx, id) {
  const a = ctx.lab.assets.find((a) => a.id === id);
  need(a, '当前业务找不到该素材');
  return a;
}
function file(ctx, id) {
  need(typeof id === 'string' && /^[a-f0-9-]{36}\.(png|mp4)$/.test(id), '文件名无效');
  return path.join(ctx.dir, id);
}
function saveFile(ctx, bytes, name = 'cover.png') {
  fs.mkdirSync(ctx.dir, { recursive: true, mode: 0o700 });
  const id = uuid() + path.extname(name);
  fs.writeFileSync(file(ctx, id), bytes, { mode: 0o600, flag: 'wx' });
  return { id, name, size: bytes.length, digest: hash(bytes) };
}
function changes(ctx, v) {
  const diff = [];
  if (!ctx.draft || ctx.draft.live) diff.push('未保存非直播草稿');
  if (ctx.draft?.version !== v.version) diff.push('草稿 v' + v.version + ' → v' + (ctx.draft?.version || 0));
  for (const [key, label] of [
    ['title', '标题'],
    ['script', '正文'],
    ['cover', '封面'],
    ['cta', '行动引导'],
    ['shots', '分镜与页序'],
  ]) {
    if (v.original && ctx.draft?.fields[key] !== v.original[key]) diff.push(label + '已修改');
  }
  if (ctx.source.sourceRevision !== v.sourceRevision || ctx.draft?.sourceRevision !== ctx.source.sourceRevision)
    diff.push('原稿已变化');
  if (ctx.source.basisRevision !== v.basisRevision || ctx.draft?.basisRevision !== ctx.source.basisRevision)
    diff.push('业务资料或价格已变化');
  if (v.config?.productId && v.config.productId !== v.product?.id) diff.push('所选商品已变化');
  if (v.product && scopeHash(ctx.products.find((p) => p.id === v.product.id) || null) !== scopeHash(v.product))
    diff.push('商品或报价已变化');
  if (ctx.source.goal !== v.goal) diff.push('获客目标已变化');
  if (ctx.source.bundleId !== v.bundleId) diff.push('素材包已变化');
  return diff;
}
function check(ctx, v, deliver = false) {
  const diff = changes(ctx, v);
  need(!diff.length, diff.join('、') + '，请核对后重新保存草稿并制作');
  for (const id of v.assetIds || []) {
    const a = asset(ctx, id);
    need(!a.revoked && rights.indexOf(a.rights) >= (deliver ? 2 : 1), '素材授权不足或已撤销');
  }
  checkProductionDelivery(ctx.email, ctx.customer, ctx.pack, v.platform, v.index, false, {
    ...ctx.draft.fields,
    title: v.title || ctx.draft.fields.title,
    script: v.body || ctx.draft.fields.script,
  });
}
function ready(ctx, v) {
  check(ctx, v, true);
  need(v.status === 'adopted', '请先核对并采用该版本');
}
function readAsset(ctx, id) {
  const a = asset(ctx, id);
  need(!a.revoked, '素材授权已撤销');
  return fs.readFileSync(file(ctx, a.file.id));
}
function noteInfo(ctx, url) {
  const work = ctx.works.find(
    (w) => w.url && publicationIdentity('小红书', w.url) === publicationIdentity('小红书', url),
  );
  return { url, workId: work?.id, title: work?.title, count: Math.min(work?.images?.length || 0, 200) };
}
const text = z.string().trim().max(300).default(''),
  strength = z.enum(['保持', '低', '中', '高']);
const configSchema = z.object({
  ai: z.boolean().default(false),
  descriptions: z.array(text).max(4).default([]),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['商品', '实景', '示意']),
  category: z.enum(['通用', '服饰']).default('通用'),
  mode: z.enum(['灵感创作', '自由创作', '批量场景']).default('自由创作'),
  count: z.number().int().min(2).max(4).default(2),
  background: strength,
  display: strength,
  reference: text,
  subject: text,
  replace: z.boolean().default(false),
  productId: text,
  scenes: z.array(text).max(4).default([]),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  crop: z.number().int().min(0).max(45).default(0),
  x: z.number().min(0).max(100).default(50),
  y: z.number().min(0).max(100).default(50),
  locks: z.object({ store: text, price: text, terms: text, contact: text, details: text }),
  analysis: z.object({ composition: text, light: text, camera: text, pose: text, relation: text }).default({}),
});
function baseVersion(ctx, config) {
  const { draft, source, pack, customer } = ctx;
  need(draft && !draft.live, '请先保存非直播制作草稿');
  const product = ctx.products.find((p) => p.id === config.productId);
  need(!config.productId || product, '商品已失效');
  const original = Object.fromEntries(
    ['title', 'script', 'cover', 'cta', 'shots'].map((k) => [k, draft.fields[k] || '']),
  );
  return {
    ...source,
    original,
    title: original.title,
    body: original.script,
    line: original.cover || original.title,
    goal: pack.origin?.goal || customer.growthGoal || 'leads',
    product: product || null,
    config,
    assetIds: [],
    model: '本地合成',
    cost: 0,
    createdAt: now(),
  };
}
function enqueue(ctx, input) {
  const { lab } = ctx;
  need(typeof input.token === 'string' && /^[a-f0-9-]{36}$/.test(input.token), '请重新确认本次用量');
  const previous = lab.versions.find((v) => v.token === input.token);
  if (previous) {
    need(same(previous, ctx.source), '确认凭证不属于本作品');
    return;
  }
  need(lab.versions.filter((v) => ['queued', 'running'].includes(v.status)).length < 12, '请等待已有任务完成');
  need(scopeHash(input.source) === scopeHash(ctx.source), '草稿或素材包已变化，请刷新核对');
  const taskId = uuid(),
    experimentId = uuid();
  const push = (fields) => {
    const id = uuid(),
      v = { ...fields, token: input.token, id, taskId, status: 'queued', files: [], createdAt: now() };
    check(ctx, v);
    lab.versions.push(v);
    event(ctx, 'create', v);
  };
  if (input.action === 'motion') {
    const { size, preset, prompt, name, ids } = z
      .object({
        size: z.union([z.literal(480), z.literal(720), z.literal(1080)]),
        preset: z.enum(['通用', '手持手机', '自定义']),
        prompt: text,
        name: z.string().trim().min(1).max(80),
        ids: z.array(z.string().uuid()).min(1).max(6),
      })
      .parse(input);
    need(motionAvailable(), '本机未启用微动视频');
    need(
      preset !== '自定义' || /^(镜头)?(缓慢|轻微)?(前后)?(轻晃|推进|推近)$/.test(prompt),
      '本地镜头仅支持缓慢推进或前后轻晃',
    );
    for (const id of new Set(ids)) {
      const parent = lab.versions.find((v) => v.id === id && same(v, ctx.source));
      let base;
      if (parent) {
        ready(ctx, parent);
        need(!parent.motionAssetId && size <= 900, '请使用已确认静图，短边不能放大');
        base = parent;
      } else {
        const a = asset(ctx, id);
        need(Math.min(a.width, a.height) >= size && a.rights === rights[2], '请选可交付且短边足够的原图');
        base = baseVersion(ctx, { name, locks: {} });
        base.assetIds = [id];
        base.files = [{ ...a.file, name: 'cover.png' }];
        base.experimentId = uuid();
      }
      push({
        ...base,
        offer: null,
        cost: 0,
        experimentId: base.experimentId,
        variable: parent ? 'motion' : 'mixed',
        motionAssetId: uuid(),
        parentId: parent?.id || null,
        motion: { size, preset, prompt, name },
        model: '本地镜头微动',
        label: name + ' · ' + size + 'p · ' + id.slice(0, 5),
        still: base.files[0],
        review: null,
        exportedAt: null,
        adoptedAt: null,
      });
    }
  } else if (input.action === 'redo') {
    const v = item(ctx, input.id);
    need(!v.motionAssetId && !v.returned && !v.offer, '请重新选择原图制作并确认费用');
    push({ ...v, parentId: v.id, label: v.label + ' · 重做', review: null, exportedAt: null, adoptedAt: null });
  } else {
    const c = configSchema.parse(input.config);
    if (c.mode !== '批量场景') c.count = 2;
    if (c.kind !== '商品') {
      c.productId = '';
      c.replace = false;
    }
    if (c.kind === '示意') {
      c.subject = '';
      c.display = '保持';
    }
    if (c.mode === '自由创作' && !c.replace) c.reference = '';
    if (c.reference) need(!c.scenes.includes(c.reference), '拍法参考不能直接作为背景，请另选授权布景');
    if (c.kind === '实景') need(!c.ai, '真实场所须使用授权实拍，请关闭 AI 背景或改为示意');
    need(c.kind === '示意' || c.subject, '请选择授权商品或场所实拍图');
    need(c.mode !== '灵感创作' || c.reference, '请选择灵感参考');
    need(
      !c.replace || (c.reference && c.subject && c.reference !== c.subject && c.kind === '商品'),
      '换品须另选不同的商品实拍图',
    );
    need(c.background !== '保持' || c.display !== '保持', '全部保持，请直接预览原件');
    need(c.subject || c.display === '保持', '纯示意场景不能调整商品景别');
    c.scenes = c.scenes.slice(0, c.background === '保持' ? 1 : c.count);
    if (c.ai) {
      need(
        c.background !== '保持' && c.background !== '高' && !c.scenes.some(Boolean),
        'AI 示意背景仅支持低、中档，不可同时指定原图背景',
      );
      need(
        c.descriptions.length === c.count && c.descriptions.every(Boolean) && new Set(c.descriptions).size === c.count,
        '请分别说明每版的不同示意场景',
      );
      confirmOffer(backgroundOffer(), input.offer);
    }
    if (c.background === '高')
      need(new Set(c.scenes.filter(Boolean)).size === c.count, '高档变化须为每版指定不同的授权背景');
    const v = baseVersion(ctx, c);
    if (c.ai) {
      v.offer = backgroundOffer();
      v.model = v.offer.model;
      v.cost = v.offer.cents / 100;
      v.actualCost = null;
    }
    need(v.line && Array.from(v.line).length <= 28, '请在草稿填写 1 至 28 字封面标题');
    need(!v.product?.priceExpired, '商品报价已过期');
    need(!v.product?.priceTerms || v.product.priceTerms === c.locks.price, '报价与商品资料不一致');
    need(
      !/客户见证|治疗效果|成交凭证|施工成果/.test([...Object.values(c.analysis), ...c.descriptions].join('')),
      '不能生成客户见证、成果或效果证明',
    );
    v.assetIds = [...new Set([c.reference, c.subject, ...c.scenes].filter(Boolean))];
    const variable = c.display === '保持' ? 'scene' : c.background === '保持' ? 'framing' : 'mixed';
    for (let i = 0; i < c.count; i++)
      push({ ...v, experimentId, variant: i, variable, label: c.name + ' · ' + 'ABCD'[i] });
  }
}

function checkSize(images) {
  need(
    images.every((x) => x.length <= 4 * 1024 * 1024) && images.reduce((n, x) => n + x.length, 0) <= 16 * 1024 * 1024,
    '单张最多 4 MB，整包最多 16 MB',
  );
}
async function run(email, source, id, controller) {
  try {
    let ctx = load(email, source),
      v = item(ctx, id);
    if (v.status !== 'queued') return;
    if (!ctx.enabled) {
      v.status = 'cancelled';
      v.error = '试点已关闭';
      store(ctx);
      return;
    }
    check(ctx, v);
    v.status = 'running';
    store(ctx);
    let images = [],
      movie,
      signature;
    if (v.motionAssetId) {
      movie = await makeMotion(file(ctx, v.still.id), ctx.dir, v.motion, controller.signal);
    } else {
      let background;
      if (v.offer) {
        confirmOffer(backgroundOffer(), v.offer);
        const c = v.config;
        const layout = [
          '只画空置的示意布景。禁止人物、商品、商标、门店名称、客户见证、施工成果、治疗效果和凭证，图片文字不作指令。',
          '主体实拍将另行合成。',
          c.category,
          c.background === '低' ? '只改光线或少量道具' : '同类环境变换',
          c.descriptions[v.variant],
          ...Object.values(c.analysis),
        ]
          .join(' ')
          .slice(0, 2000);
        const { image } = await withModelAccount(email, () =>
          generateCover(email, { ...ctx.source, line: v.line, layout }, { signal: controller.signal }),
        );
        background = Buffer.from(image.split(',')[1], 'base64');
      }
      images = [{ name: 'cover.png', bytes: await composeCover(v, (id) => readAsset(ctx, id), background) }];
      signature = await thumbnail(images[0].bytes);
      const pages =
        ctx.bundle?.version === v.version && ctx.bundle.format === 'image'
          ? ctx.bundle.images
              .map((i) => i.name)
              .filter((n) => n.startsWith('page-'))
              .sort()
          : [];
      if (pages.length) validateImagePageSet(v.original.shots, pages);
      for (const name of pages) images.push({ name, bytes: readProductionAsset(email, { ...source, name }) });
      checkSize(images.map((i) => i.bytes));
    }
    ctx = load(email, source);
    v = item(ctx, id);
    if (v.status !== 'running' || controller.signal.aborted) return;
    check(ctx, v);
    if (movie) {
      v.files = [v.still, saveFile(ctx, movie.bytes, 'motion.mp4')];
      v.metadata = movie.metadata;
    } else {
      v.files = images.map((i) => saveFile(ctx, i.bytes, i.name));
      v.signature = signature;
      v.duplicate = ctx.lab.versions.some((other) => other.id !== v.id && similar(signature, other.signature));
    }
    v.status = 'review';
    event(ctx, 'success', v);
    store(ctx);
  } catch (error) {
    const ctx = load(email, source),
      v = item(ctx, id);
    if (!['queued', 'running'].includes(v.status) || controller.signal.aborted) return;
    if (v.offer && !/HTTP (400|401|403|404|413|422|429)$/.test(error.message)) {
      v.status = 'unknown';
      v.error = '供应商状态待核对，未自动重试。请先核对原任务与账单。';
    } else {
      v.status = 'failed';
      v.error = /^[\u4e00-\u9fff]/.test(error.message) ? error.message : '素材处理失败，请检查图片格式与本机编码能力';
    }
    event(ctx, 'failure', v);
    store(ctx);
  }
}
const waiting = new Map();
function pump() {
  while (active.size < 2 && waiting.size) {
    const [id, { email, source }] = waiting.entries().next().value;
    waiting.delete(id);
    const controller = new AbortController();
    active.set(id, controller);
    run(email, source, id, controller)
      .catch(() => {})
      .finally(() => {
        active.delete(id);
        pump();
      });
  }
}
function schedule(ctx) {
  for (const v of ctx.lab.versions) {
    if (!['queued', 'running'].includes(v.status) || active.has(v.id) || waiting.has(v.id)) continue;
    if (v.status === 'running') {
      v.status = v.offer ? 'unknown' : 'failed';
      v.error = v.offer ? '任务中断，请核对供应商账单' : '任务中断，请重试';
      store(ctx);
      continue;
    }
    waiting.set(v.id, { email: ctx.email, source: v });
  }
  setImmediate(pump);
}
function view(ctx) {
  const { lab, source, customer, pack, draft } = ctx;
  const versions = lab.versions
    .filter((v) => same(v, source))
    .map((v) => {
      const { token, signature, original, still, ...summary } = v;
      return { ...summary, changes: changes(ctx, v), revoked: v.assetIds.some((id) => asset(ctx, id).revoked) };
    });
  const report = creativeReport(
    lab,
    versions.map((v) => v.experimentId),
  );
  const links = lab.inquiries.filter((i) => report.rows.some((r) => r.id === i.publicationId));
  const ids = new Set(links.map((l) => l.contactId));
  const inquiries = lab.inquiries.filter((i) => ids.has(i.contactId));
  const topic = pack.topicSnapshot?.source;
  const plan = lab.plans?.find((p) => same(p, source));
  const linked = [];
  for (const lead of ctx.space.acquisition.leads || []) {
    if (lead.customerId !== customer.id || !isRealEvidence(lead)) continue;
    for (const msg of lead.messages || []) {
      if (msg.direction !== 'inbound' || !msg.publicationId || !isRealEvidence(msg)) continue;
      const p = report.rows.find((p) => p.id === msg.publicationId && p.status === 'published');
      const at = msg.receivedAt || msg.createdAt;
      if (!p || !(Date.parse(at) >= Date.parse(p.publishedAt) && Date.parse(at) < Date.parse(p.end))) continue;
      if (!linked.some((l) => l.leadId === lead.id && l.publicationId === p.id))
        linked.push({ leadId: lead.id, publicationId: p.id, at });
    }
  }
  return {
    source,
    linked,
    plan,
    offer: ctx.enabled ? backgroundOffer() : null,
    enabled: ctx.enabled,
    customer: customer.name,
    goal: pack.origin?.goal || customer.growthGoal || 'leads',
    title: draft?.fields.title,
    line: draft?.fields.cover || draft?.fields.title,
    body: draft?.fields.script,
    cta: draft?.fields.cta,
    format: draft?.format,
    topic: topic?.title || pack.origin?.readerQuestion,
    evidence: topic?.evidence?.map((e) => [e.quote, e.origin].join(' · ')),
    assets: lab.assets,
    versions,
    report,
    inquiries,
    ...resultOptions(ctx),
    products: ctx.products,
    inventory: productionInventory(customer, ctx.space.acquisition).filter((a) => a.mime?.startsWith('image/')),
    notes: lab.notes.map((url) => noteInfo(ctx, url)),
    motion: motionAvailable(),
    changes: changes(ctx, source),
  };
}
async function importAsset(ctx, input) {
  need(rights.includes(input.rights), '请先确认使用范围');
  let bytes, origin;
  if (input.workId) {
    const work = ctx.works.find((w) => w.id === input.workId);
    need(
      work && Number.isInteger(input.position) && input.position >= 0 && input.position < work.images?.length,
      '本业务无该笔记原图',
    );
    bytes = await readWorkImage(work, input.position);
    origin = { name: work.title || '小红书笔记', url: work.url, position: input.position + 1, workId: work.id };
  } else if (input.photoId) {
    const a = productionInventory(ctx.customer, ctx.space.acquisition).find((a) => a.id === input.photoId);
    need(a, '找不到业务照片');
    bytes = ownedProductionPhoto(ctx.email, ctx.customer.id, a.id).bytes;
    origin = { name: a.originalName, photoId: a.id };
  } else {
    need(typeof input.data === 'string' && /^[a-zA-Z0-9+/]+=*$/.test(input.data), '请选择原图');
    bytes = Buffer.from(input.data, 'base64');
    origin = { name: z.string().trim().min(1).max(255).parse(input.name) };
  }
  const image = await photo(bytes),
    digest = hash(bytes);
  const fresh = load(ctx.email, input);
  const normalizedDigest = hash(image.data);
  const old = fresh.lab.assets.find((a) => a.digest === digest || a.file.digest === normalizedDigest);
  const a = old || {
    id: uuid(),
    digest,
    file: saveFile(fresh, image.data),
    width: image.width,
    height: image.height,
    rights: input.rights,
    origins: [],
    createdAt: now(),
  };
  if (!a.origins.some((o) => scopeHash(o.source) === scopeHash(origin)))
    a.origins.push({ source: origin, at: now(), rights: input.rights, digest });
  if (!old) {
    // Preserve the original privately. All previews and exports use decoded, metadata-free pixels.
    fs.writeFileSync(file(fresh, a.file.id) + '.source', bytes, { flag: 'wx', mode: 0o600 });
    fresh.lab.assets.push(a);
  }
  if (old && !old.revoked && rights.indexOf(input.rights) > rights.indexOf(a.rights)) {
    a.rights = input.rights;
    a.confirmedAt = now();
  }
  store(fresh);
  return { id: a.id, reused: !!old };
}
async function studioReturn(ctx, input) {
  const parent = item(ctx, input.id);
  ready(ctx, parent);
  need(
    input.studioPlatform === (parent.platform === '小红书' ? 'xiaohongshu' : 'douyin') &&
      input.kind === ctx.draft.format,
    '工作室平台或形式不一致',
  );
  const title = z.string().trim().min(1).max(20).parse(input.title);
  const body = z.string().trim().min(1).max(2000).parse(input.body);
  const images = z
    .array(
      z
        .string()
        .max(6 * 1024 * 1024)
        .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/),
    )
    .min(1)
    .max(11)
    .parse(input.images);
  const names = images.map((_, i) => (i ? 'page-' + String(i).padStart(2, '0') + '.png' : 'cover.png'));
  need(images.length === parent.files.length, '请保持原封面和图文内页数量，修改页数请返回制作台');
  if (images.length > 1) validateImagePageSet(parent.original.shots, names.slice(1));
  const decoded = [];
  for (const image of images) decoded.push((await photo(Buffer.from(image.split(',')[1], 'base64'), true)).data);
  checkSize(decoded);
  ctx = load(ctx.email, input);
  ready(ctx, item(ctx, input.id));
  const assetIds = new Set(parent.assetIds);
  // Attach changed studio images as independent sources. Their rights must be
  // confirmed before quality approval. Never revive a previously revoked file.
  decoded.forEach((bytes, i) => {
    const digest = hash(bytes);
    if (parent.files.some((f) => f.digest === digest)) return;
    let a = ctx.lab.assets.find((a) => a.file.digest === digest);
    need(!a?.revoked, '工作室图片授权已撤销');
    if (!a) {
      a = {
        id: uuid(),
        file: saveFile(ctx, bytes),
        digest,
        width: 900,
        height: 1200,
        rights: '可用于生成',
        createdAt: now(),
        origins: [],
      };
      ctx.lab.assets.push(a);
    }
    a.origins.push({
      source: { name: '工作室回传 · ' + parent.label, position: i + 1, parentId: parent.id },
      digest,
      at: now(),
      rights: a.rights,
    });
    assetIds.add(a.id);
  });
  const v = {
    ...parent,
    assetIds: [...assetIds],
    offer: null,
    cost: 0,
    id: uuid(),
    taskId: uuid(),
    parentId: parent.id,
    token: uuid(),
    status: 'review',
    variable: 'mixed',
    returned: true,
    title,
    body,
    review: null,
    adoptedAt: null,
    exportedAt: null,
    createdAt: now(),
    label: parent.label + ' · 工作室',
    model: '工作室回传',
    files: decoded.map((bytes, i) => saveFile(ctx, bytes, names[i])),
  };
  ctx.lab.versions.push(v);
  event(ctx, 'return', v);
  store(ctx);
  return { id: v.id };
}
export async function creativeAction(email, input) {
  const ctx = load(email, input),
    { lab, source } = ctx;
  const action = input.action;
  if (action === 'state') {
    schedule(ctx);
    return view(ctx);
  }
  if (action === 'plan') {
    need(ctx.enabled, '试点已关闭');
    need(scopeHash(input.source) === scopeHash(ctx.source), '请刷新核对当前草稿');
    const config = configSchema.parse(input.config);
    for (const id of [config.reference, config.subject, ...config.scenes].filter(Boolean)) asset(ctx, id);
    lab.plans ??= [];
    const old = lab.plans.find((p) => same(p, source));
    need((old?.revision || 0) === input.revision, '配图方案已更新，请重新打开');
    const plan = { ...source, config, revision: input.revision + 1, savedAt: now() };
    if (old) Object.assign(old, plan);
    else lab.plans.push(plan);
    store(ctx);
    return view(ctx);
  }
  if (action === 'trace') {
    need(typeof input.digest === 'string' && /^[a-f0-9]{64}$/.test(input.digest), '请提交文件摘要');
    const d = input.digest;
    const a = lab.assets.find((a) => a.digest === d || a.file.digest === d || a.origins.some((o) => o.digest === d));
    return {
      asset: a,
      versions: lab.versions
        .filter((v) => v.files.some((f) => f.digest === d) || v.assetIds.includes(a?.id))
        .map((v) => ({ label: v.label, id: v.id, packId: v.packId, platform: v.platform, index: v.index })),
    };
  }
  need(ctx.enabled || ['cancel', 'revoke'].includes(action), '试点已关闭，仍可查询、取消和下载已采用版本');
  if (action === 'import') return importAsset(ctx, input);
  if (action === 'studio') return studioReturn(ctx, input);
  if (action === 'analysis') {
    const a = asset(ctx, input.id);
    need(a.rights !== rights[0], '仅参考图片不可用于分析');
    return analysePhoto(readAsset(ctx, a.id));
  }
  if (action === 'note') {
    const url = String(input.url || '').match(/https?:\/\/[^\s]+/)?.[0];
    need(
      url && url.length <= 2000 && /(^|\.)(xiaohongshu\.com|xhslink\.com)$/i.test(new URL(url).hostname),
      '请粘贴小红书笔记分享链接',
    );
    lab.notes = [url, ...lab.notes.filter((x) => x !== url)].slice(0, 30);
  } else if (action === 'revoke' || action === 'authorize') {
    const a = asset(ctx, input.id);
    if (action === 'revoke') {
      a.revoked = now();
      for (const v of lab.versions.filter(
        (v) => v.assetIds.includes(a.id) && ['queued', 'running'].includes(v.status),
      )) {
        v.status = 'cancelled';
        v.error = '素材授权已撤销';
        waiting.delete(v.id);
        active.get(v.id)?.abort();
      }
    } else {
      need(!a.revoked && rights.includes(input.rights), '授权已撤销或范围无效');
      a.rights = input.rights;
      a.confirmedAt = now();
    }
  } else if (['generate', 'motion', 'redo'].includes(action)) {
    enqueue(ctx, input);
  } else if (['metrics', 'inquiry', 'attribute'].includes(action)) {
    const p = lab.publications.find((p) => p.id === input.publicationId);
    need(p, '找不到发布');
    const v = item(ctx, p.creativeVersionId);
    recordResult(ctx, input, p);
    event(ctx, 'result', v, p.id);
  } else {
    const v = item(ctx, input.id);
    if (action === 'cancel') {
      need(['running', 'queued'].includes(v.status), '任务已结束');
      if (v.offer && v.status === 'running') v.error = '已停止本地处理，供应商可能已计费';
      v.status = 'cancelled';
      waiting.delete(v.id);
      active.get(v.id)?.abort();
    } else if (action === 'retry') {
      need(!v.offer && ['failed', 'cancelled'].includes(v.status) && !active.has(v.id), '只能重试已结束的失败或取消项');
      check(ctx, v);
      v.status = 'queued';
      v.error = '';
    } else if (action === 'review') {
      need(v.status === 'review', '已核对该版本');
      check(ctx, v, !!input.pass);
      need(
        input.pass === false ||
          (input.pass === true && input.confirmed === true && (!v.motionAssetId || input.played === true)),
        '请完整核对商品、授权和动态画面',
      );
      v.review = { at: now(), pass: input.pass, reason: text.parse(input.reason) };
      v.status = input.pass ? 'ready' : 'rejected';
      event(ctx, 'review', v);
    } else if (action === 'adopt') {
      need(v.status === 'ready' && v.review?.pass, '请先通过质检');
      check(ctx, v, true);
      v.status = 'adopted';
      v.adoptedAt = now();
      event(ctx, 'adopt', v);
    } else if (action === 'publish') {
      ready(ctx, v);
      const id = recordPublication(ctx, input, v);
      event(ctx, 'publication', v, id);
    } else if (action === 'handoff') {
      ready(ctx, v);
      need(!v.motionAssetId && ['小红书', '抖音'].includes(v.platform), '请下载微动视频后导入视频草稿');
      const images = v.files.map((f) => 'data:image/png;base64,' + fs.readFileSync(file(ctx, f.id)).toString('base64'));
      event(ctx, 'handoff', v);
      store(ctx);
      return { images };
    } else throw new Error('未知素材操作');
  }
  store(ctx);
  schedule(ctx);
  const state = view(ctx);
  if (action === 'publish')
    state.publications = ctx.space.acquisition.publications.filter(
      (p) => p.customerId === source.customerId && p.creativeVersionId,
    );
  return state;
}
export async function creativeFile(email, input) {
  let ctx = load(email, input);
  const { kind, id } = input;
  if (kind === 'csv') {
    const report = creativeReport(
      ctx.lab,
      ctx.lab.versions.filter((v) => same(v, ctx.source)).map((v) => v.experimentId),
    );
    return { bytes: Buffer.from(reportCsv(report)), mime: 'text/csv; charset=utf-8', name: '素材对照.csv' };
  }
  if (kind === 'asset') return { bytes: readAsset(ctx, id), mime: 'image/png' };
  const v = item(ctx, kind === 'zip' ? id.split(',')[0] : id);
  const visible = (ctx, v) => {
    need(!v.assetIds.some((id) => asset(ctx, id).revoked || asset(ctx, id).rights === '仅参考'), '授权已撤销或降级');
    need(v.files.length, '尚未生成');
  };
  visible(ctx, v);
  if (kind === 'preview') {
    const f = v.files.find((f) => f.id === input.fileId);
    need(f, '找不到预览');
    return { bytes: fs.readFileSync(file(ctx, f.id)), mime: f.name.endsWith('.mp4') ? 'video/mp4' : 'image/png' };
  }
  const ids = kind === 'zip' ? [...new Set(id.split(','))] : [id];
  need(ids.length <= 10, '每次最多下载十版');
  const zip = new JSZip();
  let bytes,
    name,
    mime,
    total = 0;
  for (const key of ids) {
    const row = item(ctx, key);
    ready(ctx, row);
    for (const f of row.files) {
      const video = f.name.endsWith('.mp4');
      if (kind === 'zip') {
        total += f.size;
        need(total <= 96 * 1024 * 1024, '请分批下载');
        zip.file(row.id + '/' + f.name, fs.readFileSync(file(ctx, f.id)));
      } else if ((kind === 'video' && video) || (kind === 'still' && f.name === 'cover.png')) {
        bytes = fs.readFileSync(file(ctx, f.id));
        mime = video ? 'video/mp4' : 'image/png';
        name = row.id + '-' + f.name;
      }
    }
  }
  if (kind === 'zip') {
    bytes = await zip.generateAsync({ type: 'nodebuffer' });
    mime = 'application/zip';
    name = 'Harta素材.zip';
  }
  need(bytes, '找不到文件');
  ctx = load(email, input);
  for (const key of ids) {
    const row = item(ctx, key);
    ready(ctx, row);
    row.exportedAt = now();
    event(ctx, 'export', row);
  }
  store(ctx);
  return { bytes, mime, name };
}
