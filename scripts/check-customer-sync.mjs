// Isolated Harta server and browser. The only platform HTTP responses come
// from this test fixture, never from a customer's account.
import assert from 'node:assert/strict';
import {createHash,createCipheriv,randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {readWorkspace,writeWorkspace} from '../lib/workspace.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-sync-'));
const previous=process.cwd(),email='66445039@qq.com',publicOrigin='https://sync.example.test';
const sign=(...parts)=>createHash('sha1').update(parts.sort().join('')).digest('hex');
function payload(token,key){
  const appId='test-app';
  const body=Buffer.from(JSON.stringify({ToAppId:appId,MsgId:'123456789876543210',MsgType:'text',FromOpenId:'shared-id',
    Content:'我已经支付了，预约周六可以吗？',CreateTime:Math.floor(Date.now()/1000)-50}));
  const prefix=randomBytes(20);
  prefix.writeUInt32BE(body.length,16);
  const frame=Buffer.concat([prefix,body,Buffer.from(appId)]);
  const pad=32-frame.length%32;
  const cipher=createCipheriv('aes-256-cbc',key,key.subarray(0,16)).setAutoPadding(false);
  const Encrypt=Buffer.concat([cipher.update(Buffer.concat([frame,Buffer.alloc(pad,pad)])),cipher.final()]).toString('base64');
  const Timestamp=Math.floor(Date.now()/1000),Nonce='abc';
  return {Timestamp,Nonce,Encrypt,MsgSignature:sign(token,Timestamp,Nonce,Encrypt)};
}
let browser,server;
try{
  for(const name of ['index.html','login.html','register.html','css','js','images','vendor'])
    fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true});
  process.chdir(dir);
  writeWorkspace(email,{seedVersion:999,customers:[{id:'c1',name:'验收门店',hunt:'家装',pitch:'厨房改造'}],usingId:'c1'});
  fs.writeFileSync('responses.mjs',`
    const original=globalThis.fetch;
    globalThis.fetch=async(url,options)=>{
      const {origin,pathname}=new URL(url);
      if(origin.startsWith('http://127.0.0.1:'))return original(url,options);
      if(origin!=='https://qyapi.weixin.qq.com')throw Error('Unexpected external request');
      const ok=data=>Response.json({errcode:0,...data});
      if(pathname==='/cgi-bin/gettoken')return ok({access_token:'fixture-token',expires_in:7200});
      if(pathname==='/cgi-bin/kf/account/list')return ok({account_list:[{open_kfid:'kf1',name:'售前客服',manage_privilege:true}]});
      if(pathname!=='/cgi-bin/kf/sync_msg')throw Error('Unexpected method');
      const first=!JSON.parse(options.body).cursor;
      return ok({next_cursor:'next',has_more:0,msg_list:first?[{open_kfid:'kf1',external_userid:'shared-id',msgid:'abc',
        origin:3,msgtype:'text',send_time:Math.floor(Date.now()/1000)-70,text:{content:'能安排明天测量吗？'}}]:[]});
    };
  `);
  const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');
  const port=listener.address().port;await new Promise(r=>listener.close(r));
  const origin='http://127.0.0.1:'+port;
  server=spawn(process.execPath,['--import',path.join(dir,'responses.mjs'),path.join(root,'server.mjs')],{
    cwd:dir,env:{...process.env,PORT:String(port),HARTA_SETUP_PASSWORD:'fixture-password-123',HARTA_PUBLIC_ORIGIN:publicOrigin,HARTA_TRUST_PROXY:''},stdio:['ignore','pipe','pipe']});
  server.stdout.resume();server.stderr.resume();
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('测试服务启动失败');})]);
  const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:920}});
  const login=await context.request.post(origin+'/api/login',{headers:{origin:publicOrigin},data:{email,password:'fixture-password-123'}});
  assert.equal(login.status(),200);
  const sid=login.headers()['set-cookie'].match(/harta_sid=([^;]+)/)[1];
  await context.addCookies([{name:'harta_sid',value:sid,url:origin}]);
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
  await page.route('https://**/*',r=>r.abort());
  await context.route('**/api/**',async route=>{
    if(route.request().method()==='GET')return route.continue();
    const response=await route.fetch({headers:{...route.request().headers(),origin:publicOrigin}});
    await route.fulfill({response});
  });
  await page.goto(origin+'/');await page.locator('#cm-workbench h1').waitFor();
  await page.locator('[data-nav=conversations]').click();
  const crm=page.locator('#cm-conversations'),dialog=page.locator('dialog.sync-dialog');
  const click=name=>dialog.locator('[data-sync="'+name+'"]').click();
  const submit=async action=>{
    const wait=page.waitForResponse(r=>r.url()===origin+'/api/customer-sync'&&r.request().method()==='POST');
    await dialog.locator('[data-sync-form='+action+'] button[type=submit]').click();
    const res=await wait;assert.equal(res.status(),200,(await res.json()).error);
  };
  await crm.locator('[data-cm=customer-sync]').click();
  await click('kf');
  await dialog.locator('[name=corpId]').fill('ww-test');
  await dialog.locator('[name=secret]').fill('test-credential');
  await submit('accounts');
  await dialog.locator('[name=consent]').check();
  await submit('connect');
  await dialog.getByText('企业微信 · 微信客服 · 自动同步').waitFor();
  assert.match(await dialog.innerText(),/售前客服 · 1 条入库/);
  await click('pause');await dialog.getByText(/已暂停/).waitFor();
  await click('resume');await dialog.getByText(/自动同步/,{exact:false}).first().waitFor();
  await click('xhs');
  await dialog.locator('[name=appId]').fill('test-app');
  await dialog.locator('[name=consent]').check();
  await submit('setup');
  const values=dialog.locator('.sync-copy input');
  await values.first().waitFor();
  const [url,token,key]=await values.evaluateAll(fields=>fields.map(f=>f.value));
  assert.equal(new URL(url).origin,publicOrigin);
  const api=origin+new URL(url).pathname;
  const msg=payload(token,Buffer.from(key,'base64'));
  const push=data=>fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await push(msg)).status,403);
  const timestamp=String(Math.floor(Date.now()/1000)),nonce='abc';
  const auth=new URLSearchParams({timestamp,nonce,signature:sign(token,timestamp,nonce),echostr:'hello'});
  assert.equal(await (await fetch(api+'?'+auth)).text(),'hello');
  assert.equal((await push({...msg,MsgSignature:'bad'})).status,403);
  for(let n=0;n<2;n++)assert.equal(await (await push(msg)).text(),'success');
  await click('status');
  await dialog.getByText('已收到客户文本').waitFor();
  await page.setViewportSize({width:375,height:812});
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  await click('back');
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  for(const width of [320,375]){
    await page.setViewportSize({width,height:812});
    assert.ok(await dialog.evaluate(d=>[...d.querySelectorAll('section>div:first-child')].every(t=>t.clientWidth>=d.clientWidth-52)));
  }
  if(process.env.HARTA_PROOF_DIR)await dialog.screenshot({path:path.join(process.env.HARTA_PROOF_DIR,'sync.png')});
  await click('link');await submit('form');
  await dialog.locator('img[alt=咨询表单二维码]').waitFor();
  const urlPath=new URL(await dialog.locator('.sync-copy input').inputValue()).pathname;
  const visitor=await context.newPage();
  await visitor.goto(origin+urlPath);
  for(const [name,text] of Object.entries({name:'自助咨询',contact:'test@example.test',need:'有样板房吗'}))
    await visitor.locator('[name='+name+']').fill(text);
  await visitor.locator('[name=consent]').check();await visitor.locator('form button').click();
  await visitor.getByText('已收到你的咨询。').waitFor({timeout:5000});await visitor.close();
  await click('back');page.once('dialog',d=>d.accept());await click('disconnect-xhs');
  await dialog.locator('[data-sync=xhs]').waitFor();assert.equal((await push(msg)).status,403);
  await click('close');
  await crm.getByText('能安排明天测量吗？',{exact:false}).first().waitFor();
  await crm.getByText('我已经支付了，预约周六可以吗？',{exact:false}).first().waitFor();
  const {leads}=readWorkspace(email).acquisition;
  assert.equal(leads.length,3);assert.equal(leads.flatMap(l=>l.messages).length,3);
  assert.equal(leads.filter(l=>l.stage==='已成交').length,0);
  assert.deepEqual(errors,[]);
  assert.ok(!(await page.content()).includes(token));
  console.log('通过企微直连与暂停续读、小程序验签与来信去重、断开后拒收、免应用表单、待回复与手机布局。');
}finally{
  await browser?.close();
  if(server?.exitCode===null){server.kill();await once(server,'exit');}
  process.chdir(previous);fs.rmSync(dir,{recursive:true,force:true});
}
