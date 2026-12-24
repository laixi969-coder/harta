import {it,expect} from 'vitest';
import {opportunities} from '../js/opportunity-queue.js';
import {acquisitionReport} from '../js/acquisition-report.js';
import {unansweredMessages} from '../js/conversation-state.js';
import {effectiveContactDirectory} from '../js/lead-qualification.js';
import {businessResults} from '../js/business-results.js';
import {publicationAttributionCounts} from '../js/publication-attribution.js';
import {leadMarketingBlocked} from '../js/contact-boundaries.js';
import {leadClosingInstruction} from './lead-delivery.mjs';

const now=Date.parse('2026-12-20T12:30:00Z');
const at=minutes=>new Date(now-minutes*60000).toISOString();
const base={customerId:'biz',platform:'小红书'};
const work={...base,id:'w',title:'杭州求推荐换厨房拉篮的师傅',authorId:'owner',publishedAt:at(48),url:'https://www.xiaohongshu.com/explore/aaa',keyword:'杭州 橱柜'};
const comment=(id,text,extra={})=>({...base,id,text,workId:work.id,authorId:id,publishedAt:at(20),status:'pending',...extra});
it('优先列表只保留最近、可核实且未拒绝联系的不同候选人',()=>{
  const a={works:[work],signals:[
    comment('p','多少钱？'),comment('a','这个能装下14寸电脑吗？'),
    comment('same','想换滑轨，周六能上门安装吗？',{authorId:'a'}),
    comment('b','想换滑轨，周六能上门安装吗？',{publishedAt:at(8*24*60)}),
    comment('c','能放下14寸电脑吗？',{isAuthorReply:true}),
    comment('d','能放下14寸电脑吗？',{demo:true}),
    comment('e','能放下14寸电脑吗？',{customerId:'else'}),
    comment('f','源头工厂，加我拿报价'),
    comment('g','能放下14寸电脑吗？',{sourceType:'search_summary',workId:''}),
    comment('h','能放下14寸电脑吗？',{fitExcluded:true}),
    comment('i','想换拉篮，周末能上门安装吗？')
  ],leads:[{...base,id:'blocked',authorId:'i',doNotContact:true}]};
  const before=structuredClone(a);
  const q=opportunities(a,'biz',now);
  expect(q.ready.map(x=>x.authorId).sort()).toEqual(['a','owner']);
  expect(q.review.map(x=>x.id).sort()).toEqual(['b','g','h','p']);
  expect(a).toEqual(before);
  a.publications=[{...base,id:'pub',url:work.url+'?utm_source=x',status:'published'}];
  expect(opportunities(a,'biz',now).ready.map(s=>s.publicationId)).toEqual(['pub']);
});
const assessment={fit:'yes',need:'specific',commitment:'appointment',policyRevision:0,note:'已确认',observedAt:at(12),updatedAt:at(11)};
const grade={type:'qualification',at:at(11),assessment,opportunityId:'',qualifiedActions:['appointment'],effectiveCondition:'commitment'};
const lead={...base,id:'contact',personId:'same',createdAt:at(45),route:'私信可用',events:[grade],signalIds:['s'],qualification:assessment};
const fixture=()=>({
  works:[work],publications:[{...base,id:'pub',publishedAt:at(50),status:'published',content:{title:'自有作品'}}],
  signals:[comment('s','请安排上门',{collectedAt:at(47),leadId:lead.id,status:'confirmed',review:{at:at(45)}})],
  leads:[{...lead,messages:[{direction:'outbound',status:'sent_manual',sentAt:at(31)}]},
    {...lead,id:'other',createdAt:at(28),signalIds:[],messages:[{direction:'inbound',publicationId:'pub',receivedAt:at(28)}]}],
  opportunities:[{...base,id:'op',leadId:lead.id,stage:'已成交',events:[{at:at(8),stage:'已成交'}]}],
});
it('同人两路首次来源只计一次，回复必须晚于实际联系，作品可回查，成交按人统计',()=>{
  const a=fixture(), r=acquisitionReport(a,'biz',7,now);
  expect(r).toMatchObject({total:1,won:1});
  expect(r.groups[0]).toMatchObject({label:'小红书 · 杭州 橱柜',newPeople:1,effective:1,responded:0,won:1,cost:null,works:[{id:'w',effective:1,won:1}]});
  expect(r.groups.find(g=>g.key==='p:pub')).toMatchObject({newPeople:0,effective:0});
  a.leads[0].messages.push({direction:'inbound',receivedAt:at(30),threadId:'unrelated'});
  expect(acquisitionReport(a,'biz',7,now).groups[0].responded).toBe(0);
  a.leads[0].messages.push({direction:'inbound',receivedAt:at(29)});
  expect(acquisitionReport(a,'biz',7,now).groups[0].responded).toBe(1);
  a.leads[0].messages[0].status='copied';
  expect(acquisitionReport(a,'biz',7,now).groups[0].responded).toBe(0);
  a.leads[1].doNotContact=true;
  expect(acquisitionReport(a,'biz',7,now).total).toBe(0);
});
it('排除无渠道、已撤销、演示或更早已有效的客户，保留真实零花费和排除依据',()=>{
  const a=fixture();a.leads.pop();
  a.leads[0].route='无法联系';
  expect(acquisitionReport(a,'biz',7,now).total).toBe(0);
  expect(businessResults(a,'biz').qualified).toBe(0);
  a.leads[0].route='私信可用';
  a.leads[0].events=[grade,{...grade,at:at(3),assessment:{cleared:true}}];
  expect(acquisitionReport(a,'biz',7,now).total).toBe(0);
  a.leads[0].createdAt=at(16*24*60);
  a.leads[0].events=[{...grade,at:at(15*24*60)},grade];
  a.signals.push(comment('rejected','样例',{status:'excluded',exclusionReason:'地区不符',review:{at:at(9)}}));
  const key='k:小红书:杭州 橱柜';
  a.acquisitionSpend=[{...base,sourceKey:key,cost:0,minutes:14,at:at(1)},{...base,sourceKey:key,cost:200,at:at(1),demo:true}];
  const r=acquisitionReport(a,'biz',7,now);
  expect(r.total).toBe(0);expect(r.exclusions).toEqual([['地区不符',1]]);
  expect(r.groups[0]).toMatchObject({cost:0,minutes:14});
  expect(acquisitionReport(a,'biz',30,now).total).toBe(1);
});
it('已获授权和复制草稿都不证明能联系，确认联系条件才记为首次有效',()=>{
  const a=fixture();a.leads.pop();a.opportunities=[];
  const l=a.leads[0];
  const old=at(15*24*60);
  Object.assign(l,{createdAt:old,route:'待核实',qualification:{...assessment,sourceKey:'note'},
    events:[{...grade,at:old}],messages:[{id:'in',direction:'inbound',channel:'表单',intake:{entryId:'e'},receivedAt:old},
      {status:'copied',direction:'outbound',createdAt:at(20)}]});
  expect(acquisitionReport(a,'biz',7,now).total).toBe(0);
  expect(effectiveContactDirectory(a,'biz',now).effective.size).toBe(0);
  Object.assign(l,{route:'私信可用',routeConfirmedAt:at(4)});
  expect(acquisitionReport(a,'biz',7,now).total).toBe(1);
  expect(effectiveContactDirectory(a,'biz',now).effective.size).toBe(1);
  l.route='无法联系';
  expect(acquisitionReport(a,'biz',7,now).total).toBe(0);
});
it('不同会话和入口各自待回，补记旧订单不刷新成交日',()=>{
  const messages=['a','b'].map((threadId,i)=>({id:threadId,direction:'inbound',receivedAt:at(20+i),threadId}));
  messages.push({status:'sent_manual',replyTo:'a',sentAt:at(18)});
  expect(unansweredMessages(messages).map(m=>m.id)).toEqual(['b']);
  const a=fixture(),events=a.opportunities[0].events;
  events.unshift({stage:'已成交',at:at(10*24*60)});
  expect(acquisitionReport(a,'biz',7,now).won).toBe(0);
  events.splice(1,0,{stage:'跟进中',at:at(18)});
  expect(acquisitionReport(a,'biz',7,now).won).toBe(1);
});
it('视频获客脚本给出可拍的处境与验证结果，并限制虚构和无授权引流',()=>{
  expect(leadClosingInstruction('leads','抖音','video')).toMatch(/开镜.*不能编造.*已确认的联系入口/);
  expect(leadClosingInstruction('leads','小红书','image')).not.toContain('开镜');
});
it('新增、有效和成交分别截止到当时，后来的作品不能认领更早发生的结果',()=>{
  const a=fixture(),l=a.leads[0],pub=a.publications[0];
  a.leads=[l];a.signals=[];pub.publishedAt=at(10);
  l.messages=[{direction:'inbound',publicationId:pub.id,receivedAt:at(36)},{direction:'inbound',publicationId:pub.id,receivedAt:at(9)}];
  const groups=()=>Object.fromEntries(acquisitionReport(a,'biz',7,now).groups.map(g=>[g.key,g]));
  expect(groups()['p:pub']).toMatchObject({newPeople:0,effective:0,won:1});
  expect(groups().unknown).toMatchObject({newPeople:1,effective:1,won:0});
  l.messages[1].receivedAt=at(6);
  expect(groups()['p:pub'].won).toBe(0);
  expect(groups().unknown.won).toBe(1);
  a.signals=[comment('early','旧评论',{publishedAt:at(24),collectedAt:at(4),leadId:l.id,status:'confirmed',publicationAttribution:{publicationId:pub.id}})];
  a.leads.push({...l,id:'duplicate',messages:[l.messages[1]]});
  expect(publicationAttributionCounts(pub.id,'biz',a.leads,a.signals,a.works,pub.publishedAt)).toEqual({messages:2,contacts:1,comments:0,commentContacts:0});
});
it('联系人级成交不被新增需求覆盖，复购按窗口统计并按人去重',()=>{
  const a=fixture(),l=a.leads[0],op=a.opportunities[0];
  l.stage='已成交';l.events=[{type:'followup',at:at(100),stage:'已成交'}];
  op.stage='待核实';op.events=[{at:at(8),stage:'待核实'}];
  const won=days=>acquisitionReport(a,'biz',days,now).won;
  expect(won(7)).toBe(1);
  op.stage='已成交';op.events.push({at:at(3),stage:'已成交'});
  expect(won(7)).toBe(1);
  l.events[0].at=at(12*24*60);
  expect(won(7)).toBe(1);
  expect(won(30)).toBe(1);
});
it('撤销或降为不适配后第一次重新评定达标才计时，连续达标不刷新日期',()=>{
  const a=fixture(),l=a.leads[0],old=at(14*24*60);
  a.leads=[l];l.createdAt=old;l.messages=[];
  for(const invalid of [{cleared:true},{...assessment,fit:'no'}]){
    l.events=[{...grade,at:old},{...grade,at:at(60),assessment:invalid},grade,{...grade,at:at(1)}];
    expect(acquisitionReport(a,'biz',7,now)).toMatchObject({total:1,latency:Date.parse(grade.at)-Date.parse(old)});
    l.events.push({...grade,at:at(0),opportunityId:'other',assessment:{cleared:true}});
    expect(acquisitionReport(a,'biz',7,now).total).toBe(1);
  }
});
it('第 1 天达标、第 4 天撤销、第 6 天可联系、第 17 天重评，只在第 17 天同时满足',()=>{
  const day=24*60, date=ago=>at(ago*day);
  const l={...lead,createdAt:date(18),routeConfirmedAt:date(12),messages:[],
    events:[{...grade,at:date(17),assessment:{...assessment,observedAt:date(17)}},
      {...grade,at:date(14),assessment:{cleared:true}},
      {...grade,at:date(1),assessment:{...assessment,observedAt:date(1)}}]};
  for(const days of [7,30])expect(acquisitionReport({leads:[l]},'biz',days,now)).toMatchObject({total:1,latency:17*86400000});
});
it('联系失败后不复用失败之前的发送记录，重新确认以新证据为准',()=>{
  const l={...lead,createdAt:at(30),route:'待核实',messages:[{status:'sent_manual',sentAt:at(28)}],
    events:[{type:'route',route:'无法联系',at:at(20)},grade]};
  expect(acquisitionReport({leads:[l]},'biz',7,now).total).toBe(0);
  Object.assign(l,{route:'私信可用',routeConfirmedAt:at(5)});
  expect(acquisitionReport({leads:[l]},'biz',7,now)).toMatchObject({total:1,latency:25*60000});
});
it('投入建议核对可重复样本、费用和人工；不把缺失折算为零，不靠人数决定推荐',()=>{
  const a=fixture();
  a.leads=[];a.signals=[];a.opportunities=[];
  const add=(keyword,id)=>{
    a.leads.push({...lead,id,personId:id,signalIds:[id]});
    a.signals.push(comment(id,'请安排上门',{keyword,leadId:id,status:'confirmed',collectedAt:at(47)}));
  };
  const spend=(name,cost,minutes)=>({...base,at:at(1),sourceKey:'k:小红书:'+name,cost,minutes});
  const report=()=>acquisitionReport(a,'biz',7,now);
  add('甲','a');add('乙','b');
  a.acquisitionSpend=[spend('甲',90,30),spend('乙',0,null)];
  expect(report().suggestion).toContain('单个');
  expect(report().groups.find(g=>g.label.endsWith('乙'))).toMatchObject({perCost:0,perMinutes:null});
  add('甲','c');
  a.acquisitionSpend=[spend('甲',2000,600),spend('乙',10,10)];
  expect(report().suggestion).toContain('样本不足');
  expect(report().groups.map(g=>[g.effective,g.perCost,g.perMinutes])).toEqual([[2,1000,300],[1,10,10],[0,null,null]]);
  a.acquisitionSpend=[spend('甲',90,30),spend('乙',0,null)];
  add('甲','d');add('乙','e');
  expect(report().suggestion).toContain('缺失');
  a.acquisitionSpend.push(spend('乙',10,8));
  expect(report().suggestion).toContain('乙');
  expect(report().groups.find(g=>g.label.endsWith('乙'))).toMatchObject({effective:2,perCost:5,perMinutes:4});
  a.acquisitionSpend.push(spend('乙',0,40));
  expect(report().suggestion).toContain('来源不同');
});
it('拒联暂停只接受当前业务、真实来源和同一稳定身份，并同步至已核实的同人记录',()=>{
  const a=fixture();a.leads[0].authorId='customer';a.leads[1].platform='抖音';
  const stop=comment('refusal','不用再联系我了',{authorId:'customer',publishedAt:new Date(Date.now()-10000).toISOString()});
  for(const mismatch of [{platform:'抖音'},{customerId:'other'},{authorId:''},{authorId:'someone'},{isAuthorReply:true},
    {workId:'missing'},{sourceType:'search_summary'},{demo:true},{publishedAt:new Date(Date.now()+86400000).toISOString()}]){
    a.signals=[{...stop,...mismatch}];
    expect(leadMarketingBlocked(a,a.leads[1])).toBe(false);
  }
  a.signals=[stop];
  expect(leadMarketingBlocked(a,a.leads[1])).toBe(true);
});
