// Isolated browser acceptance: synthetic CSV only; no platform requests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readWorkspace,writeWorkspace} from '../lib/workspace.mjs';
const root=fileURLToPath(new URL('..',import.meta.url)),dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-signal-csv-'));
for(const item of ['index.html','login.html','register.html','css','js','images','vendor'])fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
const original=process.cwd();process.chdir(dir);const email='66445039@qq.com';writeWorkspace(email,{seedVersion:999,customers:[{id:'c1',name:'测试业务',hunt:'家装',pitch:'厨房翻新',drops:[],packs:[]}],usingId:'c1'});
const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
const proc=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,env:{...process.env,PORT:String(port),HARTA_SETUP_PASSWORD:'fixture-password-123',HARTA_PUBLIC_ORIGIN:'',HARTA_TRUST_PROXY:''},stdio:['ignore','pipe','pipe']});proc.stdout.resume();proc.stderr.resume();let browser;
try {
 await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('测试服务启动失败');})]);const origin=`http://127.0.0.1:${port}`;
 const chrome=process.env.HARTA_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});const context=await browser.newContext({extraHTTPHeaders:{origin},viewport:{width:1440,height:1000}});
 assert.equal((await context.request.post(origin+'/api/login',{data:{email,password:'fixture-password-123'}})).status(),200);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/');await page.locator('#cm-workbench').getByRole('heading',{name:'今日',exact:true}).waitFor();await page.locator('[data-nav=content-home]').click();await page.locator('[data-content-tab=ideas]').click();const initialPool=page.waitForResponse(r=>r.url().endsWith('/api/topic-pool'));await page.getByRole('button',{name:'查看 / 更新需求选题'}).click();assert.equal((await initialPool).status(),200);await page.locator('[data-nav=prospecting]').click();await page.locator('#cm-opportunities [data-acq-page=discover]').click();await page.locator('.cm-acquisition-more > summary').click();await page.getByRole('button',{name:'录入真实需求'}).click();
 const details=page.locator('[data-persist=signal-csv-import]');await details.locator(':scope > summary').click();let form=page.locator('[data-acq-form=signal-csv-preview]');await form.locator('[name=source]').fill('手工导出评论');await form.locator('[name=csv]').fill('平台,需求原文,原始链接\n小红书,请问怎么收费,javascript:bad');await form.getByRole('button',{name:'预览需求'}).click();let preview=page.locator('[aria-label="需求 CSV 预览"]');await preview.getByText(/原始链接无效/).waitFor();assert.equal(await preview.getByRole('button',{name:'确认导入需求'}).count(),0);assert.equal((readWorkspace(email).acquisition?.signals||[]).length,0);
 form=page.locator('[data-acq-form=signal-csv-preview]');await form.locator('[name=source]').fill('手工导出评论');const csv='平台,需求原文,原始链接,昵称,用户ID,评论ID,作者回复\n小红书,"想做厨房，怎么收费？",https://www.xiaohongshu.com/explore/abc123,访客甲,00123,r1,否\n抖音,这是作者回复,https://www.douyin.com/video/123456,作者,author,r2,是\n小红书,厨房报价多少？,https://www.xiaohongshu.com/explore/def456,访客乙,00234,r3,否';await form.locator('[name=csv]').fill(csv);await form.getByRole('button',{name:'预览需求'}).click();preview=page.locator('[aria-label="需求 CSV 预览"]');await preview.getByText('想做厨房，怎么收费？').waitFor();await preview.getByText(/作者回复，将排除/).waitFor();await preview.locator('[name=confirmed]').check();const response=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/import'));await preview.getByRole('button',{name:'确认导入需求'}).click();assert.equal((await response).status(),200);
 let data=readWorkspace(email).acquisition;assert.equal(data.signals.length,3);assert.equal(data.leads.length,0);assert.equal(data.signals.find(s=>s.recordId==='r1').authorId,'00123');assert.equal(data.signals.find(s=>s.recordId==='r2').status,'excluded');
 if(!(await details.evaluate(el=>el.open)))await details.locator(':scope > summary').click();form=page.locator('[data-acq-form=signal-csv-preview]');await form.locator('[name=source]').fill('再次导入评论');await form.locator('[name=csv]').fill(csv);await form.getByRole('button',{name:'预览需求'}).click();preview=page.locator('[aria-label="需求 CSV 预览"]');await preview.locator('[name=confirmed]').check();const duplicate=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/import'));await preview.getByRole('button',{name:'确认导入需求'}).click();assert.equal((await duplicate).status(),200);data=readWorkspace(email).acquisition;assert.equal(data.signals.length,3);assert.equal(data.tasks.at(-1).coverage.duplicate,3);assert.equal(data.leads.length,0);
 const clusterRequest=page.waitForResponse(r=>r.url().endsWith('/api/pain-clusters'));await page.locator('[data-acq-action=pains-run]').click();assert.equal((await clusterRequest).status(),200);let evidence=readWorkspace(email).customers[0].painClusters;assert.equal(evidence.total,2);assert.ok(evidence.clusters.length>0);const calibration=await context.request.post(origin+'/api/hunt-calibration',{data:{customerId:'c1'}});assert.equal(calibration.status(),200);assert.ok(readWorkspace(email).customers[0].huntCalibration.evidence);const rejected=page.locator('article.acq-signal').filter({hasText:'厨房报价多少？'});await rejected.locator('summary').filter({hasText:'核实或排除'}).click();await rejected.locator('[name=note]').fill('不是可服务的需求');const exclusion=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/review'));await rejected.getByRole('button',{name:'排除此需求'}).click();assert.equal((await exclusion).status(),200);evidence=readWorkspace(email).customers[0].painClusters;assert.match(evidence.staleReason,/重新归集/);assert.match(readWorkspace(email).customers[0].huntCalibration.staleReason,/重新校准/);await page.getByText(/旧结果仅作历史查看，不再进入选题池/).waitFor();
 const card=page.locator('article.acq-signal').filter({hasText:'想做厨房，怎么收费？'});await card.locator('summary').filter({hasText:'核实或排除'}).click();await card.locator('summary').filter({hasText:'提炼为内容选题'}).click();const topicForm=card.locator('[data-acq-form=signal-topic]');await topicForm.locator('[name=topic]').fill('厨房翻新报价要看哪些项目');await topicForm.locator('[name=confirmed]').check();const topicSaved=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/demand-topic'));await topicForm.getByRole('button',{name:'保存到需求选题'}).click();assert.equal((await topicSaved).status(),200);let topicSpace=readWorkspace(email);assert.equal(topicSpace.acquisition.leads.length,0);assert.equal(topicSpace.customers[0].demandTopics[0].title,'厨房翻新报价要看哪些项目');assert.ok(!JSON.stringify(topicSpace.customers[0].demandTopics).includes('访客甲'));await card.locator('[name=note]').fill('已核对原文与服务范围');const review=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/review'));await card.getByRole('button',{name:'确认值得跟进'}).click();assert.equal((await review).status(),200);data=readWorkspace(email).acquisition;assert.equal(data.leads.length,1);assert.equal(data.leads[0].authorId,'00123');await page.locator('[data-nav=content-home]').click();await page.locator('[data-content-tab=ideas]').click();await page.locator('#cm-content-home').getByText(/旧归集已暂停进入选题池/).waitFor();assert.equal(await page.locator('#cm-content-home [data-cm=topic-status]').count(),0,'旧选题缓存未清除');const poolRequest=page.waitForResponse(r=>r.url().endsWith('/api/topic-pool'));await page.getByRole('button',{name:'查看 / 更新需求选题'}).click();const poolResult=await poolRequest;assert.equal(poolResult.status(),200);assert.equal((await poolResult.json()).pool.sources.痛点,0);const candidate=page.locator('#cm-content-home article.cm-row').filter({hasText:'厨房翻新报价要看哪些项目'});await candidate.waitFor();const adopted=page.waitForResponse(r=>r.url().endsWith('/api/topic-decide'));await candidate.getByRole('button',{name:'采用并创作'}).click();assert.equal((await adopted).status(),200);topicSpace=readWorkspace(email);assert.match(topicSpace.customers[0].growthDirection,/厨房翻新报价要看哪些项目/);assert.doesNotMatch(topicSpace.customers[0].growthDirection,/访客甲|00123/);await page.locator('#cm-content-scope').getByText(/旧归集已暂停进入选题池/).waitFor({state:'attached'});assert.deepEqual(errors,[]);
 // The archive review form and the CSV import form have independent submit handlers.
 const at=new Date(Date.now()-60000).toISOString();
 const work={id:'xhs:post123',nativeId:'post123',platform:'xiaohongshu',source:'live',
   url:'https://www.xiaohongshu.com/explore/post123',title:'厨房报价',authorId:'publisher',type:'image',publishedAt:at};
 const comment={id:'xhs:raw123',source:'live',noteId:work.id,authorId:'buyer',author:'访客',
   body:'杭州，我也想换滑轨，周末能上门吗？',createdAt:at};
 const remote={...comment,id:'xhs:raw124',authorId:'remote',body:'宁波想换滑轨，明天能上门吗？'};
 assert.equal((await context.request.post(origin+'/api/acquisition/openfind-import',{data:{
   customerId:'c1',source:'评论研究用途',kind:'snapshot',data:{notes:[work],comments:[remote,comment]}
 }})).status(),200);
 await page.reload();
 await page.locator('#cm-workbench h1').waitFor();
 await page.locator('[data-nav=prospecting]').click();
 const queue=page.locator('#cm-opportunities');
 await queue.locator('summary').filter({hasText:'承接范围'}).first().click();
 const scope=queue.locator('[data-cm-form=business-scope]');
 await scope.locator('[name=areas]').fill('杭州');
 await scope.locator('[name=services]').fill('换滑轨');
 const scopeSaved=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/commerce'));
 await scope.getByRole('button',{name:'保存承接范围'}).click();
 assert.equal((await scopeSaved).status(),200);
 await queue.locator('[data-candidate]').filter({hasText:comment.body}).getByText(/项目「换滑轨」.*地区「杭州」/).waitFor();
 assert.equal(await queue.locator('[data-candidate]').filter({hasText:remote.body}).count(),0);
 await queue.locator('[data-cm=hub-tab][data-id=review]').click();
 await queue.locator('[data-candidate]').filter({hasText:remote.body}).getByText(/宁波.*服务地区.*杭州/).waitFor();
 await page.locator('#cm-opportunities [data-acq-page=discover]').click();
 await page.locator('.cm-acquisition-more > summary').click();
 await page.locator('#cm-openfind [data-cm=go-prospecting-archive]').click();
 await page.locator('#cm-tab-needs').click();
 const archive=page.locator('#cm-prospecting article.cm-comment').filter({hasText:comment.body});
 await archive.locator('summary').filter({hasText:'核实或排除'}).click();
 const archiveForm=archive.locator('[data-cm-form=review]');
 await archiveForm.locator('[name=note]').fill('已核实，只做客户跟进');
 await archiveForm.locator('[name=researchUse]').selectOption('exclude');
 await archiveForm.locator('[name=action]').selectOption('confirm');
 const submitted=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/review'));
 await archiveForm.getByRole('button',{name:'保存核实结果'}).click();
 assert.equal((await submitted).status(),200);
 const saved=readWorkspace(email).acquisition.signals.find(s=>s.authorId==='buyer');
 assert.equal(saved.status,'confirmed');
 assert.ok(saved.leadId);
 assert.equal(saved.researchUse,'exclude');
 await archive.getByText('已保存',{exact:true}).waitFor();
 assert.equal(await archive.locator('[data-cm-form=demand-topic]').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: CSV preview, deduplication, author filtering, topic adoption and independent research use on archived comments');
} finally {await browser?.close();if(proc.exitCode===null&&proc.signalCode===null){proc.kill();await once(proc,'exit').catch(()=>{});}process.chdir(original);fs.rmSync(dir,{recursive:true,force:true});}
