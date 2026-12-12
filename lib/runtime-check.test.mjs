import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

function run(origin, ...args) {
  return spawnSync(process.execPath, ['scripts/check-runtime.mjs', ...args], {
    encoding: 'utf8', env: { ...process.env, HARTA_PUBLIC_ORIGIN: origin },
  });
}

it('本机可不填域名，生产检查仅接受可直接用于授权回调的 HTTPS origin', () => {
  expect(run('').status).toBe(0);
  expect(run('https://www.harta.cn', '--production').status).toBe(0);
  for (const value of ['', 'http://harta.example', 'https://127.0.0.2', 'https://localhost.', 'https://harta.example/', 'https://harta.example?']) {
    const result = run(value, '--production');
    expect(result.status, value).toBe(1);
    expect(result.stderr).toContain('HARTA_PUBLIC_ORIGIN');
  }
});
