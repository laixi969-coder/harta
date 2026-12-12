import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { Response } from 'undici';

const dir = mkdtempSync(join(tmpdir(), 'harta-media-'));
process.env.OPENFIND_DATA_DIR = dir;
const { put, db } = await import('../server/store.ts');
const { installMedia, imageAsset } = await import('../server/media.ts');
const url = 'https://static.xhscdn.com/fixture.webp';
const type = 'image/webp';
put('notes', { id: 'fixture', cover: url });
const app = express();
const ranges: (string | undefined)[] = [];
const part = () => new Response('ab', { status: 206, headers: { 'content-range': 'bytes 0-1/6' } });
installMedia(app, async (_value, range) => {
  ranges.push(range);
  return { response: range ? part() : new Response('abcdef'), type, url };
});
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const route = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port + '/api/media/remote?url=' + encodeURIComponent(url);
after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
test('分段图片保持 206，随后完整读取和导出均使用完整图片', async () => {
  const partial = await fetch(route, { headers: { range: 'bytes=0-1' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), 'bytes 0-1/6');
  assert.equal(await partial.text(), 'ab');
  const wrongRange = await fetch(route, { headers: { range: 'bytes=2-3' } });
  assert.equal(wrongRange.status, 502);
  const full = await fetch(route);
  assert.equal(full.status, 200);
  assert.equal(await full.text(), 'abcdef');
  assert.equal(await (await fetch(route)).text(), 'abcdef');
  assert.deepEqual(ranges, ['bytes=0-1', 'bytes=2-3', undefined]);
  await assert.rejects(() => imageAsset(url, async () => ({ response: part(), type, url })), /完整图片/);
});

test('命中整图缓存后仍按请求范围返回图片片段', async () => {
  await (await fetch(route)).arrayBuffer();
  const count = ranges.length;
  const cached = await fetch(route, { headers: { range: 'bytes=2-4' } });
  assert.equal(cached.status, 206);
  assert.equal(cached.headers.get('content-range'), 'bytes 2-4/6');
  assert.equal(await cached.text(), 'cde');
  assert.equal(ranges.length, count);
  const outside = await fetch(route, { headers: { range: 'bytes=6-' } });
  assert.equal(outside.status, 416);
  assert.equal(outside.headers.get('content-range'), 'bytes */6');
});
