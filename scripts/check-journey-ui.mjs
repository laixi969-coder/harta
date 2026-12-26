// Isolated browser acceptance. Uses only temporary data; never edits a real workspace.
// HARTA_PLAYWRIGHT_MODULE may point to an existing Playwright installation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { SEED_VERSION } from '../lib/pitch-seed.mjs';
import { readWorkspace, writeWorkspace } from '../lib/workspace.mjs';
const { chromium } = await import(process.env.HARTA_PLAYWRIGHT_MODULE || 'playwright-core');
const root=fileURLToPath(new URL('..',import.meta.url));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-journey-browser-'));
const output=process.env.HARTA_UI_OUTPUT || path.join(os.tmpdir(),'harta-commerce-previews');fs.mkdirSync(output,{recursive:true});
let server,browser,currentPage;
try {
  for(const item of ['index.html','login.html','register.html','css','js','images','vendor'])fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
  const previous=process.cwd();process.chdir(dir);
  writeWorkspace('66445039@qq.com',{seedVersion:SEED_VERSION,customers:[],ledger:[],contentStates:{},feedback:{}});
  process.chdir(previous);
  const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
  const origin=`http://127.0.0.1:${port}`;
  server=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,env:{...process.env,PORT:String(port),HARTA_SETUP_PASSWORD:'browser-only-fixture-password',HARTA_PUBLIC_ORIGIN:'',HARTA_TRUST_PROXY:'',HARTA_BRAVE_API_KEY:'',HARTA_SEARXNG_URL:''},stdio:['ignore','pipe','pipe']});
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw new Error('Server exited');})]);
  const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
  const context=await browser.newContext({extraHTTPHeaders:{origin},viewport:{width:1440,height:1100},reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];currentPage=page;page.on('response',async response=>{if(response.url().includes('/api/acquisition')&&response.status()>=400)console.log('Acquisition error',await response.text());});page.on('pageerror',error=>{errors.push(error.message);console.log('PAGE ERROR',error.stack);});
  assert.equal((await context.request.get(`${origin}/api/acquisition`)).status(),401);
  const login=await context.request.post(`${origin}/api/login`,{data:{email:'66445039@qq.com',password:'browser-only-fixture-password'}});assert.equal(login.status(),200);
  await page.goto(origin);
  const start=page.locator('#cm-workbench [data-cm-form=business]');
  await start.waitFor();
  assert.equal(await page.locator('#cm-workbench h1').innerText(),'添加业务');
  await page.screenshot({path:path.join(output,'onboarding-desktop.png'),fullPage:true});
  await start.locator('[name=name]').fill('杭州厨房翻新');
  await start.locator('[name=pitch]').fill('帮助杭州家庭改造老旧厨房，先核对需求，再安排报价。');
  await start.locator('[type=submit]').click();
  const overview=page.locator('#cm-workbench');
  await overview.getByRole('button',{name:'找第一条需求',exact:true}).waitFor();
  await overview.getByRole('button',{name:'做第一篇内容',exact:true}).click();
  await page.locator('#cm-content-scope [data-cm-form=generate]').waitFor();
  assert.equal(await page.locator('#customer-journey').isVisible(),false);
  assert.equal(await page.locator('#cm-content-scope [name=goal]').inputValue(),'leads');
  assert.equal(await page.locator('#cm-content-scope [type=submit]').isEnabled(),true);
  // Exercise failure recovery without sending paid generation requests.
  // The simulated provider is configured. Its response is controlled below.
  await page.route('**/api/me',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),modelReady:true}});
  },{times:1});
  await page.route('**/api/today',route=>route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'验收：模型尚未配置，请联系管理员'})}));
  await page.locator('#cm-content-scope [name=goal]').selectOption('sales');
  await page.locator('#cm-content-scope [type=submit]').click();
  await page.getByText('验收：模型尚未配置，请联系管理员',{exact:true}).waitFor();
  assert.equal(await page.locator('#cm-content-scope [name=goal]').inputValue(),'sales');
  assert.equal(await page.locator('#cm-content-scope [type=submit]').isEnabled(),true);
  await page.screenshot({path:path.join(output,'first-content-desktop.png'),fullPage:true});
  await page.locator('[data-nav=prospecting]').click();await page.locator('#cm-opportunities [data-acq-page=discover]').click();
  await page.locator('.cm-acquisition-more summary').click();
  await page.locator('#cm-openfind [data-cm=go-prospecting-archive]').click();
  await page.locator('#cm-prospecting [data-cm=import-needs]').click();
  assert.equal(await page.locator('[data-persist=import-signals]').evaluate(el=>el.open),true);
  assert.equal(await page.locator('#acq-today').isVisible(),false);
  assert.equal(await page.locator('.acq-tabs').count(),0);
  await page.screenshot({path:path.join(output,'active-import-desktop.png'),fullPage:true});
  await page.locator('[data-cm=new-business]').click();
  const second=page.locator('#cm-workbench [data-cm-form=business]');await second.waitFor();
  await second.locator('[name=name]').fill('苏州室内设计');await second.locator('[name=pitch]').fill('为苏州业主提供室内设计服务');await second.locator('[type=submit]').click();
  await overview.getByRole('button',{name:'做第一篇内容',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('#cm-workbench [data-cm-business] option:checked')?.textContent.includes('苏州'));
  assert.ok((await page.locator('#cm-workbench [data-cm-business] option:checked').innerText()).includes('苏州'));
  await page.locator('[data-nav=content-home]').click();
  assert.ok((await page.locator('#cm-content-home [data-cm-business] option:checked').innerText()).includes('苏州'));
  await page.locator('#cm-content-home [data-cm=content]').click();
  assert.ok((await page.locator('#cm-content-scope').innerText()).includes('苏州室内设计'));
  assert.equal(await page.locator('#cm-content-scope [name=goal]').inputValue(),'leads');
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  await page.locator('[data-nav=workbench]').click();
  assert.equal(await page.evaluate(()=>scrollY),0);
  assert.equal(await page.locator('.rail-more').evaluate(el=>el.open),false);
  for(const theme of ['light','dark']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.setViewportSize({width:375,height:844});await page.screenshot({path:path.join(output,`onboarding-complete-${theme}-mobile.png`),fullPage:false});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'passed',flows:['empty account onboarding','first creation without products or agents','generation error recovery and saved goal','active import stays in its path','add second business','business context isolation'],previews:output},null,2));
} catch(error) { if(currentPage){console.log('Visible errors',await currentPage.locator('.cm-error,.acq-error').allTextContents());await currentPage.screenshot({path:path.join(output,'failure.png'),fullPage:true});}throw error; } finally { if(browser)await browser.close();if(server&&server.exitCode===null){server.kill();await once(server,'exit');}fs.rmSync(dir,{recursive:true,force:true}); }
