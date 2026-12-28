import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createCustomerSync} from './customer-sync.mjs';
import {KfError} from './wecom-kf.mjs';
import {addToWhitelist,register} from './auth.mjs';
import {readWorkspace,writeWorkspace,publicWorkspace} from './workspace.mjs';
import {acquisitionReport} from '../js/acquisition-report.js';
import {unansweredMessages} from '../js/conversation-state.js';
import {resolveIntake,ingest,manageIntake} from './customer-intake.mjs';

const root=process.cwd(),email='follow@example.test',customerId='shop',connector='wecom-kf';
const publicOrigin='https://example.test';
const event=(eventId,type='received')=>({accountId:'kf1',externalId:'external',threadId:'thread',type,eventId,consent:true,text:'已付款，周五有空吗？',
  occurredAt:new Date(Date.now()-(type==='sent'?120000:60000)).toISOString()});
const result=(events=[],nextCursor='after',hasMore=false)=>({events,nextCursor,hasMore,ignored:0});
const acq=()=>readWorkspace(email).acquisition;
const list=async()=>[{id:'kf1',name:'家装咨询'},{id:'kf2',name:'展厅'}];
let dir,service,page;
const start=(id=customerId)=>service.action(email,{action:'accounts',customerId:id,corpId:'ww123',secret:'secret-credential'});
async function connect(id=customerId,accountId='kf1'){
  const {ticket}=await start(id);
  return service.action(email,{customerId:id,action:'connect',ticket,accountId,consent:true});
}
const run=(action,revision)=>service.action(email,{action,customerId,revision,connector});
const state=()=>service.state(email,customerId).connections[0];
beforeEach(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-customer-sync-'));
  process.chdir(dir);
  register(email,'isolated-test-password',addToWhitelist(email).activationCode);
  writeWorkspace(email,{customers:[{id:customerId,name:'门店'},{id:'b',name:'其他业务'},{id:'demo',demo:true}],acquisition:{leads:[]}});
  page=vi.fn(async()=>result());
  service=createCustomerSync({list,page,publicOrigin});
});
afterEach(()=>{vi.useRealTimers();process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});

it('绑定需获授权、只允许所选客服和业务，断开重连保持身份、回执和归因',async()=>{
  const input={action:'connect',ticket:(await start()).ticket,customerId,accountId:'kf1',consent:true};
  for(const change of [{consent:false},{accountId:'other'},{customerId:'b'},{customerId:'demo'}])
    await expect(service.action(email,{...input,...change})).rejects.toThrow();
  expect(page).not.toHaveBeenCalled();
  const data=result([event('a','sent'),event('b')]);
  page.mockResolvedValue(data);
  await service.action(email,input);
  await expect(service.action(email,input)).rejects.toThrow();
  await expect(connect('b')).rejects.toThrow('业务归属');
  expect(state()).toMatchObject({count:2,paused:false,lastSync:{added:2}});
  expect(unansweredMessages(acq().leads[0].messages)).toHaveLength(1);
  expect(acquisitionReport(acq(),customerId).groups).toContainEqual(expect.objectContaining({label:'企微 · 家装咨询',sent:1,responded:1,won:0}));
  const revision=state().revision;
  await run('disconnect',revision);
  await connect();
  await expect(run('disconnect',revision)).rejects.toThrow();
  expect(acq().leads).toHaveLength(1);
  expect(state()).toMatchObject({count:2,lastSync:{added:0}});
  const raw=fs.readdirSync('data/customer-sync').map(f=>fs.readFileSync('data/customer-sync/'+f,'utf8')).join('');
  expect(raw+JSON.stringify([state(),publicWorkspace(readWorkspace(email))])).not.toMatch(/secret-credential|ww123/);
});

it('第二页失败后从已保存的游标接续，真实写入和其他销售修改均保留，3 日缺口可见',async()=>{
  vi.useFakeTimers();
  page.mockResolvedValueOnce(result([event('a')],'first',true)).mockRejectedValueOnce(new Error('secret-credential'))
    .mockImplementationOnce(async()=>{
      const space=readWorkspace(email);
      space.customers[0].name='更新后';writeWorkspace(email,space);
      return result([event('b')],'second');
    });
  await connect();
  expect(state().error).not.toMatch(/secret-credential/);
  expect(state().count).toBe(1);
  service=createCustomerSync({list,page,publicOrigin});
  await service.tick();expect(page).toHaveBeenCalledTimes(2);
  vi.setSystemTime(Date.now()+11*60000);
  await service.tick();
  expect(page.mock.calls[2][0].cursor).toBe('first');
  expect(state().count).toBe(2);
  expect(readWorkspace(email).customers[0].name).toBe('更新后');
  vi.setSystemTime(Date.now()+4*86400000);
  await service.tick();
  expect(page.mock.calls[3][0].cursor).toBe('');
  expect(state().gap).toBeTruthy();
});

it.each(['pause','disconnect'])('在读取期间 %s 后，迟到的结果不会写入或重新授权',async action=>{
  await connect();
  let finish;
  page.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=run('sync',state().revision);
  expect(state().busy).toBe(true);
  await run(action,state().revision);
  finish(result([event('late')]));
  await expect(pending).rejects.toThrow('已停止');
  expect(acq().leads).toHaveLength(0);
  expect(state()?.paused??true).toBe(true);
});

it('限频时禁止手动刷新、暂停再继续绕过退避，退避结束后可恢复',async()=>{
  vi.useFakeTimers();
  page.mockRejectedValueOnce(Object.assign(new KfError('限频'),{code:45009}));
  await connect();
  expect(state().verifiedAt).toBeUndefined();
  await expect(run('sync',state().revision)).rejects.toThrow('限频');
  await run('pause',state().revision);
  await expect(run('resume',state().revision)).rejects.toThrow('限频');
  vi.setSystemTime(Date.now()+11*60000);
  await run('resume',state().revision);
  expect(state().verifiedAt).toBeTruthy();
});

it('定时同步按最早到期排序，连接数量超过单轮容量仍可逐一读取',async()=>{
  vi.useFakeTimers();
  const space=readWorkspace(email);
  space.customers=Array.from({length:22},(_,i)=>({id:'tenant'+i}));
  writeWorkspace(email,space);
  service=createCustomerSync({page,list:async()=>space.customers.map(c=>({id:c.id,name:c.id}))});
  for(const c of space.customers)await connect(c.id,c.id);
  page.mockClear();
  vi.setSystemTime(Date.now()+300000);
  for(let n=0;n<22;n++){await service.tick();vi.setSystemTime(Date.now()+15000);}
  expect(new Set(page.mock.calls.map(([v])=>v.accountId)).size).toBe(22);
});

it('小程序配置只返回一次，地址验证不能替代消息，撤销后拒绝旧的回调验证',async()=>{
  const input={customerId,action:'setup',appId:'mini-a',consent:true};
  await expect(createCustomerSync().action(email,input)).rejects.toThrow('HTTPS');
  const {setup}=await service.action(email,input);
  expect(JSON.stringify(state())).not.toContain(setup.token);
  const scope=setup.url.split('/').at(-1);
  const timestamp=String(Math.floor(Date.now()/1000)),nonce='ok';
  const signature=createHash('sha1').update([setup.token,timestamp,nonce].sort().join('')).digest('hex');
  const request={method:'GET',query:new URLSearchParams({signature,timestamp,nonce,echostr:'123'})};
  expect(service.callback(scope,request)).toBe('123');
  expect(state()).toMatchObject({count:0});
  expect(state().verifiedAt).toBeTruthy();
  await service.action(email,{action:'disconnect',customerId,connector:'xhs-service',revision:state().revision});
  expect(()=>service.callback(scope,request)).toThrow();
  await service.action(email,input);
  expect(()=>service.callback(scope,request)).toThrow();
});

it('免开发者接入自动复用表单、只计算咨询，停用后生成新链接',async()=>{
  const get=()=>service.action(email,{action:'form',customerId,channel:'小红书'});
  const form=await get();
  expect(form.qr).toMatch(/^data:image\/png/);
  expect((await get()).path).toBe(form.path);
  const entry=form.path.split('/').at(-1);
  ingest(resolveIntake(entry),{name:'访客',contact:'hello@example.test',need:'想咨询报价',eventId:crypto.randomUUID(),consent:true});
  const lead=acq().leads[0];
  expect(lead.messages[0]).toMatchObject({channel:'表单',direction:'inbound'});
  expect(lead.messages[0].receipt).toBeUndefined();
  manageIntake(email,{customerId,disable:entry});
  expect((await get()).path).not.toBe(form.path);
});

it('仅有的一条来信被撤回，待回复与获客人数同时撤下，保留脱敏记录',async()=>{
  const first=event('single');
  page.mockResolvedValueOnce(result([first])).mockResolvedValueOnce({...result([]),revoked:[
    {type:'received',externalId:first.externalId,eventId:first.eventId}
  ]});
  await connect();
  expect(acquisitionReport(acq(),customerId).groups[0].newPeople).toBe(1);
  await run('sync',state().revision);
  expect(state().count).toBe(0);
  expect(acq().leads[0].needsReply).toBe(false);
  expect(acq().leads[0].events.some(e=>e.type==='platform-recall')).toBe(true);
  expect(acquisitionReport(acq(),customerId).groups).toHaveLength(0);
  expect(JSON.stringify(publicWorkspace(readWorkspace(email)))).not.toContain(first.text);
});

it('客服选择超时后须重新选择，服务重启不保留未确认凭据',async()=>{
  vi.useFakeTimers();
  const {ticket}=await start();
  const input={action:'connect',customerId,accountId:'kf1',ticket,consent:true};
  await expect(createCustomerSync({list,page}).action(email,input)).rejects.toThrow('过期');
  vi.setSystemTime(Date.now()+6*60000);
  await expect(service.action(email,input)).rejects.toThrow('过期');
  expect(page).not.toHaveBeenCalled();
});
