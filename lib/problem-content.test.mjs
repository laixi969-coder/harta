import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll,beforeAll,beforeEach,it,expect} from 'vitest';
import {readWorkspace,writeWorkspace,publicWorkspace} from './workspace.mjs';
import {observationAction} from './problem-observation.mjs';
import {problemSource,problemFeedback} from './problem-observation-data.mjs';
import {problemContentIssues} from './problem-content.mjs';
import {topicBoardAction} from './topic-board.mjs';
import {topicBoardRows} from './topic-board-data.mjs';
import {preparePublication,confirmPublication} from './acquisition-workspace.mjs';
import {generateProductionReviewed,generateProductionOutline,reviewProductionFacts,applyProductionDraft,
  saveOutcomes,creatorMemoryAction,validateOutcome} from './growth-workspace.mjs';
import {profileBrief,activeCreatorMemories} from '../js/creator-profile.js';
import {businessResults} from '../js/business-results.js';

const root=process.cwd(),email='content@example.test',customerId='kitchen',platform='抖音',index=0,accountId='acct';
const question='报价低，后面会不会一直加钱？',proof='厨房翻新逐项报价样张列出项目、计价单位和另收费条件。';
const actionQuote='我把另收费条件一项项圈出来',stance='先核对范围再比总价',limit='只适用于厨房翻新';
const get=()=>readWorkspace(email),customer=()=>get().customers[0],problem=()=>customer().observedProblems[0];
const observe=(action,data={},deps={})=>observationAction(email,{customerId,action,...data},deps);
const board=(action,data,deps)=>topicBoardAction(email,{customerId,action,...data},deps);
const budget=(_email,_customer,_purpose,run)=>run();
const discover=()=>observe('discover',{}, {modelReady:false});
const review=(data={})=>observe('review',{id:problem().id,version:problem().version,reader:'准备签约的业主',
  whyNow:'签字前',takeaway:'知道哪里的费用另算',coreAnswer:'沿项目核对计价单位和另收费条件',
  confirmed:true,answerIds:['note:proof'],learning:'未经验证的内部猜测',...data});
const release={displayId:'note:proof',permission:'personal',profileVersion:1,actionQuote,stance,limit};
const source=angle=>problemSource(customer(),get().acquisition,problem().id+'|'+angle)?.snapshot;
let dir;
beforeAll(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-content-'));
  fs.symlinkSync(path.join(root,'vendor'),path.join(dir,'vendor'));
  process.chdir(dir);
});
afterAll(()=>{process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{
  const c={id:customerId,name:'甲装修',pitch:'厨房翻新',hunt:'家装',drops:[],packs:[],growthGoal:'leads',
    creatorProfile:{version:1,fields:{evidence:actionQuote+'。内部工单不公开',direction:stance,boundary:limit,contactEntry:'抖音站内私信'}},
    observationNotes:[
      {id:'q',kind:'customer',text:question,source:'匿名提问',version:1},
      {id:'proof',kind:'answer',text:proof,source:'厨房报价样张',version:1},
      {id:'sample',kind:'answer',text:'演示资料',source:'demo'}]};
  writeWorkspace(email,{seedVersion:999,customers:[c,{id:'other',name:'乙',observationNotes:[{id:'other',kind:'answer',text:'其他业务资料'}]}],
    acquisition:{accounts:[{id:accountId,customerId,platform,name:'验收号'}]}});
});

async function createDraft(angle,lines,format='video'){
  const {workspace}=await board('create',{kind:'problem',sourceKey:problem().id+'|'+angle,format,platform,
    distributionIntent:angle==='choice'?'paid':'natural'});
  const row=topicBoardRows(workspace.customers[0],workspace.acquisition)[0];
  const requests=[];
  const chatFn=async({user})=>{
    requests.push(user);
    const visuals=['纸上写出报价问题','摊开厨房翻新报价样张','沿项目指向另收费条件','笔尖停在要核对的一项'];
    return JSON.stringify({title:'报价低，哪些钱还要另付？',cover:'看懂另收费条件',coverLayout:'问题放在纸张上方',shootMaterials:'脱敏报价样张、笔',
      scenes:lines.map((voice,i)=>({voice,visual:visuals[i]})),pages:lines.map((text,i)=>({text,visual:visuals[i]}))});
  };
  const generate=(e,input)=>generateProductionReviewed(e,input,{
    generate:(e,x)=>generateProductionOutline(e,x,{budget,chatFn}),
    review:(e,x)=>reviewProductionFacts(e,x,{budget,reviewFn:async()=>[]})});
  const {results}=await board('generate',{id:row.id,version:row.version,basis:row.basis},{generate});
  const pack=customer().drops[0],draft=pack.productionDrafts?.['抖音|0'];
  return {requests,draft,pack,error:results[0].error,post:{customerId,packId:pack.id,platform,index,accountId}};
}
const lines=[question,'这张厨房翻新样张，先圈出项目。','沿着同一行看计价单位和另收费条件。','签字前，问清哪种变动要另算。'];

it('keeps service actions, display and identity releases separate from the original and from hypotheses',async()=>{
  await discover();
  for(const id of ['note:other','note:sample'])await expect(review({answerIds:[id]})).rejects.toThrow('答案资料');
  await expect(review({...release,displayId:'note:q'})).rejects.toThrow('获准公开');
  await expect(review({...release,profileVersion:0})).rejects.toThrow('已变化');
  await expect(review({...release,actionQuote:'我帮客户省了钱'})).rejects.toThrow('连续原文');
  await expect(review({...release,permission:'team'})).rejects.toThrow('个人亲历');
  await review();
  expect(source('choice')).toBeUndefined();
  expect(source('demonstration')).toBeUndefined();
  expect(source('situation').approach).toEqual({type:'situation'});
  await review(release);
  expect(source('choice').approach.choice).toMatchObject({subject:'personal',action:actionQuote,stance,limit});
  expect(JSON.stringify(source('choice'))+profileBrief(customer())).not.toMatch(/内部工单|内部猜测/);
  expect(JSON.stringify(source('demonstration'))).not.toContain(actionQuote);
  const state=get();state.customers[0].creatorProfile.version++;writeWorkspace(email,state);
  expect(source('choice')).toBeUndefined();
  expect(source('demonstration').approach.displayId).toBe('note:proof');
  await review();
  expect(source('demonstration')).toBeUndefined();
  expect(customer().creatorProfile.fields.evidence).toContain('内部工单');
});

it('with only a real concern saves a paper checklist and never asks the writing model for a story',async()=>{
  const s=get();s.customers[0].observationNotes.splice(1);writeWorkspace(email,s);
  await discover();
  const {observation}=await observe('guide',{id:problem().id,version:1,confirmed:true});
  expect(observation.problems[0].options.map(a=>a.type)).toEqual(['guide']);
  expect(source('guide').answerEvidence).toEqual([]);
  const {requests,draft,error,post}=await createDraft('guide',[],'image');
  expect(error).toBeFalsy();expect(requests).toEqual([]);
  expect(draft.fields.script).toMatch(/什么情况要另收费/);
  expect(JSON.stringify(draft.fields)).not.toMatch(/本店|亲自|样张|增项|私信|预约/);
  applyProductionDraft(email,{...post,version:draft.version,confirmed:true});
  expect(customer().drops[0].edits['抖音|0|body'].now).toBe(draft.fields.script.replaceAll('\n\n','\n'));
  expect(problemContentIssues(source('guide'),{body:'我们可以帮忙，欢迎私信。'},customer(),platform).length).toBeGreaterThan(0);
});

it('cannot turn a hypothesis into a customer story or neutral guide',async()=>{
  const s=get();s.customers[0].observationNotes[0].kind='hypothesis';writeWorkspace(email,s);
  await discover();
  await expect(observe('guide',{id:problem().id,version:1,confirmed:true})).rejects.toThrow('真实提问');
  await expect(review(release)).rejects.toThrow('已观察');
  expect(customer().drops).toHaveLength(0);
});

it('rejects an unsafe writer after repair even if independent review would report no warnings',async()=>{
  await discover();await review(release);
  const bad=[question,'我们保证零增项。','我亲自帮一位业主省了钱。','现在就来预约。'];
  const {error,draft,requests}=await createDraft('demonstration',bad);
  expect(error).toMatch(/增项|案例|亲历|确认的联系/);
  expect(draft).toBeFalsy();expect(requests.length).toBeGreaterThan(1);
  expect(requests.join('')).not.toMatch(/内部工单|内部猜测/);
  const issues=body=>problemContentIssues(source('demonstration'),{body},customer(),platform);
  expect(issues('快来看。诚意满满，欢迎光临。').length).toBeGreaterThan(0);
  expect(issues(lines.join('')+'请到店预约。').join()).toContain('入口');
  expect(issues(lines.join('')+'私信我说说哪一行。')).toEqual([]);
});

it('keeps a team release in team voice, and planned feed traffic separate from observed traffic',async()=>{
  const s=get();s.customers[0].creatorProfile.fields.evidence='团队把另收费条件一项项圈出来。内部工单不公开';writeWorkspace(email,s);
  await discover();
  await expect(review({...release,actionQuote:'把另收费条件一项项圈出来'})).rejects.toThrow('本人亲历');
  await review({...release,actionQuote:'团队把另收费条件一项项圈出来',permission:'team'});
  const {error,draft,pack,requests}=await createDraft('choice',['厨房翻新报价低，后面会不会加钱？','总价再低也要先说清哪些另算。','团队把另收费条件一项项圈出来。','拿不准哪一项，可以站内私信说说那一行。'],'image');
  expect(error).toBeFalsy();
  expect(draft.fields.script).toContain('团队把另收费条件');expect(pack.origin.distributionIntent).toBe('paid');
  expect(pack.outcomes).toBeUndefined();expect(requests.join('')).not.toContain('内部工单');
  expect(problemContentIssues(source('choice'),{body:question+'我亲自圈出另收费条件。'},customer(),platform).join()).toMatch(/本人经历/);
});

it('links publication, distinct contacts, adoption, corrections and proof withdrawal to the saved draft',async()=>{
  await discover();await review(release);
  const {draft,post,error}=await createDraft('demonstration',lines);
  expect(error).toBeFalsy();expect(draft.fields.shots).toContain('沿项目指向另收费条件');
  applyProductionDraft(email,{...post,version:draft.version,confirmed:true});
  const pub=preparePublication(email,post).acquisition.publications.at(-1);
  expect(pub.content.body).toContain('计价单位');
  const publicationId=pub.id;
  const s=confirmPublication(email,{publicationId,confirmed:true,url:'https://example.test/quote',publishedAt:'2026-01-01T01:00:00Z'});
  const msg={id:'in',direction:'inbound',publicationId,accountId,platformMessageId:'one',text:'私信原文'};
  const contact={id:'inbound',customerId,personId:'known',platform,sourcePaths:['content'],messages:[msg,{...msg,id:'dup'}]};
  s.acquisition.leads=[contact,{...contact,id:'active',platform:'小红书',sourcePaths:['active'],messages:[]},
    {...contact,id:'third',customerId:'other',personId:'other'}, {...contact,id:'fake',demo:true,personId:'demo'}];
  const ledger={publicationId,platform,accountId,revision:pub.revision,start:'2026-01-01',end:'2026-01-07',
    metrics:{orders:1,revenue:120,refunds:20},seriesId:'ledger:shop',source:'模拟订单导入'};
  s.customers[0].orderReviewWindows=[{id:'orders',rows:[ledger,{...ledger,revision:'other'}]},{stale:true,rows:[ledger]}];
  writeWorkspace(email,s);
  expect(businessResults(s.acquisition,customerId,0)).toMatchObject({contacts:1,overlapContacts:1});
  const feedback=()=>problemFeedback(customer(),get().acquisition,problem().id);
  expect(feedback()).toMatchObject({contacts:1,overlap:1,inquiries:[{id:'in',publicationId}]});
  const base={platform,index,publicationId,start:'2026-01-01',end:'2026-01-07',source:'核对记录',workFormat:'video',criteria:'同人同窗只计一次'};
  const save=(metrics,trafficSource='natural')=>saveOutcomes(email,{...post,rows:[{...base,trafficSource,metrics}]}).customers[0].drops[0].outcomes['抖音|0'][0].id;
  const adopt=outcomeId=>creatorMemoryAction(email,{...post,action:'adopt',outcomeId});
  expect(()=>validateOutcome({...base,metrics:{proofRequests:1},criteria:''})).toThrow('口径');
  expect(()=>validateOutcome({...base,metrics:{visits:0.5}})).toThrow('整数');
  expect(()=>adopt(save({likes:999}))).toThrow('实际结果');
  expect(()=>adopt(save({qualifiedLeads:1},'mixed'))).toThrow('流量来源');
  const metrics={views:200,likes:15,proofRequests:3,inquiries:3,qualifiedLeads:1,appointments:1,visits:0,orders:0};
  const first=save(metrics);
  expect(feedback().orders).toMatchObject([{metrics:ledger.metrics,revision:pub.revision}]);
  expect(feedback().outcomes).toHaveLength(1);
  expect(feedback().outcomes[0]).toMatchObject({revision:pub.revision,platform,accountId,trafficSource:'natural',metrics});
  expect(activeCreatorMemories(customer())).toHaveLength(0);
  adopt(first);adopt(first);expect(activeCreatorMemories(customer())).toHaveLength(1);
  expect(profileBrief(customer(),{distribution:'paid'})).not.toContain('已有预约');
  let next='';
  await observe('discover',{}, {modelReady:true,budget,chatFn:async({user})=>{
    next=user;return JSON.stringify({problems:[{question,evidence:[{id:'note:q',quote:question}]}]});
  }});
  expect(next).toContain('已有预约');expect(next).not.toMatch(/私信原文|内部工单|内部猜测|其他业务资料/);
  expect(profileBrief(customer())).toContain('已有预约');
  const corrected=save({...metrics,visits:1});
  expect(activeCreatorMemories(customer())).toHaveLength(0);expect(()=>adopt(first)).toThrow('更正');
  adopt(corrected);expect(profileBrief(customer())).toContain('到店者');
  await observe('archive-note',{id:'proof',version:1});
  expect(activeCreatorMemories(customer())).toHaveLength(0);
  expect(()=>adopt(corrected)).toThrow('问题或答案依据');
  expect(()=>preparePublication(email,post)).toThrow('问题或答案依据');
  const view=publicWorkspace(get()).customers[0];
  expect(view.problemObservation.problems[0].feedback.outcomes[0].current).toBe(false);
  expect(view.drops[0].edits['抖音|0|body'].now).toContain('计价单位');
  await observe('archive-note',{id:'proof',version:2});
  expect(source('demonstration')).toBeUndefined();
  expect(activeCreatorMemories(customer())).toEqual([]);
});

it('重复保存核对、只改私人备注都保留原稿和复盘，撤销展示仍中止复用',async()=>{
  await discover();await review(release);
  const {draft,post}=await createDraft('demonstration',lines);
  applyProductionDraft(email,{...post,version:draft.version,confirmed:true});
  const pub=preparePublication(email,post).acquisition.publications.at(-1);
  confirmPublication(email,{publicationId:pub.id,confirmed:true,url:'https://example.test/quote',publishedAt:'2026-01-02T08:00:00Z'});
  const row={platform,index,publicationId:pub.id,start:'2026-01-01',end:'2026-01-07',source:'平台后台',criteria:'同人同窗只计一次',trafficSource:'natural',metrics:{views:44,qualifiedLeads:2}};
  const saved=saveOutcomes(email,{...post,rows:[row]});
  creatorMemoryAction(email,{...post,action:'adopt',outcomeId:saved.customers[0].drops[0].outcomes['抖音|0'][0].id});
  const version=problem().version;
  await review(release);
  expect(problem().version).toBe(version);
  await review({...release,learning:'下回测试报价图'});
  expect(problem().review.learning).toBe('下回测试报价图');
  expect(profileBrief(customer())).not.toContain('下回测试报价图');
  expect(activeCreatorMemories(customer())).toHaveLength(1);
  expect(customer().drops[0].problemSourceCurrent).toBe(true);
  expect(()=>preparePublication(email,post)).not.toThrow();
  await review({...release,displayId:''});
  expect(activeCreatorMemories(customer())).toHaveLength(0);
  expect(()=>preparePublication(email,post)).toThrow('问题或答案依据');
});

it('效果窗口允许跨发布日期，禁止全在发布前，旧错误记录不再供学习',async()=>{
  await discover();await review(release);
  const {draft,post}=await createDraft('demonstration',lines);
  applyProductionDraft(email,{...post,version:draft.version,confirmed:true});
  const pub=preparePublication(email,post).acquisition.publications.at(-1);
  confirmPublication(email,{publicationId:pub.id,confirmed:true,url:'https://example.test/quote',publishedAt:'2026-01-06T17:00:00Z'});
  const row={platform,index,publicationId:pub.id,start:'2026-01-01',end:'2026-01-06',source:'平台后台',criteria:'同人同窗只计一次',trafficSource:'natural',metrics:{qualifiedLeads:1}};
  const save=(rows,timeZone='Asia/Shanghai')=>saveOutcomes(email,{...post,rows,timeZone});
  expect(()=>save([{...row,end:'2026-01-07'},{...row,publishedAt:'2025-01-01'}])).toThrow('统计结束早于作品发布');
  expect(customer().drops[0].outcomes).toBeUndefined();
  const state=save([row],'America/Los_Angeles');
  const record=state.customers[0].drops[0].outcomes['抖音|0'][0];
  expect(record.timeZone).toBe('America/Los_Angeles');
  const adopt=()=>creatorMemoryAction(email,{...post,action:'adopt',outcomeId:record.id});
  adopt();
  const stored=get();
  delete stored.customers[0].drops[0].outcomes['抖音|0'][0].timeZone;
  writeWorkspace(email,stored);
  expect(customer().drops[0].outcomes['抖音|0']).toHaveLength(1);
  expect(problemFeedback(customer(),get().acquisition,problem().id).outcomes).toHaveLength(0);
  expect(activeCreatorMemories(customer())).toHaveLength(0);
  expect(adopt).toThrow('统计结束早于作品发布');
});

it.each([
  ['厨房翻新工期能控制在两周以内吗？','video',/开工.*验收/s,/发货|送到手/],
  ['定制柜子发货前可以退款吗？','image',/取消.*扣款/s,/收到的时间/],
  ['家里有猫，厨房台面容易刮花吗？','image',/材质.*摩擦/s,/高度/],
  ['橱柜做高一点就能不弯腰了吗？','video',/面板厚度.*动作/s,/耐磨/],
  ['百叶窗的遮光怎么算？','image',/适用|条件/,/报价|送到手/],
])('匿名问题保留具体条件并生成可核对的页面或镜头 %s',async(q,format,verify,offTopic)=>{
  const s=get();s.customers[0].observationNotes=[{id:'q',kind:'customer',text:q,source:'匿名提问',version:1}];writeWorkspace(email,s);
  await discover();
  const p=publicWorkspace(get()).customers[0].problemObservation.problems[0];
  expect(p.guideQuestion).toBe(q);
  await observe('guide',{id:p.id,version:p.version,guideQuestion:p.guideQuestion,confirmed:true});
  const {error,requests,draft,post}=await createDraft('guide',[],format);
  expect(error).toBeFalsy();expect(requests).toEqual([]);
  expect(draft.fields.script.startsWith(q)).toBe(true);
  expect(draft.fields.script).toMatch(verify);
  expect(draft.fields.script).not.toMatch(offTopic);
  expect(draft.fields.shots.split('\n')).toHaveLength(4);
  expect(draft.fields.shots).toContain(q);
  expect(draft.fields.imagePlan||draft.fields.shots).toContain('两栏');
  applyProductionDraft(email,{...post,version:draft.version,confirmed:true});
  const pub=preparePublication(email,post).acquisition.publications.at(-1);
  expect(pub.content.body).toContain(q);
});

it('匿名问法拒绝联系方式、跨题和凭空增加的数字，允许只保留本题条件',async()=>{
  const s=get();s.customers[0].observationNotes[0].text='我家住在阳光小区，手机号13812345678，橱柜工期能控制在两周以内吗？';writeWorkspace(email,s);
  await discover();
  const p=publicWorkspace(get()).customers[0].problemObservation.problems[0];
  expect(p.guideQuestion).toBe('');
  const guide=guideQuestion=>observe('guide',{id:p.id,version:p.version,guideQuestion,confirmed:true});
  for(const invalid of ['橱柜工期多久？私信我','橱柜工期多久？13812345678','仓库租金多少？','橱柜工期只要3天吗？'])await expect(guide(invalid)).rejects.toThrow('公开问法');
  await guide('橱柜工期能控制在两周以内吗？');
  const {draft}=await createDraft('guide',[],'image');
  expect(draft.fields.script).toContain('两周以内');
  expect(JSON.stringify(draft.fields)).not.toMatch(/电话|小区|13812345678/);
});

it('制作、复核与准备发布使用本业务已确认的服务范围，允许教读者自查',async()=>{
  const s=get();
  s.acquisition.businessScopes=[{customerId:'other',areas:['北京'],services:['门窗安装'],excluded:[]},{customerId,areas:['杭州'],services:['厨房翻新'],excluded:['全屋拆除'],revision:1}];writeWorkspace(email,s);
  await discover();await review(release);
  const {draft,requests,post,error}=await createDraft('demonstration',lines);
  expect(error).toBeFalsy();expect(requests.join('')).toContain('全屋拆除');expect(requests.join('')).not.toContain('门窗安装');
  const check=script=>reviewProductionFacts(email,{...post,format:'video',fields:{script}},{budget,reviewFn:async(_draft,c)=>{
    expect(c.businessScope.areas).toEqual(['杭州']);return [];
  }});
  for(const claim of ['我们承接全屋拆除。','我们在上海提供厨房翻新服务。']){
    expect((await check(lines.join('')+claim)).issues.join('')).toContain('业务范围');
  }
  expect((await check(lines.join('')+'我们不承接全屋拆除。')).issues).toEqual([]);
  const changed=get();changed.acquisition.businessScopes[1].excluded=['报价'];writeWorkspace(email,changed);
  expect(()=>applyProductionDraft(email,{...post,version:draft.version,confirmed:true})).toThrow('业务资料已变化');
});
