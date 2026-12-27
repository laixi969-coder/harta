// Opt in with one local OpenFind SQLite path. Never copy login material or export raw evidence.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright-core';
import {readWorkspace,writeWorkspace} from '../lib/workspace.mjs';
import {syncSnapshot} from '../lib/openfind-live.mjs';
import {opportunities} from '../js/opportunity-queue.js';

if (!process.argv[2]) throw Error('请指定用于只读回放的 openfind.sqlite 文件');
const source = new DatabaseSync(process.argv[2], {readOnly:true});
const snapshot = {};
try {
  source.exec('BEGIN');
  const query = source.prepare("SELECT value FROM entities WHERE kind=? AND json_extract(value,'$.source')='live' ORDER BY rowid DESC");
  for (const kind of ['notes','comments']) snapshot[kind] = query.all(kind).map(row => JSON.parse(row.value));
} finally { source.close(); }
assert.ok(snapshot.comments.length, '没有可回放的真实评论');
const root=path.resolve(import.meta.dirname,'..'), previous=process.cwd();
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-history-'));
const email='66445039@qq.com', customer=process.argv.includes('--vet')
  ? {id:'replay',name:'宠物医院回放',hunt:'宠物医院',city:'重庆',pitch:'宠物诊疗与手术',drops:[],packs:[]}
  : {id:'replay',name:'厨房服务回放',hunt:'厨房改造',pitch:'厨房收纳、旧柜改造和拉篮更换',drops:[],packs:[]};
let server,browser;
try {
  for (const file of ['index.html','login.html','register.html','css','js','images','fonts','vendor'])
    fs.cpSync(path.join(root,file),path.join(dir,file),{recursive:true});
  process.chdir(dir);
  writeWorkspace(email,{seedVersion:999,customers:[customer],usingId:customer.id});
  const read=()=>readWorkspace(email).acquisition;
  const result=syncSnapshot(email,customer.id,snapshot);
  const retry=syncSnapshot(email,customer.id,{
    notes:snapshot.notes.toReversed(),comments:snapshot.comments.toReversed()
  },result.hashes);
  assert.equal(retry.changed,0);
  const a=read();
  assert.equal(a.leads?.length||0,0);
  assert.equal(result.skippedComments,snapshot.comments.filter(c=>!c.body?.trim()).length);
  const works=new Map(a.works.map(w=>[w.id,w]));
  assert.ok(a.signals.every(s=>s.status===(s.isAuthorReply?'excluded':'pending') && s.sourceType==='openfind_live' && works.get(s.workId)?.platform===s.platform));
  const task=a.tasks.at(-1);
  assert.equal(a.signals.filter(s=>s.taskId===task.id).length,task.importReport.commentsAdded);
  const queue=opportunities(a,customer.id,Date.now(),customer);

  // Replay each comment against the conversation available at publication.
  // Count only its own result. Missing timestamps cannot establish recency.
  const atPublication={ready:0,review:0,research:0,other:0,undated:0};
  const threads=Map.groupBy(a.signals,s=>s.workId);
  const queueFor=new Map(Object.entries(queue).flatMap(([key,rows])=>rows.map(row=>[row.id,key])));
  for(const s of a.signals){
    const time=Date.parse(s.publishedAt);
    let state=queueFor.get(s.id);
    if(Number.isFinite(time)){
      const evidence=threads.get(s.workId).filter(r=>Date.parse(r.publishedAt)<=time);
      const scoped={...a,works:[works.get(s.workId)],signals:evidence};
      state=Object.entries(opportunities(scoped,customer.id,time+1000,customer)).find(([,rows])=>rows.some(r=>r.id===s.id))?.[0];
    } else {
      atPublication.undated++;
      assert.notEqual(state,'ready');
    }
    if(s.isAuthorReply)assert.equal(state,undefined);
    atPublication[state||'other']++;
  }

  const listener=net.createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const {port}=listener.address();
  await new Promise(done=>listener.close(done));
  const origin='http://127.0.0.1:'+port, password='isolated-replay-fixture';
  server=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:dir,stdio:['ignore','pipe','ignore'],
    env:{PATH:process.env.PATH,HOME:dir,HOST:'127.0.0.1',PORT:String(port),HARTA_SETUP_PASSWORD:password}});
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('临时服务启动失败');})]);
  server.stdout.resume();
  browser=await chromium.launch({headless:true,executablePath:process.env.HARTA_BROWSER_EXECUTABLE});
  const context=await browser.newContext({extraHTTPHeaders:{origin},serviceWorkers:'block'});
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin===origin && !url.pathname.startsWith('/api/openfind/media/') ? route.continue() : route.abort();
  });
  assert.equal((await context.request.post(origin+'/api/login',{data:{email,password}})).status(),200);
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  await page.goto(origin);
  const hub=page.locator('#cm-opportunities');
  const open=async()=>page.locator('[data-nav=prospecting]').click();
  await open();
  const tab=hub.locator('[data-cm=hub-tab][data-id=review]');
  assert.equal(Number(await tab.locator('b').innerText()),queue.review.length);
  let excluded=0;
  if(queue.review.length){
    await tab.click();
    const candidate=hub.locator('[data-candidate]').first();
    const id=await candidate.getAttribute('data-candidate');
    const original=await candidate.locator('blockquote').textContent();
    assert.ok(queue.review.some(s=>s.id===id && original===s.text.slice(0,800)));
    await candidate.getByText('排除',{exact:true}).click();
    const form=candidate.locator('[data-cm-form=hub-reject]');
    await form.locator('select').selectOption({label:'需求不明'});
    await form.getByRole('button',{name:'保留原文并排除'}).click();
    await hub.locator('[data-candidate="'+id+'"]').waitFor({state:'detached'});
    assert.equal(read().leads?.length||0,0);
    assert.equal(syncSnapshot(email,customer.id,snapshot,result.hashes).changed,0);
    if(a.signals.some(s=>s.id===id)) assert.equal(read().signals.find(s=>s.id===id).status,'excluded');
    await page.reload();
    await open();
    assert.equal(Number(await tab.locator('b').innerText()),queue.review.length-1);
    excluded++;
  }
  await hub.getByRole('button',{name:'全部记录',exact:true}).click();
  const record=page.locator('[data-demand-id]').first();
  await record.waitFor();
  assert.ok((await record.textContent()).includes('平台实时采集'),'平台原文来源标记错误');
  await page.locator('[data-persist=tasks] > summary').click();
  const latest=page.locator('.acq-task').first();
  assert.ok((await latest.innerText()).includes('平台实时采集'),'任务列表来源标记错误');
  await latest.getByRole('button',{name:'查看任务详情'}).click();
  assert.ok((await page.locator('#acq-task-detail').innerText()).includes('平台实时采集'),'详情来源标记错误');
  assert.equal(await page.locator('#acq-task-detail [data-demand-id]').count(),task.importReport.commentsAdded);
  const totals=rows=>Object.fromEntries(['小红书','抖音'].map(p=>[p,rows.filter(r=>r.platform===p).length]));
  console.log(JSON.stringify({works:totals(a.works),comments:totals(a.signals),skipped:result.skippedComments,authorReplies:a.signals.filter(s=>s.isAuthorReply).length,
    repeated:retry.changed,atPublication,reviewPosts:queue.review.filter(s=>s.sourceType==='request_post').length,ready:queue.ready.length,review:queue.review.length,excluded,contacts:read().leads?.length||0}));
} finally {
  await browser?.close();
  if(server && server.exitCode===null && server.signalCode===null){
    const exit=once(server,'exit');
    server.kill();
    const timer=setTimeout(()=>server.kill('SIGKILL'),5000);
    try{await exit;}finally{clearTimeout(timer);}
  }
  process.chdir(previous);
  fs.rmSync(dir,{recursive:true,force:true});
}
