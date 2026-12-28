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
