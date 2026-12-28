import {acquisitionReport} from '../js/acquisition-report.js';
import {opportunityView} from '../js/opportunity-queue.js';
import {unansweredMessages} from '../js/conversation-state.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, afterAll, beforeEach, afterEach, it, expect, vi } from 'vitest';
import { reviewSignal } from './acquisition-workspace.mjs';
import { readWorkspace, writeWorkspace } from './workspace.mjs';
import { createOpenFindService, syncSnapshot } from './openfind-live.mjs';
const root=process.cwd(),email='live@example.test';let dir,service,snapshots,calls,closed,current;
const note=(extra={})=>({id:'dy:123',nativeId:'123',platform:'douyin',source:'live',url:'https://www.douyin.com/video/123',title:'厨房翻新',body:'公开作品',author:'作者',authorId:'MS4author',type:'video',likes:1,comments:2,saves:3,publishedAt:'2026-01-01',...extra});
const comment=(extra={})=>({id:'dy:c1',noteId:'dy:123',platform:'douyin',source:'live',author:'买家',authorId:'MS4buyer',body:'想找厨房翻新',createdAt:'2026-01-02',parentId:null,...extra});
const blank=()=>({sources:{douyin:{provider:'browser',status:'ready'},xiaohongshu:{provider:'tikhub',status:'missing'}},notes:[],comments:[],jobs:[],workflows:[],connections:[],protection:{}});
beforeAll(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-openfind-live-'));fs.symlinkSync(path.join(root,'vendor'),path.join(dir,'vendor'));process.chdir(dir);});
afterAll(()=>{process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{
 fs.rmSync(path.join(dir,'data'),{recursive:true,force:true});writeWorkspace(email,{customers:[{id:'c1',name:'厨房业务',hunt:'家装',packs:[],drops:[]},{id:'c2',name:'另一个业务',packs:[],drops:[]}]});snapshots=new Map();calls=[];closed=[];current=Date.now();
 service=createOpenFindService({clock:()=>current,canRun:()=>true,spawn:row=>({call:async(action,input)=>{calls.push({customerId:row.customerId,action,input});if(action==='sources')return (snapshots.get(row.customerId)||blank()).sources;if(action==='state')return snapshots.get(row.customerId)||blank();if(action==='workflow'){const s=snapshots.get(row.customerId)||blank();s.workflows=[{id:'wf',status:'running',input:{keyword:input.keyword,platform:input.platform},logs:[]}];snapshots.set(row.customerId,s);}return {id:'result'};},close:()=>closed.push(row.customerId)})});
});
afterEach(()=>{vi.useRealTimers();return service.stop();});
it('idle state creates no engine; user actions use scoped live engine and background sync without UI polling',async()=>{
 await service.state(email,'c1');expect(calls).toHaveLength(0);
 await service.action(email,{customerId:'c1',action:'workflow',platform:'douyin',keyword:'厨房',mode:'demo'});
 snapshots.set('c1',{...blank(),notes:[note()],comments:[comment()]});await service.tick();
 const s=readWorkspace(email);expect(s.acquisition.works[0]).toMatchObject({customerId:'c1',source:'openfind_live'});expect(s.acquisition.signals[0].sourceType).toBe('openfind_live');expect(s.acquisition.leads||[]).toHaveLength(0);
 const count=s.acquisition.tasks.length;await service.tick();expect(readWorkspace(email).acquisition.tasks).toHaveLength(count);
});
it('sync updates metrics, preserves verified evidence and retries idempotently',()=>{
 const state={notes:[note()],comments:[comment()]};const first=syncSnapshot(email,'c1',state);expect(first).toMatchObject({addedWorks:1,addedComments:1});
 const second=syncSnapshot(email,'c1',{notes:[note({likes:99})],comments:[comment()]},first.hashes);expect(second).toMatchObject({addedWorks:0,addedComments:0});expect(readWorkspace(email).acquisition.works[0].metrics.likes).toBe(99);
 expect(syncSnapshot(email,'c1',state).addedComments).toBe(0);
});
it('cannot attach comments or snapshots to another business or user',async()=>{
 snapshots.set('c1',{...blank(),notes:[note()]});await service.action(email,{customerId:'c1',action:'sync'});
 const id=readWorkspace(email).acquisition.works[0].id;
 await expect(service.action(email,{customerId:'c2',action:'comments',workId:id})).rejects.toThrow('实时引擎');
 await expect(service.action('other@example.test',{customerId:'c1',action:'sync'})).rejects.toThrow('业务');
 expect(readWorkspace(email).acquisition.works).toHaveLength(1);
});
it('scheduled acquisition persists and never restarts paused workflows; pause disables recurrence',async()=>{
 await service.action(email,{customerId:'c1',action:'schedule',enabled:true,minutes:15,platform:'douyin',keyword:'厨房'});
 current+=15*60000;await service.tick();expect(calls.filter(c=>c.action==='workflow')).toHaveLength(1);
 current+=15*60000;snapshots.get('c1').workflows[0].status='paused';await service.tick();expect(calls.filter(c=>c.action==='workflow')).toHaveLength(1);
 await service.action(email,{customerId:'c1',action:'pause',id:'wf'});expect((await service.state(email,'c1')).schedule.enabled).toBe(false);
});
it('requires a usable comment source and suspends scheduled work on a provider change',async()=>{
 const plan={customerId:'c1',action:'schedule',enabled:true,minutes:15,platform:'xiaohongshu',keyword:'厨房'};
 await expect(service.action(email,plan)).rejects.toThrow('尚未配置');
 const snapshot=blank();snapshots.set('c1',snapshot);
 snapshot.sources.xiaohongshu.status='configured';
 await service.action(email,plan);
 current+=15*60000;await service.tick();
 expect(calls.filter(c=>c.action==='workflow')).toHaveLength(1);
 snapshot.workflows=[];snapshot.sources.xiaohongshu.provider='redfox';
 current+=15*60000;await service.tick();
 expect((await service.state(email,'c1')).schedule).toMatchObject({enabled:false,pauseReason:expect.stringContaining('数据源已切换')});
 expect(calls.filter(c=>c.action==='workflow')).toHaveLength(1);
 snapshot.sources.douyin={provider:'redfox',status:'unsupported'};
 await expect(service.action(email,{...plan,platform:'douyin'})).rejects.toThrow('RedFox');
});
it('rotates distinct search terms and selected works and allows a comments-only watch',async()=>{
 syncSnapshot(email,'c1',{...blank(),notes:[note()]});
 const workIds=[readWorkspace(email).acquisition.works[0].id];
 const plan={customerId:'c1',action:'schedule',enabled:true,minutes:15,platform:'douyin',keyword:'翻新，拉篮，翻新',workIds};
 await expect(service.action(email,{...plan,customerId:'c2'})).rejects.toThrow('同平台');
 await service.action(email,plan);
 for(let i=0;i<3;i++){snapshots.set('c1',blank());current+=15*60000;await service.tick();}
 expect(calls.filter(c=>c.action==='workflow').map(c=>c.input.keyword)).toEqual(['翻新','拉篮']);
 expect(calls.filter(c=>c.action==='comments').map(c=>c.input.noteId)).toEqual(['dy:123']);
 await service.action(email,{...plan,keyword:''});current+=15*60000;await service.tick();
 expect(calls.filter(c=>c.action==='comments')).toHaveLength(2);
});
it('attributes only the first matching batch and retains the original keyword and exclusion on replay',()=>{
 const f={id:'wf-initial',createdAt:'2026-01-02',input:{keyword:'同城翻新',excludeTerms:'厨房',mode:'live'},selectedNoteIds:[note().id],commentIds:[comment().id]};
 const batch={...blank(),notes:[note()],comments:[comment()],workflows:[f]};
 const result=syncSnapshot(email,'c1',batch);
 syncSnapshot(email,'c1',{...batch,workflows:[{...f,id:'later',input:{mode:'live',keyword:'换新'}}]},result.hashes);
 const a=readWorkspace(email).acquisition;
 expect(a.works[0].keyword).toBe('同城翻新');
 expect(a.signals[0]).toMatchObject({keyword:'同城翻新',fitExcluded:true,originBatch:'wf-initial'});
});
it('account watch follows newly saved works without duplicating pinned ones or collecting archived works',async()=>{
 syncSnapshot(email,'c1',{...blank(),notes:[note()]});
 const w=readWorkspace(email).acquisition.works[0];
 const plan={customerId:'c1',action:'schedule',enabled:true,minutes:15,platform:'douyin',targetIds:[w.targetId],workIds:[w.id]};
 await service.action(email,plan);
 syncSnapshot(email,'c1',{...blank(),notes:[note({id:'dy:456',nativeId:'456',url:'https://www.douyin.com/video/456'})]});
 for(let i=0;i<2;i++){current+=15*60000;await service.tick();}
 expect(calls.filter(c=>c.action==='comments').map(c=>c.input.noteId)).toEqual(['dy:123','dy:456']);
 const s=readWorkspace(email);for(const w of s.acquisition.works)w.organization={archived:true};writeWorkspace(email,s);
 current+=15*60000;await service.tick();
 expect(calls.filter(c=>c.action==='comments')).toHaveLength(2);
 expect((await service.state(email,'c1')).schedule.enabled).toBe(false);
});
it('disconnect stops engine and schedule without deleting saved data',async()=>{
 snapshots.set('c1',{...blank(),notes:[note()]});await service.action(email,{customerId:'c1',action:'sync'});
 await service.action(email,{customerId:'c1',action:'disconnect'});expect(closed).toContain('c1');const count=calls.length;await service.tick();expect(calls).toHaveLength(count);expect(readWorkspace(email).acquisition.works).toHaveLength(1);
});
it('rejects invalid schedule and does not expose raw notes, credentials or private account settings',async()=>{
 await expect(service.action(email,{customerId:'c1',action:'schedule',enabled:true,minutes:1,platform:'douyin',keyword:'厨房'})).rejects.toThrow('15');
 snapshots.set('c1',{...blank(),notes:[note()],settings:{cookie:'secret'},connections:[{platform:'douyin',status:'ready',cookie:'secret'}]});
 const s=await service.action(email,{customerId:'c1',action:'sync'});expect(s.notes).toBeUndefined();expect(JSON.stringify(s)).not.toContain('secret');
});
it('sync failure is visible and cannot claim successful empty results',async()=>{
 snapshots.set('c1',{...blank(),notes:[note({url:'https://evil.test/video/123'})],jobs:[{id:'done',status:'completed',count:5}]});
 await expect(service.action(email,{customerId:'c1',action:'sync'})).rejects.toThrow('链接');
 const state=await service.state(email,'c1');expect(state.error).toContain('链接');expect(state.jobs[0]).toMatchObject({status:'completed',count:5});expect(readWorkspace(email).acquisition?.works||[]).toHaveLength(0);
});

it('existing works can collect comments without replacing unknown metadata with seed defaults',async()=>{
 syncSnapshot(email,'c1',{notes:[note()],comments:[]});
 const ws=readWorkspace(email),work=ws.acquisition.works[0];delete work.openfindIds;delete work.metrics;work.type='image';work.organization={category:'已有分类',product:'原产品',stage:'reviewed',archived:false};writeWorkspace(email,ws);
 await service.action(email,{customerId:'c1',action:'comments',workId:work.id});
 const seed=calls.find(c=>c.action==='seed-note').input.note;
 expect(seed).toMatchObject({hartaSeed:true,likes:null,id:'dy:123',organization:work.organization});
 syncSnapshot(email,'c1',{notes:[{...seed,type:'video'}],comments:[comment()]});
 const saved=readWorkspace(email).acquisition;
 expect(saved.works[0].metrics).toBeUndefined();expect(saved.works[0].type).toBe('image');expect(saved.signals).toHaveLength(1);
});
it('network recovery is scoped, validates modes, and refuses to interrupt an active platform task',async()=>{
 await expect(service.action(email,{customerId:'c1',action:'network',platform:'douyin',mode:'invalid'})).rejects.toThrow('网络模式');
 snapshots.set('c1',{...blank(),jobs:[{platform:'douyin',status:'running'}]});
 await expect(service.action(email,{customerId:'c1',action:'network',platform:'douyin',mode:'direct'})).rejects.toThrow('暂停');
 expect(calls.filter(c=>c.action==='network')).toHaveLength(0);
 snapshots.set('c1',{...blank(),connections:[{platform:'douyin',network:'direct',status:'awaiting_login'}]});
 const result=await service.action(email,{customerId:'c1',action:'network',platform:'douyin',mode:'direct'});
 expect(result.connections[0].network).toBe('direct');expect(calls.filter(c=>c.action==='network')).toHaveLength(1);
});

it('media-only comments do not block text comments or become invented demand evidence',()=>{
 const snapshot={notes:[note()],comments:[comment(),comment({id:'dy:media',body:'  '})]};
 const first=syncSnapshot(email,'c1',snapshot);expect(first).toMatchObject({addedComments:1,skippedComments:1});
 expect(syncSnapshot(email,'c1',snapshot,first.hashes)).toMatchObject({addedComments:0,skippedComments:1});
 snapshot.comments[1].body='请问怎么预约';
 expect(syncSnapshot(email,'c1',snapshot,first.hashes)).toMatchObject({addedComments:1,skippedComments:0});
 expect(readWorkspace(email).acquisition.signals).toHaveLength(2);
});

it('syncs current model citations without confirming contacts and clears stale model evidence',()=>{
 const c=comment(),n=note();
 const review={noteId:n.id,commentId:c.id,managedBy:'harta',model:'shared',providerName:'Harta',verdict:'service',reason:'咨询服务',quotes:[c.body],limitations:['地点待核实'],reviewedAt:new Date().toISOString(),inputHash:'review-1'};
 const snapshot={notes:[n],comments:[c],semanticReviews:[review]};
 const first=syncSnapshot(email,'c1',snapshot);expect(first.semanticSynced).toBe(1);
 const a=readWorkspace(email).acquisition;expect(a.signals[0].openfindSemantic).toMatchObject({model:'shared',quotes:[c.body]});expect(a.signals[0].leadId).toBeFalsy();expect(a.leads||[]).toHaveLength(0);
 const tasks=a.tasks.length;
 expect(syncSnapshot(email,'c1',snapshot,first.hashes).semanticSynced).toBe(0);expect(readWorkspace(email).acquisition.tasks).toHaveLength(tasks);
 expect(syncSnapshot(email,'c1',{...snapshot,semanticReviews:[]},first.hashes).semanticSynced).toBe(1);expect(readWorkspace(email).acquisition.signals[0].openfindSemantic).toBeUndefined();
 expect(syncSnapshot(email,'c1',{...snapshot,semanticReviews:[{...review,quotes:['伪造的引用']}]},first.hashes).semanticSynced).toBe(0);
});

it('workbench access checks ownership, never silently reconnects a disabled engine, and hands off only synchronized real works',async()=>{
 await expect(service.endpoint('other@example.test','c1',{activate:true})).rejects.toThrow('业务');
 await expect(service.endpoint(email,'c1')).rejects.toThrow('已关闭');
 await service.endpoint(email,'c1',{activate:true});expect(calls.at(-1)).toMatchObject({customerId:'c1',action:'endpoint'});
 snapshots.set('c1',{...blank(),notes:[note()],comments:[comment()]});
 const handoff=await service.handoff(email,'c1',{noteId:note().id,commentId:comment().id,intent:'reference'});
 expect(handoff).toMatchObject({customerId:'c1',intent:'reference'});expect(handoff.workId).toBeTruthy();expect(handoff.signalId).toBeTruthy();
 const topic=await service.handoff(email,'c1',{noteId:note().id,commentId:comment().id,intent:'topic'});expect(topic).toMatchObject({customerId:'c1',intent:'topic',signalId:handoff.signalId});
 await expect(service.handoff(email,'c1',{noteId:note().id,commentId:'not-synced',intent:'topic'})).rejects.toThrow('尚未同步');
 await expect(service.handoff(email,'c1',{noteId:'demo:fake'})).rejects.toThrow('尚未同步');
 await service.action(email,{customerId:'c1',action:'disconnect'});
 await expect(service.endpoint(email,'c1')).rejects.toThrow('已关闭');
});

it('sales sync preserves evidence, requires a verified Harta contact, deduplicates revisions and propagates opt-out',()=>{
 const sales={id:'sales1',revision:1,stage:'new',need:'',timing:'',budget:'',objection:'',nextAction:'',nextFollowUp:'',orderReference:'',amount:0,updatedAt:new Date().toISOString(),events:[{kind:'note',content:'内部记录'}]};
 const snapshot={...blank(),notes:[note()],comments:[comment()],leads:[{id:'sales1',source:'live',platform:'douyin',noteId:note().id,commentId:comment().id,authorId:comment().authorId}],salesCases:[sales]};
 let result=syncSnapshot(email,'c1',snapshot);expect(result.salesSynced).toBe(0);expect(readWorkspace(email).acquisition.leads||[]).toHaveLength(0);
 const signal=readWorkspace(email).acquisition.signals[0];reviewSignal(email,{signalId:signal.id,action:'confirm',note:'测试：核对原文与业务匹配'});
 const initial=readWorkspace(email);initial.acquisition.leads[0].nextStep='已有下一步';initial.acquisition.leads[0].nextAt='2026-10-19T10:00:00Z';writeWorkspace(email,initial);
 result=syncSnapshot(email,'c1',snapshot,result.hashes);expect(result.salesSynced).toBe(1);
 let lead=readWorkspace(email).acquisition.leads[0];expect(lead.nextStep).toBe('已有下一步');expect(lead.signalIds).toContain(signal.id);expect(lead.events.at(-1).note).toContain('非平台发送回执');
 const count=lead.events.length;result=syncSnapshot(email,'c1',snapshot,result.hashes);expect(result.salesSynced).toBe(0);expect(readWorkspace(email).acquisition.leads[0].events).toHaveLength(count);
 snapshot.salesCases=[{...sales,revision:2,stage:'contacted',nextAction:'等待约定回复',nextFollowUp:'2026-10-20T12:00:00Z',events:[{kind:'outgoing',content:'测试夹具：人工登记实际沟通'}]}];
 result=syncSnapshot(email,'c1',snapshot,result.hashes);lead=readWorkspace(email).acquisition.leads[0];expect(lead).toMatchObject({stage:'已联系',nextStep:'等待约定回复',nextAt:'2026-10-20T12:00:00Z'});
 snapshot.salesCases=[{...sales,revision:3,stage:'replied',events:[{kind:'incoming',content:'测试夹具：平台真实来信',platformMessage:{platform:'douyin',threadId:'thread',messageId:'message',timeLabel:'昨天 10:00'}}]}];
 result=syncSnapshot(email,'c1',snapshot,result.hashes);lead=readWorkspace(email).acquisition.leads[0];expect(lead.events.at(-1).note).toContain('平台私信记录同步（平台时间：昨天 10:00）');expect(lead.events.at(-1).note).not.toContain('人工登记客户回复');expect(lead.events.at(-1).openfindPlatformMessage).toMatchObject({messageId:'message',platform:'douyin'});
 expect(unansweredMessages(lead.messages)).toHaveLength(1);
 const incoming=snapshot.salesCases[0].events[0];
 snapshot.salesCases=[{...sales,revision:4,events:[incoming,{...incoming,kind:'outgoing',content:'回复',platformMessage:{...incoming.platformMessage,messageId:'outgoing'}}]}];
 result=syncSnapshot(email,'c1',snapshot,result.hashes);
 lead=readWorkspace(email).acquisition.leads[0];
 expect(lead.messages).toHaveLength(2);
 // The order of undated imports alone cannot prove that the response came later.
 expect(unansweredMessages(lead.messages)).toHaveLength(1);
 snapshot.salesCases=[{...sales,revision:5,stopped:true,events:[{kind:'optout',content:'请勿联系'}]}];
 result=syncSnapshot(email,'c1',snapshot,result.hashes);expect(readWorkspace(email).acquisition.leads[0]).toMatchObject({doNotContact:true,stage:'暂不跟进',nextAt:''});
 expect(syncSnapshot(email,'c2',{...snapshot,notes:[],comments:[]}).salesSynced).toBe(0);expect(readWorkspace(email).acquisition.leads).toHaveLength(1);
});

it('pausing from the full workbench suspends the persistent Harta schedule',async()=>{
 await service.action(email,{customerId:'c1',action:'schedule',enabled:true,minutes:15,platform:'douyin',keyword:'厨房'});
 service.suspendSchedule(email,'c1');expect((await service.state(email,'c1')).schedule.enabled).toBe(false);
 current+=16*60000;await service.tick();expect(calls.filter(c=>c.action==='workflow')).toHaveLength(0);
 expect(()=>service.suspendSchedule('another@example.test','c1')).toThrow('业务');
});
it('one account cannot occupy all workers and idle engines release their capacity',async()=>{
 const space=readWorkspace(email);space.customers.push({id:'c3',name:'third',packs:[],drops:[]});writeWorkspace(email,space);
 await service.endpoint(email,'c1',{activate:true});await service.endpoint(email,'c2',{activate:true});
 await expect(service.endpoint(email,'c3',{activate:true})).rejects.toThrow('每个账号');
 current+=11*60000;await service.tick();expect(closed).toContain('c1');expect(closed).toContain('c2');
 await expect(service.endpoint(email,'c3',{activate:true})).resolves.toBeDefined();
});
it('foreground reads refresh idle time and maintenance refuses running platform jobs',async()=>{
 await service.endpoint(email,'c1',{activate:true});current+=9*60000;
 await service.endpoint(email,'c1');current+=2*60000;await service.tick();expect(closed).not.toContain('c1');
 snapshots.set('c1',{...blank(),jobs:[{id:'busy',status:'running'}]});expect(await service.prepareMaintenance()).toBe(false);
 snapshots.set('c1',blank());expect(await service.prepareMaintenance()).toBe(true);
});

function delayEndpointReply() {
  const requested = Promise.withResolvers(), response = Promise.withResolvers();
  service = createOpenFindService({
    clock: () => current, canRun: () => true,
    spawn: () => ({
      call(action) {
        if (action === 'sources') return blank().sources;
        if (action === 'endpoint') { requested.resolve(); return response.promise; }
        return blank();
      },
      close() {},
    }),
  });
  return {requested:requested.promise, reply:() => response.resolve({port:1234})};
}

it('preserves a schedule pause while the workbench is opening', async () => {
  const endpoint = delayEndpointReply();
  await service.action(email, {customerId:'c1', action:'schedule', enabled:true, minutes:15, platform:'douyin', keyword:'厨房'});
  const opening = service.acquireEndpoint(email, 'c1', {activate:true});
  await endpoint.requested;
  service.suspendSchedule(email, 'c1');
  endpoint.reply();
  await opening;
  await service.releaseEndpoint(email, 'c1');
  expect((await service.state(email, 'c1')).schedule.enabled).toBe(false);
});

it('keeps a disconnected worker closed when its endpoint reply arrives late', async () => {
  const endpoint = delayEndpointReply();
  const opening = service.acquireEndpoint(email, 'c1', {activate:true});
  await endpoint.requested;
  await service.action(email, {customerId:'c1', action:'disconnect'});
  endpoint.reply();
  await expect(opening).rejects.toThrow('连接已变化');
  expect((await service.state(email, 'c1')).enabled).toBe(false);
  expect(await service.prepareMaintenance()).toBe(true);
});

it('keeps a worker with an active request alive until the lease is released', async () => {
  await service.acquireEndpoint(email, 'c1', {activate:true});
  current += 11 * 60000;
  await service.tick();
  expect(closed).not.toContain('c1');
  expect(await service.prepareMaintenance()).toBe(false);
  await service.releaseEndpoint(email, 'c1');
  await service.tick();
  expect(closed).not.toContain('c1');
  current += 11 * 60000;
  await service.tick();
  expect(closed).toContain('c1');
  expect(await service.prepareMaintenance()).toBe(true);
});

it('retries a refresh after a worker slot becomes available', async () => {
  const space = readWorkspace(email);
  space.customers.push({id:'c3', name:'第三个业务', packs:[], drops:[]});
  writeWorkspace(email, space);
  await service.endpoint(email, 'c1', {activate:true});
  await service.endpoint(email, 'c2', {activate:true});
  const refresh = () => service.action(email, {customerId:'c3', action:'sync'});
  await expect(refresh()).rejects.toThrow('每个账号');
  await service.action(email, {customerId:'c1', action:'disconnect'});
  expect((await refresh()).error).toBe('');
  expect(await service.prepareMaintenance()).toBe(true);
});

function verifiedConversation(extra={},platform='douyin') {
 const xhs=platform==='xiaohongshu';
 const work=note(xhs?{platform,id:'xhs:abc',nativeId:'abc',type:'image',url:'https://www.xiaohongshu.com/explore/abc'}:{});
 const signalSource=comment({...extra,platform,noteId:work.id,id:xhs?'xhs:c1':'dy:c1'});
 const snapshot={notes:[work],comments:[signalSource],leads:[{id:'case',source:'live',platform,noteId:work.id,commentId:signalSource.id,authorId:signalSource.authorId}]};
 const {hashes}=syncSnapshot(email,'c1',snapshot);
 const signal=readWorkspace(email).acquisition.signals[0];
 reviewSignal(email,{signalId:signal.id,action:'confirm',note:'核对原文与业务匹配'});
 const sales={id:'case',revision:3,stage:'quoted',nextAction:'确认报价',updatedAt:'2026-12-01T12:00:00Z',events:[]};
 return {snapshot,sales,sync:(record,cache=hashes)=>syncSnapshot(email,'c1',{leads:snapshot.leads,salesCases:[record]},cache)};
}
it('a lost sync cache and out-of-order sales revisions cannot duplicate or reverse follow-up',()=>{
 const {sales,sync}=verifiedConversation();
 expect(sync(sales).salesSynced).toBe(1);
 const before=readWorkspace(email).acquisition.leads[0];
 expect(sync(sales,{}).salesSynced).toBe(0);
 expect(sync({...sales,revision:2,stage:'contacted',nextAction:'初次沟通'}).salesSynced).toBe(0);
 expect(readWorkspace(email).acquisition.leads[0]).toEqual(before);
});
it('a message arriving after a local sale preserves the sale and still propagates a refusal',()=>{
 const {sales,sync}=verifiedConversation();
 sync(sales);
 const space=readWorkspace(email);
 Object.assign(space.acquisition.leads[0],{stage:'已成交',nextStep:'安排交付',updatedAt:'2026-12-03T12:00:00Z'});
 writeWorkspace(email,space);
 const reply={kind:'incoming',content:'收到了',platformMessage:{platform:'douyin',threadId:'t',messageId:'1'}};
 sync({...sales,revision:4,events:[reply]});
 const lead=()=>readWorkspace(email).acquisition.leads[0];
 expect(lead()).toMatchObject({stage:'已成交',nextStep:'安排交付',updatedAt:'2026-12-03T12:00:00Z'});
 expect(lead().messages.at(-1).text).toBe('收到了');
 sync({...sales,revision:5,stage:'lost',stopped:true});
 expect(lead()).toMatchObject({stage:'已成交',doNotContact:true,nextAt:''});
});
it('a mismatched platform or demo row cannot supply follow-up to a real contact',()=>{
 const {sales,sync,snapshot}=verifiedConversation();
 snapshot.leads[0].demo=true;
 expect(sync(sales).salesSynced).toBe(0);
 delete snapshot.leads[0].demo;
 snapshot.leads[0].commentId='xhs:c1';
 expect(sync(sales).salesSynced).toBe(0);
});

function platformCase(platform='douyin'){
 vi.useFakeTimers({toFake:['Date']});
 const time=minute=>new Date(Date.parse('2026-02-01T10:00:00Z')+minute*60000).toISOString();
 vi.setSystemTime(new Date(time(0)));
 const {sales,sync}=verifiedConversation({body:'明天可以预约吗'},platform);
 vi.setSystemTime(new Date(time(14400)));
 const event=(kind,content,minute)=>({id:'im:thread:'+minute,kind,content,createdAt:time(10),platformMessage:{
   platform,accountId:'merchant',threadId:'thread',messageId:String(minute),timeLabel:'昨天',occurredAt:time(minute)}});
 const need='这周能上门安装吗？';
 const sent=event('outgoing','需要约什么时间？',1),reply=event('incoming',need,2);
 const record={...sales,stage:'qualified',updatedAt:time(11),need,timing:'本周',events:[sent,reply]};
 const order={kind:'order',content:'客户支付安装费',createdAt:time(40)};
 const deal={...record,revision:4,stage:'won',wonAt:time(41),updatedAt:time(42),amount:500,
   orderReference:'receipt',events:[sent,reply,{kind:'quote',content:'安装费500元',createdAt:time(20)},order]};
 const read=()=>readWorkspace(email).acquisition;
 return {sync,record,deal,sent,reply,time,lead:()=>read().leads[0],groups:()=>opportunityView(read(),'c1',Date.now()).calibration.groups};
}
it('linked receipts, verified needs and paid orders flow into the same customer history exactly once',()=>{
 const {sync,record,deal,time,lead,groups}=platformCase();
 expect(sync(record).salesSynced).toBe(1);
 expect(lead()).toMatchObject({needsReply:true,stage:'沟通中',messages:[{sentAt:time(1)},{receivedAt:time(2)}]});
 expect(groups()).toMatchObject([{attempts:1,replies:1,appointments:0,won:0}]);
 expect(sync(record,{}).salesSynced).toBe(0);
 sync(deal);
 expect(lead().stage).toBe('已成交');
 expect(groups()).toMatchObject([{attempts:1,replies:1,won:1}]);
 sync({...deal,revision:5,updatedAt:time(14000)});
 expect(lead().messages).toHaveLength(2);
 expect(groups()).toMatchObject([{won:1}]);
 sync({...record,revision:6,stage:'quoted',updatedAt:time(14100)});
 expect(lead().stage).toBe('沟通中');
 expect(groups()).toMatchObject([{won:0}]);
});
it.each([
 ['different sender',{accountId:'another'}],['different thread',{threadId:'other'}],['wrong platform',{platform:'xiaohongshu'}],
 ['time divider only',{occurredAt:undefined},true],['after the import',{occurredAt:'2026-02-01T11:00:00Z'},true],
 ['before the send',{occurredAt:'2026-02-01T09:59:59Z'},true]
])('does not credit a reply with %s',(_,patch,orderUncertain)=>{
 const {record,reply,groups,sync}=platformCase();
 Object.assign(reply.platformMessage,patch);
 sync(record);
 // When order is unknown or inbound came first this is not evidence of
 // proactive outreach. A later reply on another thread earns no credit.
 if(orderUncertain)expect(groups()).toEqual([]);
 else expect(groups()).toMatchObject([{attempts:1,replies:0}]);
});
it('a greeting, a summary and an unproven order cannot supply conversion credit',()=>{
 const {record,reply,groups,sync,deal,lead}=platformCase();
 sync({...record,need:'客户想在本周安排上门'});
 expect(groups()).toMatchObject([{replies:0}]);
 reply.content='谢谢';
 reply.platformMessage.messageId='another';
 sync({...deal,need:'谢谢',amount:0});
 expect(lead().stage).not.toBe('已成交');
 expect(groups()).toMatchObject([{replies:0,won:0}]);
});
it('enriches existing receipts and does not answer a newer question by importing an older send',()=>{
 const {record,time,reply,sent,groups,sync,lead}=platformCase();
 const undated=m=>({...m,platformMessage:{...m.platformMessage,occurredAt:undefined}});
 sync({...record,stage:'new',events:[undated(reply),undated(sent)]});
 expect(groups()).toEqual([]);
 sync({...record,revision:4,events:[reply,sent]});
 expect(lead()).toMatchObject({needsReply:true,messages:[{receivedAt:time(2)},{sentAt:time(1),replyTo:''}]});
 expect(groups()).toMatchObject([{attempts:1,replies:1}]);
});
it('preserves local appointments and a corrected local sale stage across later remote edits',()=>{
 const {record,deal,time,sync,lead}=platformCase();
 sync(record);
 const update=patch=>{
   const space=readWorkspace(email);
   Object.assign(space.acquisition.leads[0],patch);
   writeWorkspace(email,space);
 };
 const plan={nextAt:time(15000),nextStep:'按约接待客户'};
 update(plan);
 sync({...deal,nextAction:'结算',nextFollowUp:time(14500)});
 expect(lead()).toMatchObject({...plan,stage:'已成交'});
 update({stage:'比较中'});
 sync({...deal,revision:5});
 sync({...deal,revision:6});
 expect(lead()).toMatchObject({...plan,stage:'比较中'});
});
it('only times a platform reply linked to the matching question, even after history replay',()=>{
 const {record,sent,reply,sync,lead,time}=platformCase();
 const follow={...sent,content:'周五可以安排',platformMessage:{...sent.platformMessage,messageId:'third',occurredAt:time(5),previousIncomingId:'2'}};
 sync({...record,events:[sent,reply,follow]});
 expect(lead().needsReply).toBe(false);
 const summary=()=>acquisitionReport(readWorkspace(email).acquisition,'c1',30,Date.now()).replies;
 expect(summary()).toMatchObject({timed:1,median:180000,pending:0});
 sync({...record,revision:4,events:[follow]});
 expect(summary()).toMatchObject({timed:1,median:180000,pending:0});
});

function editCRM(edit){
 const space=readWorkspace(email);
 edit(space.acquisition);
 writeWorkspace(email,space);
}
function bindNeed(time,extra={}){
 editCRM(a=>{
   const [lead]=a.leads;
   (a.opportunities||=[]).push({id:'need',customerId:'c1',leadId:lead.id,signalIds:lead.signalIds,stage:'比较中',
     revision:1,createdAt:time(0),events:[],...extra});
 });
}
const need=()=>readWorkspace(email).acquisition.opportunities[0];

it.each(['douyin','xiaohongshu'])('keeps platform event provenance and enriches undated messages in their original need on %s',platform=>{
 const {record,sent,reply,sync,time,lead,groups}=platformCase(platform);
 bindNeed(time);
 sync({...record,events:record.events.map(e=>({...e,platformMessage:{...e.platformMessage,occurredAt:undefined}}))});
 const [a,b]=lead().messages;
 expect(a).toMatchObject({openfindSalesId:'case',openfindEventId:sent.id,openfindRevision:3,openfindSyncedAt:time(14400),opportunityId:''});
 expect(a.sentAt).toBeUndefined();
 expect(b.receivedAt).toBeUndefined();
 expect(groups()).toEqual([]);
 sync({...record,revision:4});
 expect(lead().messages).toMatchObject([
   {id:a.id,sentAt:time(1),opportunityId:'need',openfindRevision:3},
   {id:b.id,receivedAt:time(2),opportunityId:'need',openfindEventId:reply.id}
 ]);
 expect(need().openfindSales.verifiedReplyId).toBe(b.id);
 expect(groups()).toMatchObject([{attempts:1,replies:1}]);
});
it('attributes an order only to its verified opportunity, and reverses that order after a correction',()=>{
 const {record,deal,sync,time,lead,groups}=platformCase();
 bindNeed(time);
 bindNeed(time,{id:'other',signalIds:[],stage:'询价中'});
 sync(deal);
 expect(need()).toMatchObject({stage:'已成交',revision:2,amount:500,events:[{at:time(41),orderReference:'receipt',stage:'已成交'}]});
 expect(lead().stage).not.toBe('已成交');
 expect(readWorkspace(email).acquisition.opportunities[1]).toMatchObject({stage:'询价中',revision:1});
 expect(groups()).toMatchObject([{won:1,replies:1}]);
 expect(sync(deal,{}).salesSynced).toBe(0);
 sync({...record,revision:5,stage:'quoted',updatedAt:time(100)});
 expect(need()).toMatchObject({stage:'询价中',amount:null,revision:3});
 expect(groups()).toMatchObject([{won:0}]);
});
it('cannot transfer a late or ambiguous order into another purchase, or reverse a sale owned by another writer',()=>{
 const {record,deal,sync,time,lead}=platformCase();
 bindNeed(time,{createdAt:time(50)});
 sync({...deal,updatedAt:time(60)});
 expect(need().stage).not.toBe('已成交');
 expect(lead().stage).not.toBe('已成交');
 bindNeed(time,{id:'second'});
 sync({...deal,revision:5,wonAt:time(80),updatedAt:time(90)});
 expect(readWorkspace(email).acquisition.opportunities.every(o=>o.stage!=='已成交')).toBe(true);
 expect(lead().stage).not.toBe('已成交');
 editCRM(a=>{
   a.opportunities.pop();
   const op=a.opportunities[0];
   op.stage='已成交';op.amount=777;
   op.events.push({type:'channel',stage:op.stage,at:time(100)});
 });
 sync({...record,stage:'lost',revision:6,updatedAt:time(110)});
 expect(need()).toMatchObject({stage:'已成交',amount:777,events:[{stage:'比较中'},{type:'channel',at:time(100)}]});
});
it('conflicting copies of a platform receipt cannot generate a reply, even when the list order is reversed',()=>{
 const {record,reply,sync,lead,groups}=platformCase();
 const events=[...record.events,{...reply,kind:'outgoing'}];
 sync({...record,events});
 expect(lead().messages).toHaveLength(1);
 expect(groups()).toMatchObject([{attempts:1,replies:0}]);
 sync({...record,revision:4,events:events.reverse()});
 expect(lead().messages).toHaveLength(1);
 expect(groups()).toMatchObject([{attempts:1,replies:0}]);
});
it('skips a conflicting local account and never records a rejected platform message as the latest genuine event',()=>{
 const {record,sync,lead,reply}=platformCase();
 sync({...record,events:[record.events[0]]});
 editCRM(a=>a.accounts[0].customerId='c2');
 sync({...record,revision:4,events:[reply]});
 expect(lead().messages).toHaveLength(1);
 expect(lead().events.at(-1).openfindPlatformMessage).toBeUndefined();
});
it('an edit timestamp, a demo order and a dated invoice from the future cannot prove a sale',()=>{
 const {deal,sync,time,lead}=platformCase();
 sync({...deal,wonAt:undefined});
 expect(lead().stage).not.toBe('已成交');
 deal.events.at(-1).demo=true;
 sync({...deal,revision:5});
 expect(lead().stage).not.toBe('已成交');
 delete deal.events.at(-1).demo;
 deal.events.at(-1).createdAt=time(42);
 sync({...deal,revision:6});
 expect(lead().stage).not.toBe('已成交');
});
it('cannot combine sends and replies from different platform accounts into an order',()=>{
 const {deal,reply,sync,lead,groups}=platformCase();
 reply.platformMessage.accountId='other-merchant';
 sync(deal);
 expect(lead().stage).not.toBe('已成交');
 expect(groups()).toMatchObject([{attempts:1,won:0,replies:0}]);
});
it('preserves the actual order owner when a second case arrives and a need is added before the reversal',()=>{
 const {deal,record,time,sync,lead}=platformCase();
 sync(deal);
 const other={...record,id:'related',revision:1,updatedAt:time(50),events:[]};
 const source={id:other.id,source:'live',platform:'douyin',noteId:note().id,commentId:comment().id,authorId:comment().authorId};
 syncSnapshot(email,'c1',{leads:[source],salesCases:[other]});
 expect(lead().openfindSales).toMatchObject({ownsSale:true,id:record.id});
 bindNeed(time,{createdAt:time(60)});
 sync({...record,revision:5,updatedAt:time(70)});
 expect(lead().stage).toBe('沟通中');
 expect(need()).toMatchObject({revision:1,stage:'比较中',events:[]});
});
