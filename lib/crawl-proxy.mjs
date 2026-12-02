import http from 'node:http';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { isPrivateAddress, publicLookup } from './recon.mjs';

// One Chromium process owns this listener. TLS remains between Chromium and the site.
export async function startCrawlProxy({ allowProxyFakeIp = false } = {}) {
  const password = randomBytes(24).toString('hex');
  const authorization = 'Basic ' + Buffer.from('harta:' + password).toString('base64');
  const challenge = { 'proxy-authenticate': 'Basic realm="Harta"', connection: 'close' };
  const sockets = new Set();
  const lookup = (host, options, callback) => publicLookup(host, options, callback, allowProxyFakeIp);

  function destination(url) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // Node skips lookup for IP literals, so validate them here as well.
    if (url.protocol !== 'http:' || !host || url.username || url.password ||
        (net.isIP(host) && isPrivateAddress(host))) throw new Error('不允许的读取地址');
    return { host, port: Number(url.port || 80), lookup };
  }

  const server = http.createServer((req, res) => {
    if (req.headers['proxy-authorization'] !== authorization) {
      res.writeHead(407, challenge).end();
      return;
    }
    let url, target;
    try {
      url = new URL(req.url);
      target = destination(url);
    } catch { res.writeHead(403).end(); return; }
    const headers = { ...req.headers, host: url.host };
    const hopHeaders = String(headers.connection || '').toLowerCase().split(',').map(s => s.trim());
    for (const name of ['connection', 'keep-alive', 'proxy-connection', 'proxy-authorization',
      'te', 'trailer', 'transfer-encoding', 'upgrade', ...hopHeaders]) delete headers[name];
    const upstream = http.request({ ...target, path: url.pathname + url.search, method: req.method, headers, agent: false }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.on('error', () => res.destroy());
      response.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    });
    res.once('close', () => upstream.destroy());
    req.on('error', () => upstream.destroy());
    req.pipe(upstream);
  });

  server.on('connect', (req, client, head) => {
    if (req.headers['proxy-authorization'] !== authorization) {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="Harta"\r\nConnection: close\r\n\r\n');
      return;
    }
    let target;
    try {
      if (!/^[^/?#@]+:\d+$/.test(req.url)) throw new Error('无效的代理目标');
      target = destination(new URL('http://' + req.url));
    } catch { client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const upstream = net.connect(target, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => client.destroy());
    upstream.once('close', () => client.destroy());
    client.once('close', () => upstream.destroy());
  });
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => sockets.delete(socket));
  });
  server.maxConnections = 64;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    password,
    async close() {
      const closed = new Promise(resolve => server.close(resolve));
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}
