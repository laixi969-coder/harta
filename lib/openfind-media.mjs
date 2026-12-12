// Public platform CDNs only; never proxy a caller-supplied arbitrary URL.
export function platformMediaUrl(value) {
  if (typeof value !== 'string' || value.length > 8192) return '';
  try {
    const u = new URL(value);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || (u.port && u.port !== '443')) return '';
    if (!/(^|\.)(xhscdn\.com|xiaohongshu\.com|douyinpic\.com|douyinvod\.com|douyinstatic\.com|byteimg\.com|bytecdn\.cn|pstatp\.com|snssdk\.com|ibytedtos\.com|bytedance\.com|bytedance\.net|toutiaoimg\.com|toutiaovod\.com|douyin\.com)$/.test(u.hostname)) return '';
    u.protocol = 'https:'; // Older XHS responses return HTTP CDN links; always fetch over TLS.
    return u.href;
  } catch { return ''; }
}
export function storedMediaUrl(value, notes, drafts = []) {
  const url = platformMediaUrl(value);
  if (!url) return '';
  return [...notes, ...drafts].some(n => [n.cover, n.video, n.videoUrl, ...(Array.isArray(n.images) ? n.images : [])].some(v => platformMediaUrl(v) === url)) ? url : '';
}

export function completeMediaResponse(response) {
  return response.status === 200 && !response.headers.has('content-range');
}

export function createImageCache(maxEntries, maxBytes = 64 * 1024 * 1024) {
  const entries = new Map();
  let size = 0;
  function remove(url) {
    size -= entries.get(url).bytes.length;
    entries.delete(url);
  }
  return {
    get(url) {
      const item = entries.get(url);
      if (item && item.expires <= Date.now()) { remove(url); return; }
      return item;
    },
    set(url, item) {
      if (entries.has(url)) remove(url);
      if (maxEntries < 1 || item.bytes.length > maxBytes) return;
      while (entries.size >= maxEntries || size + item.bytes.length > maxBytes) {
        remove(entries.keys().next().value);
      }
      entries.set(url, { ...item, expires: Date.now() + 300000 });
      size += item.bytes.length;
    },
  };
}
