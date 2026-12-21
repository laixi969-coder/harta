import { beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import JSZip from 'jszip';
import { creativeAction, creativeFile } from './creative-lab.mjs';
import { motionAvailable } from './creative-media.mjs';
import { readWorkspace, writeWorkspace, publicWorkspace } from './workspace.mjs';
import { saveProductionDraft } from './growth-workspace.mjs';
import { saveProductionAssets } from './production-assets.mjs';

const email = 'pilot@example.com',
  work = { customerId: 'c1', packId: 'p1', platform: '小红书', index: 0 };
const action = (action, data = {}) => creativeAction(email, { ...work, action, ...data });
const file = (kind, id, options = {}) => creativeFile(email, { ...work, kind, id, ...options });
const old = process.cwd(),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harta-creative-'));
let png, asset, source, config;
const date = new Date(Date.now() - 2000).toISOString();
beforeAll(async () => {
  process.chdir(dir);
  png = (
    await sharp({ create: { width: 1080, height: 1440, channels: 3, background: '#226644' } })
      .png()
      .toBuffer()
  ).toString('base64');
});
afterAll(() => {
  process.chdir(old);
  fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  vi.stubEnv('HARTA_CREATIVE_PILOT', email);
  const customers = ['c1', 'c2'].map((id) => ({
    id,
    name: '业务' + id,
    hunt: '家装',
    drops: [
      { id: 'p1', tier: '今日', origin: { mode: 'manual' }, shells: { 小红书: [{ title: '样稿', body: '茶礼' }] } },
    ],
  }));
  const leads = Array.from({ length: 4 }, (_, i) => ({
    customerId: 'c1',
    id: 'person-' + i,
    route: '私信可用',
    routeConfirmedAt: date,
    qualification: {
      sourceKey: 'note',
      fit: 'yes',
      need: 'specific',
      commitment: 'quote',
      note: '私密原文',
      observedAt: date,
      policyRevision: 0,
    },
  }));
  writeWorkspace(email, {
    customers,
    usingId: 'c1',
    seedVersion: 999,
    acquisition: { accounts: [{ id: 'ac', customerId: 'c1', name: '茶店', platform: '小红书' }], leads },
  });
  saveProductionDraft(email, {
    ...work,
    version: 0,
    format: 'image',
    fields: { title: '茶礼', cover: '茶礼', script: '正文', shots: '第一张' },
  });
  source = (await action('state')).source;
  asset = await action('import', { name: '商品', data: png, rights: '可对外交付' });
  config = {
    name: '茶具',
    kind: '商品',
    subject: asset.id,
    background: '中',
    display: '保持',
    locks: { price: '120元' },
  };
});
async function wait() {
  let s;
  for (let i = 0; i < 250; i++) {
    s = await action('state');
    if (!s.versions.some((v) => ['queued', 'running'].includes(v.status))) return s.versions;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('任务超时');
}
async function make() {
  const token = randomUUID();
  await action('generate', { config, token, source });
  await action('generate', { config, token, source });
  const rows = await wait();
  expect(rows.length).toBe(2);
  for (const v of rows) {
    expect(v.status, v.error).toBe('review');
    await action('review', { id: v.id, pass: true, confirmed: true });
    await action('adopt', { id: v.id });
  }
  return rows;
}
async function publish(v, traffic = 'paid', key = randomUUID()) {
  const s = await action('publish', {
    id: v.id,
    traffic,
    days: 7,
    accountId: 'ac',
    channel: '小红书',
    url: 'https://www.xiaohongshu.com/explore/' + key,
    publishedAt: '2025-01-01T01:00:00Z',
    confirmed: true,
  });
  return s.report.rows.at(-1).id;
}
it('T01 · 授权、隔离、摘要复用、撤销、开关回退', async () => {
  expect((await action('import', { name: '重复图', data: png, rights: '仅参考' })).reused).toBe(true);
  expect((await action('state')).assets[0].origins).toHaveLength(2);
  await expect(file('asset', asset.id, { customerId: 'c2' })).rejects.toThrow();
  await expect(creativeFile('other@test.com', { ...work, id: asset.id, kind: 'asset' })).rejects.toThrow();
  const [v] = await make();
  expect(publicWorkspace(readWorkspace(email)).customers[0].creativeLab).toBeUndefined();
  const zip = await JSZip.loadAsync((await file('zip', v.id)).bytes);
  expect(Object.keys(zip.files)).toContain(v.id + '/cover.png');
  const bytes = (await file('still', v.id)).bytes;
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 900, height: 1200, format: 'png' });
  await expect(file('still', v.id, { customerId: 'c2' })).rejects.toThrow();
  expect((await action('trace', { digest: v.files[0].digest })).versions[0].id).toBe(v.id);
  vi.stubEnv('HARTA_CREATIVE_PILOT', '');
  await expect(action('generate', { config, token: randomUUID(), source })).rejects.toThrow('关闭');
  expect((await file('still', v.id)).bytes).toEqual(bytes);
  await action('revoke', { id: asset.id });
  await expect(file('still', v.id)).rejects.toThrow('授权');
  await expect(file('preview', v.id, { fileId: v.files[0].id })).rejects.toThrow('授权');
});
it('T02 · 工作室另存、改价冲突、已发快照不变', async () => {
  const [v] = await make();
  await publish(v);
  const { images } = await action('handoff', { id: v.id });
  const input = { id: v.id, images, studioPlatform: 'xiaohongshu', kind: 'image', title: '修订', body: '修订正文' };
  const returned = await action('studio', input);
  const ws = readWorkspace(email);
  ws.customers[0].salesMaterial = '报价150元';
  writeWorkspace(email, ws);
  await expect(action('studio', input)).rejects.toThrow('价格');
  await expect(action('review', { id: returned.id, pass: true, confirmed: true })).rejects.toThrow('价格');
  const state = await action('state');
  expect(state.report.rows[0].snapshot.locks.price).toBe('120元');
  expect(state.versions.at(-1)).toMatchObject({ parentId: v.id, status: 'review', variable: 'mixed' });
  expect((await file('preview', v.id, { fileId: v.files[0].id })).bytes.length).toBeGreaterThan(0);
});
it('T03–T05 · 重复咨询、主来源、付费成本、缺失值、不同流量隔离、导出脱敏', async () => {
  const [a, b] = await make();
  const p = await publish(a),
    q = await publish(b, 'organic');
  await expect(publish(b, 'organic', q + '?share=a').then(() => publish(b, 'organic', q + '?share=b'))).rejects.toThrow(
    '登记',
  );
  for (const id of [p, q])
    await action('metrics', { publicationId: id, views: 2000, spend: 120, complete: true, verified: true });
  for (const i of [0, 0, 0, 1, 2, 3])
    await action('inquiry', { leadId: 'person-' + i, publicationId: p, qualified: true, at: '2025-01-03T12:00:00Z' });
  const link = { leadId: 'person-0', publicationId: q, qualified: true, at: '2025-01-02T12:00:00Z' };
  let { report } = await action('inquiry', link);
  expect(report).toMatchObject({ total: 4, pending: 1 });
  expect(report.rows[0]).toMatchObject({ count: 4, rate: 2, cost: 30, rank: null });
  expect(report.rows[1]).toMatchObject({ count: 0, pending: 1, cost: null, rank: null });
  report = (await action('attribute', link)).report;
  expect(report.rows[0].count).toBe(3);
  expect(report.rows[1].count).toBe(1);
  const r = await publish(b);
  report = (await action('metrics', { publicationId: r, views: 2000, spend: 120, complete: true })).report;
  expect(report.rows[0].rank).toBe(1);
  expect(report.rows.at(-1)).toMatchObject({ cost: null, spend: 120, rank: 2 });
  report = (await action('metrics', { publicationId: r, views: 0, spend: 120, complete: true })).report;
  expect(report.rows.at(-1)).toMatchObject({ rate: null, rank: null });
  const csv = (await file('csv')).bytes.toString();
  expect(csv).toContain('茶具');
  expect(csv).not.toMatch(/私密原文|person-/);
});
it('V03–07 · 缺图、权限、全保持和素材包并发拦截', async () => {
  for (const bad of [{ subject: '' }, { replace: true }, { background: '保持' }])
    await expect(action('generate', { config: { ...config, ...bad }, token: randomUUID(), source })).rejects.toThrow();
  await action('authorize', { id: asset.id, rights: '仅参考' });
  await expect(action('generate', { config, token: randomUUID(), source })).rejects.toThrow('授权');
  const pic = await sharp(Buffer.from(png, 'base64')).resize(900, 1200).png().toBuffer();
  await saveProductionAssets(email, {
    ...work,
    version: 1,
    images: [{ name: 'cover.png', data: 'data:image/png;base64,' + pic.toString('base64') }],
  });
  await expect(action('generate', { config, token: randomUUID(), source })).rejects.toThrow('素材包');
  expect((await action('state')).versions).toHaveLength(0);
});
it('V08–09 · 独立微动附件、档位与质检', async () => {
  if (!motionAvailable()) return;
  const [v] = await make();
  const input = { ids: [v.id], name: '微动', preset: '手持手机', source, token: randomUUID() };
  await expect(action('motion', { ...input, size: 1080 })).rejects.toThrow('放大');
  await action('motion', { ...input, size: 480 });
  const m = (await wait()).at(-1);
  expect(m.metadata).toEqual({ width: 480, height: 640, fps: 24, seconds: 3 });
  expect(m.motionAssetId).toBeTruthy();
  await action('review', { id: m.id, pass: false, reason: '错款' });
  await expect(action('adopt', { id: m.id })).rejects.toThrow('质检');
  const pack = readWorkspace(email).customers[0].drops[0];
  expect(Object.keys(pack.productionDrafts)).toEqual(['小红书|0']);
  expect(pack.productionAssets).toBeUndefined();
}, 20000);
it('V01–02 · 已同步链接、失效项、重复入库与未命中溯源', async () => {
  const media = await import('./openfind-work-media.mjs');
  const url = 'https://www.xiaohongshu.com/explore/t123';
  const s = readWorkspace(email);
  s.acquisition.works = [{ id: 'w1', customerId: 'c1', platform: '小红书', url, images: ['1', '2', '3'] }];
  writeWorkspace(email, s);
  const reader = vi.spyOn(media, 'readWorkImage').mockImplementation(async (_, i) => {
    if (i === 1) throw new Error('读取失败');
    return Buffer.from(png, 'base64');
  });
  try {
    const state = await action('note', { url: '分享笔记 ' + url + '?share=1' });
    expect(state.notes[0].count).toBe(3);
    const input = { workId: 'w1', rights: '仅参考', position: 0 };
    expect((await action('import', input)).reused).toBe(true);
    await expect(action('import', { ...input, position: 1 })).rejects.toThrow('读取失败');
    await expect(action('import', { ...input, customerId: 'c2' })).rejects.toThrow();
    expect(reader).toHaveBeenCalledTimes(2);
    expect((await action('state')).assets[0].origins[1].source.position).toBe(1);
    expect((await action('trace', { digest: 'a'.repeat(64) })).versions).toHaveLength(0);
  } finally {
    reader.mockRestore();
  }
});
it('V05–06 · 模拟背景任务，过期报价、并发、部分失败、重复凭证与未知状态', async () => {
  vi.stubEnv('HARTA_CREATIVE_AI', '1');
  const model = await import('./image-generation.mjs');
  const offer = vi
    .spyOn(model, 'publicImageConfig')
    .mockReturnValue({ model: 'fixture', hasKey: true, baseUrl: 'https://fixture.invalid' });
  const generate = vi
    .spyOn(model, 'generateCover')
    .mockRejectedValueOnce(new Error('网络超时'))
    .mockResolvedValue({
      image:
        'data:image/png;base64,' +
        (await sharp(Buffer.from(png, 'base64')).resize(900, 1200).png().toBuffer()).toString('base64'),
    });
  try {
    const quote = (await action('state')).offer;
    const payload = {
      source,
      config: { ...config, ai: true, descriptions: ['窗边', '桌边'] },
      token: randomUUID(),
      offer: quote,
    };
    await expect(action('generate', { ...payload, offer: { ...quote, cents: 0 } })).rejects.toThrow('额度');
    expect(generate).not.toHaveBeenCalled();
    await action('generate', payload);
    await action('generate', payload);
    await action('generate', { source, token: randomUUID(), config: { ...config, mode: '批量场景', count: 3 } });
    const rows = await wait();
    expect(rows.map((v) => v.status)).toEqual(['unknown', 'review', 'review', 'review', 'review']);
    expect(generate).toHaveBeenCalledTimes(2);
    await expect(action('retry', { id: rows[0].id })).rejects.toThrow();
  } finally {
    offer.mockRestore();
    generate.mockRestore();
  }
});
it('方案乐观锁与任务取消后单独恢复', async () => {
  const plan = await action('plan', { config, source, revision: 0 });
  expect(plan.plan.revision).toBe(1);
  await expect(action('plan', { config, source, revision: 0 })).rejects.toThrow('已更新');
  const queued = await action('generate', { source, config, token: randomUUID() });
  const id = queued.versions[0].id;
  await action('cancel', { id });
  const versions = await wait();
  expect(versions[0].status).toBe('cancelled');
  await action('retry', { id });
  const done = await wait();
  expect(done[0].status).toBe('review');
  expect(done[1].files).toEqual(versions[1].files);
});
it('同底图微动独立比较，不影响场景排名', async () => {
  const { creativeReport } = await import('./creative-results.mjs');
  const row = {
    experimentId: 'e',
    accountId: 'a',
    platform: '小红书',
    traffic: 'organic',
    days: 7,
    policy: { revision: 1 },
    complete: true,
    status: 'published',
    end: '2025-01-01',
    views: 1000,
  };
  const a = { ...row, id: 'a', creativeVersionId: 'v1', snapshot: { files: [{ digest: 'x' }] } };
  const b = { ...row, id: 'b', creativeVersionId: 'v2', snapshot: { files: [{ digest: 'y' }] } };
  const clip = {
    ...row,
    id: 'c',
    creativeVersionId: 'v3',
    snapshot: { parentId: 'v1', files: [{ digest: 'x' }], motionAssetId: 'video' },
  };
  const inquiries = [{ publicationId: 'c', source: 'primary', qualified: true, contactId: '1', policy: row.policy }];
  const report = creativeReport({ publications: [a, b, clip], inquiries }, ['e']);
  expect(report.rows[2]).toMatchObject({ rank: null, motionDelta: 1, staticRate: 0 });
  expect(report.rows[0].rank).toBe(1);
});
