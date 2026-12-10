import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { adminSharedFiles, assetDirs, clientPages, frontendFile, isAsset, versionPattern } from '../lib/frontend-files.mjs';

const [action, app, version] = process.argv.slice(2);
if (!['build', 'activate'].includes(action) || !['admin', 'client'].includes(app) || !versionPattern.test(version || '')) {
  throw new Error('用法：node scripts/frontend-release.mjs build|activate client|admin <版本号，使用字母、数字、下划线或短横线>');
}
const source = fileURLToPath(new URL('../', import.meta.url));
const base = path.resolve(process.env.HARTA_FRONTEND_RELEASES || path.join(source, '.harta-releases'), app);
const versions = path.join(base, 'versions');
const target = path.join(versions, version);
const prefix = '/_ui/' + app + '/' + version + '/';
fs.mkdirSync(versions, { recursive: true });

function pinHtml(html) {
  // Preserve document URLs, canonical metadata, API paths and external links.
  return html.replace(/((?:src|href)=["']|from ["'])(?:\/admin-assets\/|\.\/|\/)?(js|css|images)\//g, '$1' + prefix + '$2/');
}

function digest(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

async function build(out) {
  const files = {};
  function copy(root, name) {
    const src = path.join(root, name);
    if (!fs.lstatSync(src).isFile()) throw new Error('静态资源必须是普通文件：' + name);
    const dest = path.join(out, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (name.endsWith('.html')) fs.writeFileSync(dest, pinHtml(fs.readFileSync(src, 'utf8')));
    else fs.copyFileSync(src, dest);
    files[name] = digest(dest);
  }

  function copyAssets(root, dir) {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const name = dir + '/' + entry.name;
      if (name === 'js/openfind-app') continue; // Built from source below.
      if (entry.isDirectory()) copyAssets(root, name);
      else if (isAsset(name)) copy(root, name);
    }
  }

  if (app === 'admin') {
    const admin = path.join(source, 'admin');
    for (const file of ['index.html', 'login.html']) copy(admin, file);
    for (const dir of ['css', 'js']) copyAssets(admin, dir);
    for (const file of adminSharedFiles) copy(source, file);
  } else {
    for (const file of clientPages) copy(source, file);
    for (const dir of assetDirs) copyAssets(source, dir);
    const { build: buildVite } = await import('vite');
    const embeddedDir = path.join(out, 'js/openfind-app');
    const assetRoot = prefix + 'js/openfind-app';
    await buildVite({
      configFile: path.join(source, 'vendor/openfind/vite.config.ts'),
      base: assetRoot + '/',
      define: { 'import.meta.env.OPENFIND_ASSET_ROOT': JSON.stringify(assetRoot) },
      build: { outDir: embeddedDir, emptyOutDir: true },
    });
    for (const entry of fs.readdirSync(embeddedDir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      files[path.relative(out, file)] = digest(file);
    }
    // Snapshot the public pages too so a copy or pricing-page change ships with the client.
    const { createPublicSite } = await import('../lib/public-site.mjs');
    const { publicPages } = await import('../lib/public-content.mjs');
    const publicOrigin = process.env.HARTA_PUBLIC_ORIGIN || '';
    const site = createPublicSite({ root: source, publicOrigin });
    const pages = { '/': { body: pinHtml(site.landing()), type: 'text/html; charset=utf-8', headers: {} } };
    for (const name of ['/login.html', '/robots.txt', '/sitemap.xml', '/llms.txt', ...publicPages.map(p => p.path)]) {
      const doc = site.resolve(name);
      pages[name] = doc.type.startsWith('text/html') ? { ...doc, body: pinHtml(doc.body) } : doc;
      if (name.endsWith('/')) pages[name.slice(0, -1)] = { redirect: name };
    }
    const snapshot = path.join(out, 'public-pages.json');
    fs.writeFileSync(snapshot, JSON.stringify({ publicOrigin, pages }));
    files['public-pages.json'] = digest(snapshot);
  }
  fs.writeFileSync(path.join(out, 'release.json'), JSON.stringify({ app, version, files }));
}

if (action === 'build') {
  const staging = fs.mkdtempSync(path.join(versions, '.build-'));
  try {
    await build(staging);
    // rename cannot replace a nonempty version directory, even with concurrent builds.
    // The web service can run as a different user than the artifact builder.
    fs.chmodSync(staging, 0o755);
    fs.renameSync(staging, target);
    console.log('已构建 ' + target);
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
} else {
  const manifest = JSON.parse(fs.readFileSync(path.join(target, 'release.json'), 'utf8'));
  if (manifest.app !== app || manifest.version !== version) throw new Error('发布包与应用或版本不匹配');
  for (const [name, expected] of Object.entries(manifest.files)) {
    if (!frontendFile(target, name) || digest(path.join(target, name)) !== expected) throw new Error('发布文件缺失或损坏：' + name);
  }
  if (app === 'client') {
    const { publicOrigin } = JSON.parse(fs.readFileSync(path.join(target, 'public-pages.json'), 'utf8'));
    if (publicOrigin !== (process.env.HARTA_PUBLIC_ORIGIN || '')) throw new Error('客户端构建域名与发布环境不匹配');
  }
  const tmp = path.join(base, '.current-' + randomUUID());
  try {
    fs.symlinkSync(path.join('versions', version), tmp);
    fs.renameSync(tmp, path.join(base, 'current'));
    console.log(app + ' 当前版本 ' + version);
  } finally { fs.rmSync(tmp, { force: true }); }
}
