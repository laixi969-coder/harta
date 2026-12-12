// Read-only production smoke check. No cookies, logins, model calls or writes
// to the target site. curl also supports the local machine's configured proxy.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { publicPages } from '../lib/public-content.mjs';
const run = promisify(execFile);
const origin = 'https://www.harta.cn';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harta-live-audit-'));
const rows = [];
let index = 0;
async function request(url, userAgent = 'Harta deployment verification') {
  if (index) await delay(1000);
  const head = path.join(temp, `headers-${index}`), body = path.join(temp, `body-${index++}`);
  const { stdout } = await run('curl', ['--disable', '--silent', '--show-error', '--max-time', '20', '--max-filesize', '1048576', '--user-agent', userAgent, '--dump-header', head, '--output', body, '--write-out', '%{http_code}', url], { maxBuffer: 65536 });
  const headerBlocks = fs.readFileSync(head, 'utf8').trim().split(/\r?\n\r?\n/);
  const last = headerBlocks.filter(block => /^HTTP\//.test(block)).at(-1);
  const headers = {};
  for (const line of last.split(/\r?\n/).slice(1)) {
    const split = line.indexOf(':'); if (split < 0) continue;
    const key = line.slice(0, split).toLowerCase(), value = line.slice(split + 1).trim();
    headers[key] = headers[key] ? `${headers[key]}, ${value}` : value;
  }
  return { status: Number(stdout), headers, text: fs.readFileSync(body, 'utf8') };
}
function result(name, passed, details) {
  rows.push({ name, passed, ...details });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`);
}
const canonical = text => [...text.matchAll(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"[^>]*>/g)].map(m => m[1]);
try {
  const robots = await request(origin + '/robots.txt');
  const crawlAllowed = robots.status === 200 && !/^Disallow:\s*\/\s*$/mi.test(robots.text);
  result('robots allows public crawl', crawlAllowed, { status: robots.status });
  if (!crawlAllowed) throw new Error('robots is unavailable or blocks all crawling; public crawl stopped.');
  result('robots advertises canonical sitemap', robots.text.includes(`Sitemap: ${origin}/sitemap.xml`), {});
  const sitemap = await request(origin + '/sitemap.xml');
  const expected = ['/', ...publicPages.map(p => p.path)].map(p => origin + p);
  const urls = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  result('sitemap contains exactly the public pages', sitemap.status === 200 && urls.length === expected.length && expected.every(url => urls.includes(url)), { status: sitemap.status, urls });
  let home;
  for (const route of ['/', ...publicPages.map(p => p.path)]) {
    const r = await request(origin + route);
    if (route === '/') home = r;
    const schemas = [...r.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    const checks = {
      status200: r.status === 200,
      headerAllowsIndex: Boolean(r.headers['x-robots-tag']) && !/noindex/i.test(r.headers['x-robots-tag']),
      metaAllowsIndex: !/<meta\b[^>]*name="robots"[^>]*content="[^"]*noindex/i.test(r.text),
      canonical: JSON.stringify(canonical(r.text)) === JSON.stringify([origin + route]),
      singleH1: (r.text.match(/<h1\b/g) || []).length === 1,
      schema: schemas.some(s => s['@graph']?.some(n => n['@type'] === 'SoftwareApplication')),
      privateCache: r.headers['cache-control']?.includes('no-store') && /cookie/i.test(r.headers.vary || ''),
      frameProtection: r.headers['x-frame-options'] === 'DENY',
    };
    if (route === '/pricing/') checks.prices = ['¥99', '¥299', '¥799', '托管工作台'].every(s => r.text.includes(s));
    result(route, Object.values(checks).every(Boolean), { checks, status: r.status });
  }
  const llms = await request(origin + '/llms.txt');
  result('llms includes pricing', llms.status === 200 && llms.text.includes(origin + '/pricing/'), { status: llms.status });
  for (const route of ['/login.html', '/register.html', '/api/costs']) {
    const r = await request(origin + route);
    result(`private: ${route}`, r.status === (route.startsWith('/api/') ? 401 : 200) && /noindex/i.test(r.headers['x-robots-tag'] || '') && /no-store/.test(r.headers['cache-control'] || ''), { status: r.status });
  }
  for (const url of ['http://www.harta.cn/pricing/?plan=solo', 'http://harta.cn/pricing/?plan=solo', 'https://harta.cn/pricing/?plan=solo']) {
    const r = await request(url);
    result(`redirect: ${url}`, r.status === 301 && r.headers.location === `${origin}/pricing/?plan=solo`, { status: r.status, location: r.headers.location });
  }
  for (const agent of ['Googlebot', 'OAI-SearchBot']) {
    const r = await request(origin + '/', agent);
    result(`same public content: ${agent}`, r.status === 200 && createHash('sha256').update(r.text).digest('hex') === createHash('sha256').update(home.text).digest('hex'), { status: r.status });
  }
} catch (error) {
  result('audit completed', false, { error: error.message });
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
const output = path.join(process.cwd(), 'output/production-audit/latest.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify({ checkedAt: new Date().toISOString(), origin, passed: rows.every(r => r.passed), checks: rows }, null, 2) + '\n');
console.log(`Report: ${output}`);
if (rows.some(r => !r.passed)) process.exitCode = 1;
