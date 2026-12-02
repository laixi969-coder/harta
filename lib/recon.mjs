import dns from "node:dns/promises";
import net from "node:net";
import { Agent, fetch } from "undici";

// Validate the addresses actually handed to the socket, including DNS changes.
export function publicLookup(host, options, callback, allowProxyFakeIp = false) {
  dns.lookup(host, { all: true }).then(records => {
    if (!records.length || records.some(r => !allowedAddress(r.address, host, allowProxyFakeIp))) return callback(new Error("连接地址指向内网，已阻止"));
    const selected = options.family ? records.filter(r => r.family === options.family) : records;
    if (!selected.length) return callback(new Error("没有可用的公网地址"));
    if (options.all) callback(null, selected);
    else callback(null, selected[0].address, selected[0].family);
  }, callback);
}

/* 看过客户的东西，档位才能从侦察档升到快档。
 * 这里只做一件事：把销售填的那个链接抓回来变成纯文字。
 * 抓不到就是抓不到，绝不编。 */

const MAX_BYTES = 400 * 1024;
const MAX_CHARS = 12000;

const benchmarkNetwork = new net.BlockList();
benchmarkNetwork.addSubnet('198.18.0.0', 15);

function allowedAddress(address, host, allowProxyFakeIp) {
  if (!isPrivateAddress(address)) return true;
  return allowProxyFakeIp && !net.isIP(host) && net.isIPv4(address) && benchmarkNetwork.check(address);
}

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c, d] = ip.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (benchmarkNetwork.check(ip)) return true;
    if (a === 192 && b === 0 && (c === 2 || (c === 0 && d !== 9 && d !== 10))) return true;
    if (a === 192 && b === 88 && c === 99) return true;
    if (a === 198 && b === 51 && c === 100 || a === 203 && b === 0 && c === 113) return true;
    return false;
  }
  if (!net.isIPv6(ip) || ip.includes('%')) return true;
  const low = new URL(`http://[${ip}]/`).hostname.slice(1,-1);
  // URL 会把 IPv4 映射地址规范化为十六进制，不能只检测点分十进制。
  const mapped = low.match(/^::ffff:([0-9a-f]+):([0-9a-f]+)$/);
  if (mapped) {
    const hi = parseInt(mapped[1],16), lo = parseInt(mapped[2],16);
    return isPrivateAddress(`${hi>>>8}.${hi&255}.${lo>>>8}.${lo&255}`);
  }
  const first = parseInt(low.split(':')[0] || '0',16);
  // 只接受全球单播地址；拒绝链路本地、多播、未指定和转换地址。
  const second = parseInt(low.split(':')[1] || '0',16);
  return first < 0x2000 || first > 0x3fff || first === 0x2002 ||
    first === 0x2001 && (second < 0x200 || second === 0xdb8) ||
    first === 0x3fff && second <= 0x0fff;
}

/** 销售填进来的链接是外部输入：只放行公网 http/https，挡住内网和本机。 */
export async function assertPublicUrl(raw, { allowProxyFakeIp = false } = {}) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("这不是一个能打开的网址");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("只认 http / https 的网址");
  }
  if (url.username || url.password) throw new Error("网址不能包含账号密码");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // 空主机名不能进 DNS：查空串在有些系统上会挂住，而且它本来就不是一个能打开的地址
  if (!host) throw new Error("这个网址没有主机名");
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("这个地址指向内网，不抓");
    return url;
  }
  let timeout;
  const records = await Promise.race([
    dns.lookup(host, { all: true }).catch(() => []),
    new Promise(resolve => { timeout = setTimeout(() => resolve(null), 4000); }),
  ]).finally(() => clearTimeout(timeout));
  if (records === null) throw new Error("这个域名 4 秒没解析出来");
  if (!records.length) throw new Error("这个域名解析不到");
  if (records.some((r) => !allowedAddress(r.address, host, allowProxyFakeIp))) {
    throw new Error("这个域名指向内网，不抓");
  }
  return url;
}

async function readLimitedText(res) {
  if (!res.body?.getReader) {
    return Buffer.from(await res.arrayBuffer()).subarray(0, MAX_BYTES).toString("utf8");
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (total < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    const kept = chunk.subarray(0, MAX_BYTES - total);
    chunks.push(kept);
    total += kept.length;
    if (kept.length < chunk.length || total >= MAX_BYTES) {
      await reader.cancel();
      break;
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t ]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 抓客户自己的页面。成功返回 { ok:true, url, text }，失败返回 { ok:false, why }。
 * 失败不是异常，是情报：查不到本身说明这家还没有公开声量。
 */
export async function fetchClientPage(raw, deps = {}) {
  const input = String(raw || "").trim();
  if (!input) return { ok: false, why: "没给链接" };
  const hasScheme = /^[a-z][a-z0-9+.\-]*:/i.test(input);
  const withScheme = hasScheme ? input : `https://${input}`;

  let url;
  try {
    url = await (deps.validateUrl || assertPublicUrl)(withScheme);
  } catch (err) {
    return { ok: false, why: err.message };
  }

  const dispatcher = deps.dispatcher || new Agent({ connect: { lookup: publicLookup, timeout: 10000 } });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    let current = url;
    let res = null;
    for (let hop = 0; hop < 5; hop += 1) {
      res = await (deps.fetch || fetch)(current, {
        dispatcher,
        signal: ctl.signal,
        redirect: "manual",
        headers: {
          "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
          accept: "text/html,application/xhtml+xml",
        },
      });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        if (hop === 4) return { ok: false, why: "网页跳转次数太多" };
        try {
          current = await (deps.validateUrl || assertPublicUrl)(new URL(location, current).href);
        } catch (err) {
          return { ok: false, why: `网页跳转被拦下：${err.message}` };
        }
        continue;
      }
      break;
    }
    if (!res) return { ok: false, why: "网页没有返回内容" };
    if (!res.ok) return { ok: false, why: `打开返回 ${res.status}` };
    const type = res.headers.get("content-type") || "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
      return { ok: false, why: "这个地址不是网页" };
    }
    const text = htmlToText(await readLimitedText(res)).slice(0, MAX_CHARS);
    if (text.length < 80) return { ok: false, why: "页面抓回来几乎没有文字，多半是要登录或全靠脚本渲染" };
    return { ok: true, url: current.href, text };
  } catch (err) {
    if (err.name === "AbortError") return { ok: false, why: "15 秒没打开" };
    return { ok: false, why: "网络打不开这个地址" };
  } finally {
    clearTimeout(timer);
    if (!deps.dispatcher) await dispatcher.destroy();
  }
}
