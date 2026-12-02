import { afterEach, expect, it, vi } from 'vitest';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { startCrawlProxy } from './crawl-proxy.mjs';

const request = http.request.bind(http);
const connect = net.connect.bind(net);
const publicAnswer = {address:'8.8.8.8',family:4};
afterEach(() => vi.restoreAllMocks());

function throughProxy(proxy, method, target, authorized = true) {
  const headers = authorized ? {'proxy-authorization':'Basic ' + Buffer.from('harta:' + proxy.password).toString('base64')} : {};
  return new Promise((resolve,reject) => {
    const req = request(proxy.url, {method,path:target,headers,agent:false}, res => {
      res.resume();
      res.once('end', () => resolve(res.statusCode));
    });
    req.on('connect', (res,socket) => { socket.destroy(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end();
  });
}

it('checks proxy authentication and filters literal destinations before either transport opens', async () => {
  const proxy = await startCrawlProxy();
  const plain = vi.spyOn(http, 'request'), tunnel = vi.spyOn(net, 'connect');
  try {
    for (const [method,target] of [['GET','http://127.0.0.1/page'], ['CONNECT','[::1]:443']]) {
      expect(await throughProxy(proxy,method,target,false)).toBe(407);
      expect(await throughProxy(proxy,method,target)).toBe(403);
    }
    expect(plain).not.toHaveBeenCalled();
    expect(tunnel).not.toHaveBeenCalled();
  } finally { await proxy.close(); }
});

it('uses the checked DNS answer for HTTP and CONNECT, and strips proxy credentials on forwarding', async () => {
  const proxy = await startCrawlProxy();
  const received = [];
  const fixture = http.createServer((req,res) => { received.push(req.headers); res.end('fixture'); });
  fixture.listen(0,'127.0.0.1');
  await once(fixture,'listening');
  const resolver = vi.spyOn(dns,'lookup').mockResolvedValue([publicAnswer]);
  // Map only an approved socket destination to the synthetic upstream.
  const approved = [];
  function fixtureTarget(target) {
    return {...target, port:fixture.address().port, lookup:(host,options,callback) => {
      target.lookup(host,options,(error,addresses,family) => {
        if (error) return callback(error);
        approved.push(options.all ? addresses[0].address : addresses);
        if (options.all) callback(null,[{address:'127.0.0.1',family:4}]);
        else callback(null,'127.0.0.1',family);
      });
    }};
  }
  vi.spyOn(http,'request').mockImplementation((target,cb) => request(fixtureTarget(target),cb));
  vi.spyOn(net,'connect').mockImplementation((target,cb) => connect(fixtureTarget(target),cb));
  try {
    expect(await throughProxy(proxy,'GET','http://source.example.test/article')).toBe(200);
    expect(await throughProxy(proxy,'CONNECT','static.example.test:443')).toBe(200);
    expect(approved).toEqual([publicAnswer.address,publicAnswer.address]);
    expect(received[0].host).toBe('source.example.test');
    expect(received[0]).not.toHaveProperty('proxy-authorization');
    resolver.mockResolvedValue([publicAnswer,{address:'127.0.0.1',family:4}]);
    expect(await throughProxy(proxy,'GET','http://source.example.test/another')).toBe(502);
    expect(approved).toHaveLength(2);
    expect(received).toHaveLength(1);
  } finally {
    await proxy.close();
    await new Promise(resolve => fixture.close(resolve));
  }
});
