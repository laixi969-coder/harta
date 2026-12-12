import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockAgent } from 'undici';

const dir = mkdtempSync(join(tmpdir(), 'harta-adapter-'));
process.env.OPENFIND_DATA_DIR = dir;
process.env.OPENFIND_EMBEDDED = '1';
process.env.OPENFIND_ALLOW_LOCAL_ADAPTER = '0';
process.env.NODE_ENV = 'test';
const { app } = await import('../server/index.ts');
const { providerCall, schemas, getCookie } = await import('../server/provider.ts');
const { configGet, configSet, db } = await import('../server/store.ts');
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const origin = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port;
const agent = new MockAgent();
agent.disableNetConnect();
after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await agent.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const save = (providerUrl: string, values: Record<string, unknown> = {}) => fetch(origin + '/api/settings', {
  method: 'PUT', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ mode: 'live', providerUrl, accountId: 'brand', accountName: '测试业务', rememberCookie: true, ...values }),
});
const health = () => providerCall('/health', {}, schemas.health, undefined, agent);

test('服务根地址决定令牌以及所有账号 Cookie 的接收方', async () => {
  const base = 'https://adapter.example/team';
  assert.equal((await save(base, { token: 'test-token', cookie: 'test-cookie' })).status, 200);
  await save(base, { accountId: 'second', cookie: 'remembered-cookie' });
  await save(base, { accountId: 'third', cookie: 'memory-cookie', rememberCookie: false });
  const same = await save('https://ADAPTER.example:443/team/');
  assert.deepEqual([same.status, (await same.json()).hasToken], [200, true]);
  const pool = agent.get('https://adapter.example');
  pool.intercept({ method: 'POST', path: '/team/health', headers: { authorization: 'Bearer test-token' },
    body: JSON.stringify({ cookie: 'test-cookie' }) }).reply(200, { ok: true });
  assert.deepEqual(await health(), { ok: true });
  assert.equal((await save('http://adapter.example')).status, 400);
  assert.equal(getCookie('brand'), 'test-cookie');
  assert.equal(configGet('providerUrl'), base);

  const moved = await save('https://adapter.example/other');
  assert.deepEqual([moved.status, (await moved.json()).hasToken], [200, false]);
  for (const account of ['brand', 'second', 'third']) {
    assert.equal(getCookie(account), '');
    assert.equal(configGet('cookie:' + account), '');
  }
  pool.intercept({ method: 'POST', path: '/other/health', body: '{}' }).reply(options => {
    assert.doesNotMatch(JSON.stringify(options.headers), /test-token/i);
    return { statusCode: 200, data: { ok: true } };
  });
  assert.deepEqual(await health(), { ok: true });
  const fresh = await save('https://next.example', { token: 'replacement', cookie: 'new-cookie' });
  assert.equal((await fresh.json()).hasCookie, true);
  agent.get('https://next.example').intercept({ method: 'POST', path: '/health', headers: { authorization: 'Bearer replacement' },
    body: '{"cookie":"new-cookie"}' }).reply(200, { ok: true });
  assert.deepEqual(await health(), { ok: true });
  agent.assertNoPendingInterceptors();
});

test('嵌入模式按账号限制本机接口，已存旧地址同样受约束', async () => {
  for (const base of ['http://localhost:9000', 'https://192.168.1.8', 'https://adapter.example/path?mode=1']) {
    assert.equal((await save(base)).status, 400);
    configSet('providerUrl', base);
    await assert.rejects(health, /接口|内网|根地址/);
  }
  process.env.OPENFIND_ALLOW_LOCAL_ADAPTER = '1';
  try {
    assert.equal((await save('http://localhost:9000')).status, 200);
    agent.get('http://127.0.0.1:9000').intercept({ method: 'POST', path: '/health' }).reply(200, { ok: true });
    assert.deepEqual(await health(), { ok: true });
  } finally { process.env.OPENFIND_ALLOW_LOCAL_ADAPTER = '0'; }
  await assert.rejects(health, /管理员/);
});

test('实际连接会检查 DNS 返回的全部地址', async t => {
  await save('https://dns-fixture.example');
  const lookup = t.mock.method(dns, 'lookup', async () => [
    { address: '8.8.8.8', family: 4 }, { address: '10.0.0.2', family: 4 },
  ]);
  await assert.rejects(() => providerCall('/health', {}, schemas.health), /连接失败/);
  assert.ok(lookup.mock.callCount() > 0);
});

test('跳转、超限响应和格式错误停止在当前请求', async () => {
  await save('https://bounded.example', { cookie: 'sample-cookie' });
  const pool = agent.get('https://bounded.example');
  const operation = { method: 'POST', path: '/health' };
  pool.intercept(operation).reply(307, '', { headers: { location: 'https://next.example/' } });
  await assert.rejects(health, /跳转/);
  pool.intercept(operation).reply(200, 'upstream-text');
  await assert.rejects(health, /接口格式不符/);
  pool.intercept(operation).reply(200, 'x'.repeat(8 * 1024 * 1024 + 1));
  await assert.rejects(health, /超过 8 MiB/);
  agent.assertNoPendingInterceptors();
});

test('拒绝规范化后超长的地址与无效令牌，原有连接保持可用', async () => {
  const base = 'https://original.example';
  await save(base, { token: 'original-token', cookie: 'original-cookie' });
  for (const [address, token] of [
    ['https://new.example/' + '甲'.repeat(230), 'next'],
    ['https://new.example', 'line\nbreak'],
  ]) {
    assert.equal((await save(address, { token })).status, 400);
    assert.equal(configGet('providerUrl'), base);
    assert.equal(getCookie(), 'original-cookie');
  }
  agent.get(base).intercept({ method: 'POST', path: '/health', headers: { authorization: 'Bearer original-token' } })
    .reply(200, '\uFEFF{"ok":true}');
  assert.deepEqual(await health(), { ok: true });
});

test('同账号更换或清除 Cookie 后不复用旧会话的采集缓存', async () => {
  const { douyinFingerprint } = await import('../server/douyin-data.ts');
  const base = 'https://cache.example';
  await save(base, { cookie: 'first' });
  const first = douyinFingerprint();
  await save(base, { rememberCookie: false });
  assert.equal(douyinFingerprint(), first);
  await save(base, { cookie: 'second', rememberCookie: false });
  const second = douyinFingerprint();
  assert.notEqual(second, first);
  await save(base, { cookie: '' });
  assert.notEqual(douyinFingerprint(), second);
});

test('适配器只接收抖音作品以及当前作品下的评论', async () => {
  const base = 'https://results.example';
  await save(base);
  const pool = agent.get(base);
  const note = {
    id: 'n1', title: '测试', body: '', author: '测试', authorId: 'a1', platform: 'douyin',
    type: 'image', images: [], cover: '', likes: 0, comments: 1, saves: 0, publishedAt: '', tags: [], url: '',
  };
  const comment = {
    id: 'c1', noteId: 'n1', parentId: null, author: '访客', authorId: 'a2', body: '测试', region: '', createdAt: '', likes: 0,
  };
  const page = (path: string, item: unknown) => pool.intercept({ method: 'POST', path })
    .reply(200, { items: [item], nextCursor: null });
  const search = () => providerCall('/search', { platform: 'douyin' }, schemas.search, undefined, agent);
  const comments = () => providerCall('/comments', { noteId: 'n1' }, schemas.comments('n1'), undefined, agent);
  page('/search', { ...note, platform: 'xiaohongshu' });
  await assert.rejects(search, /接口格式不符/);
  page('/search', note);
  assert.deepEqual((await search()).items, [note]);
  page('/comments', { ...comment, noteId: 'n2' });
  await assert.rejects(comments, /接口格式不符/);
  page('/comments', comment);
  assert.deepEqual((await comments()).items, [comment]);
  agent.assertNoPendingInterceptors();
});
