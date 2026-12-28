// Local fixture only: exercise the actual QR flow, HTTP API, browser reader
// and SQLite reconciliation. No credential, customer or platform request.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mock} from 'node:test';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import express from 'express';
import {createServer} from 'vite';

const dir = mkdtempSync(join(tmpdir(),'harta-inbox-connect-'));
process.env.OPENFIND_DATA_DIR = dir;
process.env.HARTA_OPENFIND_HEADLESS = '1';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
process.env.HARTA_BROWSER_EXECUTABLE ||= existsSync(chrome) ? chrome : chromium.executablePath();
process.env.NODE_ENV = 'test';
const {app} = await import('../server/index.ts');
const {closeBrowsers} = await import('../server/platforms/browser.ts');
const {db,put,get} = await import('../server/store.ts');
const identity = {source:'live',platform:'douyin',authorId:'MS4w-peer'};
put('notes',{...identity,id:'n',title:'预约咨询',body:'',authorId:'merchant'});
put('comments',{...identity,id:'c',noteId:'n',body:'怎么预约',createdAt:'2026-01-01T12:00:00Z'});
put('leads',{...identity,id:'lead',name:'访客',commentId:'c',noteId:'n',content:'怎么预约'});
const record = () => get('salesCases','lead');

let browser, host, vite, official, owner = '', reads = 0;
const requests = [];
const login = '<button>登录</button><p>扫码登录</p>';
const signedIn = () => `<a href="/user/${owner}">我</a>
  <div class="StackLayoutStackLayoutV2wrapper" data-stack-layer="list">
    <button data-e2e="conversation-item" id="chat"><span class="conversationConversationItemtitle">访客</span></button>
  </div>
  <script>
    const row = document.getElementById('chat');
    const conversation = {id:'0:1:${owner}:456',toParticipantSecUserId:'MS4w-peer'};
    row.__reactFiber = {memoizedProps:{conversation}};
    row.onclick = () => {
      const layer = document.createElement('div');
      layer.dataset.stackLayer = 'chat';
      layer.innerHTML = '<input data-e2e="msg-input"><div class="messageMessageBoxmessageBox"><span class="TextMessageTexttextInnerContent">约周五可以吗</span></div>';
      layer.lastChild.__reactFiber = {memoizedProps:{curConversation:conversation,
        message:{serverId:'190000000000000001',conversationId:conversation.id,sender:'456',createTime:1767405600000}}};
      document.body.append(layer);
      window.recordRead();
    };
  </script>`;
const launch = chromium.launchPersistentContext.bind(chromium);
mock.method(chromium, 'launchPersistentContext', async (...args) => {
  const context = await launch(...args);
  await context.exposeFunction('recordRead',()=>reads++);
  await context.route('**/*', route => {
    if (route.request().url() !== 'https://www.douyin.com/') return route.abort();
    return route.fulfill({contentType:'text/html; charset=utf-8',body:owner?signedIn():login});
  });
  official = context.pages()[0];
  return context;
});

try {
  const root = fileURLToPath(new URL('../',import.meta.url));
  vite = await createServer({root,configFile:false,cacheDir:join(dir,'vite'),
    server:{middlewareMode:true,hmr:false,fs:{allow:[join(root,'../..'),dir]}}});
  const site = express();
  site.get('/test',(_,res)=>res.send('<body style="margin:0"><iframe style="width:100%;height:100%;border:0" src="/?customerId=one#inbox"></iframe>'));
  site.get('/api/openfind/workbench/one/harta/context',(_,res)=>res.json({customerId:'one'}));
  site.use('/api/openfind/workbench/one',(req,res)=>{
    if (req.method === 'POST') requests.push(req.url);
    req.url = '/api'+req.url;
    return app(req,res);
  });
  site.use(vite.middlewares);
  host = site.listen(0,'127.0.0.1');
  await once(host,'listening');
  process.env.PORT = String(host.address().port);
  browser = await chromium.launch({executablePath:process.env.HARTA_BROWSER_EXECUTABLE});
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(10000);
  const origin = 'http://127.0.0.1:'+process.env.PORT;
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.install();
  await page.goto(origin+'/test');
  const frame = page.frameLocator('iframe');
  const button = name => frame.getByRole('button',{name,exact:true});
  await button('连接抖音并同步列表').waitFor();
  assert.deepEqual(requests,[]);
  await button('连接抖音并同步列表').click();
  await frame.getByRole('dialog').waitFor();
  await button('取消连接').click();
  owner = '123';
  await official.reload();
  await page.clock.fastForward(4000);
  assert.equal(requests.includes('/inbox/douyin/sync'),false);
  owner = '';
  await official.reload();
  await button('连接抖音并同步列表').click();
  await frame.getByRole('dialog').waitFor();
  owner = '123';
  await official.reload();
  await page.clock.fastForward(4000);
  await frame.getByText(/已同步 1 个会话/).waitFor();
  assert.equal(reads,0);
  assert.equal(record(),undefined);
  await button('开启自动同步').click();
  await frame.getByText(/新关联 1 条线索/).waitFor();
  assert.equal(reads,1);
  assert.equal(record().events[0].content,'约周五可以吗');
  assert.equal(record().events[0].platformMessage.accountId,owner);
  assert.equal(record().events[0].kind,'incoming');
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await frame.locator('html').evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
  }
  await page.clock.fastForward(181000);
  await frame.getByText(/新关联 0 条线索/).waitFor();
  assert.equal(reads,2);
  assert.equal(record().events.length,1);
  await button('停止自动同步').click();
  await page.clock.fastForward(181000);
  assert.equal(reads,2);
  await button('开启自动同步').click();
  await frame.getByText(/新关联 0 条线索/).waitFor();
  assert.equal(reads,3);
  await button('停止自动同步').waitFor();
  const toggle = hidden => page.locator('iframe').evaluate((el,value)=>{el.hidden=value;},hidden);
  await toggle(true);
  await frame.locator('button').filter({hasText:'停止自动同步'}).waitFor({state:'detached'});
  await toggle(false);
  await page.clock.fastForward(181000);
  assert.equal(reads,3);
  await button('开启自动同步').click();
  await frame.getByText(/新关联 0 条线索/).waitFor();
  assert.equal(reads,4);
  owner='789';
  await official.reload();
  await page.clock.fastForward(181000);
  await frame.getByText(/同步已暂停/).waitFor();
  assert.equal(reads,4);
  assert.equal(record().events.length,1);
  assert.deepEqual(errors,[]);
  assert.ok(requests.every(path=>['/platforms/douyin/login','/platforms/douyin/login-preview','/platforms/douyin/status','/inbox/douyin/sync'].includes(path)));
  console.log('PASS: simulated QR cancel/confirmation, pinned list, foreground sync, replay, stop, hidden workspace, changed account, 390/1440px');
} finally {
  mock.restoreAll();
  await browser?.close();
  await closeBrowsers();
  host?.close();
  await vite?.close();
  db.close();
  rmSync(dir,{force:true,recursive:true});
}
