import {expect,it} from 'vitest';
import {buildSalesPlan,salesTemplate} from './sales-strategy.mjs';
import {salesTiming,renewedInquiry} from '../js/sales-timing.js';
import {businessActions} from '../js/business-results.js';
import {followupProgress} from '../js/followup-progress.js';
import {qualificationDirectory} from '../js/lead-qualification.js';

const day=86400000,at=Date.parse('2026-12-20T04:00:00Z');
const time=delta=>new Date(at+delta).toISOString();
const customerId='c',base={customerId,platform:'抖音'};
const incoming=(text,delta,extra={})=>({id:'q',accountId:'a',direction:'inbound',channel:'私信',receivedAt:time(delta),text,...extra});
const sent=(delta,extra={})=>({id:'s',accountId:'a',direction:'outbound',channel:'私信',sentAt:time(delta),text:'这个型号需要先确认尺寸',status:'sent_manual',...extra});
const lead=(messages,extra={})=>({...base,id:'l',authorId:'buyer',stage:'已联系',signalIds:['s'],messages,...extra});
const timing=(messages,extra)=>salesTiming({at,lead:lead(messages,extra)});
const first='小朋友零基础，周六可以试听吗？';
function view(messages,extra){
  const l=lead(messages,extra);
  const a={leads:[l],signals:[{...base,id:'s',status:'confirmed',authorId:'buyer',leadId:'l',text:first,publishedAt:time(-4*day)}]};
  const {contacts,policy}=qualificationDirectory(a,customerId,at);
  const scope=contacts.get('l').scopes[0];
  return {tasks:businessActions(a,customerId,at,0),progress:followupProgress(l,scope,policy,at),renewed:renewedInquiry(l,scope,at)};
}
const draft=(text,previous=[])=>{
  const conversation=[...previous,text].map((s,i)=>incoming(s,i-previous.length));
  const plan=buildSalesPlan({conversation,lead:lead(conversation),at});
  return salesTemplate(plan,null,'商家');
};
it.each([
  [first,/排课|试听/,/接触过|有基础|几点/],
  ['房租含物业吗？我想求租两居室',/物业费/,/上门/],
  ['想买二手相机，求购一台',/维修记录/,/起订/],
  ['公司采购30台电脑，月底到货',/运费/,/多少台/],
  ['工单系统外包，已确定对接现有接口，要多少钱？',/验收/,/哪个流程/],
  ['旧橱柜可以只换滑轨吗？',/固定方式/,/预约成功/],
  ['这个周末配送能送到吗？',/配送时效/,/保证周末/]
])('首触明确身份并提供核对方法，接待不复读或冒充已履约 %s',(text,match,avoid)=>{
  const firstTouch=salesTemplate(buildSalesPlan({lead:lead([]),evidence:[{text}],at}),null,'演示商户');
  expect(firstTouch).toContain('演示商户');
  for(const s of [firstTouch,draft(text)]){
    expect(s).toMatch(match);
    expect(s).not.toMatch(avoid);
    expect(s.match(/[?？]/g)?.length||0).toBeLessThanOrEqual(1);
  }
});
it('已知预算不重问，考虑期不催单，同时问价格与购买步骤均回应',()=>{
  expect(draft('有点太贵了',['预算最多500元'])).not.toMatch(/[？?]|加一点/);
  expect(draft('我再考虑一下')).not.toMatch(/[？?]|优惠/);
  expect(draft('这个多少钱，怎么买')).toMatch(/报价.*购买方式/);
  expect(timing([incoming('下单后可以退款吗？',-5000)]).phase).toBe('reply');
  expect(draft('下单后可以退款吗？')).toContain('条款');
  expect(draft('下周再联系我')).toContain('不打扰');
});
it('只提醒一次，遵守实际时间精度、截止日和约定，来信优先于日程',()=>{
  const one=sent(-day);
  expect(timing([one])).toMatchObject({phase:'followup',dueAt:at});
  expect(timing([{...one,sentPrecision:'minute'}]).phase).toBe('wait');
  expect(timing([one],{nextAt:time(day)}).phase).toBe('wait');
  expect(timing([one,incoming('请问怎么报名？',-300)],{nextAt:time(day)}).phase).toBe('reply');
  expect(timing([one,sent(-1000,{id:'s2'})]).phase).toBe('hold');
  expect(timing([sent(-8*day)]).phase).toBe('hold');
  expect(timing([sent(-8*day)],{nextAt:time(-1000)}).phase).toBe('followup');
  expect(timing([sent(-day,{sentAt:'',createdAt:time(-day)})]).phase).toBe('hold');
  expect(timing([sent(-day,{status:'copied'})]).phase).toBe('opening');
  expect(timing([sent(-day,{demo:true})]).phase).toBe('opening');
  const schedule=[incoming('下周再联系我',-4*day),sent(-3*day)];
  expect(timing(schedule).reason).toContain('登记');
  expect(timing(schedule,{nextAt:time(-1)}).phase).toBe('followup');
});
it.each(['谢谢','先不买了','我再考虑一下','等我通知','我需要退款','别再私信','有需要我会联系你'])('客户表示“%s”后不重新推销',text=>{
  const messages=[incoming(text,-3*day),sent(-2*day,{replyTo:'q'})];
  expect(timing(messages).phase).toBe('hold');
  expect(view(messages).tasks.some(a=>a.label==='可补充一次')).toBe(false);
});
it('工作台、客户卡与原会话保持同步，跨渠道不构成回访依据',()=>{
  const one=sent(-2*day);
  const {tasks,progress}=view([one]);
  expect(tasks).toMatchObject([{label:'可补充一次',id:'l'}]);
  expect(progress.moment.phase).toBe('followup');
  expect(view([one,sent(-day,{id:'s2'})]).tasks.some(a=>a.label==='可补充一次')).toBe(false);
  expect(view([{...one,text:progress.moment.advice.extra}]).progress.moment.phase).toBe('hold');
  expect(timing([incoming('想报名',-3*day,{accountId:'b'}),one]).phase).toBe('hold');
});
it('结束后仅本人主动提出新需求才提示复核，不自动重启，旧消息、售后和禁联均不重启',()=>{
  const paused={stage:'暂不跟进',events:[{type:'followup',stage:'暂不跟进',at:time(-day)}]};
  const msg=incoming('现在可以预约试听吗？',-100);
  expect(view([msg],paused).renewed?.id).toBe(msg.id);
  expect(view([msg],paused).progress.active).toBe(false);
  for(const q of [incoming('怎么买？',-2*day),incoming('谢谢',-20),incoming('我要退款',-20),incoming('同事问“怎么买”',-20)])
    expect(view([q],paused).renewed).toBeUndefined();
  expect(view([msg],{...paused,doNotContact:true}).renewed).toBeUndefined();
});
it('不完整的历史来信保留人工核实，不能冒充客户的主动回应',()=>{
  const {progress}=view([incoming(undefined,-3*day),sent(-2*day)]);
  expect(progress.moment.phase).toBe('hold');
});
it('原评论省略项目时沿用该作品提供的语境，不把作者当成商家本人',()=>{
  const plan=buildSalesPlan({lead:lead([]),evidence:[{text:'我想给流浪猫做',video:'宠物医院绝育服务'}],at});
  const line=salesTemplate(plan,null,'示例门店');
  expect(line).toContain('接待条件');
  expect(line).not.toMatch(/一定要满足|保证|预约成功/);
});
