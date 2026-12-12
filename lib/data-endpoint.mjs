import { isIP } from 'node:net';
import { isPrivateAddress } from './recon.mjs';

export function parseDataEndpoint(raw, allowLocal = false) {
  if (typeof raw !== 'string' || raw.length > 2048 || !raw.trim()) throw new Error('请填写数据接口地址');
  let url;
  try { url = new URL(raw.trim()); } catch { throw new Error('数据接口地址无效'); }
  if (url.username || url.password || url.href.includes('#')) throw new Error('地址不能包含账号、密码或片段');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (loopback) {
    if (!allowLocal || !['http:', 'https:'].includes(url.protocol)) throw new Error('仅管理员可读取本机接口');
    if (url.hostname === 'localhost') {
      if (url.protocol === 'https:') throw new Error('本机 HTTPS 接口请填写明确的回环 IP');
      url.hostname = '127.0.0.1';
    }
  } else {
    if (url.protocol !== 'https:') throw new Error('公网数据接口须使用 HTTPS');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && isPrivateAddress(host)) throw new Error('数据接口指向内网');
  }
  return { url, loopback };
}

export async function readDataText(response, limit, limitMessage) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('数据接口没有返回内容');
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read().catch(() => {
        throw new Error('数据接口响应读取失败，请稍后重试');
      });
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw new Error(limitMessage);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  // Match fetch's text()/json() decoding, including a leading UTF-8 BOM.
  return new TextDecoder().decode(Buffer.concat(chunks, total));
}
