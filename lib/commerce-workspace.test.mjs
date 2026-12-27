import { businessSearchTerms } from './problem-observation-data.mjs';
import { salesKnowledge } from './sales-knowledge.mjs';
import { SALES_STRATEGY_VERSION } from './sales-strategy.mjs';
import { businessResults } from '../js/business-results.js';
import { qualificationDirectory } from '../js/lead-qualification.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll,afterAll,beforeEach,it,expect } from 'vitest';
import { readWorkspace,writeWorkspace,publicWorkspace,setContentState } from './workspace.mjs';
import { commerceAction,commerceWorkspace,startOutreachDraft } from './commerce-workspace.mjs';
import { productScope } from './product-scope.mjs';
import { importSignals,reviewSignal,saveAccount,recordInquiry,leadAction,generateContactSuggestion,preparePublication } from './acquisition-workspace.mjs';
import { createAgent,saveAgent,startAgentTrial,agentAction } from './business-agents.mjs';
const root=process.cwd(),email='commerce@example.test';let dir;
const seed=()=>({customers:[{id:'c1',name:'照明业务',hunt:'其他行业',pitch:'照明产品',track:'存量',packs:[],drops:[]},{id:'c2',name:'同名业务',hunt:'其他行业',pitch:'另一业务',track:'存量',packs:[],drops:[]}],feedback:{},ledger:[],contentStates:{}});
const get=()=>commerceWorkspace(email).acquisition;
const action=(action,more={})=>commerceAction(email,{customerId:'c1',action,...more});
const createProduct=()=>{action('product',{name:'阅读灯',facts:'适用于书桌，使用插座',source:'产品说明书'});return get().products.at(-1);};
const signal=(extra={})=>({platform:'抖音',text:'想买不用打孔的灯，有推荐吗？',url:'https://www.douyin.com/video/123?comment=1',recordId:'comment1',authorId:'buyer1',authorName:'小夏',...extra});
const now=()=>new Date(Date.now()-1000).toISOString();
function source(){action('target',{name:'其他账号',url:'https://www.douyin.com/user/author1',platform:'抖音',recordId:'author1'});const t=get().targets[0];action('work',{targetId:t.id,title:'书桌照明怎么选',url:'https://www.douyin.com/video/123',recordId:'123',description:'讨论台灯与壁灯的安装条件'});return get().works[0];}
function lead(){const work=source();importSignals(email,{customerId:'c1',workId:work.id,source:'用户提供原评论',rows:[signal()]});reviewSignal(email,{signalId:get().signals[0].id,action:'confirm',note:'已核对求推荐原文'});return get().leads[0];}
function opportunity(l,productIds=[]){action('opportunity',{leadId:l.id,title:'书桌照明',productIds,skuIds:[],signalIds:l.signalIds,stage:'比较中',note:'依据原评论'});return get().opportunities.at(-1);}
async function setup(){const p=createProduct(),l=lead(),o=opportunity(l,[p.id]);saveAccount(email,{customerId:'c1',platform:'抖音',name:'自己的回复账号'});const account=get().accounts[0];createAgent(email,{customerId:'c1'});const ag=get().agents[0];saveAgent(email,{agentId:ag.id,baseVersion:1,config:{...ag.versions[0].config,criteria:'明确照明需求',bindings:[{accountId:account.id,enabled:true}]}});const job=startAgentTrial(email,{agentId:ag.id,signalId:l.signalIds[0]},{ready:()=>false});await job.completion;agentAction(email,{agentId:ag.id,action:'enable'});return {p,l,o,account,ag,input:{customerId:'c1',opportunityId:o.id,agentId:ag.id,accountId:account.id,channel:'评论',signalId:l.signalIds[0]}};}
beforeAll(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-commerce-'));fs.symlinkSync(path.join(root,'vendor'),path.join(dir,'vendor'));process.chdir(dir);});
afterAll(()=>{process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>writeWorkspace(email,seed()));
it('sales documents require confirmation, scope ownership and optimistic versions',()=>{
 const p=createProduct();const input={title:'安装说明',body:'书桌插座需要在旁边',source:'手册',productId:p.id,status:'approved'};
 expect(()=>action('sales-document',input)).toThrow('确认');
 expect(()=>action('sales-document',{...input,confirmed:true,skuId:'foreign'})).toThrow('规格');
 action('sales-document',{...input,confirmed:true});const d=get().salesDocuments[0];
 expect(()=>action('sales-document',{...input,id:d.id,baseRevision:0,confirmed:true})).toThrow('变化');
 expect(()=>commerceAction(email,{action:'sales-document',customerId:'c2',...input,confirmed:true})).toThrow('业务');
 expect(()=>action('sales-document',{...input,confirmed:true,expiresAt:'2020-01-01'})).toThrow('有效期');
});
it('retrieved sales knowledge reaches generation and reviewer; another product never leaks',async()=>{
 const {p,l,o,account}=await setup();action('sales-document',{title:'照明安装 FAQ',body:'照明书桌安装先核对插座的位置。',source:'手册第3页',productId:p.id,status:'approved',confirmed:true});
 action('product',{name:'保密产品'});const p2=get().products.at(-1);action('sales-document',{title:'书桌安装报价',body:'另一产品秘密资料 888 元',source:'测试',productId:p2.id,status:'approved',confirmed:true});
 let request,reviewContext;const r=await generateContactSuggestion(email,{leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'评论'},{ready:()=>true,chatFn:async q=>{request=q;return '我是照明业务这边的，你的书桌旁有插座吗？';},review:async(_,c)=>{reviewContext=c;return [];}});
 expect(request.user).toContain('插座的位置');expect(request.user).not.toContain('888 元');expect(JSON.parse(request.user).knowledge.some(row=>row.productId===p2.id)).toBe(false);expect(reviewContext.sourceMaterial).toContain('第3页');expect(r.salesPlan.skillId).toBe('opening');expect(r.salesPlan.references.some(r=>r.kind==='document')).toBe(true);
});
it('document updates invalidate saved drafts and racing generation',async()=>{
 const {p,l,input}=await setup();const fields={title:'书桌安装 FAQ',body:'书桌照明安装核对插座',source:'手册',productId:p.id,status:'approved',confirmed:true};action('sales-document',fields);
 await startOutreachDraft(email,input,{ready:()=>false}).completion;const m=get().leads[0].messages.at(-1);expect(m.salesPlan.version).toBe(SALES_STRATEGY_VERSION);
 let resolve;const task=startOutreachDraft(email,input,{ready:()=>true,chatFn:()=>new Promise(r=>resolve=r),review:async()=>[]});const d=get().salesDocuments[0];action('sales-document',{...fields,id:d.id,baseRevision:d.revision,body:'书桌照明安装更新'});
 expect(()=>leadAction(email,{leadId:l.id,messageId:m.id,action:'check-copy'})).toThrow('销售资料');resolve('请核对插座');await task.completion;expect(get().outreachRuns.at(-1).status).toBe('failed');expect(get().leads[0].messages).toHaveLength(1);
});
it('购买意愿识别更新后不再允许复制旧策略草稿，原文仍可核对',async()=>{
 const {l,input}=await setup();
 await startOutreachDraft(email,input,{ready:()=>false}).completion;
 const space=readWorkspace(email),draft=space.acquisition.leads[0].messages.at(-1);
 draft.salesPlan.version='harta-sales-2';
 writeWorkspace(email,space);
 for(const action of ['check-copy','copy'])expect(()=>leadAction(email,{leadId:l.id,messageId:draft.id,action})).toThrow('销售策略已更新');
 expect(get().leads[0].messages.at(-1)).toMatchObject({status:'draft',text:draft.text});
});
it('rejection in a received message blocks legacy suggestion and agent drafting',async()=>{
 const {l,o,input,account}=await setup();recordInquiry(email,{customerId:'c1',leadId:l.id,opportunityId:o.id,platform:l.platform,authorId:l.authorId,authorName:l.authorName,accountId:account.id,channel:'私信',text:'不要再联系我',evidence:'原消息',receivedAt:now()});
 expect(()=>startOutreachDraft(email,{...input,channel:'私信'},{ready:()=>false})).toThrow('停止');
 await expect(generateContactSuggestion(email,{leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'私信'},{ready:()=>false})).rejects.toThrow('停止');
});
it('base service prices are exact facts until a SKU is added',()=>{
 action('product',{name:'咨询服务',priceTerms:'200 元/小时',source:'服务价目表'});const p=get().products[0];const before=productScope(readWorkspace(email),'c1',{productIds:[p.id]});expect(before.products[0].hasVariants).toBe(false);expect(before.products[0].priceTerms).toContain('200');
 action('sku',{productId:p.id,name:'专业咨询',priceTerms:'300 元/小时',source:'价目表'});const after=productScope(readWorkspace(email),'c1',{productIds:[p.id]});expect(after.hash).not.toBe(before.hash);expect(after.products[0].hasVariants).toBe(true);
});
it('expired product and SKU prices remain in history but cannot enter a current quote',()=>{
 action('product',{name:'咨询服务',priceTerms:'200 元/小时',priceExpiresAt:'2020-01-01',source:'旧价目表'});const p=get().products[0];expect(p.priceTerms).toContain('200');
 let scope=productScope(readWorkspace(email),'c1',{productIds:[p.id]});expect(scope.products[0].priceTerms).toBe('');expect(scope.products[0].priceExpired).toBe(true);
 action('sku',{productId:p.id,name:'专业咨询',priceTerms:'300 元/小时',priceExpiresAt:'2020-01-01',source:'旧价目表'});const sku=get().skus[0];scope=productScope(readWorkspace(email),'c1',{productIds:[p.id],skuIds:[sku.id]});expect(scope.skus[0].priceTerms).toBe('');
});
it('product and SKU ownership, mandatory provenance and optimistic edits',()=>{const p=createProduct();expect(()=>action('sku',{productId:p.id,name:'白色',priceTerms:'100 元'})).toThrow('来源');action('sku',{productId:p.id,name:'白色',priceTerms:'100 元/台，门店报价',source:'人工确认'});const sku=get().skus[0];expect(()=>productScope(readWorkspace(email),'c2',{productIds:[p.id]})).toThrow('业务');expect(()=>productScope(readWorkspace(email),'c1',{skuIds:[sku.id]})).toThrow('规格');expect(()=>action('product',{id:p.id,baseRevision:0,name:'覆盖'})).toThrow('变化');expect(get().products[0].name).toBe('阅读灯');expect(()=>commerceAction('other@example.test',{action:'product',customerId:'c1',name:'越权'})).toThrow('业务');});
it('single service can have no SKU and multiple product scope does not include other catalog facts',()=>{const p=createProduct();action('product',{name:'秘密产品',facts:'秘密售价',source:'资料'});const scope=productScope(readWorkspace(email),'c1',{productIds:[p.id]});expect(scope.skus).toEqual([]);expect(scope.text).not.toContain('秘密售价');expect(productScope(readWorkspace(email),'c1',{}).text).toBe('');});
it('source account != owned sender; author identity is derived and excluded',()=>{const work=source();importSignals(email,{customerId:'c1',workId:work.id,source:'原文',rows:[signal(),signal({recordId:'reply1',authorId:'author1',parentRecordId:'comment1',text:'作者回复'})]});expect(get().signals[1].isAuthorReply).toBe(true);expect(()=>reviewSignal(email,{signalId:get().signals[1].id,action:'confirm',note:'强行确认'})).toThrow('作者');expect(get().accounts).toHaveLength(0);expect(()=>importSignals(email,{customerId:'c2',workId:work.id,source:'原文',rows:[signal()]})).toThrow('业务');});
it('comment import rejects cyclic replies and partial invalid batches without writes',()=>{const work=source();expect(()=>importSignals(email,{customerId:'c1',workId:work.id,source:'原文',rows:[signal({recordId:'a',parentRecordId:'b'}),signal({recordId:'b',parentRecordId:'a'})]})).toThrow('循环');expect(get().signals).toHaveLength(0);expect(()=>importSignals(email,{customerId:'c1',workId:work.id,source:'原文',rows:[signal(),signal({url:'javascript:alert(1)'})]})).toThrow();expect(get().signals).toHaveLength(0);});
it('评论指向其他明确作品时整批拒绝，兼容同作品链接与待核对短链',()=>{
 const work=source();
 expect(()=>importSignals(email,{customerId:'c1',workId:work.id,source:'评论',rows:[signal(),signal({recordId:'other',url:'https://www.douyin.com/video/999'})]})).toThrow('评论链接与关联作品不一致');
 expect(get().signals).toHaveLength(0);
 importSignals(email,{customerId:'c1',workId:work.id,source:'评论',rows:[signal({url:'https://www.douyin.com/share/video/123?comment_id=42'}),signal({recordId:'short',url:'https://v.douyin.com/abc/'})]});
 expect(get().signals).toHaveLength(2);
});
it('source duplicates are idempotent and stable identities do not duplicate people',()=>{const l=lead(),w=get().works[0];importSignals(email,{customerId:'c1',workId:w.id,source:'重读',rows:[signal(),signal({recordId:'comment2'})]});expect(get().signals).toHaveLength(2);reviewSignal(email,{signalId:get().signals[1].id,action:'confirm',note:'同一人补充需求'});expect(get().leads).toHaveLength(1);expect(get().leads[0].id).toBe(l.id);expect(()=>action('target',{name:'重复',platform:'抖音',url:get().targets[0].url})).toThrow('已存在');});
it('same contact has independent purchase stages; no hidden legacy stage mutation',()=>{const l=lead(),one=opportunity(l);const two=opportunity(l);action('opportunity',{id:one.id,baseRevision:one.revision,leadId:l.id,title:one.title,stage:'已成交',note:'人工核对成交记录',productIds:[],skuIds:[],signalIds:l.signalIds});expect(get().opportunities.find(o=>o.id===two.id).stage).toBe('比较中');expect(get().leads[0].stage).toBe('值得跟进');expect(()=>action('opportunity',{id:one.id,baseRevision:one.revision,leadId:l.id,title:'过期提交',note:'依据'})).toThrow('变化');});
it('成交金额按单次需求记录，未知与零分开且旧客户端不会清空',()=>{
 const l=lead(),o=opportunity(l);expect(o.amount).toBeNull();
 const base={id:o.id,leadId:l.id,title:o.title,stage:'已成交',note:'人工核对',productIds:[],skuIds:[],signalIds:l.signalIds};
 action('opportunity',{...base,baseRevision:o.revision,amount:'128.50'});let saved=get().opportunities.find(x=>x.id===o.id);expect(saved.amount).toBe(128.5);expect(saved.events.at(-1).amount).toBe(128.5);
 action('opportunity',{...base,baseRevision:saved.revision});saved=get().opportunities.find(x=>x.id===o.id);expect(saved.amount).toBe(128.5);
 for(const bad of ['-1','1.234','1e3','10000000000',{}])expect(()=>action('opportunity',{...base,baseRevision:saved.revision,amount:bad})).toThrow('金额');
 action('opportunity',{...base,baseRevision:saved.revision,amount:'0'});saved=get().opportunities.find(x=>x.id===o.id);expect(saved.amount).toBe(0);action('opportunity',{...base,baseRevision:saved.revision,amount:''});expect(get().opportunities.find(x=>x.id===o.id).amount).toBeNull();
});
it('cannot enable automatic messaging by forging capability flags',async()=>{const {o}=await setup();for(const mode of ['auto','confirm'])expect(()=>action('mode',{opportunityId:o.id,mode,capabilities:{send:true,receive:true}})).toThrow('尚未验证');});
it('agent requires active binding and concrete original comment; templates never claim sent',async()=>{const {input,account}=await setup();expect(()=>startOutreachDraft(email,{...input,signalId:''})).toThrow('原评论');expect(()=>startOutreachDraft(email,{...input,accountId:get().targets[0].id})).toThrow('账号');const job=startOutreachDraft(email,input,{ready:()=>false});await job.completion;expect(get().outreachRuns.at(-1).status).toBe('limited');const m=get().leads[0].messages.at(-1);expect(m.status).toBe('draft');expect(m.accountId).toBe(account.id);expect(m.channel).toBe('评论');expect(m.productScope.products[0].name).toBe('阅读灯');});
it('handoff during generation discards late output and duplicate starts are blocked',async()=>{const {input,o}=await setup();let resolve;const job=startOutreachDraft(email,input,{ready:()=>true,chatFn:()=>new Promise(r=>resolve=r),review:async()=>[]});expect(()=>startOutreachDraft(email,input,{ready:()=>false})).toThrow('正在起草');action('handoff',{opportunityId:o.id,note:'需要人工'});resolve('请问书桌的位置固定吗？');await job.completion;expect(get().outreachRuns.at(-1).status).toBe('failed');expect(get().leads[0].messages).toHaveLength(0);});
it('agent pause, product changes and refusal invalidate copying; manual sends require evidence',async()=>{const {input,p,l,ag}=await setup();await startOutreachDraft(email,input,{ready:()=>false}).completion;let m=get().leads[0].messages.at(-1);agentAction(email,{agentId:ag.id,action:'pause'});expect(()=>leadAction(email,{leadId:l.id,messageId:m.id,action:'check-copy'})).toThrow('暂停');action('product',{id:p.id,baseRevision:p.revision,name:p.name,facts:'新事实',source:'新版说明书'});expect(get().leads[0].messages.at(-1).stale).toBe(true);expect(()=>leadAction(email,{leadId:l.id,messageId:m.id,action:'sent',confirmed:true})).toThrow('依据');leadAction(email,{leadId:l.id,action:'block',note:'对方拒绝联系'});expect(()=>leadAction(email,{leadId:l.id,messageId:m.id,action:'copy'})).toThrow('禁止');});
it('channel, account and need isolate incoming events and draft context',async()=>{const {l,o,p,account}=await setup(), other=opportunity(l);const inquiry={customerId:'c1',leadId:l.id,platform:'抖音',authorId:l.authorId,authorName:l.authorName,accountId:account.id,channel:'私信',text:'另一单的秘密信息',evidence:'原消息',receivedAt:now(),opportunityId:other.id};recordInquiry(email,inquiry);let request;await generateContactSuggestion(email,{leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'私信'},{ready:()=>true,chatFn:async r=>{request=r;return '请说明安装条件';},review:async()=>[]});expect(request.user).not.toContain('另一单的秘密信息');expect(request.user).toContain(p.name);expect(()=>recordInquiry(email,{...inquiry,leadId:'not-this-contact'})).toThrow('联系人');});
it('product update flags drafts and blocks legacy publication shortcuts without changing history',()=>{const p=createProduct(),s=readWorkspace(email);const pack={id:'draft1',tier:'今日',copies:{},shells:{小红书:[{title:'原版本',body:'按说明书选择'}]},productScope:productScope(s,'c1',{productIds:[p.id]})};s.customers[0].drops.push(pack);writeWorkspace(email,s);action('product',{id:p.id,baseRevision:p.revision,name:p.name,facts:'新版参数',source:'新说明书'});const view=publicWorkspace(readWorkspace(email)),updated=view.customers[0].drops[0];expect(updated.productReview.required).toBe(true);expect(updated.shells.小红书[0].title).toBe('原版本');expect(setContentState(email,{packId:'draft1',keys:['draft1::x'],status:'published'}).error).toContain('资料');expect(()=>action('content-review',{packId:pack.id,confirmed:true,note:'已核对',scopeHash:'stale',contentHash:updated.productReview.contentHash})).toThrow('更新');action('content-review',{packId:pack.id,confirmed:true,note:'已核对正文，无参数承诺',scopeHash:updated.productReview.currentHash,contentHash:updated.productReview.contentHash});expect(publicWorkspace(readWorkspace(email)).customers[0].drops[0].productReview.required).toBe(false);expect(readWorkspace(email).customers[0].drops[0].productReviews[0].previous.products[0].facts).toContain('使用插座');});
it('new business skips service identity wizard and existing fields survive normalization',()=>{commerceAction(email,{action:'business',name:'自己的品牌',pitch:'照明产品',hunt:'其他行业'});expect(readWorkspace(email).customers).toHaveLength(3);const p=createProduct();const s=readWorkspace(email);s.customers[0].pitch='修改业务';writeWorkspace(email,s);expect(get().products[0].id).toBe(p.id);});
it('a duplicate platform message cannot be rebound to another need or contact',async()=>{const {l,o,account}=await setup(),other=opportunity(l);const input={customerId:'c1',leadId:l.id,platform:'抖音',authorId:l.authorId,authorName:l.authorName,accountId:account.id,channel:'私信',text:'书桌灯安装怎么处理',evidence:'原消息',receivedAt:now(),opportunityId:o.id,messageId:'platform-message-1'};recordInquiry(email,input);recordInquiry(email,input);expect(get().leads[0].messages).toHaveLength(1);expect(()=>recordInquiry(email,{...input,opportunityId:other.id})).toThrow('消息 ID');expect(()=>recordInquiry(email,{...input,leadId:'foreign'})).toThrow();expect(()=>recordInquiry(email,{...input,text:'另一段原文'})).toThrow('消息 ID');expect(get().leads[0].messages).toHaveLength(1);});
it('duplicate comment IDs across videos in the same batch fail atomically',()=>{const one=source();action('work',{targetId:one.targetId,title:'另一视频',url:'https://www.douyin.com/video/456',recordId:'456'});const two=get().works[1];expect(()=>importSignals(email,{customerId:'c1',source:'原文',rows:[signal({workId:one.id}),signal({workId:two.id,url:two.url})]})).toThrow('冲突');expect(get().signals).toHaveLength(0);});
it('provider errors cannot leak secrets via coincidental business keywords',async()=>{const {input}=await setup();await startOutreachDraft(email,input,{ready:()=>true,chatFn:async()=>{throw new Error('账号 token=secret-fixture');},review:async()=>[]}).completion;expect(get().outreachRuns[0].status).toBe('failed');expect(JSON.stringify(get().outreachRuns)).not.toContain('secret-fixture');});
it('outreach timeout rejects late output and leaves no sendable draft',async()=>{const {input}=await setup();let resolve;const job=startOutreachDraft(email,input,{ready:()=>true,chatFn:()=>new Promise(r=>resolve=r),review:async()=>[],timeoutMs:5});await job.completion;expect(get().outreachRuns[0].status).toBe('failed');expect(get().outreachRuns[0].error).toContain('时长');resolve('请说明你的安装条件');await new Promise(r=>setTimeout(r,10));expect(get().leads[0].messages).toHaveLength(0);});
it('late import of an older inquiry does not redirect a draft or clear newer unanswered messages',async()=>{const {l,o,account}=await setup();const input={customerId:'c1',leadId:l.id,platform:'抖音',authorId:l.authorId,authorName:l.authorName,accountId:account.id,channel:'私信',text:'新咨询',evidence:'原消息',receivedAt:'2026-01-02T10:00:00Z',opportunityId:o.id};recordInquiry(email,input);const newer=get().leads[0].messages[0];recordInquiry(email,{...input,text:'晚导入的旧消息',receivedAt:'2026-01-01T10:00:00Z'});leadAction(email,{leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'私信',action:'draft',text:'请补充安装条件',recipient:l.authorId});let m=get().leads[0].messages.at(-1);expect(m.replyTo).toBe(newer.id);expect(()=>leadAction(email,{leadId:l.id,messageId:m.id,action:'sent',confirmed:true,sentAt:'2026-01-01T11:00:00Z',note:'之前实际发送记录'})).toThrow('收到消息后');expect(get().leads[0].messages.at(-1).status).toBe('draft');expect(get().leads[0].needsReply).toBe(true);});
it('legacy contact takeover can be deliberately resumed without undoing refusal',async()=>{const {l,input}=await setup();leadAction(email,{leadId:l.id,action:'takeover'});expect(()=>startOutreachDraft(email,input,{ready:()=>false})).toThrow('接管');expect(()=>leadAction(email,{leadId:l.id,action:'resume-agent'})).toThrow('依据');leadAction(email,{leadId:l.id,action:'resume-agent',note:'人工确认可以恢复'});await startOutreachDraft(email,input,{ready:()=>false}).completion;expect(get().outreachRuns[0].status).toBe('limited');leadAction(email,{leadId:l.id,action:'block',note:'对方拒绝'});expect(()=>leadAction(email,{leadId:l.id,action:'resume-agent',note:'恢复'})).toThrow('禁止');});
it('legacy suggestion responses also redact provider and review failures',async()=>{const {l}=await setup();for(const failure of [{chatFn:async()=>{throw new Error('api_key=secret-fixture');},review:async()=>[]},{chatFn:async()=> '请说明安装条件',review:async()=>{throw new Error('api_key=secret-fixture');}}]){await expect(generateContactSuggestion(email,{leadId:l.id},{ready:()=>true,...failure})).rejects.toThrow(/未完成/);}});

it('unconfigured model respects acknowledgement instead of repeating discovery questions',async()=>{
 const {l,o,account}=await setup();recordInquiry(email,{customerId:'c1',leadId:l.id,opportunityId:o.id,platform:l.platform,authorId:l.authorId,authorName:l.authorName,accountId:account.id,channel:'私信',text:'谢谢',evidence:'原消息',receivedAt:now()});
 const result=await generateContactSuggestion(email,{leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'私信'},{ready:()=>false});
 expect(result.method).toBe('template');expect(result.salesPlan.skillId).toBe('acknowledging');expect(result.text).toBe('不客气。');
});
it('工作流过期阻止新起草和旧智能体草稿继续用于发送',async()=>{
 const {l,input}=await setup();await startOutreachDraft(email,input,{ready:()=>false}).completion;
 const m=get().leads[0].messages.at(-1),s=readWorkspace(email);s.acquisition.agentRuns[0].playbookVersion='old';writeWorkspace(email,s);
 expect(()=>startOutreachDraft(email,input,{ready:()=>false})).toThrow('当前工作流');
 expect(()=>leadAction(email,{leadId:l.id,messageId:m.id,action:'check-copy'})).toThrow('当前工作流');
});

it('购买需求在成交前冻结最后有效等级，重新打开后按本次事实复核，产品变化不沿用旧 A',()=>{
  const p=createProduct(), l=lead(), o=opportunity(l,[p.id]);
  const assess=baseRevision=>action('qualify-lead',{leadId:l.id,opportunityId:o.id,baseRevision,
    opportunityRevision:get().opportunities[0].revision,policyRevision:0,fit:'yes',need:'specific',commitment:'order',
    sourceKey:'note',observedAt:now(),note:'确认书桌能安装，客户已同意订购'});
  const change=stage=>action('opportunity',{...get().opportunities[0],baseRevision:get().opportunities[0].revision,stage,note:'核实了这笔订单的实际进展'});
  assess(0);change('已成交');
  expect(businessResults(get(),'c1').closedGrades).toEqual({A:{won:1,ended:0}});
  expect(get().opportunities[0].gradeAtClose).toMatchObject({code:'A',assessmentRevision:1});
  change('比较中');expect(businessResults(get(),'c1').closedGrades).toEqual({});
  action('product',{...p,baseRevision:p.revision,facts:'更新后的安装条件'});
  expect(qualificationDirectory(get(),'c1').contacts.get(l.id).summary.review).toContain('产品');
  change('已结束');
  expect(businessResults(get(),'c1').closedGrades).toEqual({unknown:{won:0,ended:1}});
  expect(get().opportunities[0].events.find(e=>e.stage==='已成交').gradeAtClose.code).toBe('A');
});

it('无模型时只按单一有效规格完整回答询价，不挪用基础价或已过期价格',async()=>{
 const {p,l,o,account}=await setup();
 const input={leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'私信'};
 recordInquiry(email,{...input,customerId:'c1',platform:l.platform,authorId:l.authorId,authorName:l.authorName,text:'多少钱？',evidence:'匿名样本',receivedAt:now()});
 const ask=async()=>(await generateContactSuggestion(email,input,{ready:()=>false})).text;
 action('product',{...p,baseRevision:p.revision,priceTerms:'200 元/台，仅限自提'});
 expect(await ask()).toBe('阅读灯，200 元/台，仅限自提');
 action('sku',{productId:p.id,name:'白色',priceTerms:'219 元/台，含运费',source:'规格价目表'});
 expect(await ask()).not.toMatch(/200|219/);
 const sku=get().skus[0];
 action('opportunity',{...o,baseRevision:o.revision,skuIds:[sku.id],note:'已选白色'});
 expect(await ask()).toBe('阅读灯 · 白色，219 元/台，含运费');
 action('sku',{...sku,baseRevision:sku.revision,priceExpiresAt:'2020-01-01'});
 expect(await ask()).not.toMatch(/200|219/);
 expect(get().leads[0].messages).toHaveLength(1);
});
it('确认不适配和明确暂缓均停止本次营销，客户分级与起草一致',async()=>{
 const {l,o,account,input}=await setup();
 const request={leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'私信'};
 action('qualify-lead',{...request,baseRevision:0,opportunityRevision:o.revision,policyRevision:0,fit:'no',need:'specific',commitment:'none',note:'该产品不适用',observedAt:now(),sourceKey:'note'});
 await expect(generateContactSuggestion(email,request,{ready:()=>false})).rejects.toThrow('不适配');
 action('clear-qualification',{...request,baseRevision:1,opportunityRevision:o.revision,policyRevision:0,note:'条件变更'});
 recordInquiry(email,{...request,customerId:'c1',platform:l.platform,authorId:l.authorId,authorName:l.authorName,text:'我已经选了别家，谢谢。',evidence:'匿名样本',receivedAt:new Date().toISOString()});
 expect(qualificationDirectory(get(),'c1').contacts.get(l.id).summary.code).toBe('paused');
 expect(()=>startOutreachDraft(email,{...input,channel:'私信'},{ready:()=>false})).toThrow('暂缓');
 expect(get().leads[0].doNotContact).toBe(false);
});
it('restricts private and pending prices in sales, observation and side-by-side comparison while retaining the source',async()=>{
 const {previewKeywordComparison}=await import('./keyword-comparison.mjs');
 const {observationCatalog}=await import('./problem-observation-data.mjs');
 const customer={id:'c',keywordLibraries:[{id:'b',items:[{id:'w',keyword:'选哪款'}]}]};
 const base={customerId:'c',status:'active',source:'门店确认'},product={...base,id:'p',name:'灯',priceTerms:'999 元'};
 const left={...base,id:'a',productId:'p',name:'蓝款',attributes:'光色：暖白',priceTerms:'219 元/台，限自提'};
 const right={...base,id:'b',productId:'p',name:'白款',attributes:'光色：自然白',priceTerms:'内部底价 136 元'};
 const acquisition={products:[product],skus:[left,right]},space={customers:[customer],acquisition};
 const scope={productIds:['p'],skuIds:['a']},view=()=>observationCatalog(customer,acquisition,scope);
 expect(view().find(s=>s.id==='sku:a')).toMatchObject({scopeLabel:'灯 · 蓝款',text:'光色：暖白\n219 元/台，限自提'});
 expect(JSON.stringify(view())).not.toMatch(/999|136|自然白/);
 for(const priceTerms of ['内部底价 136 元','136 元，待审批','136 元，不得对外']){
   right.priceTerms=priceTerms;
   expect(productScope(space,'c',{...scope,skuIds:['b']}).skus[0].priceTerms).toBe('');
   expect(JSON.stringify(observationCatalog(customer,acquisition))).not.toContain('136');
   const comparison=previewKeywordComparison(space,{customerId:'c',batchId:'b',keywordId:'w',left:'sku:a',right:'sku:b'});
   expect(JSON.stringify(comparison.right)).not.toContain('136');
   expect(JSON.stringify(comparison.left)).toContain('219 元/台，限自提');
   expect(right.priceTerms).toBe(priceTerms);
 }
 left.priceExpiresAt='2020-01-01';
 expect(view().find(s=>s.id==='sku:a').text).toBe('光色：暖白');
});

it('承接范围分业务生效，重复保存安全，旧页面更改不能覆盖新版本',()=>{
  const c=seed().customers[0];
  const scope={baseRevision:0,areas:['杭州','余杭'],services:['换拉篮',' 换拉篮 ','改橱柜'],excluded:['照明']};
  const knowledge=()=>salesKnowledge(readWorkspace(email),'c1',{productIds:[],skuIds:[]});
  const before=knowledge().hash;
  action('business-scope',scope);
  expect(get().businessScopes).toMatchObject([{customerId:'c1',services:['换拉篮','改橱柜'],revision:1}]);
  expect(businessSearchTerms(c,get())).toEqual(['杭州 换拉篮','杭州 改橱柜','余杭 换拉篮']);
  const current=knowledge();
  expect(current.hash).not.toEqual(before);
  expect(current.businessScope.areas).toEqual(scope.areas);
  action('business-scope',scope);
  expect(knowledge().hash).toEqual(current.hash);
  expect(()=>action('business-scope',{...scope,areas:['北京']})).toThrow('刷新');
  expect(()=>action('business-scope',{...scope,baseRevision:1,excluded:['换拉篮']})).toThrow('同时');
  expect(()=>action('business-scope',{...scope,baseRevision:1,areas:[{}]})).toThrow('服务地区');
  expect(knowledge().hash).toEqual(current.hash);
  action('business-scope',{...scope,baseRevision:1,areas:['宁波']});
  expect(businessSearchTerms(c,get())[0]).toBe('宁波 换拉篮');
  expect(publicWorkspace(readWorkspace(email)).acquisition.businessScopes[0].revision).toBe(2);
  expect(salesKnowledge(readWorkspace(email),'c2',{productIds:[],skuIds:[]}).businessScope).toBeUndefined();
});

it('承接范围同步进入销售模型与核对，越区承诺被拦截，更新后旧草稿不能再复制',async()=>{
  const {l,o,account,input}=await setup();
  const limits={areas:['杭州'],services:['灯具安装'],excluded:['家电维修']};
  action('business-scope',{...limits,baseRevision:0});
  const requests=[];
  const result=await generateContactSuggestion(email,{leadId:l.id,opportunityId:o.id,accountId:account.id,channel:'评论'},{
    ready:()=>true,
    chatFn:async request=>{
      requests.push(request.user);
      return requests.length===1?'我是照明业务这边的，我们可以上门到北京安装。':'我是照明业务这边的，方便确认一下预计安装的地区吗？';
    },
    review:async(_,context)=>{expect(context.businessScope).toMatchObject(limits);return [];}
  });
  expect(requests[0]).toContain('家电维修');
  expect(requests[1]).toContain('业务范围');
  expect(result.text).not.toContain('北京');
  await startOutreachDraft(email,input,{ready:()=>false}).completion;
  const message=get().leads[0].messages.at(-1);
  action('business-scope',{...limits,areas:['宁波'],baseRevision:1});
  expect(()=>leadAction(email,{leadId:l.id,messageId:message.id,action:'check-copy'})).toThrow('销售资料');
});
