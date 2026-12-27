import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, afterAll, beforeEach, afterEach, it, expect, vi } from 'vitest';
import { readWorkspace, writeWorkspace, publicWorkspace } from './workspace.mjs';
import { registerOwnedPublication } from './account-review.mjs';
import { platformAuthState, startPlatformAuth, pollPlatformAuth, cancelPlatformAuth, completeDouyinAuth, removePlatformAuth, syncDouyinVideos } from './platform-auth.mjs';
const email='auth@example.test', session='harta-test-session', original=process.cwd();let dir;
beforeAll(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-platform-auth-'));process.chdir(dir);});
afterAll(()=>{process.chdir(original);fs.rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{fs.rmSync(path.join(dir,'data'),{recursive:true,force:true});writeWorkspace(email,{customers:[{id:'biz',name:'test'}],ledger:[],feedback:{},contentStates:{}});vi.stubEnv('HARTA_PUBLIC_ORIGIN','https://harta.example');for(const p of ['DOUYIN','XHS']){vi.stubEnv('HARTA_'+p+'_APP_ID',p+'-test-id');vi.stubEnv('HARTA_'+p+'_APP_SECRET','secret-only-on-server');}});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
const start=(platform='douyin')=>startPlatformAuth(email,{platform,customerId:'biz'},session);
const ok=data=>({ok:true,json:async()=>data,text:async()=>JSON.stringify(data)});
const dyToken={error_code:0,access_token:'private-access-token',refresh_token:'private-refresh-token',expires_in:3600,open_id:'app-scoped-user',scope:'user_info'};
const xToken={access_token:'private-xhs-token',refresh_token:'private-xhs-refresh',expire_time:Math.floor(Date.now()/1000)+3600,open_id:'xhs-app-user',scope:['basic_info']};
const qr={code:0,data:{device_code:'private-device-code',user_code:'ABCD-EFGH',verification_uri_complete:'https://openaccount.xiaohongshu.com/device?user_code=ABCD-EFGH',expires_in:600,interval:3}};
it('requires owned business, session and configured application; exposes no secrets',async()=>{
  await expect(startPlatformAuth(email,{platform:'douyin',customerId:'other'},session)).rejects.toThrow('业务');
  await expect(startPlatformAuth(email,{platform:'douyin',customerId:'biz'},'')).rejects.toThrow('登录');
  vi.stubEnv('HARTA_DOUYIN_APP_SECRET','');expect(platformAuthState(email).providers[0].ready).toBe(false);await expect(start()).rejects.toMatchObject({statusCode:503});
  expect(JSON.stringify(platformAuthState(email))).not.toContain('secret-only-on-server');
});
it('uses official Douyin page and consumes session-bound state exactly once',async()=>{
  const mock=vi.fn().mockResolvedValue(ok({data:dyToken}));vi.stubGlobal('fetch',mock);
  const f=await start(),u=new URL(f.authorizeUrl),input={state:u.searchParams.get('state'),code:'one-time-code'};
  expect(u.origin).toBe('https://open.douyin.com');expect(u.pathname).toBe('/platform/oauth/connect/');expect(u.searchParams.get('redirect_uri')).toBe('https://harta.example/api/platform-auth/callback/douyin');
  await expect(completeDouyinAuth(email,input,'other-session')).rejects.toThrow('会话');
  await expect(completeDouyinAuth('other@example.test',input,session)).rejects.toThrow();
  await expect(completeDouyinAuth(email,{...input,state:f.id+'.wrong'},session)).rejects.toThrow();expect(mock).not.toHaveBeenCalled();
  expect((await completeDouyinAuth(email,input,session)).status).toBe('authorized');
  await expect(completeDouyinAuth(email,input,session)).rejects.toThrow();expect(mock).toHaveBeenCalledTimes(1);
  const account=readWorkspace(email).acquisition.accounts[0];expect(account.oauthOpenId).toBe(dyToken.open_id);expect(account.platformUserId).toBeUndefined();expect(account.capabilities).toEqual([]);
  const publicData=JSON.stringify(publicWorkspace(readWorkspace(email)))+JSON.stringify(platformAuthState(email));expect(publicData).not.toContain('private-access-token');
  const disk=fs.readdirSync(path.join(dir,'data/platform-auth')).filter(f=>f.endsWith('.json')).map(f=>fs.readFileSync(path.join(dir,'data/platform-auth',f),'utf8')).join('');expect(disk).not.toContain('private-access-token');expect(disk).not.toContain(session);
});
it('does not create accounts for denial, expired flow or incomplete token',async()=>{
  const f=await start(),state=new URL(f.authorizeUrl).searchParams.get('state');
  expect((await completeDouyinAuth(email,{state,error:'access_denied'},session)).status).toBe('cancelled');
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(ok({data:{...dyToken,open_id:''}})));
  const f2=await start();await expect(completeDouyinAuth(email,{state:new URL(f2.authorizeUrl).searchParams.get('state'),code:'code'},session)).rejects.toThrow('有效授权');
  expect(readWorkspace(email).acquisition?.accounts||[]).toHaveLength(0);
});
it('renders only the public verification URL as QR and keeps device credentials private',async()=>{
  const mock=vi.fn().mockResolvedValueOnce(ok(qr)).mockResolvedValueOnce(ok({code:37009}));vi.stubGlobal('fetch',mock);
  const f=await start('xiaohongshu');expect(f.qrDataUrl).toMatch(/^data:image\/png;base64,/);expect(JSON.stringify(f)).not.toContain('private-device-code');
  await expect(pollPlatformAuth(email,{id:f.id},'wrong')).rejects.toThrow();
  expect((await pollPlatformAuth(email,{id:f.id},session)).status).toBe('scanned');
  await pollPlatformAuth(email,{id:f.id},session);expect(mock).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mock.mock.calls[1][1].body).device_code).toBe('private-device-code');
});
it('stores XHS authorization automatically and disconnect removes its credential',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(ok(qr)).mockResolvedValueOnce(ok({code:0,data:xToken})));
  const f=await start('xiaohongshu');const result=await pollPlatformAuth(email,{id:f.id},session);expect(result.status).toBe('authorized');expect(result.capabilities).toEqual([]);
  expect(platformAuthState('other@test').connections).toHaveLength(0);expect(()=>removePlatformAuth('other@test',{id:f.id})).toThrow();
  removePlatformAuth(email,{id:f.id});expect(platformAuthState(email).connections[0].status).toBe('disconnected');
  expect(readWorkspace(email).acquisition.accounts[0].status).toBe('disconnected');
});
it('rejects QR redirect injection and masks upstream failures',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(ok({...qr,data:{...qr.data,verification_uri_complete:'https://evil.test/device?user_code=ABCD-EFGH'}})));
  await expect(start('xiaohongshu')).rejects.toThrow('扫码地址');
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('secret-only-on-server')));await expect(start('xiaohongshu')).rejects.toThrow('暂时不可用');
});
it('cancel during token request rejects late success and never creates an account',async()=>{
  let resolve;vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(ok(qr)).mockImplementationOnce(()=>new Promise(r=>resolve=r)));
  const f=await start('xiaohongshu'),pending=pollPlatformAuth(email,{id:f.id},session);cancelPlatformAuth(email,{id:f.id},session);resolve(ok({code:0,data:xToken}));
  expect((await pending).status).toBe('cancelled');expect(readWorkspace(email).acquisition?.accounts||[]).toHaveLength(0);
});
it('reauthorizing the same app identity keeps one account and supersedes old credentials',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(ok({data:dyToken})));
  for(let i=0;i<2;i++){const f=await start();await completeDouyinAuth(email,{state:new URL(f.authorizeUrl).searchParams.get('state'),code:'code'+i},session);}
  expect(readWorkspace(email).acquisition.accounts).toHaveLength(1);expect(platformAuthState(email).connections.filter(c=>c.status==='authorized')).toHaveLength(1);
  const old = platformAuthState(email).connections.find(c => c.status === 'superseded');
  removePlatformAuth(email, {id:old.id});
  expect(readWorkspace(email).acquisition.accounts[0].status).toBe('authorized');
});
it('replacing an in-flight Douyin connection preserves the newly authorized grant', async () => {
  const firstResponse = Promise.withResolvers();
  vi.stubGlobal('fetch', vi.fn()
    .mockReturnValueOnce(firstResponse.promise)
    .mockResolvedValueOnce(ok({data:dyToken})));
  const exchange = flow => completeDouyinAuth(email, {
    state: new URL(flow.authorizeUrl).searchParams.get('state'), code: 'fixture-code',
  }, session);
  const first = await start();
  const pending = exchange(first);
  const replacement = await start();
  expect((await exchange(replacement)).status).toBe('authorized');
  firstResponse.resolve(ok({data:dyToken}));
  await expect(pending).rejects.toMatchObject({statusCode:409});
  const connections = platformAuthState(email).connections;
  expect(connections.find(c => c.id === first.id).status).toBe('cancelled');
  expect(connections.find(c => c.id === replacement.id).status).toBe('authorized');
});
it('expired QR cannot be exchanged and expired grants require reconnect',async()=>{
  const f=await start(),realNow=Date.now;
  const clock=vi.spyOn(Date,'now').mockReturnValue(realNow()+601000);
  expect(platformAuthState(email).connections[0].status).toBe('expired');
  await expect(completeDouyinAuth(email,{state:new URL(f.authorizeUrl).searchParams.get('state'),code:'code'},session)).rejects.toThrow('失效');
  clock.mockRestore();vi.stubGlobal('fetch',vi.fn().mockResolvedValue(ok({data:dyToken})));
  const g=await start();await completeDouyinAuth(email,{state:new URL(g.authorizeUrl).searchParams.get('state'),code:'code2'},session);
  const later=vi.spyOn(Date,'now').mockReturnValue(realNow()+3601000);
  expect(platformAuthState(email).connections.find(c=>c.id===g.id).status).toBe('expired');later.mockRestore();
});
it('cancel during Douyin exchange prevents a late success from reconnecting',async()=>{
  let resolve;vi.stubGlobal('fetch',vi.fn().mockImplementation(()=>new Promise(r=>resolve=r)));
  const f=await start(),pending=completeDouyinAuth(email,{state:new URL(f.authorizeUrl).searchParams.get('state'),code:'code'},session);
  cancelPlatformAuth(email,{id:f.id},session);resolve(ok({data:dyToken}));await expect(pending).rejects.toThrow('取消');
  expect(platformAuthState(email).connections[0].status).toBe('cancelled');expect(readWorkspace(email).acquisition?.accounts||[]).toHaveLength(0);
});

it('作品列表需显式授权，分页同步自己的作品且重复时不覆盖人工内容',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(ok({data:{...dyToken,scope:'user_info,video.list'}}));vi.stubGlobal('fetch',fetcher);const flow=await startPlatformAuth(email,{platform:'douyin',customerId:'biz',includeVideos:true},session);expect(new URL(flow.authorizeUrl).searchParams.get('scope')).toBe('user_info,video.list');await completeDouyinAuth(email,{state:new URL(flow.authorizeUrl).searchParams.get('state'),code:'c'},session);
 const item={video_id:'123456',title:'厨房视频',video_status:5,share_url:'https://www.douyin.com/video/123456',create_time:1700000000,statistics:{play_count:100,digg_count:4}},reply={data:{error_code:0,has_more:false,cursor:0,list:[item]}};
 fetcher.mockResolvedValue(ok(reply));let result=await syncDouyinVideos(email,{id:flow.id});expect(result).toMatchObject({added:1,updated:0,skipped:0,hasMore:false});let pub=readWorkspace(email).acquisition.publications[0];expect(pub).toMatchObject({confirmationSource:'douyin_official',douyinOfficialSnapshot:{metrics:{views:100,likes:4}}});expect(JSON.stringify(publicWorkspace(readWorkspace(email)))).not.toContain('private-access-token');
 const s=readWorkspace(email);s.acquisition.publications[0].content.title='人工更正';writeWorkspace(email,s);result=await syncDouyinVideos(email,{id:flow.id});expect(result.updated).toBe(1);expect(readWorkspace(email).acquisition.publications[0].content.title).toBe('人工更正');expect(readWorkspace(email).acquisition.publications).toHaveLength(1);expect(readWorkspace(email).acquisition.works).toHaveLength(1);expect(readWorkspace(email).acquisition.works[0]).toMatchObject({source:'douyin_official',owned:true,metrics:{views:100,likes:4}});
});
it('作品转为公开再转私密时保留每次累计值与当时的状态',async()=>{
  vi.useFakeTimers({toFake:['Date']});
  try {
    const fetcher=vi.fn().mockResolvedValueOnce(ok({data:{...dyToken,scope:'video.list'}}));
    vi.stubGlobal('fetch',fetcher);
    const auth=await startPlatformAuth(email,{platform:'douyin',customerId:'biz',includeVideos:true},session);
    await completeDouyinAuth(email,{state:new URL(auth.authorizeUrl).searchParams.get('state'),code:'c'},session);
    const item={video_id:'123456',title:'厨房视频',share_url:'https://www.douyin.com/video/123456',create_time:1700000000};
    for(const [status,views] of [[7,0],[5,2],[7,2]]) {
      vi.setSystemTime(Date.now()+1000);
      fetcher.mockResolvedValueOnce(ok({data:{error_code:0,has_more:false,list:[{...item,video_status:status,statistics:{play_count:views}}]}}));
      await syncDouyinVideos(email,{id:auth.id});
    }
    const {publications}=readWorkspace(email).acquisition;
    expect(publications).toHaveLength(1);
    expect(publications[0].douyinOfficialSnapshots.map(r=>[r.visibility,r.metrics.views])).toEqual([['not_public',0],['public',2],['not_public',2]]);
  } finally {
    vi.useRealTimers();
  }
});
it('未授权、平台错误或授权被中途断开均不写入作品',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(ok({data:dyToken}));vi.stubGlobal('fetch',fetcher);const f=await start();await completeDouyinAuth(email,{state:new URL(f.authorizeUrl).searchParams.get('state'),code:'c'},session);await expect(syncDouyinVideos(email,{id:f.id})).rejects.toThrow('权限');expect(fetcher).toHaveBeenCalledTimes(1);
 fetcher.mockResolvedValueOnce(ok({data:{...dyToken,scope:'user_info,video.list'}}));const g=await startPlatformAuth(email,{platform:'douyin',customerId:'biz',includeVideos:true},session);await completeDouyinAuth(email,{state:new URL(g.authorizeUrl).searchParams.get('state'),code:'c'},session);
 fetcher.mockResolvedValueOnce(ok({data:{error_code:123}}));await expect(syncDouyinVideos(email,{id:g.id})).rejects.toThrow('权限');
 let resolve;fetcher.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const pending=syncDouyinVideos(email,{id:g.id}),calls=fetcher.mock.calls.length;
 removePlatformAuth(email,{id:g.id});
 resolve(ok({data:{error_code:0,has_more:true,cursor:2,list:[{video_id:'1',title:'视频',share_url:'https://www.douyin.com/video/123456',create_time:1700000000}]}}));
 await expect(pending).rejects.toThrow('授权已变化');
 expect(fetcher).toHaveBeenCalledTimes(calls);
 expect(readWorkspace(email).acquisition.publications||[]).toHaveLength(0);
});
it('读取最多五页，暴露继续游标并拒绝异常地址和跨账号覆盖',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(ok({data:{...dyToken,scope:'video.list'}}));vi.stubGlobal('fetch',fetcher);const g=await startPlatformAuth(email,{platform:'douyin',customerId:'biz',includeVideos:true},session);await completeDouyinAuth(email,{state:new URL(g.authorizeUrl).searchParams.get('state'),code:'c'},session);for(let i=1;i<=5;i++)fetcher.mockResolvedValueOnce(ok({data:{error_code:0,has_more:true,cursor:i,list:[{video_id:String(i),title:'视频',share_url:'https://evil.test/video/'+i,create_time:1700000000}]}}));const result=await syncDouyinVideos(email,{id:g.id});expect(result).toMatchObject({hasMore:true,nextCursor:5,added:0,skipped:5});expect(fetcher).toHaveBeenCalledTimes(6);expect(platformAuthState(email).connections.find(c=>c.id===g.id).videoNextCursor).toBe(5);
});
it('同链接已属于其他账号时跳过，分页错误不产生部分写入',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(ok({data:{...dyToken,scope:'video.list'}}));vi.stubGlobal('fetch',fetcher);const g=await startPlatformAuth(email,{platform:'douyin',customerId:'biz',includeVideos:true},session);await completeDouyinAuth(email,{state:new URL(g.authorizeUrl).searchParams.get('state'),code:'c'},session);
 let s=readWorkspace(email);s.acquisition.publications=[{id:'other-pub',customerId:'biz',platform:'抖音',status:'published',accountId:'other-account',url:'https://www.douyin.com/video/123456',content:{title:'已有作品'}}];writeWorkspace(email,s);const item={video_id:'123456',title:'同步作品',video_status:5,share_url:'https://www.douyin.com/video/123456?x=1',create_time:1700000000};fetcher.mockResolvedValueOnce(ok({data:{error_code:0,has_more:false,list:[item]}}));expect((await syncDouyinVideos(email,{id:g.id})).skipped).toBe(1);expect(readWorkspace(email).acquisition.publications[0]).not.toHaveProperty('douyinOfficialSnapshot');
 fetcher.mockResolvedValueOnce(ok({data:{error_code:0,has_more:true,cursor:2,list:[{...item,video_id:'987654',share_url:'https://www.douyin.com/video/987654'}]}})).mockResolvedValueOnce(ok({data:{error_code:0,has_more:true,cursor:2,list:[]}}));await expect(syncDouyinVideos(email,{id:g.id})).rejects.toThrow('游标');expect(readWorkspace(email).acquisition.publications).toHaveLength(1);
});

it('未知或非公开状态只保存候选，不计作已发布',async()=>{const fetcher=vi.fn().mockResolvedValueOnce(ok({data:{...dyToken,scope:'video.list'}}));vi.stubGlobal('fetch',fetcher);const g=await startPlatformAuth(email,{platform:'douyin',customerId:'biz',includeVideos:true},session);await completeDouyinAuth(email,{state:new URL(g.authorizeUrl).searchParams.get('state'),code:'c'},session);fetcher.mockResolvedValueOnce(ok({data:{error_code:0,has_more:false,list:[{video_id:'123456',title:'状态未知',share_url:'https://www.douyin.com/video/123456',create_time:1700000000},{video_id:'123457',title:'私密',video_status:7,share_url:'https://www.douyin.com/video/123457',create_time:1700000000}]}}));expect((await syncDouyinVideos(email,{id:g.id})).pending).toBe(2);const s=readWorkspace(email);expect(s.acquisition.publications).toHaveLength(0);expect(s.acquisition.works.map(w=>w.officialVisibility)).toEqual(['unknown','not_public']);});

const listedVideo = {
  video_id:'123456', title:'厨房视频', create_time:1700000000,
  share_url:'https://www.douyin.com/video/123456', statistics:{play_count:100}
};
const videoPage = (list, cursor) => ok({data:{error_code:0, has_more:cursor!==undefined, cursor, list}});
async function videoGrant() {
  const fetcher = vi.fn().mockResolvedValueOnce(ok({data:{...dyToken,scope:'video.list'}}));
  vi.stubGlobal('fetch',fetcher);
  const auth = await startPlatformAuth(email,{platform:'douyin',customerId:'biz',includeVideos:true},session);
  const {accountId} = await completeDouyinAuth(email,{state:new URL(auth.authorizeUrl).searchParams.get('state'),code:'c'},session);
  return {accountId, fetcher, sync:(cursor=0)=>syncDouyinVideos(email,{id:auth.id,cursor})};
}
it('人工核对待确认作品时，历史累计快照进入同一作品，后续状态未知也能更新',async()=>{
  const {accountId,fetcher,sync} = await videoGrant();
  fetcher.mockResolvedValueOnce(videoPage([listedVideo]));
  expect(await sync()).toMatchObject({pending:1});
  registerOwnedPublication(email,{customerId:'biz',accountId,title:'人工标题',url:listedVideo.share_url+'?ref=x',publishedAt:'2023-11-14T22:13:20Z',confirmed:true});
  const current = () => readWorkspace(email).acquisition;
  expect(current().publications[0]).toMatchObject({content:{title:'人工标题'},douyinOfficialSnapshot:{visibility:'unknown',metrics:{views:100}}});
  expect(current().works[0]).not.toHaveProperty('douyinOfficialSnapshots');
  fetcher.mockResolvedValueOnce(videoPage([{...listedVideo,statistics:{play_count:110}}]));
  expect(await sync()).toMatchObject({updated:1,pending:0,added:0});
  expect(current().publications[0].douyinOfficialSnapshots.map(s=>s.metrics.views)).toEqual([100,110]);
  expect(readWorkspace(email).customers[0].accountReviewOutcomes||[]).toEqual([]);
});
it('同一视频跨页出现且实时统计变化时，只按最后一次返回记一次',async()=>{
  const {fetcher,sync} = await videoGrant();
  const video = {...listedVideo,video_status:5};
  fetcher.mockResolvedValueOnce(videoPage([video],7)).mockResolvedValueOnce(videoPage([{...video,statistics:{play_count:102}}]));
  expect(await sync()).toMatchObject({added:1,updated:0,pending:0});
  const {publications} = readWorkspace(email).acquisition;
  expect(publications).toHaveLength(1);
  expect(publications[0].douyinOfficialSnapshots.map(s=>s.metrics.views)).toEqual([102]);
});
it('续传游标回到起点时拒绝整批，不重复拉取',async()=>{
  const {fetcher,sync} = await videoGrant();
  fetcher.mockResolvedValueOnce(videoPage([listedVideo],9)).mockResolvedValueOnce(videoPage([],8)).mockResolvedValueOnce(videoPage([]));
  await expect(sync(8)).rejects.toThrow('游标');
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(readWorkspace(email).acquisition.works||[]).toEqual([]);
});
it('后页响应含无效错误码时不写入前页作品',async()=>{
  const {fetcher,sync} = await videoGrant();
  fetcher.mockResolvedValueOnce(videoPage([listedVideo],9)).mockResolvedValueOnce(ok({data:{error_code:null,has_more:false,list:[]}}));
  await expect(sync()).rejects.toMatchObject({statusCode:502});
  expect(readWorkspace(email).acquisition.works||[]).toEqual([]);
});
it('人工登记其他账号的同链接不接收候选快照，官方同步也不会跨账号更新',async()=>{
  const {fetcher,sync} = await videoGrant();
  fetcher.mockResolvedValue(videoPage([listedVideo]));
  await sync();
  const space = readWorkspace(email);
  space.acquisition.accounts.push({id:'second',customerId:'biz',name:'另一个账号',platform:'抖音'});
  writeWorkspace(email,space);
  registerOwnedPublication(email,{customerId:'biz',accountId:'second',title:'人工登记',url:listedVideo.share_url,publishedAt:'2023-11-14T22:13:20Z',confirmed:true});
  expect(await sync()).toMatchObject({skipped:1,updated:0});
  const {works,publications} = readWorkspace(email).acquisition;
  expect(works[0].douyinOfficialSnapshots).toHaveLength(1);
  expect(publications[0]).not.toHaveProperty('douyinOfficialSnapshot');
  expect(publications[0]).not.toHaveProperty('douyinOfficialId');
});
it('请求返回时本地关联已改变，不把官方数据写给同编号的其他账号',async()=>{
  const {fetcher,sync} = await videoGrant();
  fetcher.mockImplementationOnce(async()=>{
    const space = readWorkspace(email);
    space.acquisition.accounts[0].oauthOpenId='another-user';
    writeWorkspace(email,space);
    return videoPage([{...listedVideo,video_status:5}]);
  });
  await expect(sync()).rejects.toMatchObject({statusCode:409});
  expect(readWorkspace(email).acquisition.publications||[]).toEqual([]);
});
it('同一链接若已绑定不同官方作品，不混合两个作品的指标',async()=>{
  const {fetcher,sync} = await videoGrant();
  const video = {...listedVideo,video_status:5};
  fetcher.mockResolvedValueOnce(videoPage([video]))
    .mockResolvedValueOnce(videoPage([{...video,video_id:'987654',statistics:{play_count:456}}]));
  await sync();
  expect(await sync()).toMatchObject({skipped:1,updated:0});
  const {works,publications} = readWorkspace(email).acquisition;
  expect(works).toHaveLength(1);
  expect(publications[0].douyinOfficialSnapshots.map(s=>s.metrics.views)).toEqual([100]);
});
it('超大 i64 游标跨批次与刷新准确续传，不改写同样含有数字的标题',async()=>{
  const {fetcher,sync} = await videoGrant();
  const cursor='9223372036854775806';
  const title='手工编号 "cursor":'+cursor;
  for (let n=1;n<=4;n++) fetcher.mockResolvedValueOnce(videoPage([],n));
  const item=JSON.stringify({...listedVideo,title});
  fetcher.mockResolvedValueOnce(new Response('{"data":{"error_code":0,"has_more":true,"cursor":'+cursor+',"list":['+item+']}}'));
  fetcher.mockResolvedValueOnce(videoPage([]));
  expect(await sync()).toMatchObject({hasMore:true,nextCursor:cursor});
  expect(readWorkspace(email).acquisition.works[0].title).toBe(title);
  const saved=platformAuthState(email).connections[0].videoNextCursor;
  expect(saved).toBe(cursor);
  expect(await sync(saved)).toMatchObject({hasMore:false,nextCursor:null});
  expect(new URL(fetcher.mock.calls.at(-1)[0]).searchParams.get('cursor')).toBe(cursor);
  await expect(sync('9223372036854775808')).rejects.toThrow('游标');
  await expect(sync(Number(cursor))).rejects.toThrow('游标');
});
