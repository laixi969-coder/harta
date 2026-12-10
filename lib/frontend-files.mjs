import fs from 'node:fs';
import path from 'node:path';

// Both artifacts get their own copy of these files at build time.
export const adminSharedFiles = ['css/app.css', 'js/eyes.js', 'js/ui-elements.js', 'images/bg-fluid-light.png', 'images/bg-fluid-dark.png'];
export const clientPages = ['index.html', 'login.html', 'register.html', 'pack.html', 'pack-bochi.html', 'pack-chengmei.html'];
export const assetDirs = ['css', 'js', 'images'];
export const versionPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

export function isAsset(name) {
  return assetDirs.includes(name.split('/')[0]) && !name.split('/').some(part => !part || part.startsWith('.')) &&
    !name.includes('\\') && !name.includes('\0') && !name.endsWith('.test.mjs') &&
    /\.(?:css|js|mjs|jpe?g|png|webp|svg|ico|woff2?)$/i.test(name);
}

// Resolve links before checking containment, including in a development checkout.
export function frontendFile(root, name) {
  if (!root || name.split('/').some(part => !part || part.startsWith('.')) || /[\\\0]/.test(name)) return null;
  try {
    const base = fs.realpathSync(root);
    const file = fs.realpathSync(path.join(base, name));
    return file === path.join(base, name) && fs.statSync(file).isFile() ? file : null;
  } catch { return null; }
}

export function frontendStore(source, releases) {
  const directory = path.resolve(releases || path.join(source, '.harta-releases'));
  const adminSource = path.join(source, 'admin');
  function root(app, version) {
    const current = path.join(directory, app, 'current');
    if (!releases && !version && !fs.lstatSync(current, { throwIfNoEntry: false })) {
      return app === 'admin' ? adminSource : source;
    }
    const versions = path.join(directory, app, 'versions');
    try {
      const realVersions = fs.realpathSync(versions);
      const resolved = fs.realpathSync(version ? path.join(versions, version) : current);
      return path.dirname(resolved) === realVersions && versionPattern.test(path.basename(resolved)) ? resolved : null;
    } catch { return null; }
  }
  return {
    root,
    asset(app, name, version) {
      if (!isAsset(name)) return null;
      const base = root(app, version);
      if (app === 'admin' && base === adminSource && adminSharedFiles.includes(name)) return frontendFile(source, name);
      return frontendFile(base, name);
    },
  };
}
