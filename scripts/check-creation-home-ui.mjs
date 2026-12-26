// Isolated browser acceptance, with synthetic data and no platform requests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {observationAction} from '../lib/problem-observation.mjs';
import {readWorkspace,writeWorkspace} from '../lib/workspace.mjs';
const root=fileURLToPath(new URL('..',import.meta.url)),dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-creation-home-'));
const previous=process.cwd(),email='66445039@qq.com';let server,browser;
try {
 for(const item of ['index.html','login.html','register.html','css','js','images','vendor','fonts'])fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
 process.chdir(dir);
 const post={title:'厨房翻新先问什么',cover:'旧版封面',body:'按照现场情况确认改动范围。'};
 const question='旧柜能单换拉篮吗？';
 writeWorkspace(email,{seedVersion:999,customers:[{
   id:'c1',name:'杭州厨房改造',pitch:'橱柜改造和拉篮更换',hunt:'厨房翻新',packs:[],
   factCards:[{id:'f1',text:'报价单列出安装项目与费用',status:'confirmed',source:'报价流程'}],
   demandTopics:[
     {id:'d1',kind:'message',leadId:'l1',evidenceId:'m1',title:question},
     {id:'d2',kind:'comment',evidenceId:'s2',title:'已排除评论的提炼'}
   ],
   drops:[{id:'p1',tier:'今日',title:'厨房翻新需求',date:'2026-10-08',battlefields:['小红书'],copies:{},shells:{小红书:[post]},
     productionDrafts:{'小红书|0':{version:1,format:'image',fields:{cover:'换柜门先看铰链',script:'先查安装孔位。'},sourceContent:post}},
     origin:{mode:'manual',goal:'leads'},execution:[]}]
 },{id:'c2',name:'家具设计',hunt:'家具',pitch:'设计家具',packs:[],drops:[]}],usingId:'c1',
 acquisition:{leads:[{id:'l1',customerId:'c1',authorName:'访客',authorId:'a1',platform:'抖音',sourcePaths:['内容获客'],signalIds:[],stage:'待核实',events:[],messages:[{id:'m1',direction:'inbound',text:'客户原话 13812345678'}]}],
   works:[{id:'w1',customerId:'c1',platform:'抖音',title:'报价说明'}],
   signals:[{id:'s1',customerId:'c1',workId:'w1',recordId:'r1',platform:'抖音',text:'报价包含安装吗？',authorId:'a1'},
     {id:'s2',customerId:'c1',platform:'抖音',text:'排除评论',researchUse:'exclude'}]}});
 const proposal={question:'报价是否含安装？',reader:'正在对比报价的人',situation:'购买前看不懂包含项',whyNow:'准备确认报价',coreAnswer:'先确认安装是否包含在报价内',takeaway:'能核对安装项目',evidence:[{id:'signal:s1',quote:'报价包含安装吗？'}],answerEvidence:[{id:'fact:f1',quote:'报价单列出安装项目与费用'}],angles:[{type:'judgment',title:'报价签字前先核对安装项',reason:'有报价条款支持'}]};
 await observationAction(email,{customerId:'c1',action:'discover'},{modelReady:true,budget:(_e,_c,_p,fn)=>fn(),chatFn:async()=>JSON.stringify({problems:[proposal]})});
 const p=readWorkspace(email).customers[0].observedProblems[0];
 await observationAction(email,{customerId:'c1',action:'review',id:p.id,version:p.version,reader:p.reader,whyNow:p.whyNow,coreAnswer:p.coreAnswer,takeaway:p.takeaway,answerIds:['fact:f1'],boundaries:'仅限本业务报价流程',confirmed:true});
 process.chdir(previous);
 const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 server=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,env:{...process.env,TZ:'UTC',PORT:String(port),HARTA_SETUP_PASSWORD:'fixture-password-123',HARTA_PUBLIC_ORIGIN:'',HARTA_TRUST_PROXY:''},stdio:['ignore','pipe','pipe']});server.stdout.resume();server.stderr.resume();
 await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('测试服务启动失败');})]);
 const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});const context=await browser.newContext({timezoneId:'Asia/Shanghai',reducedMotion:'reduce',viewport:{width:1440,height:980},extraHTTPHeaders:{origin:`http://127.0.0.1:${port}`}}),origin=`http://127.0.0.1:${port}`;
 assert.equal((await context.request.post(origin+'/api/login',{data:{email,password:'fixture-password-123'}})).status(),200);
await context.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
const page=await context.newPage();page.setDefaultTimeout(12000);
const snap=async name=>{if(process.env.HARTA_PROOF_DIR)await page.screenshot({mask:[page.locator('#who')],path:path.join(process.env.HARTA_PROOF_DIR,name+'.png'),animations:'disabled'});};
const errors=[];
page.on('pageerror',e=>{errors.push(e.message); console.error(e.message);});
const nav=()=>page.locator('[data-nav=content-home]').click();
const home=page.locator('.creation-start'), launch=home.locator('[name=starter]'), heading=home.locator('[data-preview-heading]');
const brief=page.locator('#cm-content-scope'), editor=brief.locator('[name=readerQuestion]');
await page.goto(origin);
await page.locator('#cm-workbench h1').waitFor();
await nav();
await home.waitFor();
await snap('creation-home');
assert.equal(await heading.innerText(),'换柜门先看铰链');
assert.doesNotMatch(await home.innerText(),/客户原话|13812345678|已排除|旧版封面/);
await home.locator('[data-cm=start-problem]').click();
await brief.locator('[name=problemKey]').waitFor();
assert.equal(await brief.locator('[data-preview-body]').innerText(),proposal.coreAnswer);
assert.match(await brief.locator('[data-preview-review]').innerText(),/仅限本业务报价流程/);
await snap('creation-verified');
await nav();
await home.getByRole('button',{name:new RegExp(question.slice(0,4))}).click();
await editor.waitFor();
assert.equal(await editor.inputValue(),question);
await editor.fill('报价如何对照？');
assert.equal(await brief.locator('[data-preview-heading]').innerText(),'报价如何对照？');
await nav();
const business=page.locator('#cm-content-home [data-cm-business]');
await launch.fill('拉篮更换前要量什么？');
assert.equal(await heading.innerText(),'拉篮更换前要量什么？');
await business.selectOption('c2');
assert.equal(await launch.inputValue(),'');
assert.doesNotMatch(await home.innerText(),/报价|拉篮|铰链/);
await launch.fill('家具尺寸怎么量？');
await home.locator('[data-cm=manual-start]').click();
await page.locator('#content-production [name=title]').waitFor();
assert.equal(await page.locator('#content-production [name=title]').inputValue(),'家具尺寸怎么量？');
await business.selectOption('c1');
assert.equal(await launch.inputValue(),'拉篮更换前要量什么？');
for(const width of [320,390,768,1024,1440]){
 await page.setViewportSize({width,height:920});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
 await snap('creation-live-'+width);
}
page.once('dialog',d=>d.dismiss());
await home.locator('[data-cm=content-platform]').click();
await editor.waitFor();
assert.equal(await editor.inputValue(),'报价如何对照？');
await nav();
assert.equal(await launch.inputValue(),'拉篮更换前要量什么？');
page.once('dialog',d=>d.accept());
await home.locator('[data-cm=content-feed]').click();
await editor.waitFor();
assert.equal(await editor.inputValue(),'拉篮更换前要量什么？');
await brief.getByText('平台、形式与传播用途',{exact:true}).click();
assert.equal(await brief.locator('[name=creationEntry]').inputValue(),'feed');
await brief.locator('[name=distributionIntent]').selectOption('mixed');
await brief.locator('[name=creationPlatform]').selectOption('视频号');
assert.match(await brief.locator('[data-preview-mode]').innerText(),/视频号 · 短视频/);
await nav();
await home.locator('[data-cm=content-platform]').click();
await editor.waitFor();
assert.equal(await brief.locator('[name=creationEntry]').inputValue(),'platform');
assert.equal(await brief.locator('[name=distributionIntent]').inputValue(),'mixed');
await nav();
await home.locator('[data-cm=start-problem]').click();
await brief.locator('[name=problemKey]').waitFor();
await brief.locator('[data-cm=manual-content]').click();
await page.locator('#content-production [name=title]').waitFor();
assert.equal(await page.locator('#content-production [name=title]').inputValue(),proposal.angles[0].title);
// Delay only the response, so the local picker and textarea remain usable.
async function holdEntry(){
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const pending=page.waitForRequest(request=>request.url().endsWith('/api/using'));
 const finished=page.waitForResponse(response=>response.url().endsWith('/api/using'));
 await page.route('**/api/using',async route=>{
   const response=await route.fetch();
   await gate;
   await route.fulfill({response});
 },{times:1});
 await home.locator('[data-cm=content-feed]').click();
 await pending;
 return async()=>{release();await (await finished).finished();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));};
}
await launch.fill('切换前的问题');
let resume=await holdEntry();
await business.selectOption('c2');
await resume();
assert.equal(await business.inputValue(),'c2');
assert.ok(await home.isVisible());
await business.selectOption('c1');
resume=await holdEntry();
await launch.fill('等待期间补写的尺寸问题');
page.once('dialog',d=>d.accept());
await resume();
await editor.waitFor();
assert.equal(await editor.inputValue(),'等待期间补写的尺寸问题');

// A second session removes a previously allowed topic. The originating
// browser still holds its old page. No provider is configured in this fixture.
await nav();
page.once('dialog',d=>d.accept());
await home.locator('[data-cm=write-topic]').click();
await editor.waitFor();
assert.equal(await editor.inputValue(),question);
const removed=await context.request.post(origin+'/api/acquisition/demand-topic-revise',
 {data:{customerId:'c1',leadId:'l1',topicId:'d1',expectedTitle:question,action:'remove',removeDirection:false,confirmed:true}});
assert.equal(removed.status(),200);
await page.route('**/api/me',async route=>{
 const response=await route.fetch();
 await route.fulfill({response,json:{...await response.json(),modelReady:true}});
},{times:1});
const rejected=page.waitForResponse(response=>response.url().endsWith('/api/today'));
await brief.locator('[data-cm-form=generate] [type=submit]').click();
assert.equal((await rejected).status(),409);
await brief.locator('.cm-error').filter({hasText:'匿名选题已变化'}).waitFor();
page.once('dialog',d=>d.accept());
await brief.locator('[data-cm=manual-content]').click();
const manual=page.locator('#content-production [data-cm-form=production-create]');
await manual.waitFor();
await manual.locator('[type=submit]').click();
await manual.locator('.cm-error').filter({hasText:'匿名选题已变化'}).waitFor();
await home.locator('[data-cm=content-platform]').click();
await editor.waitFor();
assert.equal(await editor.inputValue(),'');
await editor.fill('自行撰写的新问题');
assert.ok(await editor.evaluate(input=>input.checkValidity()));
assert.deepEqual(errors,[]);
console.log('通过：授权选题、制作稿与实时预览、业务隔离、冲突保护及入口与用途独立。');
}finally{
 process.chdir(previous);await browser?.close();server?.kill();fs.rmSync(dir,{recursive:true,force:true});
}
