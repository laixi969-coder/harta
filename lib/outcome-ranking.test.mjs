import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { qualificationDirectory } from '../js/lead-qualification.js';
import { opportunityView } from '../js/opportunity-queue.js';
import { generateContactSuggestion, importSignals, leadAction, recordInquiry, reviewSignal, saveAccount } from './acquisition-workspace.mjs';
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

function progressRequest(thread,message){
  const {contacts,policy}=qualificationDirectory(get(),customerId);
  const scope=contacts.get(thread.leadId).scopes[0];
  return {...thread,baseRevision:scope.assessment?.revision||0,opportunityRevision:scope.opportunity.revision,
    policyRevision:policy.revision,evidenceVersion:scope.evidenceVersion,productBasis:scope.productBasis,
    messageId:message.id,sourceQuote:message.text,result:'effective'};
}
it('快捷核实重新检查原话、渠道、最新消息和预约版本，撤销同步清理预约提醒',()=>{
  const thread=outreach();
  vi.setSystemTime(sent+60000);
  const other=receive({...thread,channel:'评论'});
  expect(()=>action('confirm-progress',progressRequest(thread,other))).toThrow();
  vi.setSystemTime(sent+120000);
  const first=progressRequest(thread,receive(thread));
  expect(()=>action('confirm-progress',{...first,sourceQuote:'另一条消息'})).toThrow();
  vi.setSystemTime(sent+180000);
  const latest=receive(thread,'我确定明天两点来拍证件照');
  expect(()=>action('confirm-progress',first)).toThrow();
  const current=progressRequest(thread,latest);
  action('confirm-progress',current);
  expect(()=>action('confirm-progress',current)).toThrow();
  expect(view(sent+7*day).calibration.groups).toMatchObject([{replies:1,appointments:0}]);
  const nextAt=new Date(sent+day).toISOString();
  const booking={...progressRequest(thread,latest),result:'appointment',nextAt};
  expect(()=>action('confirm-progress',{...booking,nextAt:now()})).toThrow();
  action('confirm-progress',booking);
  expect(get().opportunities[0]).toMatchObject({nextAt,nextStep:'按约接待客户'});
  expect(()=>action('opportunity',{...thread,id:thread.opportunityId,baseRevision:booking.opportunityRevision,title:'旧表单',note:'旧记录'})).toThrow();
  expect(view(sent+7*day).calibration.groups).toMatchObject([{attempts:1,replies:1,appointments:1}]);
  action('clear-qualification',{...progressRequest(thread,latest),note:'核实预约已取消'});
  expect(get().opportunities[0]).toMatchObject({nextAt:'',nextStep:''});
  expect(view(sent+7*day).calibration.groups).toMatchObject([{replies:0,appointments:0}]);
});
it('预约后另行登记的计划不会被撤销预约误删',()=>{
  const thread=outreach();
  vi.setSystemTime(sent+60000);
  const latest=receive(thread);
  action('confirm-progress',{...progressRequest(thread,latest),result:'appointment',nextAt:new Date(sent+day).toISOString()});
  const op=get().opportunities[0];
  const plan={nextAt:new Date(sent+2*day).toISOString(),nextStep:'交付照片'};
  action('opportunity',{...thread,id:op.id,baseRevision:op.revision,title:op.title,note:'调整安排',...plan});
  action('clear-qualification',{...progressRequest(thread,latest),note:'核实原约定不准确'});
  expect(get().opportunities[0]).toMatchObject(plan);
});
it('补录以已发送记录为准，不能改绑账号、跨业务、预填未来回复或重复提交',()=>{
  const thread=outreach();
  const inResponseTo=get().leads[0].messages[0].id;
  const reply={customerId,inResponseTo,leadId:thread.leadId,accountId:'other',authorId:'unrelated',channel:'评论',text:'可以约明天下午么？'};
  expect(()=>recordInquiry(email,{...reply,receivedAt:now()})).toThrow();
  expect(()=>recordInquiry(email,{...reply,receivedAt:new Date(sent+1000).toISOString()})).toThrow();
  vi.setSystemTime(sent+60000);
  expect(()=>recordInquiry(email,{...reply,customerId:'other',receivedAt:now()})).toThrow();
  recordInquiry(email,{...reply,receivedAt:now()});
  expect(()=>recordInquiry(email,{...reply,receivedAt:now()})).toThrow();
  const [lead]=get().leads;
  expect(lead.authorId).toBe(buyer.authorId);
  expect(lead.messages).toHaveLength(2);
  expect(lead.messages[1]).toMatchObject({direction:'inbound',opportunityId:thread.opportunityId,channel:thread.channel,accountId:thread.accountId});
});
it('首触登记要求本人确认和真实账号，拦截跨需求、重复、禁联和过期记录',()=>{
  importSignals(email,{customerId,source:'摄影评论',rows:[{...buyer,text:'明天可以预约吗',publishedAt:now(),
    url:'https://www.xiaohongshu.com/explore/abc123',recordId:'buyer-1'}]});
  reviewSignal(email,{signalId:get().signals[0].id,action:'confirm',note:'已核实客户需求'});
  const leadId=get().leads[0].id;
  saveAccount(email,{customerId,platform:buyer.platform,name:'工作室账号'});
  vi.setSystemTime(sent);
  const {contacts}=qualificationDirectory(get(),customerId);
  const scope=contacts.get(leadId).scopes[0];
  const report=patch=>leadAction(email,{action:'first-touch',customerId,leadId,revision:0,opportunityRevision:0,
    evidenceVersion:scope.evidenceVersion,accountId:get().accounts[0].id,channel:'私信',confirmed:true,sentAt:now(),
    text:'明天上午有档期',...patch});
  for(const patch of [{accountId:'unknown'},{confirmed:false},{opportunityId:'unknown'},{revision:5},
    {sentAt:new Date(sent-120000).toISOString()},{sentAt:new Date(sent+500).toISOString()}])expect(()=>report(patch)).toThrow();
  leadAction(email,{leadId,action:'block',note:'客户要求停止联系'});
  expect(()=>report({})).toThrow();
  expect(get().leads[0].messages).toHaveLength(0);
  leadAction(email,{leadId,action:'unblock',note:'客户再次主动咨询并同意联系'});
  report({});
  expect(()=>report({revision:1})).toThrow();
  expect(get().leads[0]).toMatchObject({stage:'已联系',messages:[{status:'sent_manual',sentAt:now()}]});
  expect(view(sent+7*day).calibration.groups).toMatchObject([{attempts:1,replies:0,appointments:0,won:0}]);
});

it('二次跟进只限原会话，复制不计联系，修改渠道、重放或抢跑都不能多发一轮',async()=>{
  const thread=outreach();
  const prior=get().leads[0].messages[0];
  let calls=0;
  const draft=extra=>generateContactSuggestion(email,{...thread,customerId,phase:'followup',templateOnly:true,...extra},
    {ready:()=>true,chatFn:()=>{calls++;throw Error('不应调用模型');}});
  await expect(draft()).rejects.toThrow('24');
  vi.setSystemTime(sent+day);
  await expect(draft({channel:'评论'})).rejects.toThrow('渠道');
  const suggestion=await draft();
  expect(suggestion.method).toBe('template');
  expect(calls).toBe(0);
  const lead=get().leads[0];
  const scope=qualificationDirectory(get(),customerId).contacts.get(lead.id).scopes[0];
  const save=patch=>leadAction(email,{...thread,customerId,action:'follow-up',opportunityRevision:scope.opportunity.revision,
    revision:lead.operationRevision||0,priorId:prior.id,evidenceVersion:scope.evidenceVersion,text:suggestion.text,sentAt:now(),confirmed:true,...patch});
  for(const patch of [{sentAt:new Date(sent+day-1).toISOString()},{confirmed:false},{priorId:'unrelated'},{text:prior.text+'！'}])
    expect(()=>save(patch)).toThrow();
  save({action:'check-touch'});
  expect(get().leads[0].messages).toHaveLength(1);
  save({accountId:'other',channel:'评论'});
  expect(get().leads[0].messages[1]).toMatchObject({channel:'私信',accountId:thread.accountId,followupOf:prior.id});
  expect(()=>save({revision:1})).toThrow();
  await expect(draft()).rejects.toThrow('一次');
  expect(view(sent+7*day).calibration.groups).toMatchObject([{attempts:1,replies:0}]);
});
it('回访草稿生成后有新来信立刻停止回访，旧文案不可继续复制或登记',async()=>{
  const thread=outreach();
  vi.setSystemTime(sent+day);
  const lead=get().leads[0],op=get().opportunities[0];
  const scope=qualificationDirectory(get(),customerId).contacts.get(lead.id).scopes[0];
  const old={...thread,customerId,opportunityRevision:op.revision,revision:lead.operationRevision||0,
    priorId:lead.messages[0].id,evidenceVersion:scope.evidenceVersion,text:'可以提前核对改期条件',sentAt:now(),confirmed:true};
  leadAction(email,{...old,action:'check-touch'});
  const m=receive(thread,'预算有限，感觉太贵了');
  for(const action of ['check-touch','follow-up'])expect(()=>leadAction(email,{...old,action})).toThrow();
  const draft=extra=>generateContactSuggestion(email,{...thread,customerId,templateOnly:true,...extra});
  await expect(draft({phase:'followup'})).rejects.toThrow();
  await expect(draft({messageId:'wrong'})).rejects.toThrow();
  expect((await draft({messageId:m.id,phase:'reply'})).salesPlan.skillId).toBe('objection');
});

it.each([['怎么预约','ask'],['钢琴课怎么报名试听','tell']])('实际发送的两期结果能调整 %s 的开场，撤回后恢复默认草稿',async(text,choice)=>{
  saveAccount(email,{customerId,platform:buyer.platform,name:'工作室账号'});
  importSignals(email,{customerId,source:'平台评论',rows:[{...buyer,text,publishedAt:now(),
    url:'https://www.xiaohongshu.com/explore/abc123',recordId:'new-buyer'}]});
  reviewSignal(email,{signalId:get().signals[0].id,action:'confirm',note:'已核实需求'});
  const space=readWorkspace(email),a=space.acquisition,[contact]=a.leads,[signal]=a.signals;
  const accountId=a.accounts[0].id;
  const draft=patch=>generateContactSuggestion(email,{customerId,accountId,channel:'私信',leadId:contact.id,
    phase:'opening',templateOnly:true,...patch},{ready:()=>{throw Error('不可调用模型');}});
  const baseline=await draft();
  for(let i=0;i<40;i++){
    const id='history'+i,authorId='author'+i,leadId='lead'+i,won=i<20;
    const when=minutes=>new Date(sent-(i%2?60:12)*day+minutes*60000).toISOString();
    a.signals.push({...signal,id,leadId,authorId,review:{...signal.review,at:when(-5)},publishedAt:when(-10)});
    const question=won===(choice==='ask');
    const message={accountId,channel:'私信',id:'out'+i,text:'我先核实顾客王先生的专属报价。'+(question?'哪天方便？':''),
      direction:'outbound',sentAt:when(0),status:'sent_manual'};
    a.leads.push({...contact,id:leadId,authorId,signalIds:[id],messages:[message],stage:won?'已成交':'已联系',
      events:won?[{type:'followup',at:when(120),stage:'已成交'}]:[]});
  }
  writeWorkspace(email,space);
  const applied=await draft();
  expect(applied.salesPlan.openingHint).toMatchObject({choice,reason:'登记成交 20/20 对 0/20'});
  expect(applied.text).not.toBe(baseline.text);
  expect(applied.text.includes('？')).toBe(choice==='ask');
  expect(applied.text).not.toContain('王先生');
  expect((await draft({channel:'评论'})).text).toBe(baseline.text);
  if(choice==='ask'){
    a.signals[0].text='明天怎么预约';
    writeWorkspace(email,space);
    expect((await draft()).text).not.toContain('哪个时段');
    a.signals[0].text=text;
  }
  for(const l of a.leads.slice(1))l.stage='已联系';
  writeWorkspace(email,space);
  expect((await draft()).text).toBe(baseline.text);
  expect(get().leads[0].messages).toEqual([]);
});
