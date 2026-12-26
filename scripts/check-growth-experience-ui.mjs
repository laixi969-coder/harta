// Fully isolated browser journeys. Synthetic records only. Never starts paid work.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium, webkit, devices} from 'playwright-core';
import {addToWhitelist, register} from '../lib/auth.mjs';
import {readWorkspace, writeWorkspace} from '../lib/workspace.mjs';
import {openingRequests} from '../lib/opening-requests.mjs';
import {SEED_VERSION} from '../lib/pitch-seed.mjs';

const root = fileURLToPath(new URL('..',import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'harta-growth-'));
const output = path.resolve(process.env.HARTA_UI_OUTPUT || 'output/growth-experience');
const original = process.cwd();
const password = 'local-test-password';
const chrome = process.env.HARTA_BROWSER_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const configs = [
  ['desktop', chromium, {viewport:{width:1440,height:900}}],
  ['mobile', webkit, {...devices['iPhone 13'],deviceScaleFactor:1}],
  ['phone', chromium, {viewport:{width:390,height:844},isMobile:true,hasTouch:true}],
  ['narrow', chromium, {viewport:{width:320,height:700},isMobile:true,hasTouch:true}],
  ['tablet', webkit, {viewport:{width:768,height:1024},isMobile:true,hasTouch:true}]
];
async function journey([name,engine,device],origin) {
  const email = name+'@example.test';
  assert.equal(register(email,password,addToWhitelist(email).activationCode).error,undefined);
  writeWorkspace(email,{seedVersion:SEED_VERSION,customers:[],ledger:[],contentStates:{},feedback:{}});
  const browser = await engine.launch({headless:true,...(engine===chromium && fs.existsSync(chrome)?{executablePath:chrome}:{})});
  const context = await browser.newContext({...device,reducedMotion:'reduce',colorScheme:'light'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(8500);
  const errors = [], posts = [];
  const stages=()=>page.evaluate(()=>performance.getEntriesByType('mark').map(m=>m.name).filter(n=>n.startsWith('harta:')));
  page.on('pageerror',e=>{errors.push(e.message);console.warn(e.message)});
  page.on('request',r=>{if(r.method()==='POST') posts.push(new URL(r.url()).pathname)});
  page.on('response',r=>{if(r.status()>=400 && r.url().includes('/api/'))console.log(r.status(),new URL(r.url()).pathname)});
  const el = s=>page.locator(s);
  const click = async s=>{const target=typeof s==='string'?el(s):s;await (device.hasTouch?target.tap():target.click())};
  const nav = async key=>{
    if(await el('.ui-mobile-bar').isVisible())await click(page.getByRole('button',{name:'打开导航'}));
    await click('.rail [data-nav="'+key+'"]');
  };
  const shot = async key=>{
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:path.join(output,name+'-'+key+'.png'),animations:'disabled'});
    const overflow = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    assert.ok(overflow<=1,name+' '+key+' wider than screen by '+overflow);
  };
  try{
    const height=device.viewport.height;
    console.log(name, browser.version(),device.viewport);
    await page.goto(origin);
    await el('#try-harta').waitFor();
    await el('.landscape-scene img').evaluate(img=>img.decode());
    if(process.env.HARTA_TEST_RELEASES)assert.match(await el('script[src$="landing-demo.js"]').getAttribute('src'),/^\/_ui\/client\//);
    await shot('home');
    const fontLoaded=await page.evaluate(async()=>{
      for(const node of document.querySelectorAll('#hero-title,.hero-description,[data-comment],.story-sample blockquote,#email')){
        const style=getComputedStyle(node);
        const faces=await document.fonts.load(style.fontWeight+' 16px '+style.fontFamily,'找到客户');
        if(!faces.some(face=>face.family.includes('思源黑体') && face.status==='loaded'))return false;
      }
      return true;
    });
    assert.ok(fontLoaded,name+' should render Source Han Sans without external requests');
    assert.ok((await el('.nav-login').boundingBox()).height<=48);
    assert.ok((await el('.landscape-scene img').boundingBox()).width>=device.viewport.width-1);
    for(const target of ['.demo-link','.landing-cta']){
      const box=await el(target).boundingBox();
      assert.ok(box.y>=0 && box.y+box.height<=height && box.height>=44,target+' should fit the first screen');
    }
    if(await el('.menu-toggle').isVisible())await click('.menu-toggle');
    await click('.nav-links a[href="#paths"]');
    await page.waitForFunction(()=>Math.abs(document.querySelector('#paths').getBoundingClientRect().top)<2);
    await shot('paths');
    await click('.path-acquisition summary');
    await el('#lead-story').waitFor();
    await el('#lead-story').evaluate(n=>n.scrollIntoView({behavior:'instant'}));
    await shot('story');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await click('.demo-link');
    await page.waitForFunction(()=>document.querySelector('#try-harta').getBoundingClientRect().top<=innerHeight/3);
    const first=await el('[data-comment]').first().boundingBox();
    assert.ok(first.y>=0 && first.y+first.height<=height);
    await shot('demo');
    await click(el('[data-comment]').nth(1));
    await click('[data-example=video]');
    assert.match(await el('[data-copy]').innerText(),/柜门/);
    await click(el('[data-comment]').last());
    assert.match(await el('[data-result] h3').innerText(),/不适合/);
    await click('[data-next]');
    await el('#try-harta select').selectOption({index:1});
    await click('[data-next]');
    assert.match(await el('[data-copy]').innerText(),/电脑/);
    await click('.path-content summary');
    assert.match(await el('[data-sample=video] p').innerText(),/电脑/);
    await click('[data-sample=video] a');
    assert.equal(await el('[data-example=note]').getAttribute('aria-pressed'),'true');
    assert.deepEqual(await stages(),['harta:landing','harta:demo']);
    await click('.hero-access [href*="pricing"]');
    await el('#opening-summary').getByText(/419/).waitFor();
    await click('.pricing-volume summary');
    await el('[name=model-count]').fill('10');
    assert.ok(await el('#pricing-volume button').isDisabled());
    await el('[name=model-price]').fill('3.25');
    await click('#pricing-volume button');
    assert.match(await el('#opening-summary').innerText(),/331\.5/);
    await click(el('[data-plan=solo]').first());
    assert.match(await el('#opening-summary').innerText(),/个人版.*131\.5/);
    await el('#opening').evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
    await shot('pricing');
    await click('.opening-review a');
    assert.equal(posts.length,0);
    await el('#opening-email').fill(email);
    const accepted = page.waitForResponse(r=>r.url()===origin+'/api/opening-requests');
    await click('#opening button');
    assert.equal((await accepted).status(),202);
    const request = openingRequests().find(r=>r.email===email);
    assert.equal(request.plan,'solo');
    assert.equal(request.totalCents,13150);
    await el('#opening-status').getByText(/已交给/).waitFor();
    assert.deepEqual(await stages(),['harta:pricing','harta:application-accepted']);
    assert.deepEqual(posts.splice(0),['/api/opening-requests']);
    console.log(name,'demo, budget and isolated application passed');
    await page.goto(origin);
    await click('.nav-login');
    await el('#email').fill(email);
    await el('#password').fill(password);
    await click('#form [type=submit]');
    const start=el('#cm-workbench [data-cm-form=business]');
    await start.locator('[name=name]').fill('杭州厨房改造');
    await start.locator('[name=pitch]').fill('给杭州老小区住户做橱柜局部改造，能换拉篮和铰链');
    await click(start.locator('[type=submit]'));
    await el('.first-tasks').waitFor();
    await shot('start');
    assert.ok((await el('.first-tasks [data-cm=content]').boundingBox()).y<height);
    await click(page.getByRole('button',{name:'查看创作方式',exact:true}));
    for(const entry of ['content-feed','content-platform']){
      const rect=await el('#cm-content-home [data-cm='+entry+']').boundingBox();
      assert.ok(rect&&rect.y>=0&&rect.y+rect.height<=height,entry+' should be in view');
    }
    await nav('workbench');
    await click('.first-tasks [data-cm=go-prospecting]');
    await click('#cm-opportunities [data-acq-page=discover]');
    const search=page.frameLocator('#cm-openfind iframe');
    await search.getByPlaceholder('输入行业、产品或话题').waitFor();
    assert.equal(await el('.cm-acquisition-flow button:visible').count(),3);
    await search.getByLabel('业务建议词').waitFor();
    await click(search.getByRole('button',{name:'换拉篮',exact:true}));
    assert.equal(await search.getByPlaceholder('输入行业、产品或话题').inputValue(),'换拉篮');
    await shot('search');
    await click('.cm-acquisition-more > summary');
    await el('#cm-openfind [data-cm=import-needs]').waitFor();
    await click('.cm-acquisition-more > summary');
    await nav('account-review');
    const review=el('.review-heading button');
    await review.waitFor();
    assert.equal(await el('.creation-tools').isVisible(),false);
    const y=Math.round((await review.boundingBox()).y);
    console.log(name,'review button y',y);
    await shot('review');
    assert.ok(y>=0 && y<height-44 && (device.viewport.width<390 || y<=455));
    await click(review);
    await el('[data-cm-form=review-account] [name=name]').waitFor();
    await click('#content-tab-library');
    await el('.creation-tools').waitFor();
    const workspace = readWorkspace(email);
    const customer = workspace.customers[0],customerId=customer.id;
    customer.growthDirection='厨房收纳长期方向';
    writeWorkspace(email,workspace);
    const response=await context.request.post(origin+'/api/acquisition/import',{headers:{origin},data:{customerId,source:'手工导出评论',rows:[
      {platform:'小红书',text:'杭州旧柜能不能只换拉篮，怎么收费？',url:'https://www.xiaohongshu.com/explore/abc123',recordId:'r1',publishedAt:new Date().toISOString(),authorId:'12345',authorName:'访客甲'}
    ]}});
    assert.equal(response.status(),200);
    await page.goto(origin);
    await el('.today-row[data-kind=verify]').waitFor();
    await shot('overview');
    await click('.today-row[data-kind=verify]');
    await click('.today-detail [data-cm=pending-needs]');
    if(!await el('#cm-opportunities [data-candidate] [data-cm=raw-signal]').isVisible())await click('#cm-opportunities .hub-context > summary');
    await click('#cm-opportunities [data-candidate] [data-cm=raw-signal]');
    const signal=el('article[data-demand-id]');
    const topic=signal.locator('[data-acq-form=signal-topic]');
    const title='旧橱柜能单换拉篮吗？';
    await click(signal.locator('[data-persist^=signal-topic-] > summary'));
    await topic.locator('[name=topic]').fill(title);
    await topic.locator('[name=confirmed]').check();
    await shot('topic');
    assert.equal(await signal.locator('[data-review-demand]').evaluate(n=>n.open),true);
    await click(topic.getByRole('button',{name:'保存并创作'}));
    const question=el('#cm-content-scope [name=readerQuestion]');
    await question.waitFor();
    assert.equal(await question.inputValue(),title);
    await shot('create');
    await question.fill('未提交的问题');
    await nav('content-home');
    await click('#content-tab-ideas');
    const recent=el('.recent-topics [data-cm=write-topic]');
    assert.match(await el('.recent-topics').innerText(),/旧橱柜能单换拉篮吗/);
    page.once('dialog',d=>d.dismiss());
    await click(recent);
    await question.waitFor();
    assert.equal(await question.inputValue(),'未提交的问题');
    await nav('workbench');
    page.once('dialog',d=>d.accept());
    await click('.studio-topic [data-cm=write-topic]');
    await question.waitFor();
    assert.equal(await question.inputValue(),title);
    await nav('workbench');
    const mobileMenu=await el('#mobile-menu-toggle').isVisible();
    if(mobileMenu)await click('#mobile-menu-toggle');
    await click('[data-theme-toggle]');
    assert.equal(await el('html').getAttribute('data-theme'),'dark');
    if(mobileMenu)await click('[data-close-navigation]');
    await shot('dark');
    const final=readWorkspace(email);
    assert.equal(final.customers[0].demandTopics.length,1);
    assert.equal(final.customers[0].growthDirection,'厨房收纳长期方向');
    assert.equal(final.acquisition.signals[0].status,'pending');
    assert.equal(final.acquisition.leads.length,0);
    assert.ok(final.customers[0].firstResults.startedAt);
    assert.equal(final.customers[0].firstResults.reviewedAt,undefined);
    assert.equal(final.customers[0].firstResults.draftAt,undefined);
    if(await el('.today-list').isVisible())await click('.today-row[data-kind=verify]');
    await click('.today-detail [data-cm=pending-needs]');
    if(!await el('#cm-opportunities [data-candidate] [data-cm=raw-signal]').isVisible())await click('#cm-opportunities .hub-context > summary');
    await click('#cm-opportunities [data-candidate] [data-cm=raw-signal]');
    const verify=signal.locator('[data-review-demand]');
    if(!await verify.evaluate(d=>d.open))await click(verify.locator(':scope > summary'));
    await verify.locator('[name=note]').fill('仅做内容研究，暂不跟进此人');
    await verify.locator('[name=researchUse]').selectOption('include');
    const [reviewed]=await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/api/acquisition/review')),
      click(verify.getByRole('button',{name:'排除此需求'}))
    ]);
    assert.equal(reviewed.status(),200);
    const saved=readWorkspace(email);
    assert.ok(saved.customers[0].firstResults.reviewedAt);
    assert.equal(saved.customers[0].demandTopics[0].title,title);
    assert.equal(saved.acquisition.leads.length,0);
    await nav('workbench');
    await click('#cm-workbench [data-cm-detail$=":all-results"] > summary');
    await click(el('#cm-workbench summary').filter({hasText:'从建档到首次完成'}));
    await el('#cm-workbench').getByText(/人工核实或排除需求 · (不到|[0-9])/).waitFor();
    assert.deepEqual(posts.filter(p=>/topic-decide|today|generate|opening-requests/.test(p)),[]);
    assert.deepEqual(errors,[]);
    console.log('PASS',name);
  } catch(e){
    await page.screenshot({path:path.join(output,name+'-error.png')}).catch(()=>{});
    console.error(name,page.url(),posts,e.message.slice(0,400));
    throw e;
  } finally {await browser.close()}
}
try {
  fs.mkdirSync(output,{recursive:true});
  for(const item of ['login.html','index.html','register.html','css','fonts','js','images','vendor'])
    fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true});
  process.chdir(dir);
  const runs=configs.filter(([name])=>!process.argv[2] || name===process.argv[2]);
  assert.ok(runs.length);
  for(const config of runs)await runIsolated(config);
} finally {
  process.chdir(original);
  fs.rmSync(dir,{recursive:true,force:true});
}

// Each fixture gets an independent process and its own acquisition worker lifetime.
async function runIsolated(config) {
  const listener=net.createServer();
  listener.listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  const origin='http://127.0.0.1:'+port;
  const server=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,env:{PATH:process.env.PATH,PORT:String(port),HARTA_FRONTEND_RELEASES:process.env.HARTA_TEST_RELEASES||''},stdio:['ignore','pipe','pipe']});
  try {
    server.stderr.pipe(process.stderr);
    await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server failed')})]);
    server.stdout.resume();
    await journey(config,origin);
  } finally {
    if(server.exitCode===null){server.kill();await once(server,'exit')}
  }
}
