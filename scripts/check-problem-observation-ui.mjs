import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import net from 'node:net';import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import {writeWorkspace} from '../lib/workspace.mjs';import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('..',import.meta.url)),dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-observation-ui-')),output=path.join(root,'output/future-studio');fs.mkdirSync(output,{recursive:true});let server,browser,page;
try{
 for(const item of ['index.html','login.html','register.html','css','js','images','vendor'])fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
 process.chdir(dir);writeWorkspace('66445039@qq.com',{seedVersion:999,customers:[{id:'c1',name:'厨房选题验收',pitch:'厨房设计',hunt:'家装',growthGoal:'leads',drops:[],packs:[],demandTopics:[{id:'d1',kind:'comment',title:'厨房灯怎么选'}],radarDecisions:{w1:{action:'now'}}},{id:'c2',name:'独立业务',drops:[],packs:[]}],usingId:'c1',acquisition:{works:[{id:'w1',customerId:'c1',platform:'抖音',title:'厨房动线参考',description:'核对使用习惯与空间尺寸',source:'manual_paste'}]}});
 fs.writeFileSync('data/llm.json',JSON.stringify({active:'custom',providers:{custom:{id:'custom',name:'隔离验收模型',kind:'openai',apiKey:'fixture-secret',baseUrl:'https://topic-model.invalid/v1',model:'fixture-model',models:['fixture-model'],enabled:['fixture-model'],modelSelectionVersion:2}}}));process.chdir(root);
 const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));const origin=`http://127.0.0.1:${port}`;
 server=spawn(process.execPath,['--import',path.join(root,'scripts/fixtures/topic-model.mjs'),path.join(root,'server.mjs')],{cwd:dir,env:{...process.env,PORT:String(port),HARTA_SETUP_PASSWORD:'isolated-topic-password',HARTA_PUBLIC_ORIGIN:'',HARTA_TRUST_PROXY:''},stdio:['ignore','pipe','pipe']});await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited');})]);
 browser=await chromium.launch({headless:true,...(fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')?{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}:{})});const context=await browser.newContext({extraHTTPHeaders:{origin},viewport:{width:1440,height:1000},reducedMotion:'reduce'});page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const post=async(endpoint,input,status=200)=>{const r=await context.request.post(origin+endpoint,{data:input});assert.equal(r.status(),status,await r.text());return r.json();};
 const workspace=async()=>(await(await context.request.get(origin+'/api/acquisition')).json()).workspace;
 await post('/api/login',{email:'66445039@qq.com',password:'isolated-topic-password'});
 const open=async()=>{await page.locator('[data-nav=content-home]').click();await page.locator('#content-tab-ideas').click();await page.locator('#topic-board').waitFor({state:'visible'});};
 await page.goto(origin,{waitUntil:'domcontentloaded'});await page.locator('#cm-workbench h1').waitFor();await open();
 const panel=page.locator('#problem-observation');await panel.getByRole('heading',{name:'从真实问题开始'}).waitFor();
 const addNote=async(kind,text,source)=>{
  const details=panel.locator('[data-cm-detail="c1:observation-note"]');if(!await details.evaluate(e=>e.open))await details.locator('summary').click();
  const form=details.locator('form');await form.locator('[name=kind]').selectOption(kind);await form.locator('[name=text]').fill(text);await form.locator('[name=source]').fill(source);await form.locator('[name=confirmed]').check();
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/problem-observation'));await form.getByRole('button',{name:'保存观察记录'}).click();assert.equal((await saved).status(),200);
 };
 await addNote('customer','报价包括安装费用吗？','已匿名的客户咨询');await addNote('answer','报价单明确列出安装项目及费用。','本业务报价流程');
 const discovered=page.waitForResponse(r=>r.url().endsWith('/api/problem-observation/discover'));await panel.getByRole('button',{name:'帮我找值得讲的问题'}).click();assert.equal((await discovered).status(),200);
 const card=panel.locator('[data-observed-problem]').first();await card.getByRole('heading',{name:'报价是否包含安装'}).waitFor();assert.equal(await card.locator('[data-cm=observe-collect]').count(),0);
 await card.locator('summary').first().click();
 await card.getByText('后续未知',{exact:true}).first().waitFor();
 await card.getByText('核对核心答案与收获',{exact:true}).click();const review=card.locator('form').filter({has:page.locator('[name=operation][value=review]')});await review.locator('[name=question]').fill('报价包含哪些安装费用');await review.locator('[name=confirmed]').check();
 const reviewed=page.waitForResponse(r=>r.url().endsWith('/api/problem-observation'));await review.getByRole('button',{name:'保存核对，准备创作'}).click();assert.equal((await reviewed).status(),200);
 const collected=page.waitForResponse(r=>r.url().endsWith('/api/topic-board'));await card.locator('[data-cm=observe-collect]').click();assert.equal((await collected).status(),200);
 const row=page.locator('#topic-board .topic-board-row').filter({hasText:'签约前核对安装报价'});await row.waitFor();const generated=page.waitForResponse(r=>r.url().endsWith('/api/topic-board/generate'));await row.getByRole('button',{name:'生成制作稿'}).click();const result=await(await generated).json();assert.ok(result.results.every(r=>!r.error),JSON.stringify(result));
 let saved=await workspace();const pack=saved.customers[0].drops.find(p=>p.topicSnapshot?.source?.problemId);assert.ok(pack);assert.equal(pack.topicSnapshot.source.coreAnswer,'签约前逐项核对报价中的安装项目');assert.equal(saved.acquisition.publications.length,0);
 await page.reload();await page.locator('#cm-workbench h1').waitFor();await open();await panel.getByRole('heading',{name:'报价包含哪些安装费用'}).waitFor();
 await page.locator('#cm-content-home [data-cm-business]').selectOption('c2');assert.equal(await panel.locator('[data-observed-problem]').count(),0);await page.locator('#cm-content-home [data-cm-business]').selectOption('c1');
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);}
 await panel.screenshot({path:path.join(output,'problem-observation.png')});
 // A model failure is visible and leaves the last reviewed problem and draft unchanged.
 fs.writeFileSync(path.join(dir,'data/topic-model-fail'),'1');const failed=page.waitForResponse(r=>r.url().endsWith('/api/problem-observation/discover'));await panel.getByRole('button',{name:'帮我找值得讲的问题'}).click();assert.equal((await failed).status(),400);await panel.locator('#problem-observation-status').getByText(/格式/).waitFor();assert.equal((await workspace()).customers[0].observedProblems[0].question,'报价包含哪些安装费用');
 assert.deepEqual(errors,[]);console.log('PASS: observation notes, real-source review, editable stable problem, source-linked topic and generated draft, persistence, business isolation, 320–1440 layout, failure preservation; no external platform or model calls');
}catch(error){console.error(error);await page?.screenshot({path:path.join(output,'problem-observation-failure.png'),fullPage:true}).catch(()=>{});throw error;}finally{server?.kill('SIGTERM');await browser?.close();process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});}
