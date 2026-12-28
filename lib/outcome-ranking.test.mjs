import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { opportunityView } from '../js/opportunity-queue.js';
import { importSignals, leadAction, recordInquiry, reviewSignal, saveAccount } from './acquisition-workspace.mjs';
import { commerceAction } from './commerce-workspace.mjs';
import { readWorkspace, writeWorkspace } from './workspace.mjs';

const root=process.cwd(),email='outcome-ranking@example.test',customerId='studio';
const customer={id:customerId,name:'摄影工作室',pitch:'证件照拍摄',hunt:'其他行业',track:'存量',packs:[],drops:[]};
const buyer={platform:'小红书',authorId:'reader',authorName:'小林'};
const day=86400000,sent=Date.parse('2026-06-01T02:00:00Z');
const get=()=>readWorkspace(email).acquisition;
const action=(action,data)=>commerceAction(email,{customerId,action,...data});
const view=(at=Date.now())=>opportunityView(get(),customerId,at,customer);
const now=()=>new Date().toISOString();
let dir;

beforeAll(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-outcome-ranking-'));
  fs.symlinkSync(path.join(root,'vendor'),path.join(dir,'vendor'));
  process.chdir(dir);
});
afterAll(()=>{process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(sent-60000);
  writeWorkspace(email,{customers:[customer],ledger:[],feedback:{},contentStates:{}});
});
afterEach(()=>vi.useRealTimers());

function outreach() {
  importSignals(email,{customerId,source:'平台评论原文',rows:[{...buyer,text:'明天可以预约吗',publishedAt:now(),
    url:'https://www.xiaohongshu.com/explore/abc123',recordId:'comment-1'}]});
  const signal=get().signals[0];
  expect(view().queue.ready.map(row=>row.id)).toEqual([signal.id]);
  reviewSignal(email,{signalId:signal.id,action:'confirm',note:'核对了评论区的预约需求'});
  const leadId=get().leads[0].id;
  action('opportunity',{leadId,title:'证件照预约',signalIds:[signal.id],stage:'比较中',note:'本人询问档期'});
  saveAccount(email,{customerId,platform:buyer.platform,name:'工作室账号'});
  const thread={leadId,opportunityId:get().opportunities[0].id,accountId:get().accounts[0].id,channel:'私信'};
  leadAction(email,{...thread,action:'draft',recipient:buyer.authorId,text:'请问明天想约几点拍摄？'});
  const messageId=get().leads[0].messages[0].id;
  leadAction(email,{leadId,messageId,action:'copy'});
  expect(view(sent+7*day).calibration.groups).toEqual([]);
  vi.setSystemTime(sent);
  leadAction(email,{leadId,messageId,action:'sent',confirmed:true,sentAt:now(),note:'已核对私信发送记录'});
  return thread;
}

function receive(thread,text='我需要拍证件照，帮我约明天下午两点') {
  recordInquiry(email,{customerId,...buyer,...thread,text,receivedAt:now(),evidence:'核对平台来信'});
  return get().leads[0].messages.at(-1);
}

function assess(thread,source,commitment,kind='message') {
  const op=get().opportunities[0];
  action('qualify-lead',{...thread,opportunityRevision:op.revision,baseRevision:op.qualification?.revision||0,
    policyRevision:0,fit:'yes',need:'specific',commitment,sourceKey:kind+':'+source.id,sourceQuote:source.text,note:'已核对拍摄需求和档期'});
}

function change(stage,note) {
  const op=get().opportunities[0];
  action('opportunity',{...op,baseRevision:op.revision,stage,note});
}

it('满七天才统计已发送的人，编辑已成交需求保留原成交日，重开后撤回旧成交',()=>{
  const thread=outreach();
  vi.setSystemTime(sent+60000);
  assess(thread,receive(thread),'appointment');
  vi.setSystemTime(sent+day);
  change('已成交','到店完成拍摄并结账');
  expect(view(sent+7*day-1).calibration.groups).toEqual([]);
  const group={platform:'小红书',source:'录入',kind:'booking',attempts:1,replies:1,appointments:1,won:1};
  vi.setSystemTime(sent+7*day);
  expect(view().calibration.groups).toMatchObject([group]);
  vi.setSystemTime(sent+8*day);
  change('已成交','补登订单备注');
  expect(view().calibration.groups).toMatchObject([group]);
  change('比较中','核实原成交登记有误');
  expect(view().calibration.groups).toMatchObject([{...group,won:0}]);
  change('已成交','此次实际成交已在首发七天之后');
  expect(view().calibration.groups).toMatchObject([{...group,won:0}]);
  expect(view(sent+91*day).calibration.groups).toEqual([]);
});

it('只认同一会话人工核实的有效来信，报价不能计为预约',()=>{
  const thread=outreach();
  const result=()=>view(sent+7*day).calibration.groups;
  const baseline={attempts:1,replies:0,appointments:0,won:0};
  vi.setSystemTime(sent+60000);
  assess(thread,receive({...thread,channel:'评论'}),'appointment');
  expect(result()).toMatchObject([baseline]);
  vi.setSystemTime(sent+120000);
  const message=receive(thread);
  expect(result()).toMatchObject([baseline]);
  assess(thread,get().signals[0],'appointment','signal');
  expect(result()).toMatchObject([baseline]);
  assess(thread,message,'quote');
  expect(result()).toMatchObject([{...baseline,replies:1}]);
});

it('二次跟进不重复计人，也不延长首发七天的回复窗口',()=>{
  const thread=outreach();
  vi.setSystemTime(sent+2*day);
  leadAction(email,{...thread,action:'draft',recipient:buyer.authorId,text:'这周有合适的时间吗？'});
  const messageId=get().leads[0].messages.at(-1).id;
  leadAction(email,{leadId:thread.leadId,messageId,action:'sent',confirmed:true,sentAt:now(),note:'核对第二次发送记录'});
  vi.setSystemTime(sent+7*day+1);
  assess(thread,receive(thread),'appointment');
  vi.setSystemTime(sent+10*day);
  expect(view().calibration.groups).toMatchObject([{attempts:1,replies:0,appointments:0,won:0}]);
});

it('后续沟通保留首周有效回复和预约，撤销分级后仅保留发送人数',()=>{
  const thread=outreach();
  vi.setSystemTime(sent+60000);
  assess(thread,receive(thread),'appointment');
  vi.setSystemTime(sent+day);
  assess(thread,receive(thread,'今天拍摄想多要一版底色，麻烦报个价'),'quote');
  vi.setSystemTime(sent+7*day+60000);
  assess(thread,receive(thread,'还想加印两份证件照，能报下总价吗'),'quote');
  expect(view().calibration.groups).toMatchObject([{attempts:1,replies:1,appointments:1,won:0}]);
  vi.setSystemTime(sent+7*day+120000);
  const op=get().opportunities[0];
  action('clear-qualification',{...thread,opportunityRevision:op.revision,baseRevision:op.qualification.revision,
    policyRevision:0,note:'核实这几次评定关联错了需求'});
  expect(view().calibration.groups).toMatchObject([{attempts:1,replies:0,appointments:0,won:0}]);
});

it('改绑同一人的另一条评论后，成交与补登备注均不能追溯到原发送',()=>{
  outreach();
  const original=get().signals[0];
  vi.setSystemTime(sent+day);
  importSignals(email,{customerId,source:'平台评论原文',rows:[{...buyer,text:'怎么预约',publishedAt:now(),
    url:'https://www.xiaohongshu.com/explore/def456',recordId:'comment-2'}]});
  const signal=get().signals.at(-1);
  reviewSignal(email,{signalId:signal.id,action:'confirm',note:'同一客户的新询问'});
  const reassign=signalId=>{
    const op=get().opportunities[0];
    action('opportunity',{...op,baseRevision:op.revision,signalIds:[signalId],note:'更正需求关联的评论'});
  };
  reassign(signal.id);
  vi.setSystemTime(sent+2*day);
  change('已成交','已核实付款记录');
  vi.setSystemTime(sent+8*day);
  expect(view().calibration.groups).toEqual([]);
  change('已成交','补登订单备注');
  expect(view().calibration.groups).toEqual([]);
  // The original comment predates the send, but its new association does not.
  reassign(original.id);
  expect(view().calibration.groups).toEqual([]);
});
