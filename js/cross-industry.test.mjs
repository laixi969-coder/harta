import {it,expect} from 'vitest';
import {opportunities} from './opportunity-queue.js';
import {intentScore} from './demand-assessment.js';
import {demandEvidence} from './discovery.js';

const now=Date.parse('2026-12-27T08:00Z'), date=new Date(now-1000).toISOString();
function classify(text, route='post', services=[],publishedAt=date) {
  const base={customerId:'shop',platform:'其他',publishedAt,url:'https://example.org/a'};
  const w={...base,id:'w',authorId:'writer',title:route==='post'?text:'公开作品'};
  const s={...base,id:'s',text,status:'pending',workId:route==='comment'?'w':'',authorId:'buyer',sourceType:route==='summary'?'search_summary':'manual_import'};
  const {ready,review}=opportunities({works:[w],signals:route==='post'?[]:[s],businessScopes:[{customerId:'shop',services}]},'shop',now);
  return ready.length?'优先':review.length?'核实':'不推销';
}
const demand=['求租园区附近一间办公室，月租五千以内','收一台二手投影仪，能当面验货吗','寻找有经验的开发团队，需驻场两个月',
 '需要定制五百套礼盒，下周能交付吗','求推荐靠谱的安装师傅','有没有团队可以接我们这次品牌设计项目？','想报名周六试听课，怎么报名？','我这边要采购30张办公椅，请报含税价'];
it.each(demand)('明确交易证据在原帖、评论和手工导入一致，未知时间、摘要不得直推 %s',text=>{
 for(const route of ['post','comment','manual']){
  expect(classify(text,route),route).toBe('优先');
  expect(classify(text,route,[],''),route).not.toBe('优先');
 }
 expect(classify(text,'summary')).not.toBe('优先');
});
it.each(['求助，这个灯应该怎么接线？','求推荐一本学习编程的书，纯交流','想找工作，有外包岗位吗','接单中，做网页需要多少预算欢迎咨询','我接了一个外包，应该怎么报价？',
 '上个月刚搬完，分享一下当时花了多少钱','之前求租，已租到，谢谢大家','已收，感谢各位，求购相机的帖子到此结束','求助，售后一直不回，怎么申请退款','同事说想买这个，我只是路过'])('求助、转述、供给、历史经历不应进入优先队列 %s',text=>{
 for(const route of ['post','comment','manual'])expect(classify(text,route),route).not.toBe('优先');
});
it('相同原话切换业务、相同物品切换买卖方向时，不复用原优先级',()=>{
 const text='求租一间临街商铺';
 expect(classify(text,'post',['商铺'])).toBe('优先');
 expect(classify(text,'post',['展台搭建'])).not.toBe('优先');
 for(const text of ['出租一间临街商铺，价格私聊','出一台二手投影仪，带发票','个人承接开发项目，欢迎咨询报价']){
  expect(classify(text)).toBe('不推销');
  expect(demandEvidence({text,publishedAt:date},now).recent).toBe(false);
 }
});
it('不能凭预算、求助标签、转述或他人的项目要求推断本人消费',()=>{
 for(const text of ['预算还没定','求助，程序报错了','客户问怎么下单，怎么回复','如果预算足够就买，先了解一下']){
  expect(intentScore(text,date,'',now).recommended,text).toBe(false);
 }
 expect(classify('朋友问怎么预约，我自己想报名下周的体验课','comment')).toBe('优先');
});

it('提问对象、具体交付与价格均须属于本人的新需求',()=>{
 for(const t of ['客户想买办公室家具，我负责给他发报价','分享记录，今天带孩子去店里体验了','我们新店开业，套餐没有隐形消费','我找了个外包干着，工作时间太长','现在找外包不如自己做','我开了家工作室，长期接设计项目','买过了，退货运费怎么算？']){
  expect(classify(t),t).toBe('不推销');
 }
 for(const t of ['有个网站项目找人做，感兴趣的留个联系方式','求推荐能上门安装的团队，有档期的欢迎联系','想请一位驻场摄影师，预算两千','求推荐靠谱的宠物医院']){
  expect(classify(t),t).toBe('优先');
 }
});
it('企业采购不能被第三方转述覆盖，比较阶段和条件式意愿不假设成交',()=>{
 expect(classify('朋友想买电脑，我自己要采购 20 台投影仪，能报个价吗')).toBe('优先');
 expect(classify('我打算订十套，但老板说不需要了')).not.toBe('优先');
 expect(classify('只是想了解，有什么推荐的？')).not.toBe('优先');
});

it('匹配交易动词不能代替匹配服务对象，同一个意向只在业务相关时优先',()=>{
 for(const [text,common,fit,other] of [
  ['求租临街写字楼，下个月入驻','求租','写字楼','汽车'],
  ['求购二手相机，预算五千，请报价','求购','相机','电脑'],
  ['需要采购20台打印机，月底交付','采购','打印机','礼盒']
 ]){
  for(const route of ['post','comment','manual']){
   expect(classify(text,route,[common,fit]),text).toBe('优先');
   expect(classify(text,route,[common,other]),text).toBe('核实');
  }
 }
});

it('找服务商、询问同业经验和面向读者的调研，三种说话方向分开',()=>{
 for(const route of ['post','manual','comment']){
  expect(classify('预算两千，请推荐几家能送货的门店',route)).toBe('优先');
  expect(classify('希望有团队承接这次小程序开发项目',route)).toBe('优先');
  expect(classify('各位换的是什么牌子，当时多少钱',route)).not.toBe('优先');
  expect(classify('你们愿意为一小时的陪练付出多少钱？',route)).toBe('不推销');
  expect(classify('花艺培训哪家比较好',route)).toBe('核实');
 }
});

it('业务全称中的专业词能提供线索，通用词不能自动确认项目',()=>{
 const run=(text,hunt)=>opportunities({works:[{id:'p',customerId:'c',platform:'其他',title:text,url:'https://example.org/p',publishedAt:date}]},'c',now,{id:'c',hunt});
 const text='求推荐附近做钢琴调音的门店';
 expect(run(text,'钢琴培训及调音').ready).toHaveLength(1);
 expect(run('求推荐附近做钢琴培训的机构','舞蹈培训').ready).toHaveLength(0);
 expect(run('求推荐附近做钢琴培训的机构','舞蹈培训').review).toHaveLength(1);
});

it.each(['我不需要采购二十套设备','不是求购，问个行情','朋友问，怎么预约？','可以接单，今天就能安排上门','我开了工作室接单，怎么预约看置顶','求租两居室，中介勿扰','代朋友求购一辆电动车'])('否定、转述、接单和渠道限制不能被交易动词越过 %s',text=>{
 for(const route of ['comment','manual','post'])expect(classify(text,route),route).not.toBe('优先');
});
it.each(['想找工作室设计包装','想找供应商，符合条件请私信我','这次设计项目还有团队可以接单吗？','徵有經驗的遊泳教練','急寻现场摄影师，有档期的私信我'])('求职和接单不能误杀主动找供应商 %s',text=>{
 for(const route of ['comment','manual','post'])expect(classify(text,route),route).toBe('优先');
});
it('原帖的业务名不能覆盖评论里另一个明确标的',()=>{
 const w={id:'p',customerId:'c',platform:'其他',title:'相机评测',publishedAt:date};
 const s={...w,id:'s',workId:'p',text:'求购二手投影仪',status:'pending'};
 const q=opportunities({works:[w],signals:[s],businessScopes:[{customerId:'c',services:['相机']}]},'c',now);
 expect(q.ready).toHaveLength(0);
 expect(q.review.map(r=>r.id)).toEqual(['s']);
});

it('推荐自己的合作方和请别人推荐服务商方向相反',()=>{
 for(const route of ['comment','manual','post']){
  expect(classify('推荐一家自己长期合作的物流公司',route)).toBe('不推销');
  expect(classify('求本地的物流公司推荐',route)).toBe('优先');
  expect(classify('每月大概要花多少钱维护？',route)).not.toBe('优先');
  expect(classify('徵求五十套紙箱報價',route)).toBe('优先');
 }
});

it('泛问行情、在售宣传、未来计划与当下委托的优先级不同',()=>{
 for(const route of ['comment','manual','post']){
  for(const text of ['想了解这个多少钱','这个怎么买最划算','明年想租房，现在需要先找搬家公司','看看有没有人想买，想买的请联系我','推荐一家合作过的培训机构']){
   expect(classify(text,route),text).not.toBe('优先');
  }
  for(const text of ['想了解书桌多少钱','我想给孩子请一位家教，想找个英语老师','寻一名设计师制作演示文档']){
   expect(classify(text,route),text).toBe('优先');
  }
 }
});

it('代家人找服务和主动索取购买渠道有明确对象，项目简报只能作为待核实证据',()=>{
 for(const route of ['post','manual','comment']){
  expect(classify('为家人找一位陪练教练',route,['教练'])).toBe('优先');
  expect(classify('哪里可以买到蓝牙音箱',route,['音箱'])).toBe('优先');
  expect(classify('想了解音箱多少钱',route,['耳机'])).toBe('核实');
  expect(classify('外包 制作展会项目海报',route,['海报'])).toBe('核实');
  expect(classify('预算3万元，店铺翻新',route,['翻新'])).toBe('核实');
 }
});

it('不能将背景里的业务词套在另一个请求上，招人也不等于发包',()=>{
 for(const route of ['post','comment','manual']){
  expect(classify('住酒店的体验，另求旅行箱推荐',route,['酒店'])).not.toBe('优先');
  expect(classify('需要一位设计师做远程兼职',route,['设计师'])).not.toBe('优先');
 }
});

it('明确发包不能因否定招聘被排除，混合需求不能用背景替代真正询问的对象',()=>{
 for(const route of ['post','comment','manual']){
  expect(classify('项目外包，需要做包装设计，不是招聘',route,['设计'])).toBe('核实');
  expect(classify('招聘包装设计师，坐班',route,['设计'])).toBe('不推销');
  expect(classify('准备租房，顺便问问有哪些搬家公司推荐',route,['租房'])).not.toBe('优先');
  expect(classify('同城收一辆旧自行车',route,['自行车'])).toBe('优先');
 }
});

it('以能力描述的委托也需要经过业务匹配，职位、转述和服务商自荐不借此进入',()=>{
 for(const route of ['comment','post','manual']){
  const text='想找一个会画分镜的朋友合作';
  expect(classify(text,route,['分镜'])).toBe('优先');
  expect(classify(text,route,['乐器'])).toBe('核实');
  expect(classify('朋友问想找一个会画分镜的朋友合作',route)).not.toBe('优先');
  expect(classify('工作室长期接单，有偿找画师请联系我们',route)).not.toBe('优先');
 }
});

it('用户已经放弃、转述别人的帖子、问学习资料时不因业务词齐全升级',()=>{
 for(const route of ['post','manual','comment']){
  for(const t of ['看到别人想买琴的帖子有感','之前想买琴，后来觉得太贵就放弃了','准备装修，求推荐装修教程','如果有钱你最想做什么？']){
   expect(classify(t,route),t).not.toBe('优先');
  }
 }
});

it('仅向网友征求品牌建议不能凭背景行业词优先，有偿任务也不能因简称不同被静默丢弃',()=>{
 expect(classify('正在做摄影，灯光有推荐的牌子吗？','post',['摄影'])).toBe('核实');
 expect(classify('有偿，请协助部署站点','post',['软件'])).toBe('核实');
});

it('购买打算只是背景时不自动升级，真正询问购买渠道保持优先',()=>{
 for(const route of ['post','comment','manual']){
  expect(classify('计划买套房，想先听听周围人怎么看',route)).toBe('核实');
  expect(classify('想买衣柜，但是还没想好要不要换',route)).toBe('核实');
  expect(classify('想买衣柜，怎么买？',route)).toBe('优先');
 }
});

it('简短发包请求与接单推广分开，不能因入口差异丢失具体委托',()=>{
 for(const route of ['post','comment','manual']){
  for(const text of ['外包一套礼盒设计','征合作方，礼盒设计及生产','礼盒设计有靠谱的吗？']){
   expect(classify(text,route,['礼盒']),text).toBe('优先');
   expect(classify(text,route,['手表']),text).not.toBe('优先');
  }
  expect(classify('接单中，承接礼盒设计',route,['礼盒'])).toBe('不推销');
 }
});
