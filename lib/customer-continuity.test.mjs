import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,beforeEach,expect,it} from 'vitest';
import {addToWhitelist,register} from './auth.mjs';
import {readWorkspace,writeWorkspace} from './workspace.mjs';
import {registerOwnedPublication,correctOwnedPublication} from './account-review.mjs';
import {manageIntake,resolveIntake,ingest,importChannel} from './customer-intake.mjs';
import {leadAction,recordInquiry,saveDemandTopic,reviseDemandTopic} from './acquisition-workspace.mjs';
import {customerOperations} from './customer-operations.mjs';
import {businessActions} from '../js/business-results.js';
import {acquisitionReport} from '../js/acquisition-report.js';
import {followupGuide} from '../js/customer-hub.js';
import {qualificationDirectory} from '../js/lead-qualification.js';

const root=process.cwd(), email='continuity@example.test', customerId='shop', platform='小红书', accountId='a';
const shared={customerId,platform},base={customerId,accountId,title:'收纳方案',url:'https://www.xiaohongshu.com/explore/abc123',publishedAt:'2025-12-31T23:59:59Z',confirmed:true};
const minute=Math.floor(Date.now()/60000)*60000-180000;
const at=n=>new Date(minute+n*1000).toISOString();
const read=()=>readWorkspace(email).acquisition;
let dir;
beforeEach(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-contact-'));
  fs.symlinkSync(path.join(root,'vendor'),path.join(dir,'vendor'));process.chdir(dir);
  writeWorkspace(email,{customers:[{id:customerId,name:'测试厨房',hunt:'家装',track:'存量'}],acquisition:{
    accounts:['a','b'].map(id=>({...shared,id,name:id})),leads:[],signals:[],publications:[],logs:[]
  }});
});
afterEach(()=>{process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});
function activate(){
  const {activationCode}=addToWhitelist(email);
  expect(register(email,'synthetic-fixture',activationCode).user.email).toBe(email);
}
const signup=()=>({eventId:crypto.randomUUID(),name:'测试客户',need:'可以周末上门吗',contact:'test@example.test',consent:true});
it('同作品更正账号后，公开链接、企微回传及历史归属同时保持有效',()=>{
  activate();
  const publicationId=registerOwnedPublication(email,base).acquisition.publications[0].id;
  const key=manageIntake(email,{customerId,publicationId,kind:'报价',title:'报价单'}).workspace.acquisition.intakes[0].id;
  const {secret,workspace}=manageIntake(email,{customerId,kind:'企微',title:'预约'});
  const feed=workspace.acquisition.intakes[1].id;
  const original=manageIntake(email,{customerId,bind:feed,publicationId}).workspace.acquisition.intakes[1];
  const stopped=manageIntake(email,{customerId,publicationId,kind:'资料',title:'资料'}).workspace.acquisition.intakes[2].id;
  manageIntake(email,{customerId,disable:stopped});
  const edit={...base,publicationId,version:1,accountId:'b'};
  expect(()=>correctOwnedPublication(email,{...edit,url:base.url+'different'})).toThrow('咨询入口');
  const csv='事件编号,称呼,联系方式,咨询原文,咨询时间,已授权\ntest,陈女士,test@example.test,周末可以上门吗,2026-01-02 10:00,是';
  const batch={customerId,entryId:feed,csv};
  const preview=importChannel(email,batch);
  correctOwnedPublication(email,{...edit,url:base.url+'?xsec=2'});
  expect(()=>importChannel(email,{...batch,confirm:preview.receipt})).toThrow('重新预览');
  expect(resolveIntake(feed).entry).toMatchObject({accountId:'b',boundAt:original.boundAt,unboundAccountId:original.unboundAccountId});
  expect(()=>resolveIntake(stopped)).toThrow('停用');
  ingest(resolveIntake(key),signup());
  const deliver=receivedAt=>ingest(resolveIntake(feed),{...signup(),receivedAt,externalId:'person'},'Bearer '+secret);
  deliver(new Date(Date.parse(original.boundAt)-1000).toISOString());
  deliver(new Date().toISOString());
  expect(read().leads.flatMap(l=>l.messages.map(m=>[m.accountId,m.publicationId]))).toEqual([
    ['b',publicationId],[original.unboundAccountId,''],['b',publicationId]
  ]);
  expect(()=>correctOwnedPublication(email,{...edit,accountId:'a',version:2})).toThrow('不能更换账号');
});
it('遗留失配入口核对发布版本后可恢复，不能顺带换作品或复活停用入口',()=>{
  activate();
  const publicationId=registerOwnedPublication(email,base).acquisition.publications[0].id;
  const repair=manageIntake(email,{customerId,publicationId,kind:'报价',title:'报价单'}).workspace.acquisition.intakes[0].id;
  const space=readWorkspace(email);space.acquisition.intakes[0].accountId='b';writeWorkspace(email,space);
  expect(()=>resolveIntake(repair)).toThrow();
  const payload={customerId,publicationId,repair,accountId,version:1,confirmed:true};
  for(const change of [{publicationId:'other'},{accountId:'b'},{version:2},{confirmed:false},{customerId:'other'}])
    expect(()=>manageIntake(email,{...payload,...change})).toThrow();
  manageIntake(email,payload);manageIntake(email,payload);
  expect(resolveIntake(repair).entry.accountId).toBe(accountId);
  manageIntake(email,{customerId,disable:repair});
  expect(()=>manageIntake(email,payload)).toThrow();
});
const incoming=(second=15,text='多少钱？')=>recordInquiry(email,{...shared,accountId,authorId:'customer',authorName:'匿名访客',channel:'私信',text,evidence:'私信记录',receivedAt:at(second)}).acquisition.leads[0];
const draft=leadId=>leadAction(email,{action:'draft',leadId,text:'请核对尺寸',recipient:'测试客户',channel:'私信',accountId}).acquisition.leads[0].messages.at(-1);
const stats=()=>({pending:businessActions(read(),customerId).filter(a=>a.label==='待回复').length,responded:acquisitionReport(read(),customerId).groups[0].responded});
const replyData={confirmed:true,note:'对照发送记录',sentAt:at(0),sentPrecision:'minute'};
it('切换业务后拒绝用旧联系人的 ID 修改跟进或匿名选题',()=>{
  const lead=incoming(),space=readWorkspace(email);
  space.customers.push({id:'another',name:'另一项业务'});
  writeWorkspace(email,space);
  const source={customerId,leadId:lead.id,kind:'message',evidenceId:lead.messages[0].id,topic:'上门报价前准备什么？',confirmed:true};
  saveDemandTopic(email,source);
  const before=readWorkspace(email),topicId=before.customers[0].demandTopics[0].id;
  const mismatch={customerId:'another',leadId:lead.id};
  expect(()=>leadAction(email,{...mismatch,action:'block',note:'错误业务'})).toThrow('业务');
  expect(()=>saveDemandTopic(email,{...source,...mismatch,topic:'其他业务的提问'})).toThrow('业务');
  expect(()=>reviseDemandTopic(email,{...mismatch,topicId,expectedTitle:source.topic,action:'remove',confirmed:true})).toThrow('业务');
  expect(readWorkspace(email)).toEqual(before);
});
it('无法联系后不再允许复制旧版草稿，也不改变草稿状态',()=>{
  const l=incoming(),m=draft(l.id);
  customerOperations(email,{action:'route',customerId,leadId:l.id,route:'无法联系',revision:0,note:'账号停用'});
  for(const action of ['check-copy','copy']){
    expect(()=>leadAction(email,{action,leadId:l.id,messageId:m.id})).toThrow('不可联系');
  }
  expect(read().leads[0].messages.at(-1).status).toBe('draft');
});
it.each(['hub','draft'])('同分钟的回复不倒置为新来信，之前的分钟和未来时间被拒绝（%s）',source=>{
  const l=incoming();
  const submit=source==='draft'?((d)=>data=>leadAction(email,{action:'sent',leadId:l.id,messageId:d.id,...data}))(draft(l.id)):
    data=>customerOperations(email,{action:'reply',customerId,leadId:l.id,messageId:l.messages[0].id,text:'请核对尺寸',revision:0,...data});
  for(const second of [-60,12,500])expect(()=>submit({...replyData,sentAt:at(second)})).toThrow('时间');
  submit(replyData);
  expect(read().leads[0].messages.at(-1).sentAt).toBe(at(15));
  expect(stats()).toEqual({pending:0,responded:0});
  incoming(55);expect(stats()).toEqual({pending:1,responded:0});
  incoming(61);expect(stats()).toEqual({pending:1,responded:1});
});
it('错会话的平台回执不能挡住本会话的回复核对和本人登记',()=>{
  const l=incoming(),space=readWorkspace(email),messageId=l.messages[0].id;
  const other={id:'receipt',replyTo:messageId,accountId:'b',channel:'私信',direction:'outbound',status:'sent_platform',
    source:'channel_receipt',sentAt:at(20),text:'另一账号的回复'};
  space.acquisition.leads[0].messages.push(other);
  writeWorkspace(email,space);
  const request={customerId,leadId:l.id,messageId,revision:0,text:'请核对尺寸'};
  const check=()=>leadAction(email,{...request,action:'check-reply'});
  const submit=()=>customerOperations(email,{...request,action:'reply',confirmed:true,note:'已核实发送',sentAt:at(30)});
  expect(stats().pending).toBe(1);
  check();
  submit();
  expect(stats().pending).toBe(0);
  expect(read().leads[0].messages[1]).toEqual(other);
  expect(check).toThrow();
  expect(submit).toThrow();
});
it('时间写反的旧回复不会制造回应，可核对原消息后更正并保留原值',()=>{
  const l=incoming(),reply=draft(l.id),space=readWorkspace(email);
  Object.assign(space.acquisition.leads[0].messages.at(-1),{status:'sent_manual',sentAt:at(0),evidence:'旧依据'});
  writeWorkspace(email,space);
  expect(stats()).toEqual({pending:1,responded:0});
  const repair={customerId,action:'reply',revision:0,leadId:l.id,messageId:l.messages[0].id,correctReplyId:reply.id,note:'核对时间',sentAt:at(32),confirmed:true};
  expect(()=>customerOperations(email,{...repair,correctReplyId:'unknown'})).toThrow('变化');
  customerOperations(email,repair);
  expect(stats()).toEqual({pending:0,responded:0});
  const messages=read().leads[0].messages;
  expect(messages).toHaveLength(2);
  expect(messages[1]).toMatchObject({text:reply.text,id:reply.id,sentAt:at(32),timeHistory:[{sentAt:at(0),evidence:'旧依据'}]});
  expect(()=>customerOperations(email,repair)).toThrow('变化');
});
it('根据原话、缺失条件和已确认约定建议下一步，停止联系时没有引导',()=>{
  const l=incoming(),{contacts,policy}=qualificationDirectory(read(),customerId),scope=contacts.get(l.id).summary;
  const tip=(x={})=>followupGuide(l,{...scope,...x},policy);
  expect(tip().step).toContain('计价方式');
  expect(tip({sources:[],code:'B',assessment:{fit:'unknown',need:'specific'}}).step).toContain(policy.fitCriteria);
  expect(tip({code:'A',assessment:{commitment:'quote'}})).toMatchObject({target:'schedule',step:expect.stringContaining('有效期')});
  expect(tip({code:'blocked'})).toBeNull();
  expect(tip({code:'paused'})).toBeNull();
  expect(tip({code:'service'}).step).toContain('人工');
  expect(read().leads[0].messages).toHaveLength(1);
});

it('路径汇总纳入无转化投入，首个归因只计一次，跨路径重叠单列',()=>{
  const publicationId=registerOwnedPublication(email,base).acquisition.publications[0].id;
  const lead=incoming(),a=read();
  const [l]=a.leads;
  a.signals.push({...shared,id:'s',leadId:lead.id,text:'请上门',status:'confirmed',collectedAt:at(5),keyword:'拉篮'});
  l.signalIds=['s'];
  l.messages[0].publicationId=publicationId;
  l.events=[{type:'qualification',at:at(50),assessment:{fit:'yes',need:'specific',commitment:'quote',note:'约定报价',observedAt:at(40)},qualifiedActions:['quote']}];
  a.tasks=[{id:'t',customerId,platforms:[platform],query:'台面',createdAt:at(10)}];
  const spend=(key,cost,minutes)=>({customerId,sourceKey:'k:小红书:'+key,at:at(41),path:'主动',label:key,cost,minutes});
  a.acquisitionSpend=[spend('拉篮',30,10),spend('台面',20,30),{...spend('台面',500,200),demo:true},
    {...spend('台面',500,200),customerId:'other'},{...spend('台面',500,200),at:at(-10*86400)}];
  const report=()=>acquisitionReport(a,customerId,7);
  const path=()=>report().paths.find(x=>x.path==='主动');
  expect(report()).toMatchObject({total:1,overlapEffective:1});
  expect(path()).toMatchObject({sources:2,effective:1,perCost:50,perMinutes:40,zeroEffectiveCost:20,zeroEffectiveMinutes:30});
  expect(report().paths.find(x=>x.path==='内容')).toMatchObject({effective:0,cost:null,perCost:null});
  a.acquisitionSpend[1].cost=null;
  expect(path()).toMatchObject({cost:30,missingCost:1,perCost:null,perMinutes:40});
  a.acquisitionSpend[1].cost=0;
  expect(path()).toMatchObject({cost:30,missingCost:0,perCost:30,zeroEffectiveCost:0});
  l.events=[];
  expect(path()).toMatchObject({effective:0,perCost:null,perMinutes:null,minutes:40,cost:30});
});
it('首回按会话计时，补充来信不重置等候，缺失时间不补零；旧成交和结束未成交各按发生时间',()=>{
  const a=read();
  const inbound=(id,when)=>({id,direction:'inbound',channel:'私信',accountId,receivedAt:at(when)});
  const reply=(id,when)=>({status:'sent_manual',direction:'outbound',accountId,channel:'私信',replyTo:id,sentAt:at(when)});
  const contact=(id,messages)=>({...shared,id,createdAt:at(0),messages});
  a.leads=[contact('a',[inbound('1',0),inbound('2',10),reply('2',90),inbound('3',92)]),
    contact('b',[inbound('4',0),reply('4',30)]),contact('c',[inbound('5',80),{...reply('5',91),status:'copied'}]),
    contact('d',[inbound('6',-9*86400)]),{...contact('e',[inbound('7',44)]),doNotContact:true},
    contact('f',[{...inbound('8',8),receivedAt:'',createdAt:at(8)}])];
  const closed=(id,when)=>({id,leadId:'a',customerId,stage:'已结束',events:[{at:at(when),stage:'已结束'},{at:at(130),stage:'已结束'}]});
  a.opportunities=[closed('first',5),closed('old',-12*86400)];
  const r=acquisitionReport(a,customerId);
  expect(r.replies).toMatchObject({timed:2,median:60000,pending:2,oldest:{leadId:'c',messageId:'5'}});
  expect(r.endedNeeds).toBe(1);
  expect(r.next).toContain('等待最久');
  expect(r.paths[0]).toMatchObject({newPeople:6,noSend:4,noResponse:1});
  a.leads=[contact('g',[inbound('9',8),{...reply('9',8),sentPrecision:'minute'},inbound('10',36),reply('10',91)])];
  expect(acquisitionReport(a,customerId).replies).toMatchObject({pending:0,median:null,timed:0,untimed:1});
});

it('复制前按业务、本人、未答来信与拒联状态重新核对，不写入发送或草稿',()=>{
  const l=incoming(),before=read();
  const check=(extra={})=>leadAction(email,{action:'check-reply',customerId,leadId:l.id,messageId:l.messages[0].id,revision:0,text:'要量的是柜内净宽。',...extra});
  check();
  expect(read()).toEqual(before);
  expect(()=>check({customerId:'different'})).toThrow();
  expect(()=>check({text:''})).toThrow();
  expect(()=>check({revision:1})).toThrow();
  const latest=incoming(55).messages.at(-1);
  expect(()=>check()).toThrow('会话已变化');
  check({messageId:latest.id});
  leadAction(email,{action:'block',leadId:l.id,note:'客户已要求停止联系'});
  expect(()=>check({messageId:latest.id,revision:read().leads[0].operationRevision||0})).toThrow('不可联系');
});
