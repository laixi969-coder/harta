// Drive the real session manager against isolated pages. No network or real profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { mock } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harta-platform-session-'));
process.env.OPENFIND_DATA_DIR = dir;
process.env.HARTA_OPENFIND_HEADLESS = '1';
process.env.HARTA_BROWSER_EXECUTABLE ||= chromium.executablePath();
const { openLogin, checkLogin, requireSession, closeBrowsers, connection } = await import('../server/platforms/browser.ts');
const { db, configGet } = await import('../server/store.ts');
const launch = chromium.launchPersistentContext.bind(chromium);
const signedIn = '<a href="/user/owner">我</a>';
let identity;
mock.method(chromium, 'launchPersistentContext', async (...args) => {
  const context = await launch(...args);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/user/profile/self/') return route.fulfill({ json: identity });
    if (route.request().isNavigationRequest())
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: signedIn });
    return route.abort();
  });
  return context;
});

try {
  const { page } = await openLogin('douyin');
  assert.equal((await checkLogin('douyin')).accountId, 'owner');
  await page.setContent('<div id="captcha">需要本人验证</div>' + signedIn);
  assert.equal((await checkLogin('douyin')).status, 'challenge');
  await assert.rejects(requireSession('douyin'), /登录或验证/);
  await page.setContent(signedIn);
  assert.equal((await checkLogin('douyin')).status, 'ready');
  const assertSignedOut = async () => {
    const state = await checkLogin('douyin');
    assert.equal(state.status, 'awaiting_login');
    assert.equal(state.accountId, undefined);
    assert.equal(state.accountName, undefined);
    assert.equal(configGet('browserAccount:douyin'), '');
    await assert.rejects(requireSession('douyin'), /登录或验证/);
  };
  await page.setContent('<button>登录</button>' + signedIn);
  await assertSignedOut();
  await page.setContent('<a href="https://example.test/user/owner">我</a><a hidden href="/user/owner">我</a>');
  await assertSignedOut();
  await page.setContent('<a href="/user/second">我</a>');
  assert.equal((await checkLogin('douyin')).accountId, 'second');
  await page.setContent('<main>首页</main>');
  identity = { status_code: 0, data: { guest: true } };
  await page.evaluate(() => fetch('/user/profile/self/').then(r => r.json()));
  await assertSignedOut();
  identity = { status_code: '0', data: { user: { uid: 'third' } } };
  await page.evaluate(() => fetch('/user/profile/self/').then(r => r.json()));
  assert.equal((await checkLogin('douyin')).accountId, 'third');
  await page.goto('https://example.test/');
  identity = { status_code: 0, data: { user: { uid: 'not-a-platform-user' } } };
  await page.evaluate(() => fetch('/user/profile/self/').then(r => r.json()));
  await assertSignedOut();
  assert.notEqual(connection('douyin').status, 'ready');
  console.log('PASS: challenge, logout with stale profile link, reconnection, guest response and unrelated page');
} finally {
  mock.restoreAll();
  await closeBrowsers();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
