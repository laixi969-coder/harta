import {it,expect} from 'vitest';
import {opportunities} from './opportunity-queue.js';
import {assessComment,intentScore} from './demand-assessment.js';
import {followupGuide} from './customer-hub.js';
const now=Date.parse('2026-12-27T12:00Z');
const date=new Date(now-600000).toISOString();
const work={id:'post',customerId:'shop',platform:'抖音',authorId:'store',title:'猫狗绝育套餐，提供预约和上门服务',url:'https://www.douyin.com/video/501',publishedAt:date};
const signal=(text,i=0,extra={})=>({id:String(i),recordId:String(i),authorId:'reader'+i,customerId:'shop',workId:'post',platform:work.platform,status:'pending',publishedAt:date,sourceType:'openfind_live',text,...extra});
const queue=(signals,w=work)=>opportunities({signals,works:[w]},'shop',now,{id:'shop',city:'重庆',hunt:'宠物医院'});
const ids=(q,key='ready')=>q[key].map(s=>s.id).sort();

it('本人预约、明确排期及附条件的到店计划进入优先核实，服务费和转述另判',()=>{
 const q=queue(['这周末能安排手术吗','我家猫需要做，留个联系方式吧','有额外收费吗？没有的话周六我带它来',
 '店里要预约么？直接过去可以不','两只母猫能绝育不，多少米','我想给小狗做绝育','我要进群预约看病，请通过',
 '套餐里的检查是全包吗','会有隐形消费吗','上次这套下来一共多少钱啊','我家之前两只都做完了，一共花了600','她说她要预约，想问怎么取消预约','我们可以预约，欢迎咨询'].map((t,i)=>signal(t,i)));
 expect(ids(q)).toEqual(['0','1','2','3','4','5','6']);
 expect(ids(q,'review')).toEqual(['7','8','9']);
 expect(q.ready.find(s=>s.id==='2').reason).toMatch(/费用|收费/);
});
it('证据不足、异地、同问不能冒充已确定的购买计划，不能从别的帖子继承',()=>{
 const q=queue([signal('重庆的门店在哪儿'),signal('能到河北吗？有好几只猫',1),signal('到店要提前预约吗',2),
  signal('同问',3,{parentRecordId:'2'}),signal('同问',4,{parentRecordId:'missing'}),signal('我也是',5,{parentRecordId:'2'}),
  signal('我也想问',6),signal('我想预约',7,{publishedAt:''})]);
 expect(ids(q)).toEqual(['2']);
 expect(ids(q,'review')).toEqual(['0','1','3','7']);
 expect(q.review.find(s=>s.id==='1').reason).toContain('河北');
 expect(q.review.find(s=>s.id==='3').context[0].commentId).toBe('2');
});
it('上门、地点和短代词需要服务语境，闲聊、同行引流和事后对比不推荐',()=>{
 for(const t of ['这个月我给它做了','我家三只都是他做的','你们要办商户收款码吗','好希望全国都有这种店','我想给我老公做','不准备做了，多少钱也算了','你在哪，我家以前在别的医院做的','我们店可以预约','这个价格还要上门服务啊，路费都不够']){
  expect(ids(queue([signal(t)])),t).toEqual([]);
 }
 expect(queue([signal('我想给流浪猫做')]).ready).toHaveLength(1);
 expect(queue([signal('我想给流浪猫做')],{...work,title:'搞笑短视频'}).ready).toHaveLength(0);
});
it('通用服务里能识别上门安装、试课和有条件成交，保留拒绝与已选店边界',()=>{
 const q=queue(['我想预约下周试课','周日能安排安装吗','已经挑了一家合适的店了，谢谢推荐','不用再联系我，我不想预约了'].map((t,i)=>signal(t,i)),{...work,title:'本地服务'});
 expect(ids(q)).toEqual(['0','1']);
 expect(followupGuide({},null,{}, {text:'材料会有额外费用吗'}).step).toMatch(/包含|收费/);
 expect(followupGuide({},null,{}, {text:'周三能安排安装吗'}).step).toMatch(/时间|时段/);
});
it('本人后续已选定服务商撤下求助帖，继续比较未算成交',()=>{
 const post={...work,title:'求推荐附近的宠物医院'};
 const reply=t=>[signal(t,1,{authorId:'store',isAuthorReply:true,publishedAt:new Date(now-1000).toISOString()})];
 expect(ids(queue(reply('谢谢大家，已经挑了一家合适的医院'),post),'review')).toEqual([]);
 expect(ids(queue(reply('谢谢大家，已经挑了一家合适的医院'),post))).toEqual([]);
 expect(ids(queue(reply('我还在问其他家，找到合适的就去'),post))).toContain('post:post');
});
it('医生排班目录与个人诊疗求助分开，敏感话题不会从旁支污染其他人',()=>{
 const clinic={...work,title:'动物医院医疗团队介绍',description:'接诊科室 | 肿瘤科 | 骨科 | 内科'};
 expect(ids(queue([signal('可以预约周医生做小猫体检吗')],clinic))).toEqual(['0']);
 expect(ids(queue([signal('我家狗突然抽搐，怎么预约急诊')],clinic))).toEqual([]);
 expect(intentScore('ＨＰＶ 问诊怎么预约',date,'',now).stage).toBe('restricted');
 expect(intentScore('这个多米诺骨牌哪里买',date,'',now).recommended).toBe(true);
 const rows=['哪里买','求链接','求助','需要治疗'].map((body,i)=>({id:String(i),body,createdAt:date,noteId:'p',source:'live',authorId:i===3?'store':'a'+i,parentId:[null,'0','0','2'][i]}));
 expect(assessComment(rows[1],work,now,rows).recommended).toBe(true);
 expect(assessComment(rows[2],work,now,rows).stage).toBe('restricted');
});

it('弱标题也能识别完整询价，不能把既往经历、代约广告、转述和取消预约当新客',()=>{
 const generic={...work,title:'平时的检查花费'};
 expect(ids(queue([signal('你们公猫可以做绝育吗，多少米')],generic))).toEqual(['0']);
 for(const t of ['预约怎么取消','你可以预约下周试课','朋友问怎么预约','我家的猫以前做绝育多少钱呀','今天带去过了','医院说今天可以带去','门店现在能来，欢迎大家','可帮大家预约，需要预约的找我','想预约的私信我，明天能来','支持预约，现在就能安排上门','我可以帮你预约，怎么预约看我主页','她说她想预约试课','我预约过了，怎么取消预约','我不想预约了，怎么预约退款','上次给狗狗绝育多少钱来着','明天去不了，改天再说','他们说要提前预约才能去']){
  const q=queue([signal(t)]);
  expect(ids(q),t).toEqual([]);
 }
 expect(ids(queue([signal('你们支持预约吗'),signal('我买了两只猫，想预约体检',1)]))).toEqual(['0','1']);
 const q=queue(['周六还能约两个位置吗','周五有空档吗，想约两位试课','你们周三能安排上门吗'].map((t,i)=>signal(t,i)),{...work,title:'到店体验课和上门服务'});
 expect(ids(q)).toEqual(['0','1','2']);
});
it('只按跟问直接回复的对象判断，兄弟分支不能取消另一条新咨询',()=>{
 const replies=[signal('可以预约吗'), signal('今天不想去了',1,{parentRecordId:'0'}), signal('同问',2,{parentRecordId:'1'}),
 signal('我想预约',3,{parentRecordId:'0'}),signal('已经找到医院了',4,{authorId:'reader3',parentRecordId:'1',publishedAt:new Date(now-5000).toISOString()})];
 const q=queue(replies);
 expect(ids(q)).toEqual(['0','3']);
 expect(ids(q,'review')).not.toContain('2');
});
it('同一人先咨询后选定、作者回复与急症求助在作品统计和候选池中都不能算新增需求',async()=>{
 const {recentDemandQueue,discoveryWorks}=await import('./discovery.js');
 const signals=[signal('怎么预约'),signal('已经选了别家',1,{parentRecordId:'0',authorId:'reader0',publishedAt:new Date(now-5000).toISOString()}),
 signal('猫咪抽搐怎么预约',2),signal('怎么预约',3,{authorId:'store'}),signal('我想给家里猫做',4)];
 expect(recentDemandQueue(signals,'shop',now,[work]).map(s=>s.id)).toEqual(['4']);
 expect(discoveryWorks([work],signals,{},now)[0].recentDemand).toBe(1);
 expect(ids(queue(signals))).toEqual(['4']);
});
