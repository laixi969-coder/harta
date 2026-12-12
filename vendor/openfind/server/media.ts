import { fetch, ProxyAgent } from 'undici';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { completeMediaResponse, createImageCache, storedMediaUrl } from '../../../lib/openfind-media.mjs';
import { all } from './store.ts';
import { allowNetworkRequest, directProxy, closeNetwork } from './platforms/network.ts';
let agent: ProxyAgent | undefined;
const imageType = /^image\/(jpeg|png|webp|gif|avif)$/;
const singleRange = /^bytes=(\d+)-(\d*)$/;
async function remote(value: unknown, range?: string) {
  const url = storedMediaUrl(value, all('notes'), all('drafts'));
  if (!url) throw new Error('找不到当前业务的素材');
  allowNetworkRequest(url);
  agent ||= new ProxyAgent((await directProxy()).server);
  const response = await fetch(url, { dispatcher: agent, redirect: 'error', signal: AbortSignal.timeout(90000), headers: {
    referer: url.includes('xhscdn') ? 'https://www.xiaohongshu.com/' : 'https://www.douyin.com/',
    'user-agent': 'Mozilla/5.0', ...(range && singleRange.test(range) ? { range } : {}),
  } });
  const type = (response.headers.get('content-type') || '').split(';')[0];
  if (!response.ok || (!imageType.test(type) && !/^video\/(mp4|webm|quicktime)$/.test(type))) { await response.body?.cancel(); throw new Error('平台素材暂不可用，请重新读取详情刷新链接'); }
  return { response, type, url };
}
async function imageBytes(response: Awaited<ReturnType<typeof fetch>>) {
  const chunks: Uint8Array[] = []; let size = 0;
  for await (const chunk of response.body!) { size += chunk.length; if (size > 16 * 1024 * 1024) throw new Error('图片超过16MB'); chunks.push(chunk); }
  if (!size) throw new Error('图片为空');
  return Buffer.concat(chunks, size);
}
export function installMedia(app: any, request = remote) {
  const cache = createImageCache(24);
  app.get('/api/media/remote', async (req: any, res: any) => {
    try {
      const url = storedMediaUrl(req.query.url, all('notes'), all('drafts'));
      if (!url) return res.status(404).json({ error: '找不到当前业务的素材' });
      const range = req.get('range');
      const requested = singleRange.exec(range || '');
      function sendImage(bytes: Buffer, type: string) {
        res.set('accept-ranges', 'bytes').type(type);
        if (!requested) return res.send(bytes);
        const ranges = req.range(bytes.length);
        if (!Array.isArray(ranges)) return res.status(416).set('content-range', 'bytes */' + bytes.length).end();
        const { start, end } = ranges[0];
        return res.status(206).set('content-range', 'bytes ' + start + '-' + end + '/' + bytes.length)
          .send(bytes.subarray(start, end + 1));
      }
      const cached = cache.get(url);
      if (cached) return sendImage(cached.bytes, cached.type);
      const { response, type } = await request(url, range);
      if (imageType.test(type)) {
        if (!completeMediaResponse(response)) {
          const part = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(response.headers.get('content-range') || '');
          if (!requested || response.status !== 206 || !part || Number(part[1]) !== Number(requested[1]) ||
              (requested[2] && Number(part[2]) > Number(requested[2])) ||
              (part[3] !== '*' && Number(part[2]) >= Number(part[3]))) {
            await response.body?.cancel();
            throw new Error('平台没有返回完整图片');
          }
          const bytes = await imageBytes(response);
          if (bytes.length !== Number(part[2]) - Number(part[1]) + 1) throw new Error('图片片段长度不符');
          return res.status(206).set('content-range', response.headers.get('content-range')!).type(type).send(bytes);
        }
        const bytes = await imageBytes(response);
        cache.set(url, { bytes, type });
        return sendImage(bytes, type);
      }
      res.status(response.status).type(type);
      for (const name of ['content-length', 'content-range', 'accept-ranges']) if (response.headers.has(name)) res.set(name, response.headers.get(name));
      const stream = Readable.fromWeb(response.body as any);
      let size = 0;
      stream.on('data', chunk => { size += chunk.length; if (size > 512 * 1024 * 1024) stream.destroy(new Error('视频超过512MB')); });
      stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res);
    } catch { if (!res.headersSent) res.status(502).json({ error: '素材读取失败，可刷新作品详情后重试' }); else res.destroy(); }
  });
}
export async function imageAsset(value: string, request = remote) {
  const local = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(value);
  if (local) {
    const bytes = Buffer.from(local[2], 'base64');
    if (bytes.length > 16 * 1024 * 1024) throw new Error('图片超过16MB');
    return { bytes, extension: local[1] === 'jpeg' ? 'jpg' : local[1] };
  }
  if (/^\/assets\/[\w.-]+$/.test(value)) return { bytes: await readFile(new URL('../public' + value, import.meta.url)), extension: value.split('.').at(-1)! };
  const { response, type } = await request(value);
  if (!imageType.test(type) || !completeMediaResponse(response)) { await response.body?.cancel(); throw new Error('素材不是完整图片'); }
  return { bytes: await imageBytes(response), extension: type.split('/')[1].replace('jpeg', 'jpg') };
}
export async function closeMedia() { await agent?.close(); await closeNetwork(); }
