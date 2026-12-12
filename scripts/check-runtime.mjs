// Keep this entry free of application imports: older Node releases must be
// able to print an actionable error before loading modules that need SQLite.
const [major, minor] = process.versions.node.split('.').map(Number);
function fail(message) {
  console.error(`Harta 启动检查失败：${message}`);
  process.exit(1);
}
if (major < 22 || (major === 22 && minor < 19)) {
  fail(`当前 Node.js ${process.version}，需要 >=22.19.0 并提供 node:sqlite。请检查服务的 ExecStart 实际使用的 Node 路径。`);
}
try {
  const { DatabaseSync } = await import('node:sqlite');
  if (typeof DatabaseSync !== 'function') fail('当前运行时没有可用的 node:sqlite DatabaseSync。');
} catch {
  fail('当前 Node 无法加载 node:sqlite；请使用官方支持该模块的运行时。');
}
if (process.argv.includes('--production')) {
  try {
    const value = process.env.HARTA_PUBLIC_ORIGIN;
    if (!value) throw new Error();
    const url = new URL(value);
    // OAuth uses the exact origin string to construct callback URLs.
    if (url.protocol !== 'https:' || url.origin !== value ||
        /(^|\.)localhost\.?$|^127\./.test(url.hostname) || ['0.0.0.0', '[::]', '[::1]'].includes(url.hostname)) throw new Error();
  } catch {
    fail('生产环境必须设置规范的 HTTPS HARTA_PUBLIC_ORIGIN，末尾不带斜杠，例如 https://www.harta.cn。');
  }
}
console.log(`Harta 运行时检查通过：Node.js ${process.version}，node:sqlite 可用。`);
