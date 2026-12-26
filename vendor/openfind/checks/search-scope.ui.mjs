// Exercise the shipped embedded app. No platform, workspace or paid endpoint is contacted.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium} from 'playwright-core';

const root=new URL('../../../js/openfind-app/',import.meta.url);
const host=createServer((req,res)=>res.writeHead(404).end()).listen(0,'127.0.0.1');
await once(host,'listening');
const origin='http://127.0.0.1:'+host.address().port;
const platform='xiaohongshu', calls=[];
const state={settings:{mode:'live',platform},accounts:[],leads:[],drafts:[],workflows:[],comments:[],jobs:[],notes:[]};
for(const [id,source,site] of [['样例','demo',platform],['实况','live',platform],['另一平台','live','douyin']]){
  state.jobs.push({id,source,platform:site,type:'search',keyword:id,status:'completed',count:1,resultIds:[id],logs:[]});
  state.notes.push({id,source,platform:site,type:'image',title:id,author:'测试',publishedAt:'',tags:[],images:[],cover:'',likes:0,comments:0,saves:0});
}
let browser,release,finish,finishContext,holdJob=false;
try {
  const chrome=process.env.HARTA_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const pending=new Promise(done=>{release=done;});
  const job=new Promise(done=>{finish=done;});
  const nextContext=new Promise(done=>{finishContext=done;});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    const path=url.pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<iframe width="1100" height="700" src="/embed?customerId=a#discover"></iframe>'});
    if(path==='/embed')return route.fulfill({path:new URL('index.html',root).pathname});
    if(path.startsWith('/js/openfind-app/assets/'))return route.fulfill({path:new URL(path.split('/').at(-1),new URL('assets/',root)).pathname});
    if(path.endsWith('/b/state'))return route.fulfill({json:{...state,jobs:[],notes:[]}});
    if(path.endsWith('/b/harta/context'))return route.fulfill({json:{customerId:'b',suggestedKeywords:['成都 家具清洗']}});
    if(path.endsWith('/state'))return route.fulfill({json:state});
    if(path.endsWith('/harta/context'))return route.fulfill({json:{customerId:'a',suggestedKeywords:['杭州 橱柜改造']}});
    if(path.endsWith('/intent'))return pending.then(()=>route.fulfill({json:{keyword:'历史平台',sort:'latest',limit:10,noteType:'all'}}));
    if(path.endsWith('/jobs')){
      calls.push(route.request().postDataJSON().platform);
      return (holdJob ? job : Promise.resolve()).then(()=>route.fulfill({json:{id:'new'}}));
    }
    return route.fulfill({json:null});
  });
  await page.goto(origin);
  const app=page.frameLocator('iframe');
  const input=app.locator('#keyword');
  await app.getByText('杭州 橱柜改造',{exact:true}).waitFor({timeout:5000});
  const visible=await app.locator('.results-heading h2').innerText();
  await app.locator('.agent-options summary').click();
  await app.locator('#agent-input').fill('查询橱柜改造');
  const requested=page.waitForRequest('**/intent');
  await app.getByRole('button',{name:'开始任务'}).click();
  await requested;
  await app.locator('#search-platform').selectOption('douyin');
  await input.fill('新平台的手写词');
  release();
  await app.getByRole('button',{name:'开始任务'}).waitFor();
  const result={visible,keyword:await input.inputValue(),calls};
  console.log(result);
  assert.match(visible,/实况/);
  assert.equal(result.keyword,'新平台的手写词');
  assert.deepEqual(calls,[]);
  // A deliberate submission still works. Late results must not rewrite
  // filters or route parameters after changing platform.
  holdJob=true;
  const submitted=page.waitForRequest('**/jobs');
  await app.getByRole('button',{name:'开始任务'}).click();
  await submitted;
  await app.locator('#search-platform').selectOption('xiaohongshu');
  await app.getByLabel('筛选作品',{exact:true}).fill('实况');
  finish();
  await app.getByRole('button',{name:'开始任务'}).waitFor();
  assert.deepEqual(calls,['douyin']);
  assert.equal(await app.getByLabel('筛选作品',{exact:true}).inputValue(),'实况');
  assert.doesNotMatch(page.frames()[1].url(),/job=new/);
  // Harta replaces the embedded workspace on a business change. A delayed
  // refresh of A's scope must not populate the input or library for B.
  await page.route('**/a/harta/context',async route=>{
    await nextContext;
    await route.fulfill({json:{customerId:'a',suggestedKeywords:['杭州 旧项目']}});
  });
  const reload=page.waitForRequest('**/a/harta/context');
  await page.evaluate(()=>document.querySelector('iframe').contentWindow.postMessage(
    {type:'harta-scope-changed',customerId:'a'},location.origin));
  await reload;
  await page.evaluate(()=>{document.querySelector('iframe').src='/embed?customerId=b#discover';});
  await app.getByText('成都 家具清洗',{exact:true}).waitFor();
  finishContext();
  await app.locator('details.results-panel>summary').click();
  assert.equal(await input.inputValue(),'成都 家具清洗');
  assert.equal(await app.locator('.note-card').count(),0);
} finally {
  release?.();
  finish?.();
  finishContext?.();
  await browser?.close();
  host.close();
}
