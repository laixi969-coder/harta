import {leadAction} from './acquisition-workspace.mjs';
import {currentStageEvent,unansweredMessages} from '../js/conversation-state.js';
import {opportunityView} from '../js/opportunity-queue.js';
import {receiptColumns} from '../js/channel-receipts.js';
import {acquisitionReport} from '../js/acquisition-report.js';
import {qualificationDirectory} from '../js/lead-qualification.js';
import {followupProgress} from '../js/followup-progress.js';
import {commerceAction} from './commerce-workspace.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,beforeEach,it,expect} from 'vitest';
import {addToWhitelist,register} from './auth.mjs';
import {readWorkspace,writeWorkspace} from './workspace.mjs';
import {registerOwnedPublication,correctOwnedPublication} from './account-review.mjs';
import {manageIntake,resolveIntake,ingest,importChannel} from './customer-intake.mjs';

const root=process.cwd(),email='channel@example.test',customerId='shop';
const state=()=>readWorkspace(email).acquisition;
const leadCount=()=>state().leads?.length||0;
const visitor=()=>({eventId:crypto.randomUUID(),name:'合成访客',need:'量尺',contact:'visitor@example.test',consent:true});
const push=(eventId='message',externalId='sender')=>({...visitor(),eventId,externalId,receivedAt:'2026-01-02T01:00:00Z'});
function entry(kind,publicationId=''){
  const {workspace,secret}=manageIntake(email,{customerId,kind,publicationId,title:kind+'咨询'});
  const id=workspace.acquisition.intakes.at(-1).id;
  const send=(body,context=resolveIntake(id))=>ingest(context,body,secret?'Bearer '+secret:null);
  return {id,send};
}
const csv=(entryId,preferred='')=>({entryId,customerId,csv:[
  '事件编号,称呼,联系方式,咨询原文,咨询时间,已授权,渠道用户ID,希望预约时间',
  'message,合成访客,visitor@example.test,量尺,2026-01-02 09:00,是,sender,'+preferred
].join('\n')});
let dir;
beforeEach(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-intake-test-'));
  process.chdir(dir);
  register(email,'isolated-test-password',addToWhitelist(email).activationCode);
  writeWorkspace(email,{seedVersion:999,customers:[{id:customerId,name:'合成测试店'},{id:'other',name:'另一业务'}],acquisition:{
    accounts:[{id:'a',customerId,name:'店号',platform:'小红书'}],publications:[],leads:[]
  }});
});
afterEach(()=>{process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});

it.each(['企微','广告','报价'])('已解析的%s入口停用后，即使延迟处理也不能重启或写入',kind=>{
  const {send,id}=entry(kind),resolved=resolveIntake(id);
  manageIntake(email,{customerId,disable:id});
  expect(()=>send(kind==='报价'?visitor():push(),resolved)).toThrow('停用');
  expect(()=>resolveIntake(id)).toThrow('停用');
  expect(leadCount()).toBe(0);
});

it('两个提前读取的授权回传不会互相覆盖，重试不能改写已存事件',()=>{
  const {send,id}=entry('广告'),one=resolveIntake(id),two=resolveIntake(id);
  send(push('one','A'),one);send(push('two','B'),two);
  expect(leadCount()).toBe(2);
  expect(()=>send(push('one','B'),two)).toThrow('内容不同');
  expect(leadCount()).toBe(2);
});

it('相同事件在企微回传与北京时间 CSV 之间重试，等价时区视为同一预约，真正改约要报错',()=>{
  const {send,id}=entry('企微');
  send({...push(),preferred:'2026-01-08T10:00:00+08:00'});
  expect(importChannel(email,csv(id,'2026-01-08T02:00:00Z'))).toMatchObject({added:0,skipped:1});
  expect(()=>importChannel(email,csv(id,'2026-01-08T02:01:00Z'))).toThrow('内容不同');
  expect(leadCount()).toBe(1);
});

it('表单可接收有明确偏移量的未来预约，重试不重复，拒绝无时区和过去时间',()=>{
  const {send}=entry('预约'),record=visitor(),year=new Date().getUTCFullYear()+1;
  send({...record,preferred:year+'-01-08T10:00:00+08:00'});
  send({...record,preferred:year+'-01-08T02:00:00.000Z'});
  expect(leadCount()).toBe(1);
  for(const preferred of [year+'-01-08T10:00','2020-01-01T10:00:00+08:00'])
    expect(()=>send({...visitor(),preferred})).toThrow('将来');
});

it.each(['示例','其他业务'])('%s中残留的回传编号不能吞掉当前业务的真实来信',scope=>{
  const {send}=entry('广告');
  send(push());
  const copy=readWorkspace(email),old=copy.acquisition.leads[0];
  if(scope==='示例')old.demo=true;else old.customerId='other';
  writeWorkspace(email,copy);
  send(push());send(push());
  expect(state().leads.filter(l=>!l.demo&&l.customerId===customerId)).toHaveLength(1);
});

it('CSV 预览后作品更正，即使入口编号和账号未变，也需重新核对后才按新版本导入',()=>{
  const options={customerId,accountId:'a',url:'https://www.xiaohongshu.com/explore/abc',title:'原稿',publishedAt:'2026-01-01T10:00:00Z',confirmed:true};
  const pub=registerOwnedPublication(email,options).acquisition.publications[0];
  const {id}=entry('广告',pub.id),input=csv(id),preview=importChannel(email,input);
  correctOwnedPublication(email,{...options,publicationId:pub.id,version:1,title:'更正稿'});
  expect(()=>importChannel(email,{...input,confirm:preview.receipt})).toThrow('重新预览');
  expect(leadCount()).toBe(0);
  importChannel(email,{...input,confirm:importChannel(email,input).receipt});
  expect(state().leads[0].messages[0].publicationSnapshot.title).toBe('更正稿');
});

it('不同工作区可独立接收同一渠道的相同外部编号，访客分次提交不按姓名或联系方式合并',()=>{
  const other='partner@example.test';
  register(other,'isolated-test-password',addToWhitelist(other).activationCode);
  writeWorkspace(other,{seedVersion:999,customers:[{id:customerId,name:'另一测试店'}]});
  const original=entry('企微');
  const second=manageIntake(other,{customerId,kind:'企微',title:'另一店入口'});
  const incoming=push();
  original.send(incoming);
  ingest(resolveIntake(second.workspace.acquisition.intakes[0].id),incoming,'Bearer '+second.secret);
  expect(readWorkspace(other).acquisition.leads).toHaveLength(1);
  expect(leadCount()).toBe(1);
  expect(state().leads[0].authorId).not.toBe(readWorkspace(other).acquisition.leads[0].authorId);
  const form=entry('报价'),same=visitor();
  form.send(same);form.send(same);form.send(visitor());
  expect(leadCount()).toBe(3);
});

it('先打开入口再绑定作品，按实际咨询时间区分绑定前的迟到事件和绑定后的新事件',()=>{
  const publicationId=registerOwnedPublication(email,{customerId,accountId:'a',url:'https://www.xiaohongshu.com/explore/abc',
    title:'已发布作品',publishedAt:'2026-01-01T10:00:00Z',confirmed:true}).acquisition.publications[0].id;
  const {send,id}=entry('企微'),old=resolveIntake(id);
  manageIntake(email,{customerId,bind:id,publicationId});
  const bound=resolveIntake(id).entry;
  send({...push('recent'),receivedAt:bound.boundAt},old);
  const earlier=new Date(Date.parse(bound.boundAt)-1+8*3600000).toISOString().replace('Z','+08:00');
  send({...push('delayed'),receivedAt:earlier},old);
  expect(leadCount()).toBe(1);
  expect(state().leads[0].messages.map(m=>[m.accountId,m.publicationId])).toEqual([
    ['a',publicationId],[bound.unboundAccountId,'']
  ]);
  expect(state().intakes[0].boundAt).toBe(bound.boundAt);
});

it('渠道预约偏好允许原文，重复回传不能偷换同一事件的联系方式或偏好',()=>{
  const {send}=entry('广告'),event={...push(),preferred:'周六上午'};
  send(event);send({...event,receivedAt:'2026-01-02T09:00:00+08:00'});
  for(const patch of [{preferred:'周六下午'},{contact:'other@example.test'},{need:'另一需求'}])
    expect(()=>send({...event,...patch})).toThrow('重复编号');
  expect(state().leads[0].messages).toHaveLength(1);
});

it('客户希望的时段仅预填，双方确认后显示预约，不虚构触达或回复',()=>{
  const {send}=entry('预约');
  const preferred=new Date(Date.now()+86400000).toISOString();
  send({...visitor(),preferred});
  const leadId=state().leads[0].id;
  const inspect=()=>{
    const {contacts,policy}=qualificationDirectory(state(),customerId);
    const {lead,scopes:[scope]}=contacts.get(leadId);
    return {scope,progress:followupProgress(lead,scope,policy)};
  };
  const {scope,progress}=inspect();
  expect(progress).toMatchObject({sent:false,responded:false,effective:false,appointment:false,canVerify:false});
  const request={customerId,leadId,action:'confirm-progress',messageId:progress.confirm.id,sourceQuote:progress.confirm.text,
    evidenceVersion:scope.evidenceVersion,productBasis:scope.productBasis,baseRevision:0,policyRevision:0};
  expect(()=>commerceAction(email,{...request,result:'effective'})).toThrow();
  commerceAction(email,{...request,result:'appointment',nextAt:preferred});
  expect(inspect().progress).toMatchObject({sent:false,responded:false,effective:false,appointment:true});
  expect(state().leads[0].nextAt).toBe(preferred);
});

const day=86400000;
const start=Date.now()-10*day;
const when=minutes=>new Date(start+minutes*60000).toISOString();
const receipt=(type,n,fields={})=>({type,eventId:'event-'+n,occurredAt:when(n),consent:true,externalId:'sender',
  accountId:'store',threadId:'thread',...fields});
const sent=receipt('sent',1,{text:'我先帮您核对可约时段。哪天方便？'});
const reply=receipt('received',2,{text:'想约周五，需要先付款吗？'});
const booking=receipt('booked',3,{reference:'b-01',scheduledAt:when(20*1440)});
const payment=receipt('paid',4,{reference:'p-01',amountFen:9800});
const cancel=receipt('cancelled',5,{reference:'b-01'});
const refund=receipt('refunded',6,{reference:'p-01'});
function inspect(){
  const a=state(),{calibration,directory}=opportunityView(a,customerId);
  const {lead,scopes:[scope]}=directory.contacts.values().next().value;
  return {lead,scope,progress:followupProgress(lead,scope,directory.policy),calibration,
    pending:unansweredMessages(lead.messages),won:acquisitionReport(a,customerId,30).won};
}

it.each(['小红书','抖音','企微'])('%s 从实发到确认、退款全程按原始记录计数且可追溯',kind=>{
  const {send}=entry(kind);
  const push=(...events)=>send({events});
  expect(push(reply,sent)).toEqual({added:2,skipped:0});
  expect(inspect()).toMatchObject({pending:[{text:reply.text}],progress:{sent:true,responded:true,effective:false,appointment:false,won:false}});
  expect(push(booking,payment)).toEqual({added:2,skipped:0});
  expect(inspect()).toMatchObject({won:1,progress:{appointment:true,won:true},
    calibration:{total:{attempts:1,replies:0,appointments:1,won:1},groups:[]}});
  const snapshot=state();
  expect(push(payment,booking,sent,reply)).toEqual({added:0,skipped:4});
  expect(state()).toEqual(snapshot);
  expect(snapshot.leads[0].events.find(e=>e.receipt?.type==='paid').receipt).toMatchObject({
    channel:kind,method:'push',amountFen:9800,reference:'p-01',eventId:payment.eventId,occurredAt:payment.occurredAt
  });
  push(cancel,refund,receipt('sent',7,{text:'已收到，我来核对。'}));
  expect(inspect()).toMatchObject({won:0,pending:[],progress:{appointment:false,won:false},
    calibration:{total:{attempts:1,appointments:0,won:0}}});
  expect(inspect().lead.events.filter(e=>e.receipt)).toHaveLength(4);
});

it('乱序撤销和多笔实付仅改变对应订单，销售人工改判优先',()=>{
  const {send}=entry('企微'),push=(...events)=>send({events});
  push(refund,cancel);
  push(booking,payment);
  expect(inspect()).toMatchObject({won:0,progress:{appointment:false,won:false}});
  push(receipt('paid',8,{reference:'p2',amountFen:1200}),receipt('paid',7,{reference:'p3',amountFen:1500}));
  expect(currentStageEvent(inspect().lead).at).toBe(when(7));
  push(receipt('refunded',9,{reference:'p3'}));
  expect(inspect().won).toBe(1);
  expect(currentStageEvent(inspect().lead).at).toBe(when(8));
  leadAction(email,{customerId,leadId:inspect().lead.id,action:'update',stage:'沟通中',note:'人工核实为另一次服务'});
  push(receipt('refunded',10,{reference:'p2'}));
  expect(inspect().lead.stage).toBe('沟通中');
});

it('只信任密钥或业务内导入，有冲突、歧义、伪造或无凭据则整批拒绝',()=>{
  const {send,id}=entry('小红书');
  expect(()=>ingest(resolveIntake(id),{events:[sent]})).toThrow();
  expect(()=>ingest(resolveIntake(id),{events:[sent]},'Bearer invalid')).toThrow();
  send({events:[sent,payment]});
  const before=state();
  for(const bad of [{...sent,text:'改写'},{...sent,externalId:'other'},{...payment,eventId:'again'},
    {...reply,eventId:'m2',externalId:'other'}, {...reply,consent:false},{...reply,customerId:'other'},
    {...booking,scheduledAt:when(0)},{...booking,occurredAt:when(999999)},{...booking,scheduledAt:undefined},
    {...refund,occurredAt:when(1)},{...refund,threadId:'other'},{...reply,opportunityId:'other'},
    receipt('paid',12,{reference:'another',amountFen:0}),receipt('paid',12,{reference:'another',amountFen:1.5}),
    receipt('received',11,{text:'我已支付',stage:'已成交'}),{...reply,occurredAt:'2026-01-01T00:00:00'}]){
    expect(()=>send({events:[receipt('received',8,{text:'临时'}),bad]}),JSON.stringify(bad)).toThrow();
    expect(state()).toEqual(before);
  }
  const resolved=resolveIntake(id);
  manageIntake(email,{customerId,disable:id});
  expect(()=>send({events:[reply]},resolved)).toThrow();
});

it('同入口企微外部联系人延续到真实会话，申请时间与口头付款不会自动成交',()=>{
  const {send}=entry('企微');
  send({...push(),preferred:when(20*1440)});
  send({events:[sent,{...reply,text:'已经支付了，明天可以预约吗？'}]});
  expect(leadCount()).toBe(1);
  expect(inspect()).toMatchObject({progress:{responded:true,appointment:false,won:false},calibration:{total:{attempts:0}}});
  entry('企微').send({events:[{...reply,accountId:'other'}]});
  expect(leadCount()).toBe(2);
});

it('回执 CSV 先预览，按北京时间规范化并与推送跨入口方式去重',()=>{
  const {id,send}=entry('抖音');
  const events=[sent,reply,booking,payment];
  const table=[Object.values(receiptColumns).join(','),...events.map(e=>Object.keys(receiptColumns).map(key=>{
    if(['scheduledAt','occurredAt'].includes(key)&&e[key])return new Date(Date.parse(e[key])+8*3600000).toISOString().slice(0,19).replace('T',' ');
    return e[key]||'';
  }).join(','))].join('\n');
  const batch={entryId:id,customerId,csv:table},preview=importChannel(email,batch);
  expect(preview).toMatchObject({added:4,skipped:0,results:true});
  expect(leadCount()).toBe(0);
  expect(()=>importChannel(email,{...batch,confirm:preview.receipt,csv:table.replace('9800','5000')})).toThrow();
  expect(importChannel(email,{...batch,confirm:preview.receipt}).added).toBe(4);
  expect(send({events:events.map(e=>({...e,occurredAt:e.occurredAt.split('.')[0]+'Z',
    ...(e.scheduledAt?{scheduledAt:e.scheduledAt.split('.')[0]+'Z'}:{})}))})).toEqual({added:0,skipped:4});
  expect(inspect().won).toBe(1);
});

it('历史回传按实际时间和入口归属，后来新建需求仍可撤销先前订单',()=>{
  const {send,id}=entry('小红书');
  send({events:[payment,sent,reply]});
  expect(acquisitionReport(state(),customerId,7).groups.reduce((n,g)=>n+g.newPeople,0)).toBe(0);
  expect(acquisitionReport(state(),customerId,30).groups).toMatchObject([
    {key:'i:'+id,newPeople:1,sent:1,responded:1,won:1}
  ]);
  commerceAction(email,{customerId,action:'opportunity',leadId:inspect().lead.id,title:'另外的订单',stage:'比较中',note:'新增购买需求'});
  send({events:[refund]});
  expect(inspect().won).toBe(0);
  expect(state().opportunities[0].stage).toBe('比较中');
});

it('多需求必须明确归属，实付按分累加，仅撤销对应订单并保留原报价',()=>{
  const {send}=entry('抖音');
  send({events:[sent]});
  const leadId=inspect().lead.id;
  for(const title of ['办公椅','办公桌'])commerceAction(email,{customerId,action:'opportunity',leadId,title,stage:'比较中',amount:'55',note:'确认采购需求'});
  const space=readWorkspace(email);
  space.acquisition.opportunities.forEach(o=>{o.createdAt=o.updatedAt=o.events[0].at=when(0);});
  writeWorkspace(email,space);
  const first=state().opportunities[0];
  const attach=v=>({...v,opportunityId:first.id,threadId:'purchase'});
  expect(()=>send({events:[{...payment,threadId:'purchase'}]})).toThrow('购买需求');
  send({events:[attach(payment),attach(receipt('paid',5,{reference:'p2',amountFen:21}))]});
  expect(state().opportunities).toMatchObject([{stage:'已成交',amount:98.21},{stage:'比较中',amount:55}]);
  expect(inspect().lead.stage).toBe('已联系');
  send({events:[attach(refund)]});
  expect(state().opportunities[0]).toMatchObject({stage:'已成交',amount:0.21});
  send({events:[attach(receipt('refunded',8,{reference:'p2'}))]});
  expect(state().opportunities[0]).toMatchObject({stage:'比较中',amount:55});
});
