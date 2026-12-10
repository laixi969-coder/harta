// Real HTTP, two origins, one API process, a disposable data directory and no live accounts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ADMIN_EMAIL } from '../lib/auth.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harta-frontends-'));
const listener = net.createServer().listen(0, '127.0.0.1');
await once(listener, 'listening');
const port = listener.address().port;
await new Promise(done => listener.close(done));
const client = 'http://127.0.0.1:' + port;
const admin = 'http://localhost:' + port;
const password = 'release-test-password';
const env = { ...process.env, PORT: String(port), HARTA_PUBLIC_ORIGIN: client, HARTA_ADMIN_ORIGIN: admin,
  HARTA_FRONTEND_RELEASES: path.join(dir, 'releases'), HARTA_SETUP_PASSWORD: password };
function release(action, app, version) {
  execFileSync(process.execPath, [path.join(repo, 'scripts/frontend-release.mjs'), action, app, version], { env, stdio: 'pipe' });
}

let server, browser;
try {
  for (const app of ['client', 'admin']) {
    release('build', app, 'one');
    release('build', app, 'two');
    release('activate', app, 'one');
    assert.throws(() => release('build', app, 'one'));
  }
  server = spawn(process.execPath, [path.join(repo, 'server.mjs')], { cwd: dir, env, stdio: ['ignore', 'pipe', 'inherit'] });
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('服务启动失败'); })]);
  const chrome = process.env.HARTA_BROWSER_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({ headless: true, ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}) });
  const staff = await browser.newContext();
  const member = await browser.newContext();
  const staffPage = await staff.newPage();
  const work = await member.newPage();
  const errors = [];
  for (const page of [staffPage, work]) page.on('pageerror', e => errors.push(e.message));

  await staffPage.goto(client + '/admin');
  assert.equal(staffPage.url(), admin + '/admin/login');
  await staffPage.getByLabel('邮箱').fill(ADMIN_EMAIL);
  await staffPage.getByLabel('密码').fill(password);
  await staffPage.getByRole('button', {name:'登录', exact:true}).click();
  await staffPage.locator('#ops-kpis dd').first().waitFor();
  assert.equal((await staff.request.get(client + '/api/me')).status(), 401);
  assert.equal((await staff.request.get(admin + '/api/workspace')).status(), 404);

  const email = 'release-member@example.test';
  const invite = await staff.request.post(admin + '/api/admin/whitelist', { headers:{origin:admin}, data:{email} });
  assert.equal(invite.status(), 200);
  const registration = await member.request.post(client + '/api/register', { headers:{origin:client}, data:{email, password, activationCode:(await invite.json()).activationCode} });
  assert.equal(registration.status(), 200);
  const sessions = Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'data/sessions.json'), 'utf8')));
  assert.equal(sessions.find(s => s.user.email === ADMIN_EMAIL)?.audience, 'admin');
  assert.equal(sessions.find(s => s.user.email === email)?.audience, 'client');
  assert.equal((await member.request.get(client + '/api/admin/users')).status(), 403);
  assert.equal((await member.request.get(admin + '/api/admin/users')).status(), 401);
  assert.equal((await staff.request.post(admin + '/api/admin/llm/add', {headers:{origin:client}, data:{name:'跨域测试'}})).status(), 403);

  const create = await member.request.post(client + '/api/customers', {headers:{origin:client}, data:{name:'测试工作室', hunt:'家装', track:'存量', city:'杭州', pitch:'厨房翻新'}});
  assert.equal(create.status(), 200);
  const landing = await staff.request.get(client);
  assert.match(await landing.text(), /class="hero-copy"/);
  const product = await staff.request.get(client + '/product/');
  assert.match(await product.text(), /application\/ld\+json/);
  assert.equal((await staff.request.get(client + '/product', {maxRedirects:0})).status(), 308);
  assert.equal((await member.request.get(client + '/_ui/client/one/index.html')).status(), 404);
  const clientAdminCalls = [];
  work.on('request', req => { if (new URL(req.url()).pathname.startsWith('/api/admin/')) clientAdminCalls.push(req.url()); });
  await work.goto(client);
  await work.locator('#cm-workbench h1').waitFor();
  await work.getByRole('button', {name:'做第一篇内容', exact:true}).click();
  const draft = work.locator('#cm-content-scope [name=readerQuestion]');
  const draftText = '厨房翻新前，屋主应该先测量哪些位置？';
  await draft.fill(draftText);
  const clientHtml = await (await member.request.get(client)).text();
  assert.ok(!clientHtml.includes('whitelist-card') && !clientHtml.includes('operations-dashboard'));
  const getEntry = async (ctx, url) => (await ctx.request.get(url)).text();
  for (const version of ['two', 'one']) {
    release('activate', 'admin', version);
    await staffPage.reload();
    await staffPage.locator('#ops-kpis dd').first().waitFor();
    assert.match(await getEntry(staff, admin), new RegExp('/_ui/admin/' + version + '/js/admin.js'));
    assert.equal(await getEntry(member, client), clientHtml);
    assert.equal(await draft.inputValue(), draftText);
  }
  const adminHtml = await getEntry(staff, admin);
  for (const version of ['two', 'one']) {
    release('activate', 'client', version);
    assert.match(await getEntry(member, client), new RegExp('/_ui/client/' + version + '/js/app.js'));
    assert.equal(await getEntry(staff, admin), adminHtml);
    assert.equal(await draft.inputValue(), draftText);
    assert.equal((await member.request.get(client + '/_ui/client/one/js/ui-elements.js')).status(), 200);
    assert.equal((await staff.request.get(admin + '/_ui/admin/two/js/ui-elements.js')).status(), 200);
  }
  const broken = path.join(env.HARTA_FRONTEND_RELEASES, 'admin/versions/two/js/admin.js');
  fs.unlinkSync(broken);
  assert.throws(() => release('activate', 'admin', 'two'));
  assert.equal(await getEntry(staff, admin), adminHtml);
  assert.deepEqual(clientAdminCalls, []);
  assert.deepEqual(errors, []);
  console.log('PASS 两端各自发布与回滚、失败发布保留原版本、未保存草稿、双域登录与共享 API 权限');
} finally {
  await browser?.close();
  if (server && server.exitCode === null) { server.kill(); await once(server, 'exit'); }
  fs.rmSync(dir, {recursive:true, force:true});
}
