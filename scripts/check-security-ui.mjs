// Isolated browser regression: no production data, platform login or paid model.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {writeWorkspace} from '../lib/workspace.mjs';
const root=fileURLToPath(new URL('..',import.meta.url)),dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-security-ui-'));
let server,browser;
try {
  for(const item of ['index.html','login.html','register.html','css','js','images','vendor'])fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
  fs.symlinkSync(path.join(root,'fonts'),path.join(dir,'fonts'));
  process.chdir(dir);
  writeWorkspace('66445039@qq.com',{seedVersion:999,customers:[{id:'c1',name:'安全回归客户',hunt:'家装',city:'杭州',track:'拓新',pitch:'厨房翻新',packs:[{id:'p1',tier:'侦察档',title:'需求核对',questions:[{ask:'希望调整哪些空间？',why:'核对范围'}],battlefields:[],copies:{},shells:{},gaps:[],next:[]}],drops:[]}],usingId:'c1'});
  process.chdir(root);
  const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
  const origin=`http://127.0.0.1:${port}`;
  server=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,env:{...process.env,PORT:String(port),HARTA_SETUP_PASSWORD:'security-browser-fixture',HARTA_PUBLIC_ORIGIN:'',HARTA_TRUST_PROXY:''},stdio:['ignore','pipe','pipe']});
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw new Error('Test server exited');})]);
  const chrome=process.env.HARTA_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
  const context=await browser.newContext({extraHTTPHeaders:{origin},viewport:{width:1440,height:1000}}),anon=await browser.newContext({extraHTTPHeaders:{origin}});
  assert.equal((await context.request.post(origin+'/api/login',{data:{email:'66445039@qq.com',password:'security-browser-fixture'}})).status(),200);
  const invite=await (await context.request.post(origin+'/api/whitelist',{data:{email:'other+review@example.test'}})).json();
  const other=await browser.newContext({extraHTTPHeaders:{origin}});assert.equal((await other.request.post(origin+'/api/register',{data:{email:'other+review@example.test',password:'other-browser-fixture',activationCode:invite.activationCode}})).status(),200);
  assert.equal((await other.request.get(origin+'/api/reports/p1/preview')).status(),404);
  assert.equal((await other.request.post(origin+'/api/reports/p1/share',{data:{enabled:true}})).status(),404);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator('.rail-more > summary').click();await page.locator('[data-nav=pack]').click();
  await page.locator('#pack-list [data-using=c1]').click();
  await page.locator('#pack-share-create').waitFor({state:'visible'});
  await page.evaluate(()=>{window.showSaveFilePicker=undefined;});
  for(const [format,magic] of [['pdf','25504446'],['docx','504b0304']]){
    const button=page.locator(`#pack-export-${format}`);await button.waitFor({state:'visible'});
    const event=page.waitForEvent('download');await button.click();const download=await event;
    assert.equal(fs.readFileSync(await download.path()).subarray(0,4).toString('hex'),magic,`${format} 下载内容应为实际文件`);
  }
  assert.equal((await context.request.get(origin+'/api/reports/p1/preview')).status(),200);
  assert.equal((await anon.request.get(origin+'/api/reports/p1/preview')).status(),401);
  await page.locator('#pack-share-create').click();await page.locator('#pack-share-link').waitFor({state:'visible'});
  const shared=await page.locator('#pack-share-link').getAttribute('href');assert.match(shared,/^\/p\/[a-f0-9]{32}$/);
  assert.equal((await anon.request.get(origin+shared)).status(),200);
  await page.locator('#pack-share-revoke').click();await page.locator('#pack-share-link').waitFor({state:'hidden'});
  assert.equal((await anon.request.get(origin+shared)).status(),404);
  for(const format of ['pdf','docx'])assert.equal((await context.request.get(origin+`/api/reports/p1/export/${format}`)).status(),200);
  await page.locator('.rail-more > summary').click();await page.locator('[data-nav=customers]').click();await page.getByText('按原合作分类查看（选用）',{exact:true}).click();await page.locator('[data-stage-filter=new]').click();await page.locator('#customer-stage-add').click();
  await page.locator('.customer-evidence > summary').click();
  let uploads=0;page.on('request',r=>{if(r.url().endsWith('/api/materials/analyze'))uploads++;});
  if(process.env.HARTA_E2E_PUBLIC_PAGE){await page.locator('#material-link').fill(process.env.HARTA_E2E_PUBLIC_PAGE);await page.locator('#add-material-link').click();}
  await page.locator('#material-files').setInputFiles({name:'fixture.txt',mimeType:'text/plain',buffer:Buffer.from('用户提供的厨房翻新业务资料；只讨论已经核实的信息。')});
  await page.locator('#analyze-materials').click();assert.equal(uploads,0);
  await page.locator('#material-external-consent').check();
  const response=page.waitForResponse(r=>r.url().endsWith('/api/materials/analyze'));
  await page.locator('#analyze-materials').click();const result=await response;assert.equal(result.status(),200);
  const parsed=await result.json();assert.equal(parsed.sources[0].kind,'文本');assert.equal(uploads,1);
  if(process.env.HARTA_E2E_PUBLIC_PAGE){const pageSource=parsed.sources.find(source=>source.kind==='网页'),length=Number(pageSource?.note?.match(/已读取网页正文 (\d+) 字/)?.[1] || 0);assert.ok(length>=80,`公开网页读取失败：${pageSource?.note || '无来源'}`);}
  await page.locator('#material-analysis').waitFor({state:'visible'});
  await page.locator('#material-external-consent').check();
  await page.locator('#material-files').setInputFiles({name:'second.txt',mimeType:'text/plain',buffer:Buffer.from('新的资料')});
  assert.equal(await page.locator('#material-external-consent').isChecked(),false);
  const originalBase = 'https://model-a.example.test/v1', nextBase = 'https://model-b.example.test/v1';
  assert.equal((await context.request.post(origin+'/api/llm', {data:{id:'custom',baseUrl:originalBase,apiKey:'fixture-first-key'}})).status(),200);
  await page.reload();
  if (!await page.locator('[data-nav=settings]').isVisible()) await page.locator('.rail-more > summary').click();
  await page.locator('[data-nav=settings]').click();
  const fold = page.locator('[data-llm-fold=custom]');
  await fold.waitFor({state:'visible'});
  if (await fold.getAttribute('aria-expanded') === 'false') await fold.click();
  const base = page.locator('[data-llm-base=custom]');
  await base.fill(nextBase);
  const rekey = page.locator('[data-llm-rekey=custom]');
  await rekey.getByLabel('新地址的 API Key').fill('fixture-second-key');
  const before = await (await context.request.get(origin+'/api/llm')).json();
  assert.equal(before.providers.custom.baseUrl, originalBase);
  const saved = page.waitForResponse(r => r.url() === origin+'/api/llm' && r.request().method() === 'POST');
  await rekey.getByRole('button',{name:'保存地址和密钥'}).click();
  assert.equal((await saved).status(),200);
  const after = await (await context.request.get(origin+'/api/llm')).json();
  assert.equal(after.providers.custom.baseUrl,nextBase);
  assert.equal(JSON.stringify(after).includes('fixture-second-key'),false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'passed',checks:['authenticated preview','explicit share/revoke','anonymous isolation','PDF/Word export','upload consent','isolated text parsing','consent reset on new files','atomic endpoint and key update'],paidRequests:0},null,2));
} finally {
  process.chdir(root);await browser?.close();if(server&&server.exitCode===null){server.kill();await once(server,'exit');}fs.rmSync(dir,{recursive:true,force:true});
}
