import sharp from 'sharp';
import { saveProductionDraft } from '../lib/growth-workspace.mjs';
import { saveProductionAssets } from '../lib/production-assets.mjs';
// Exercise the creative pilot on a disposable workspace, without external generation or posting.
// HARTA_PLAYWRIGHT_MODULE may point to an existing Playwright installation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { writeWorkspace } from '../lib/workspace.mjs';
const { chromium } = await import(process.env.HARTA_PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harta-assets-browser-'));
let server, browser, currentPage;
try {
  for (const item of ['index.html', 'login.html', 'register.html', 'css', 'js', 'images', 'vendor'])
    fs.cpSync(path.join(root, item), path.join(dir, item), { recursive: true });
  const previous = process.cwd();
  process.chdir(dir);
  writeWorkspace('66445039@qq.com', {
    seedVersion: 999,
    customers: [
      {
        id: 'c1',
        name: '素材沿用验收',
        hunt: '家装',
        track: '存量',
        drops: [
          {
            id: 'p1',
            tier: '今日',
            origin: { mode: 'manual' },
            shells: { 小红书: [{ title: '测试', body: '原稿' }] },
            copies: {},
          },
        ],
      },
    ],
    usingId: 'c1',
    acquisition: { accounts: [{ id: 'account', customerId: 'c1', name: '测试店', platform: '小红书' }] },
  });
  const args = { customerId: 'c1', packId: 'p1', platform: '小红书', index: 0 };
  saveProductionDraft('66445039@qq.com', {
    ...args,
    version: 0,
    format: 'image',
    fields: { title: '测试', script: '正文', shots: '第一页\n第二页', cover: '封面', coverLayout: '标题留白' },
  });
  const png =
    'data:image/png;base64,' +
    (
      await sharp({ create: { width: 900, height: 1200, channels: 3, background: 'white' } })
        .png()
        .toBuffer()
    ).toString('base64');
  await saveProductionAssets('66445039@qq.com', {
    ...args,
    version: 1,
    images: [
      { name: 'page-01.png', data: png },
      { name: 'page-02.png', data: png },
      { name: 'cover.png', data: png },
    ],
  });
  process.chdir(previous);
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [path.join(root, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      HARTA_CREATIVE_PILOT: '*',
      PORT: String(port),
      HARTA_SETUP_PASSWORD: 'browser-only-fixture-password',
      HARTA_PUBLIC_ORIGIN: '',
      HARTA_TRUST_PROXY: '',
      HARTA_BRAVE_API_KEY: '',
      HARTA_SEARXNG_URL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw new Error('Server exited');
    }),
  ]);
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({ headless: true, ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}) });
  const context = await browser.newContext({
    extraHTTPHeaders: { origin },
    viewport: { width: 1280, height: 720 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage(),
    errors = [];
  currentPage = page;
  page.on('response', async (response) => {
    if (response.url().includes('/api/acquisition') && response.status() >= 400)
      console.log('Acquisition error', await response.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  assert.equal((await context.request.get(`${origin}/api/acquisition`)).status(), 401);
  const login = await context.request.post(`${origin}/api/login`, {
    data: { email: '66445039@qq.com', password: 'browser-only-fixture-password' },
  });
  assert.equal(login.status(), 200);

  page.setDefaultTimeout(13000);
  await page.route('https://fonts.**', (r) => r.fulfill({ body: '', contentType: 'text/css' }));
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url());
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text());
  });
  const out = path.join(root, 'output/playwright/creative');
  fs.mkdirSync(out, { recursive: true });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.locator('#cm-workbench h1').waitFor();
  await page.locator('[data-nav=content-home]').click();
  await page.getByRole('button', { name: '查看与制作', exact: true }).click();
  await page.locator('[data-creative-entry]:visible').first().click();
  const lab = page.locator('.creative-lab'),
    click = async (act) =>
      lab
        .locator('[data-do=' + act + ']')
        .first()
        .click();
  const tab = async (id) => lab.locator('[data-do=tab][data-id=' + id + ']').click();
  await lab.locator('[name=name]').waitFor();
  await page.screenshot({ path: path.join(out, 'create.png') });
  await click('library');
  await lab.locator('[name=rights]').selectOption('可对外交付');
  await lab
    .locator('[name=uploads]')
    .setInputFiles({ name: '试拍.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await click('upload');
  await click('pick');
  await click('plan');
  await lab.getByText('已保存方案', { exact: false }).waitFor();
  await click('generate');
  await lab.locator('[name^=qc]').first().check();
  await click('pass');
  await click('adopt');
  await lab.locator('[data-do=still]').waitFor();
  await page.screenshot({ path: path.join(out, 'versions.png') });
  const download = page.waitForEvent('download');
  await click('zip');
  assert.ok((await download).suggestedFilename().endsWith('.zip'));
  await click('register');
  await click('pending');
  await lab.locator('[data-publication] summary').click();
  await click('resume');
  await lab.locator('[name=link]').fill('https://www.xiaohongshu.com/explore/tea123');
  await lab.locator('[name=publishedAt]').fill('2025-01-10T10:00');
  await lab.locator('[name=confirmed]').check();
  await click('publish');
  await lab.locator('[data-publication] summary').click();
  await lab.locator('[name^=views]').fill('2000');
  await click('metrics');
  await lab.locator('td', { hasText: '2,000' }).first().waitFor();
  for (const id of ['create', 'assets', 'versions', 'report', 'motion']) {
    await tab(id);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: path.join(out, id + '-mobile.png') });
    assert.equal(
      await lab.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.querySelector('main').scrollWidth <= el.querySelector('main').clientWidth,
      ),
      true,
      id,
    );
  }
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await tab('create');
  await page.screenshot({ path: path.join(out, 'dark.png') });
  await tab('versions');
  await click('animate');
  await click('motion');
  await lab.locator('video').waitFor({ timeout: 20000 });
  const video = lab.locator('video');
  await video.evaluate((v) => v.play());
  await page.waitForFunction(() => document.querySelector('.creative-lab video')?.dataset.played === 'yes');
  await video.evaluate((v) => v.pause());
  await page.screenshot({ path: path.join(out, 'motion.png') });
  await click('handoff');
  const studio = page.frameLocator('#cm-openfind iframe');
  await studio.locator('#draft-title').waitFor({ timeout: 25000 });
  assert.equal(await studio.locator('.editor-image-grid img').count(), 3);
  await studio.locator('#draft-title').fill('回传核对');
  const returned = page.waitForResponse(
    (r) => r.url().endsWith('/api/creative-lab') && r.request().postDataJSON().action === 'studio',
  );
  await studio.getByRole('button', { name: '送回 Harta 核对' }).click();
  const result = await returned;
  assert.ok(result.ok(), await result.text());
  page.once('dialog', (d) => d.accept());
  await studio.getByRole('button', { name: '返回原作品核对' }).click();
  await lab.getByText('送回后', { exact: false }).first().waitFor({ timeout: 20000 });
  await page.screenshot({ path: path.join(out, 'studio-return.png') });
  assert.deepEqual(errors, []);
  console.log('Creative workflow passed');
} catch (error) {
  if (currentPage) {
    console.error(
      await currentPage
        .locator('body')
        .innerText()
        .then((t) => t.slice(-800)),
    );
    await currentPage.screenshot({ path: path.join(root, 'output/playwright/creative/failure.png') }).catch(() => {});
  }
  throw error;
} finally {
  await browser?.close();
  server?.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
