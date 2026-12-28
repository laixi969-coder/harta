// Isolated browser verification; no platform or model requests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {writeWorkspace} from '../lib/workspace.mjs';
const root=fileURLToPath(new URL('..',import.meta.url)),dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-reply-ui-'));
const previous=process.cwd(),email='66445039@qq.com';let server,browser;
try {
 for(const item of ['index.html','login.html','register.html','css','js','images','vendor'])fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
 process.chdir(dir);
 const inbound={id:'in',direction:'inbound',accountId:'a',channel:'私信',receivedAt:'2026-01-01T00:00:00Z'},sent={id:'sent',direction:'outbound',status:'sent_manual',replyTo:'in',sentAt:'2026-01-02T00:00:00Z'};
 const lead={customerId:'c1',platform:'抖音',stage:'沟通中',sourcePaths:['active'],signalIds:[],updatedAt:'2026-01-03T00:00:00Z'};
 const leads=[
  {...lead,id:'done',authorName:'已回复访客',needsReply:true,messages:[inbound,sent]},
  {...lead,id:'pending',authorName:'另一账号待回复',needsReply:false,messages:[inbound,sent,
    {id:'other',text:'周五可以上门吗？',direction:'inbound',accountId:'b',channel:'私信',receivedAt:'2026-01-03T00:00:00Z'}]},
  {...lead,id:'later',authorName:'后续访客',needsReply:false,messages:[
    {id:'other',text:'能先看厨房改造案例吗？',direction:'inbound',accountId:'c',channel:'私信',receivedAt:'2026-01-04T00:00:00Z'}]}
 ];
 const business={id:'c1',name:'测试业务',hunt:'家装',pitch:'厨房改造',packs:[],drops:[]};
 leads.push({...lead,id:'shared',customerId:'c2',authorName:'多渠道访客',messages:[
   {...inbound,id:'first',text:'能做改造吗？'},
   {...inbound,id:'second',text:'下周能量尺吗？',accountId:'b',receivedAt:'2026-01-02T01:00:00Z'},
   {...inbound,id:'form',text:'可以预约视频吗？',channel:'表单',intake:{entryId:'consult',contact:'test@example.test'},receivedAt:'2026-01-03T02:00:00Z'}
 ]});
 writeWorkspace(email,{seedVersion:999,customers:[business,{...business,id:'c2',name:'第二业务'}],usingId:'c1',acquisition:{leads}});
 process.chdir(previous);
 const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 server=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,env:{...process.env,PORT:String(port),HARTA_SETUP_PASSWORD:'fixture-password-123',HARTA_PUBLIC_ORIGIN:'',HARTA_TRUST_PROXY:''},stdio:['ignore','pipe','pipe']});server.stdout.resume();server.stderr.resume();
 await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('测试服务启动失败');})]);
 const chrome=process.env.HARTA_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});const context=await browser.newContext({extraHTTPHeaders:{origin:`http://127.0.0.1:${port}`}}),origin=`http://127.0.0.1:${port}`;
 assert.equal((await context.request.post(origin+'/api/login',{data:{email,password:'fixture-password-123'}})).status(),200);
 await context.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{
   writeText:async text=>{window.copied=text;},readText:async()=>window.copied
 }}));
 const page=await context.newPage(),errors=[];
 page.setDefaultTimeout(6000);
 await page.route('https://**/*',r=>r.abort());
 const snap=async name=>{
   if(process.env.HARTA_PROOF_DIR){
     await page.locator('#toast').waitFor({state:'hidden'});
     await page.screenshot({path:path.join(process.env.HARTA_PROOF_DIR,name+'.png'),style:'#who {visibility:hidden}'});
   }
 };page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/');await page.locator('#cm-workbench h1').waitFor();
 const today=await page.locator('#acq-today').textContent();assert.match(today,/先处理 另一账号待回复 的咨询/);assert.doesNotMatch(today,/先处理 已回复访客/);
 const home=page.locator('#cm-workbench');
 await home.locator('.studio-lane-active').getByText('待回复 2',{exact:true}).waitFor({timeout:5000});
 assert.equal(await home.getByText('已回复访客',{exact:true}).count(),0);
 const queue=home.getByRole('region',{name:'今日收件箱'});
 const active=queue.locator('.today-row[aria-current=true]');
 const draft=queue.getByRole('textbox',{name:'回复草稿'});
 const note='可以先看案例。您方便说一下厨房尺寸吗？';
 assert.equal(await queue.locator('.today-row').count(),2);
 assert.match(await active.textContent(),/另一账号待回复/);
 await draft.fill('周五想约什么时段？');
 await active.press('ArrowDown');
 assert.equal(await draft.inputValue(),'');
 await draft.fill(note);
 assert.match(await active.textContent(),/后续访客/);
 await active.press('ArrowUp');
 assert.equal(await draft.inputValue(),'周五想约什么时段？');
 await queue.getByRole('button',{name:'稍后处理'}).click();
 assert.equal(await draft.inputValue(),note);
 await queue.getByRole('button',{name:'稍后 1'}).click();
 await queue.getByRole('button',{name:'移回待办'}).click();
 assert.equal(await draft.inputValue(),'周五想约什么时段？');
 await active.press('End');
 await queue.getByRole('button',{name:'复制草稿'}).click();
 await page.waitForFunction(text=>window.copied===text,note);
 assert.equal(await page.locator('#hub-reply-count').textContent(),'2');
 const topic=queue.locator('.today-topic');
 await topic.locator('summary').click();
 assert.equal(await topic.locator('[name=topic]').inputValue(),'');
 await topic.locator('[name=topic]').fill('小厨房如何规划收纳？');
 await active.press('Home');
 await topic.locator('summary').click();
 assert.equal(await topic.locator('[name=topic]').inputValue(),'');
 await active.press('End');
 assert.equal(await topic.locator('[name=topic]').inputValue(),'小厨房如何规划收纳？');
 await topic.locator('[name=confirmed]').check();
 await topic.getByRole('button',{name:'保存并创作'}).click();
 const brief=page.locator('#cm-content-scope [name=readerQuestion]');
 await brief.waitFor();
 assert.equal(await brief.inputValue(),'小厨房如何规划收纳？');
 await page.locator('[data-nav=workbench]').click();
 assert.equal(await draft.inputValue(),note);
 await page.setViewportSize({width:1440,height:900});
 await page.evaluate(()=>window.scrollTo(0,0));
 await snap('inbox');
 for(const width of [320,390,768,1024,1440]){
   await page.setViewportSize({width,height:880});
   if(width<=760){
     await queue.getByRole('button',{name:'返回列表'}).click();
     await queue.getByRole('button',{name:/后续访客/}).click();
     if(width===390){await page.evaluate(()=>window.scrollTo(0,0));await snap('phone');}
   }
   assert.equal(await draft.inputValue(),note);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await page.locator('[data-theme-toggle]').click();
 await snap('dark');
 await page.locator('[data-theme-toggle]').click();
 await queue.getByRole('button',{name:'查看来信'}).click();
 const inbox=page.locator('#cm-conversations');
 await inbox.getByRole('heading',{name:'后续访客',exact:true}).waitFor({timeout:5000});
 assert.match(await inbox.locator('.hub-message:focus').innerText({timeout:5000}),/能先看厨房改造案例吗/);
 await inbox.getByText('账号与历史会话',{exact:true}).click();
 await page.getByRole('button',{name:'未关联需求的历史会话',exact:true}).click();
 await page.locator('[data-acq-stage]').selectOption('reply');
 const list=await page.locator('#acq-leads').textContent();assert.match(list,/另一账号待回复/);assert.doesNotMatch(list,/已回复访客/);
 await page.locator('[data-nav=workbench]').click();
 assert.equal(await draft.inputValue(),note);
 await queue.getByText('登记已回复',{exact:true}).click();
 await queue.locator('[name=sentAt]').fill('2026-01-06T13:20');
 await queue.locator('[name=note]').fill('隔离测试确认平台记录');
 await queue.locator('[data-cm-form=hub-reply] [name=confirmed]').check();
 await queue.getByRole('button',{name:'登记回复'}).click();
 await page.waitForFunction(()=>document.querySelector('#hub-reply-count').textContent==='1');
 assert.equal(await draft.inputValue(),'周五想约什么时段？');
 assert.equal(await queue.locator('.today-row').count(),1);
 await page.reload();await page.locator('#cm-workbench h1').waitFor();
 assert.equal(await queue.locator('.today-row').count(),1);
 await home.locator('[data-cm-business]').selectOption('c2');
 const first=queue.getByRole('button',{name:/能做改造吗/});
 const second=queue.getByRole('button',{name:/下周能量尺吗/});
 await second.click();
 const suggestion=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/suggestion'));
 await queue.getByRole('button',{name:'填入回复建议'}).click();
 const response=await suggestion;
 assert.ok(response.ok(),await response.text());
 const advice=await response.json();
 assert.equal(advice.salesPlan.understanding.currentQuestion,'下周能量尺吗？');
 assert.equal(advice.salesPlan.understanding.statements.length,1);
 await page.waitForFunction(value=>document.querySelector('.today-inbox textarea[name=text]')?.value===value,advice.text);
 await draft.fill('下周可以量尺。');
 await queue.getByText('登记已回复',{exact:true}).click();
 const approval=queue.locator('[data-cm-form=hub-reply] [name=confirmed]');
 await approval.check();
 await first.click();
 await draft.fill('可以改造。');
 await queue.getByText('登记已回复',{exact:true}).click();
 await queue.locator('[name=sentAt]').fill('2026-01-06T13:20');
 await queue.locator('[name=note]').fill('已核对第一条回复');
 await queue.locator('[data-cm-form=hub-reply] [name=confirmed]').check();
 await queue.getByRole('button',{name:'登记回复'}).click();
 await first.waitFor({state:'detached',timeout:5000});
 assert.equal(await draft.inputValue(),'下周可以量尺。');
 assert.equal(await approval.isChecked(),false);
 const checked=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/lead'));
 await queue.getByRole('button',{name:'复制草稿'}).click();
 const result=await checked;
 assert.equal(result.status(),200);
 assert.deepEqual(await result.json(),{ok:true});
 await page.waitForFunction(()=>window.copied==='下周可以量尺。');
 // Hold the first check until its draft has changed. A previous approval is
 // never sufficient for the new text, even on the same conversation.
 const copyDraft=queue.getByRole('button',{name:'复制草稿'});
 const leadRoute='**/api/acquisition/lead';
 await draft.fill('第一版待核对。');
 const {promise:intercepted,resolve}=Promise.withResolvers();
 await page.route(leadRoute,resolve,{times:1});
 await copyDraft.click();
 const request=await intercepted;
 await draft.fill('第二版待核对。');
 await request.continue();
 await queue.locator('.cm-error').filter({hasText:'草稿已改动'}).waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'下周可以量尺。');
 await page.route(leadRoute,r=>r.fulfill({status:403,json:{error:'当前无法核对联系权限'}}),{times:1});
 await copyDraft.click();
 await queue.locator('.cm-error').filter({hasText:'当前无法核对联系权限'}).waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'下周可以量尺。');
 assert.equal(await draft.inputValue(),'第二版待核对。');
 await queue.getByRole('button',{name:/可以预约视频吗/}).click();
 await queue.getByRole('button',{name:'查看来信'}).click();
 const copyContact=inbox.locator('[data-cm=hub-copy-contact]');
 await copyContact.click({timeout:5000});
 await page.waitForFunction(()=>window.copied==='test@example.test');
 // Opt-out in a second session before a stale tab tries to copy the address.
 const blocked=await context.request.post(origin+'/api/acquisition/lead',{data:{leadId:'shared',action:'block',note:'对方已要求停止联系'}});
 assert.equal(blocked.status(),200);
 await page.evaluate(()=>navigator.clipboard.writeText('保持不变'));
 await copyContact.click();
 await page.locator('#toast').filter({hasText:'不可联系'}).waitFor({timeout:5000});
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'保持不变');
 assert.deepEqual(errors,[]);console.log('PASS: actual conversation state drives reply summary and filtering across accounts');
} finally {await browser?.close();if(server&&server.exitCode===null&&server.signalCode===null){server.kill();await once(server,'exit').catch(()=>{});}process.chdir(previous);fs.rmSync(dir,{recursive:true,force:true});}
