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
  const details=panel.locator('[data-cm-detail$=":observation-note"]');if(!await details.evaluate(e=>e.open))await details.locator('summary').click();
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
 const collected=page.waitForResponse(r=>r.url().endsWith('/api/topic-board'));await card.getByRole('button',{name:'采用：签约前核对安装报价'}).click();assert.equal((await collected).status(),200);
 const row=page.locator('#topic-board .topic-board-row').filter({hasText:'签约前核对安装报价'});await row.waitFor();const generated=page.waitForResponse(r=>r.url().endsWith('/api/topic-board/generate'));await row.getByRole('button',{name:'生成制作稿'}).click();const result=await(await generated).json();assert.ok(result.results.every(r=>!r.error),JSON.stringify(result));
 let saved=await workspace();const pack=saved.customers[0].drops.find(p=>p.topicSnapshot?.source?.problemId);assert.ok(pack);assert.equal(pack.topicSnapshot.source.coreAnswer,'签约前逐项核对报价中的安装项目');assert.equal(saved.acquisition.publications.length,0);
 await page.reload();await page.locator('#cm-workbench h1').waitFor();await open();await panel.getByRole('heading',{name:'报价包含哪些安装费用'}).waitFor();
 await page.locator('#cm-content-home [data-cm-business]').selectOption('c2');assert.equal(await panel.locator('[data-observed-problem]').count(),0);await page.locator('#cm-content-home [data-cm-business]').selectOption('c1');
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);}
 await panel.screenshot({path:path.join(output,'problem-observation.png')});
 // A model failure is visible and leaves the last reviewed problem and draft unchanged.
 fs.writeFileSync(path.join(dir,'data/topic-model-fail'),'1');const failed=page.waitForResponse(r=>r.url().endsWith('/api/problem-observation/discover'));await panel.getByRole('button',{name:'帮我找值得讲的问题'}).click();assert.equal((await failed).status(),400);await panel.locator('#problem-observation-status').getByText(/格式/).waitFor();assert.equal((await workspace()).customers[0].observedProblems[0].question,'报价包含哪些安装费用');
 fs.unlinkSync(path.join(dir,'data/topic-model-fail'));
 // Run the same concern with and without a display release. All inputs are synthetic.
 const question='报价低，后面会不会一直加钱？';
 const submit=async(element,endpoint)=>{
   const pending=page.waitForResponse(r=>r.url().endsWith('/api/'+endpoint));
   await element.click();const response=await pending;
   assert.equal(response.status(),200,(await response.text()).slice(0,200));return response.json();
 };
 const collectAndGenerate=async(button,title)=>{
   await submit(button,'topic-board');
   const item=page.locator('#topic-board .topic-board-row').filter({hasText:title});
   await item.waitFor();
   if(title==='逐项演示'){
     await item.getByText('编辑选题与目标',{exact:true}).click();
     await item.locator('[name=distributionIntent]').selectOption('paid');
     await submit(item.getByRole('button',{name:'保存修改'}),'topic-board');
     await item.getByText(/付费投放/).first().waitFor();
   }
   const result=await submit(item.getByRole('button',{name:'生成制作稿'}),'topic-board/generate');
   assert.ok(!result.results[0].error,result.results[0].error);
   return result.results[0].packId;
 };
 await page.setViewportSize({width:1280,height:950});
 await page.locator('#cm-content-home [data-cm-business]').selectOption('c2');await page.locator('#content-tab-ideas').click();
 await post('/api/creator-profile',{customerId:'c2',version:0,fields:{evidence:'团队逐项圈出另收费条件。内部备注不可公开',direction:'先核对范围再比总价',boundary:'仅限厨房翻新'}});
 await addNote('customer',question,'签约前匿名提问');
 await submit(panel.getByRole('button',{name:'帮我找值得讲的问题'}),'problem-observation/discover');
 const problemCard=panel.locator('[data-observed-problem]').filter({hasText:question});
 const guide=problemCard.locator('form').filter({has:page.locator('[name=operation][value=guide]')});
 assert.equal(await guide.locator('[name=guideQuestion]').inputValue(),question);
 await guide.locator('[name=guideQuestion]').fill('厨房报价低，后面会不会一直加钱？');
 await guide.locator('[name=confirmed]').check();await submit(guide.getByRole('button',{name:'只做核对指南'}),'problem-observation');
 const guideId=await collectAndGenerate(problemCard.locator('[data-cm=observe-collect]'),'报价里哪些要另算');
 const customer=async()=>(await workspace()).customers.find(c=>c.id==='c2');
 const fields=async id=>(await customer()).drops.find(p=>p.id===id).productionDrafts['小红书|0'].fields;
 assert.match((await fields(guideId)).script,/什么情况要另收费/);
 assert.match((await fields(guideId)).script,/^厨房报价低，后面会不会一直加钱？/);
 assert.doesNotMatch((await fields(guideId)).script,/零增项|本店|样张|免费|私信/);
 await addNote('answer','厨房翻新的逐项报价样张列明项目、计价单位和另收费条件。','可公开的空白样张');
 await submit(panel.getByRole('button',{name:'帮我找值得讲的问题'}),'problem-observation/discover');
 await problemCard.getByText('核对核心答案与收获',{exact:true}).click();
 const approval=problemCard.locator('[data-public-choice]');
 await approval.locator('summary').first().click();
 await approval.locator('[name=displayId]').selectOption({index:1});
 await approval.locator('[name=permission]').selectOption('team');
 assert.equal(await approval.locator('[name=actionQuote]').inputValue(),'团队逐项圈出另收费条件');
 const confirm=problemCard.locator('form').filter({has:page.locator('[name=operation][value=review]')});
 await confirm.locator('[name=confirmed]').check();await submit(confirm.getByRole('button',{name:'保存核对，准备创作'}),'problem-observation');
 await problemCard.getByRole('button',{name:/采用：服务取舍/}).waitFor();
 const proofId=await collectAndGenerate(problemCard.getByRole('button',{name:/采用：逐项演示/}),'逐项演示');
 const point={customerId:'c2',packId:proofId,platform:'小红书',index:0};
 const packWithProof=(await customer()).drops.find(p=>p.id===proofId);
 assert.equal(packWithProof.origin.distributionIntent,'paid');
 const version=packWithProof.productionDrafts['小红书|0'].version;
 await post('/api/production-apply',{...point,version,confirmed:true});
 await post('/api/acquisition/account',{customerId:'c2',name:'厨房样张号',platform:'小红书'});
 const account=(await workspace()).acquisition.accounts.find(a=>a.customerId==='c2');
 await post('/api/acquisition/prepare-publication',{...point,accountId:account.id});
 const pub=(await workspace()).acquisition.publications.find(p=>p.packId===proofId);
 assert.match(pub.content.body,/计价单位/);
 await post('/api/acquisition/publication',{publicationId:pub.id,url:'https://example.test/quote',publishedAt:'2026-01-01T01:00:00Z',confirmed:true});
 await post('/api/growth-outcomes',{...point,rows:[{...point,publicationId:pub.id,trafficSource:'natural',workFormat:'video',source:'隔离模拟回放',start:'2026-01-01',end:'2026-01-07',criteria:'同一人只记一次',metrics:{views:200,likes:15,proofRequests:3,inquiries:3,qualifiedLeads:1,appointments:1,visits:0,orders:0}}]});
 await page.reload();await page.locator('#cm-workbench h1').waitFor();await open();
 await page.locator('#cm-content-home [data-cm-business]').selectOption('c2');await page.locator('#content-tab-ideas').click();
 await problemCard.getByRole('button',{name:/采用：逐项演示/}).waitFor();
 assert.match((await fields(proofId)).shots,/摊开脱敏报价样张/);
 assert.match((await fields(proofId)).script,/计价单位/);
 assert.doesNotMatch(fs.readFileSync(path.join(dir,'data/topic-model-requests.jsonl'),'utf8'),/内部备注不可公开/);
 await problemCard.getByText('查看作品与真实反馈',{exact:true}).click();
 await problemCard.getByText(/主动索看依据 3 人/).waitFor();
 await problemCard.getByText(/有效客资 1 人 · 预约 1 人 · 到店 0 人 · 归因订单 0 笔/).waitFor();
 await submit(problemCard.getByRole('button',{name:'采用到下次选题'}),'creator-memory');
 const learned=(await customer()).creatorMemories[0];
 assert.match(learned.text,/已有预约/);assert.match(learned.source,/自然流量.*实际到店人数（去重） 0/);
 await problemCard.getByText('已采用为待验证假设',{exact:true}).waitFor();
 const approvalPanel=problemCard.locator('[data-cm-detail*=":problem-review:"]');
 for(const learning of [null,'下次核对读者最想看哪一项']){
   if(!await approvalPanel.evaluate(el=>el.open))await approvalPanel.locator('summary').first().click();
   if(learning)await confirm.locator('[name=learning]').fill(learning);
   await confirm.locator('[name=confirmed]').check();
   await submit(confirm.getByRole('button',{name:'保存核对，准备创作'}),'problem-observation');
   assert.equal((await customer()).topicBoard.find(t=>t.packId===proofId).sourceCurrent,true);
   await problemCard.getByText('已采用为待验证假设',{exact:true}).waitFor();
 }
 if(await approvalPanel.evaluate(el=>el.open))await approvalPanel.locator('summary').first().click();
 await page.locator('#toast').waitFor({state:'hidden'});
 for(const width of [390,1280]){
   await page.setViewportSize({width,height:950});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'proof overflow '+width);
   await page.setViewportSize({width,height:2450});
   await page.evaluate(()=>window.scrollTo(0,0));
   await problemCard.screenshot({path:path.join(output,'problem-choices-'+width+'.png')});
 }
 await panel.getByText('管理观察记录与归档问题',{exact:true}).click();
 const source=(await customer()).observationNotes.find(n=>n.kind==='answer');
 await submit(panel.locator('form[data-id="'+source.id+'"]').getByRole('button',{name:'停用记录'}),'problem-observation');
 await problemCard.getByText(/待重新核对/).first().waitFor();
 assert.equal((await customer()).topicBoard.find(t=>t.packId===proofId).sourceCurrent,false);
 await problemCard.getByText(/依据已变，暂停复用/).waitFor();
 assert.match((await fields(proofId)).script,/计价单位/);
 assert.deepEqual(errors,[]);console.log('PASS: observation notes, real-source review, editable stable problem, source-linked topic and generated draft, persistence, business isolation, 320–1440 layout, failure preservation, guide, team action, demo, adoption and revocation; no external platform or model calls');
}catch(error){console.error(error);await page?.screenshot({path:path.join(output,'problem-observation-failure.png'),fullPage:true}).catch(()=>{});throw error;}finally{server?.kill('SIGTERM');await browser?.close();process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});}
