import {it,expect} from 'vitest';
import {opportunities} from '../js/opportunity-queue.js';
import {acquisitionReport} from '../js/acquisition-report.js';
import {unansweredMessages} from '../js/conversation-state.js';
import {effectiveContactDirectory} from '../js/lead-qualification.js';
import {businessResults} from '../js/business-results.js';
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
