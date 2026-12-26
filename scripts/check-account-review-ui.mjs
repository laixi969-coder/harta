// End-to-end review suggestions, explicit adoption, and stale-draft protection.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {writeWorkspace,readWorkspace} from '../lib/workspace.mjs';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('..',import.meta.url));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-review-ui-'));
const output=process.env.HARTA_PROOF_DIR||path.join(root,'output/axon-ui');fs.mkdirSync(output,{recursive:true});
let server,browser,page;
try{
  for(const item of ['index.html','login.html','register.html','css','js','images','vendor'])fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
  const previous=process.cwd();process.chdir(dir);writeWorkspace('66445039@qq.com',{seedVersion:999,customers:[{id:'c1',name:'复盘建议验收',pitch:'厨房设计',hunt:'家装',drops:[],packs:[]}],usingId:'c1'});process.chdir(previous);
  const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));const origin=`http://127.0.0.1:${port}`;
  server=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,env:{...process.env,PORT:String(port),HARTA_SETUP_PASSWORD:'isolated-review-password',HARTA_PUBLIC_ORIGIN:'',HARTA_TRUST_PROXY:''},stdio:['ignore','pipe','pipe']});await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Test server exited');})]);
  const chrome=process.env.HARTA_E2E_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});const context=await browser.newContext({timezoneId:'Asia/Shanghai',extraHTTPHeaders:{origin},viewport:{width:1440,height:1000},reducedMotion:'reduce'});page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',route=>route.abort());
  const post=async(url,data)=>{const r=await context.request.post(origin+url,{data});assert.ok(r.ok(),await r.text());return r.json();};
  const workspace=async()=>{const r=await context.request.get(origin+'/api/acquisition');return (await r.json()).workspace;};
  await post('/api/login',{email:'66445039@qq.com',password:'isolated-review-password'});
  await post('/api/acquisition/account',{customerId:'c1',name:'厨房账号',platform:'抖音'});const accountId=(await workspace()).acquisition.accounts[0].id;
  const contextFields={trafficSource:'natural',workFormat:'video',offer:'厨房设计'};
  async function fillContext(form) {
    const fields=form.locator('.outcome-context');
    if(!await fields.evaluate(el=>el.open))await fields.locator('summary').click();
    await fields.locator('[name=trafficSource]').selectOption(contextFields.trafficSource);
    await fields.locator('[name=workFormat]').selectOption(contextFields.workFormat);
    await fields.locator('[name=offer]').fill(contextFields.offer);
  }
  for(const [index,title,views,leads] of [[1,'高流量作品',1000,1],[2,'高客资作品',200,5]]){
    await post('/api/owned-publication',{customerId:'c1',accountId,title,goal:'sales',body:'仅提供厨房设计建议',url:`https://www.douyin.com/video/1234500${index}`,publishedAt:'2026-01-01T12:00:00Z',confirmed:true});
    const publication=(await workspace()).acquisition.publications.find(p=>p.content.title===title);
    await post('/api/owned-publication-outcome',{...contextFields,customerId:'c1',publicationId:publication.id,start:'2026-01-01',end:'2026-01-07',source:'隔离后台样本',criteria:'按联系人去重',metrics:{views,qualifiedLeads:leads}});
  }
  process.chdir(dir);const evidenceSpace=readWorkspace('66445039@qq.com'),reviewCustomer=evidenceSpace.customers.find(c=>c.id==='c1'),tagged=reviewCustomer.accountReviewOutcomes.find(r=>r.content.title==='高流量作品');tagged.contentJob='divert';tagged.creatorPack={id:'confirmed-play',name:'人工确认打法',version:1,attribution:'user-confirmed'};writeWorkspace('66445039@qq.com',evidenceSpace);process.chdir(previous);
  await page.goto(origin,{waitUntil:'domcontentloaded'});await page.locator('#cm-workbench h1').waitFor();await page.locator('[data-nav=content-home]').click();await page.getByRole('tab',{name:'获客分析',exact:true}).click();
  const gap=page.getByRole('region',{name:'复盘待核实'});
  await gap.getByText(/待补.*归因订单数/).waitFor();
  await gap.getByRole('button',{name:'补录这篇效果'}).click();
  const target=page.locator('[data-cm-form=owned-outcome] [name=start]:focus');
  assert.equal(await target.count(),1,'补录直接定位到对应作品的统计表单');
  await target.locator('xpath=ancestor::details[1]/summary').click();
  const audience=page.locator(`[data-cm-detail="c1:audience-${accountId}"]`);await audience.locator('summary').click();const audienceForm=audience.locator('[data-cm-form=account-audience]');await audienceForm.locator('[name=followers]').fill('100');await audienceForm.locator('[name=observedAt]').fill('2026-01-01');await audienceForm.locator('[name=source]').fill('后台记录');await page.locator('.account-audience').screenshot({path:path.join(output,'account-audience.png')});await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'账号粉丝手机布局不能横向溢出');await page.setViewportSize({width:1440,height:1000});
  let releaseAudience,requestedAudience;const audienceGate=new Promise(resolve=>releaseAudience=resolve),audienceStarted=new Promise(resolve=>requestedAudience=resolve);await page.route('**/api/account-audience',async route=>{requestedAudience();await audienceGate;await route.continue();},{times:1});const firstAudience=page.waitForResponse(r=>r.url().endsWith('/api/account-audience'));await audienceForm.getByRole('button',{name:'保存粉丝快照'}).click();await audienceStarted;await audienceForm.locator('[name=followers]').fill('120');releaseAudience();assert.equal((await firstAudience).status(),200);assert.equal(await audienceForm.locator('[name=followers]').inputValue(),'120');assert.equal(await audienceForm.locator('[name=baseRevision]').inputValue(),'1');
  await audienceForm.locator('[name=observedAt]').fill('2026-01-08');const secondAudience=page.waitForResponse(r=>r.url().endsWith('/api/account-audience'));await audienceForm.getByRole('button',{name:'保存粉丝快照'}).click();assert.equal((await secondAudience).status(),200);await page.getByText('相对 2026-01-01 的记录 +20；日期与来源由用户核对，不归因到单篇作品。').waitFor();assert.deepEqual((await workspace()).customers[0].accountAudience.map(r=>r.followers),[100,120]);await page.reload();await page.locator('#cm-workbench h1').waitFor();await page.locator('[data-nav=content-home]').click();await page.getByRole('tab',{name:'获客分析',exact:true}).click();await page.getByText('相对 2026-01-01 的记录 +20；日期与来源由用户核对，不归因到单篇作品。').waitFor();
  await page.getByText(/内容任务：引流/).first().waitFor();
  await page.getByText(/打法：人工确认打法 v1（人工确认）/).first().waitFor();
  await audience.locator('summary').click();assert.equal(await audienceForm.locator('[name=baseRevision]').inputValue(),'2');await post('/api/account-audience',{customerId:'c1',accountId,followers:125,observedAt:'2026-01-09',source:'另一窗口记录',baseRevision:2});
  const memory=page.locator('[data-cm-form=account-review-memory]');await memory.locator('..').locator('summary').first().click();
  // A pristine form must follow refreshed evidence; hidden input .value also
  // changes its defaultValue, so that attribute cannot restore the new basis.
  {
    const p=(await workspace()).acquisition.publications.find(p=>p.content.title==='高流量作品');
    const card=page.locator(`[data-cm-detail="c1:owned-${p.id}"]`);await card.locator('summary').first().click();await card.getByText('记录 / 更新效果',{exact:true}).click();
    const f=card.locator('[data-cm-form=owned-outcome]');await f.locator('[name=start]').fill('2026-01-01');await f.locator('[name=end]').fill('2026-01-07');await f.locator('[name=source]').fill('空白表单期间更新');await f.locator('[name=criteria]').fill('按联系人去重');await f.locator('[name=metric-views]').fill('1100');await f.locator('[name=metric-qualifiedLeads]').fill('1');
    await fillContext(f);
    const updated=page.waitForResponse(r=>r.url().endsWith('/api/owned-publication-outcome'));await f.locator('[type=submit]').click();assert.ok((await updated).ok());await card.getByText(/最新记录：.*阅读 \/ 播放 1100/).waitFor();
    assert.equal(await memory.locator('[name=text]').inputValue(),'');assert.equal(JSON.parse(await memory.locator('[name=basis]').inputValue())[4].find(r=>r[0]===p.id)[2],1100,'Pristine form uses the refreshed comparison');
    assert.equal(await audienceForm.locator('[name=baseRevision]').inputValue(),'3','空白粉丝表单应采用最新版本');
    await card.locator('summary').first().click();
  }
  await memory.locator('.cm-review-suggestions summary').click();
  const dual=memory.locator('article').filter({has:page.getByRole('heading',{name:'流量与客资分开看'})});
  await dual.getByRole('button',{name:'填入此建议（替换输入框）'}).click();
  const proposed=await memory.locator('[name=text]').inputValue();assert.ok(proposed.includes('不用总播放量代替获客效果'));
  const review=page.locator('#content-review');await review.locator('[data-cm=review-window][data-id="7"]').click();await review.getByText('所选时间内没有符合条件的对照；可查看全部记录。').waitFor();assert.equal(await review.locator('[data-cm=review-window][data-id="7"]').getAttribute('aria-pressed'),'true');await review.locator('[data-cm=review-window][data-id="all"]').click();assert.equal(await memory.locator('[name=text]').inputValue(),proposed,'筛选对照后保留未保存的复盘假设');
  assert.equal(((await workspace()).customers[0].creatorMemories||[]).length,0,'Choosing a suggestion is not adoption');
  const basis=await memory.locator('[name=basis]').inputValue();
  await audienceForm.locator('[name=followers]').fill('130');await audienceForm.locator('[name=observedAt]').fill('2026-01-10');await audienceForm.locator('[name=source]').fill('本窗口待核对');await post('/api/account-audience',{customerId:'c1',accountId,followers:126,observedAt:'2026-01-10',source:'另一窗口更新',baseRevision:3});
  // Saving another outcome refreshes the workspace while preserving the unsaved hypothesis.
  const publication=(await workspace()).acquisition.publications.find(p=>p.content.title==='高流量作品');
  const card=page.locator(`[data-cm-detail="c1:owned-${publication.id}"]`);await card.locator('summary').first().click();
  await card.getByText('记录 / 更新效果',{exact:true}).click();const outcome=card.locator('[data-cm-form=owned-outcome]');
  await outcome.locator('[name=start]').fill('2026-01-01');await outcome.locator('[name=end]').fill('2026-01-07');await outcome.locator('[name=source]').fill('更新后台样本');await outcome.locator('[name=criteria]').fill('按联系人去重');await outcome.locator('[name=metric-views]').fill('1200');await outcome.locator('[name=metric-qualifiedLeads]').fill('1');
  await fillContext(outcome);
  const changed=page.waitForResponse(r=>r.url().endsWith('/api/owned-publication-outcome'));await outcome.locator('[type=submit]').click();assert.ok((await changed).ok());await card.getByText(/最新记录：.*阅读 \/ 播放 1200/).waitFor();
  assert.equal(await audienceForm.locator('[name=baseRevision]').inputValue(),'3');const conflict=page.waitForResponse(r=>r.url().endsWith('/api/account-audience'));await audienceForm.getByRole('button',{name:'保存粉丝快照'}).click();assert.equal((await conflict).status(),400);await audienceForm.getByRole('alert').getByText('该账号粉丝记录已变化，请刷新后核对').waitFor();assert.equal(await audienceForm.locator('[name=followers]').inputValue(),'130');await audienceForm.getByRole('button',{name:'重新载入记录并核对'}).click();await page.waitForFunction(()=>document.querySelector('[data-cm-form=account-audience] [name=baseRevision]')?.value==='4');assert.equal(await audienceForm.locator('[name=followers]').inputValue(),'130');
  assert.equal(await memory.locator('[name=text]').inputValue(),proposed);assert.equal(await memory.locator('[name=basis]').inputValue(),basis);
  await memory.getByRole('button',{name:'采用为创作记忆',exact:true}).click();await memory.getByRole('alert').filter({hasText:'对照数据已变化'}).waitFor();assert.equal(((await workspace()).customers[0].creatorMemories||[]).length,0);
  await memory.getByRole('button',{name:'我已重新核对当前对照'}).click();assert.notEqual(await memory.locator('[name=basis]').inputValue(),basis);
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/account-review-memory'));await memory.getByRole('button',{name:'采用为创作记忆',exact:true}).click();assert.ok((await saved).ok());
  const adopted=(await workspace()).customers[0].creatorMemories[0];assert.equal(adopted.text,proposed);assert.equal(adopted.evidence.rows.find(r=>r.publicationId===publication.id).views,1200);
  await page.locator('[data-cm-detail="c1:account-review-memories"] > summary').click();await page.getByText(/当前证据可用/).waitFor();
  if(!await memory.locator('..').evaluate(el=>el.open))await memory.locator('..').locator('summary').first().click();if(!await memory.locator('.cm-review-suggestions').evaluate(el=>el.open))await memory.locator('.cm-review-suggestions > summary').click();await memory.locator('.cm-review-suggestions').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'account-review-suggestions.png')});
  await post('/api/owned-publication-outcome',{...contextFields,customerId:'c1',publicationId:publication.id,start:'2026-01-01',end:'2026-01-07',source:'再次更新',criteria:'按联系人去重',metrics:{views:1300,qualifiedLeads:1}});
  // The header appears before the workspace response. A fast click must
  // survive startup, including a second choice while the request is pending.
  const {promise:loading,resolve}=Promise.withResolvers();
  await page.route('**/api/workspace',resolve,{times:1});
  await page.reload();
  const delayed=await loading;
  await page.locator('[data-nav=conversations]').click();
  await page.locator('[data-nav=content-home]').click();
  await delayed.continue();
  await page.getByRole('tab',{name:'获客分析',exact:true}).click({timeout:6000});
  await page.locator('[data-cm-detail="c1:account-review-memories"] > summary').click();await page.locator('#content-review').getByText(/对照已变化，暂停用于创作/).waitFor();
  const channelsAccount=page.locator('[data-cm-detail="c1:owned-account"]');if(!await channelsAccount.evaluate(el=>el.open))await channelsAccount.locator('summary').click();const channelsForm=channelsAccount.locator('[data-cm-form=review-account]');await channelsForm.locator('[name=platform]').selectOption('视频号');await channelsForm.locator('[name=name]').fill('验收视频号');const channelsSaved=page.waitForResponse(r=>r.url().endsWith('/api/acquisition/account'));await channelsForm.getByRole('button',{name:'登记账号'}).click();assert.ok((await channelsSaved).ok());
  const channelsImport=page.locator('[data-cm-detail="c1:owned-import"]');if(!await channelsImport.evaluate(el=>el.open))await channelsImport.locator('summary').click();const channelsPost=channelsImport.locator('[data-cm-form=owned-publication]');await channelsPost.locator('[name=accountId]').selectOption({label:'视频号 · 验收视频号'});await channelsPost.locator('[name=title]').fill('验收视频号作品');await channelsPost.locator('[name=url]').fill('https://example.com/channels/post');await channelsPost.locator('[name=publishedAt]').fill('2026-01-01T12:00');await channelsPost.locator('[name=confirmed]').check();const channelsPublished=page.waitForResponse(r=>r.url().endsWith('/api/owned-publication'));await channelsPost.getByRole('button',{name:'登记作品'}).click();assert.ok((await channelsPublished).ok());const channelsPub=(await workspace()).acquisition.publications.find(p=>p.content?.title==='验收视频号作品');assert.equal(channelsPub.platform,'视频号');
  const channelsCard=page.locator(`[data-cm-detail="c1:owned-${channelsPub.id}"]`);if(!await channelsCard.evaluate(el=>el.open))await channelsCard.locator('summary').first().click();await channelsCard.getByText('记录 / 更新效果',{exact:true}).click();const channelsOutcome=channelsCard.locator('[data-cm-form=owned-outcome]');await channelsOutcome.locator('[name=start]').fill('2026-01-01');await channelsOutcome.locator('[name=end]').fill('2026-01-07');await channelsOutcome.locator('[name=source]').fill('隔离后台样本');await channelsOutcome.locator('[name=metric-views]').fill('23');const channelsMeasured=page.waitForResponse(r=>r.url().endsWith('/api/owned-publication-outcome'));await channelsOutcome.getByRole('button',{name:'保存效果记录'}).click();assert.ok((await channelsMeasured).ok());await channelsCard.getByText(/阅读 \/ 播放 23/).waitFor();
  // Import a real file into the isolated server and review the distinct ledger series on mobile.
  await page.setViewportSize({width:390,height:844});
  const ledgerPanel=review.locator('[data-cm-detail="c1:orders-review"]');
  await ledgerPanel.locator('summary').first().click();
  const orderForm=ledgerPanel.locator('[data-cm-form="orders-preview"]');
  await orderForm.locator('[name="shop"]').fill('隔离店');
  const originals=(await workspace()).acquisition.publications.filter(p=>p.platform==='抖音').slice(0,2);
  const csv=['订单号,退款号,日期,金额,作品链接','o1,,2026-01-01,82.50,'+originals[0].url,'o2,,2026-01-02,35,'+originals[1].url,'o1,r1,2026-01-03,2.50,','o3,,2026-01-02,8,'].join('\n');
  await orderForm.locator('[name=file]').setInputFiles({name:'隔离样表.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await orderForm.getByRole('button',{name:'预览订单'}).click();
  await ledgerPanel.getByText(/新增 3 笔订单、1 笔退款/).waitFor();
  await orderForm.locator('[name=source]').fill('修订后的流水.csv');
  assert.equal(await ledgerPanel.getByRole('button',{name:'确认保存流水'}).count(),0,'修改导入来源后须重新显示相应预览');
  await orderForm.locator('[name=file]').setInputFiles({name:'修订后的流水.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await orderForm.getByRole('button',{name:'预览订单'}).click();
  await ledgerPanel.locator('[data-cm-form=orders-import]').getByText(/修订后的流水/).waitFor();
  await ledgerPanel.getByRole('button',{name:'确认保存流水'}).click();
  await ledgerPanel.getByText('按统计窗口对账',{exact:true}).click();
  const periodForm=ledgerPanel.locator('[data-cm-form="orders-window"]');
  await periodForm.locator('[name=start]').fill('2026-01-01');await periodForm.locator('[name=end]').fill('2026-01-07');
  await periodForm.locator('[name=confirmed]').check();await periodForm.getByRole('button',{name:'保存对账窗口'}).click();
  await ledgerPanel.getByText(/2 篇作品，1 行来源待确认/).waitFor();
  await review.locator('[data-review-goal]').selectOption('sales');
  const ledgerGroup=review.locator('article.review-period').filter({hasText:'订单对账'});
  await ledgerGroup.getByText(/同期还有 1 行待确认作品来源/).waitFor();
  await ledgerGroup.getByText('归因订单数 1',{exact:true}).first().waitFor();
  await ledgerGroup.getByText('全部指标与来源',{exact:true}).click();
  const trial=ledgerGroup.locator('.review-experiment');
  await trial.getByText(/下一次试什么 · 归因订单数/).waitFor();
  await trial.getByRole('button',{name:'编辑这条假设'}).click();
  const hypothesis=ledgerGroup.locator('[data-cm-form=account-review-memory] [name=text]');
  await hypothesis.waitFor();
  assert.equal(await hypothesis.inputValue(),await trial.locator('p').innerText());
  assert.equal((await workspace()).customers[0].creatorMemories.length,1,'Editing a test does not save it');
  await ledgerGroup.getByText(/退款金额（元） 2.5/).waitFor();
  assert.equal(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true,'mobile review panel fits its viewport');
  await review.locator('[data-review-goal]').selectOption('spread');
  assert.equal(await review.locator('article.review-period').count(),0);
  await review.getByRole('button',{name:'导入作品效果',exact:true}).click();
  assert.equal(await review.locator('[data-cm-detail="c1:owned-csv"]').getAttribute('open'),'');
  for(const [id,title,views,qualifiedLeads] of [[3,'柜门卡住先量哪一处',800,4],[4,'厨房多出多少收纳空间',1500,0]]){
    await post('/api/owned-publication',{customerId:'c1',accountId,title,goal:'leads',url:'https://www.douyin.com/video/1234500'+id,publishedAt:'2026-01-09T12:00:00Z',confirmed:true});
    const pub=(await workspace()).acquisition.publications.find(p=>p.content.title===title);
    await post('/api/owned-publication-outcome',{...contextFields,customerId:'c1',publicationId:pub.id,start:'2026-01-09',end:'2026-01-15',
      source:'隔离后台样本',criteria:'按联系人去重',metrics:{views,qualifiedLeads,...(id===3?{cost:0}:{})}});
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.reload();await page.locator('#cm-workbench h1').waitFor();
  await page.locator('[data-nav=account-review]').click();
  const decision=page.getByRole('region',{name:'作品对照与下一步'});
  const chart=decision.locator('[data-measure]:visible');
  await chart.getByText('4 人',{exact:true}).waitFor();
  assert.match(await chart.innerText(),/制作成本 0 元/);
  assert.match(await chart.innerText(),/制作成本 未记/);
  await decision.getByRole('heading',{name:'播放和有效客资的领先作品不同'}).waitFor();
  await decision.screenshot({path:path.join(output,'account-decision.png')});
  await decision.getByRole('button',{name:'阅读 / 播放'}).press('Enter');
  await chart.getByText('1,500 次',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await decision.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
  await decision.screenshot({path:path.join(output,'account-decision-mobile.png')});
  await decision.getByRole('button',{name:'编辑下次试验'}).click();
  const draft=review.locator('[data-cm-form=account-review-memory] [name=text]:focus');
  assert.equal(await draft.inputValue(),await decision.locator('aside p').innerText());
  assert.equal((await workspace()).customers[0].creatorMemories.length,1,'顶部试验只填写草稿，不自动采用');
  assert.deepEqual(errors,[]);console.log('PASS: audience snapshots and concurrent edits, review-window filtering, distinct reach/lead suggestions, explicit adoption, stale evidence and memory invalidation, order CSV preview, refund reconciliation and mobile goal comparisons');
}catch(error){console.error(error.message);if(page)await page.screenshot({path:path.join(output,'review-failure.png'),fullPage:true}).catch(()=>{});throw error;}
finally{server?.kill('SIGTERM');await browser?.close();fs.rmSync(dir,{recursive:true,force:true});}
