import {it,expect,vi} from 'vitest';import {fetchWorkSource} from './work-source-fetch.mjs';
const response=(text,status=200)=>new Response(text,{status}),url='https://collector.example/works';
it('只按用户指定地址读取，密钥仅发送给该地址且返回数据不携带密钥',async()=>{const fetcher=vi.fn().mockResolvedValue(response('[{"title":"内容"}]'));const text=await fetchWorkSource({url,token:'secret-fixture'},{fetcher,validate:async v=>new URL(v),dispatcher:{}});expect(text).toContain('内容');expect(text).not.toContain('secret-fixture');expect(fetcher.mock.calls[0][0]).toBe(url);expect(fetcher.mock.calls[0][1].headers.authorization).toBe('Bearer secret-fixture');expect(fetcher.mock.calls[0][1].redirect).toBe('manual');});
it('拒绝公网明文、内网、重定向及注入密钥，不向目标或跳转地址发请求',async()=>{const fetcher=vi.fn();await expect(fetchWorkSource({url:'http://example.com'},{fetcher})).rejects.toThrow('HTTPS');await expect(fetchWorkSource({url:'http://127.0.0.1:3000'},{fetcher})).rejects.toThrow('管理员');await expect(fetchWorkSource({url,token:'abc\nfoo'},{fetcher})).rejects.toThrow('密钥');await expect(fetchWorkSource({url:'https://u:p@example.com'},{fetcher})).rejects.toThrow('地址');await expect(fetchWorkSource({url:'https://private.example'},{fetcher,validate:async()=>{throw Error('指向内网');}})).rejects.toThrow('内网');expect(fetcher).not.toHaveBeenCalled();const redirect=vi.fn().mockResolvedValue(response('',302));await expect(fetchWorkSource({url,token:'private'},{fetcher:redirect,validate:async v=>new URL(v),dispatcher:{}})).rejects.toThrow('跳转');expect(redirect).toHaveBeenCalledTimes(1);});
it('管理员可明确读取本机，限制大小及屏蔽外部错误里的敏感信息',async()=>{const fetcher=vi.fn().mockResolvedValue(response('ok'));expect(await fetchWorkSource({url:'http://localhost:8899/data'},{allowLocal:true,fetcher})).toBe('ok');expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8899/data');await expect(fetchWorkSource({url},{fetcher:vi.fn().mockResolvedValue(response('a'.repeat(500001))),validate:async v=>new URL(v),dispatcher:{}})).rejects.toThrow('超过');await expect(fetchWorkSource({url,token:'private'},{fetcher:vi.fn().mockRejectedValue(Error('private')),validate:async v=>new URL(v),dispatcher:{}})).rejects.toThrow('连接失败');});

it('流中断时隐藏底层错误详情，UTF-8 数据支持带字节顺序标记的文件', async () => {
  const options = { validate: async v => new URL(v), dispatcher: {} };
  const broken = new ReadableStream({ start(controller) { controller.error(Error('private-fixture')); } });
  await expect(fetchWorkSource({ url }, { ...options, fetcher: async () => response(broken) }))
    .rejects.toThrow(/^数据接口响应读取失败，请稍后重试$/);
  await expect(fetchWorkSource({ url }, { ...options, fetcher: async () => response('\uFEFF[{"title":"内容"}]') }))
    .resolves.toBe('[{"title":"内容"}]');
});
