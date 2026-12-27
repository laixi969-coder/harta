import {it,expect} from 'vitest';
import {buildSalesPlan,salesStopReason,assertSalesDraft,answerTemplate} from './sales-strategy.mjs';
import {salesKnowledge,isSalesKnowledgeCurrent} from './sales-knowledge.mjs';
const at=Date.parse('2026-10-08T12:00:00Z');
const scope={productIds:['p1'],skuIds:['s1'],products:[{id:'p1',name:'阅读灯',source:'说明书',revision:1}],skus:[{id:'s1',name:'白色',priceTerms:'199 元/台，含 24 个月保修',source:'报价表',revision:1}]};
const base=()=>({lead:{messages:[]},op:{id:'o1',stage:'待核实'},scope,evidence:[{text:'不用打孔的阅读灯怎么选？'}],at});
const reply=(...texts)=>{
 const conversation=texts.map(text=>({direction:'inbound',opportunityId:'o1',text}));
 return buildSalesPlan({...base(),evidence:[],lead:{messages:conversation},conversation});
};
it.each([
 '同事问“怎么下单”，我只想问软件外包的费用',
 '老板说他买这款，我还在比价格',
 '这套软件的订购费用怎么算？',
 '如果能对接现有系统，我们就订购，报价多少？',
 '上门量房免费的话就买这款',
 '我不是问怎么买，我问多少钱',
 '已经买这款了，能退吗？',
 '我想买这款，多少钱？',
])('转述、条件、问价或售后均不构成购买请求 %s',text=>{
 const result=reply(text);
 expect(result.stopReason).toBe('');
 expect(result.skillId).toBe('answering');
 expect(result.permission).toMatchObject({purchase:false,recommend:false});
});
it('拒绝本次购买后致谢不重启销售，新的主动询问与他人表态分别处理',()=>{
 expect(reply('先不做了，谢谢').stopReason).toContain('暂缓');
 expect(reply('之前是同事问的，我不打算买这款').stopReason).toContain('暂缓');
 expect(reply('不买了','谢谢').stopReason).toContain('暂缓');
 expect(reply('不用了，谢谢','好的').stopReason).toContain('暂缓');
 for(const result of [reply('不买了','现在怎么买？'),reply('朋友说他不买了，我决定买这款'),reply('请问如何购买？')]){
   expect(result.stopReason).toBe('');
   expect(result.permission.purchase).toBe(true);
 }
});
it('预约、询价和索取正式报价对应具体下一步，不假设已经成交或订妥',()=>{
 for(const [text,step] of [['我确认周六上午来试听，帮我约一下',/时段/],['请按沟通的范围发报价单，确认后再签合同',/报价/],['怎么报名？',/报名/]]){
  const result=reply(text);
  expect(result.nextStep).toMatch(step);
  expect(result.permission.purchase).toBe(false);
  expect(answerTemplate(text)).toMatch(step);
 }
 const text='周末试课怎么预约，多少钱？';
 for(const info of [reply(text).nextStep,answerTemplate(text)])expect(info).toMatch(/时段.*费用|费用.*时段/);
 expect(answerTemplate('软件的订购费用怎么算？')).toMatch(/计价|费用|报价/);
 for(const claim of ['已为您预约周六试听。','您的课程报名成功。'])expect(()=>assertSalesDraft(claim,scope)).toThrow('承诺');
 expect(()=>assertSalesDraft('是否预约成功还需核对。',scope)).not.toThrow();
});
it('first contact identifies another merchant; old customer lifecycle does not exclude new needs',()=>{
 const b=base();b.lead.stage='已成交';const p=buildSalesPlan(b);expect(p.skillId).toBe('opening');expect(p.stopReason).toBe('');expect(p.instruction).toContain('另一家商家');
});
it.each([
 ['多少钱','answering',false],['怎么买','closing',true],['先不下单，报价多少','answering',false],['我想买一盏灯','discovery',false],['只是看看，先不买','discovery',false],['你推荐哪款','matching',false],['谢谢','acknowledging',false]
])('distinguishes inquiry, exploration and purchase requests: %s',(text,skill,purchase)=>{
 const plan=buildSalesPlan({...base(),conversation:[{direction:'inbound',text}]});expect(plan.skillId).toBe(skill);expect(plan.permission.purchase).toBe(purchase);
});
it('understanding preserves customer evidence and competing explanations without personality scores',()=>{
 const p=buildSalesPlan({...base(),conversation:[{direction:'inbound',text:'租房不想打孔，但是这个太贵了'}]});
 expect(p.understanding.currentQuestion).toBe('租房不想打孔，但是这个太贵了');
 const price=p.understanding.hypotheses.find(h=>h.key==='price');expect(price.status).toBe('待验证');expect(price.possibilities).toHaveLength(2);expect(price.basis[0].quote).toContain('太贵');
 expect(p.understanding).not.toHaveProperty('trustScore');expect(p.understanding.dimensions.find(d=>d.key==='alternative').state).toBe('unknown');
});
it('explicit budgets and reasons are not asked for again or treated as obstacles to break',()=>{
 const p=buildSalesPlan({...base(),conversation:[{direction:'inbound',text:'预算最多100元，主要是租房怕退租恢复麻烦'}]});
 expect(p.understanding.hypotheses.find(h=>h.key==='price').question).toBe('');
 expect(p.understanding.hypotheses.find(h=>h.key==='effort').question).toBe('');
});
it('older original needs survive replies without treating a merchant message as customer evidence',()=>{
 const p=buildSalesPlan({...base(),conversation:[{direction:'outbound',text:'客户很有钱'}, {direction:'inbound',text:'多少钱'}]});
 expect(p.understanding.statements.some(s=>s.quote.includes('不用打孔'))).toBe(true);
 expect(JSON.stringify(p.understanding)).not.toContain('很有钱');
});
it.each([
 ['小孩写作业用','discovery'],['两款灯有什么区别？','matching'],['这个太贵了，可以便宜吗','objection'],['这个多少钱，怎么买','closing'],['售后怎么样','answering']
])('routes real inbound %s to %s',(text,id)=>{expect(buildSalesPlan({...base(),conversation:[{direction:'inbound',text}]}).skillId).toBe(id);});
it('pricing without a selected SKU stays unknown even with product documents',()=>{const p=buildSalesPlan({...base(),scope:{products:scope.products,skus:[]},conversation:[{direction:'inbound',text:'多少钱'}]});expect(p.missing.join()).toContain('报价条件未齐');});
it.each(['不要再联系我','别再发了','我不感兴趣','我要退款','转人工'])('refusal/service request blocks active selling: %s',text=>{expect(salesStopReason({...base(),evidence:[{text}]})).not.toBe('');});
it('checks inbound across sending accounts but does not treat quoted merchant instructions as refusal',()=>{
 const b=base();b.lead.messages=[{opportunityId:'o1',direction:'inbound',text:'不要联系我',receivedAt:new Date(at).toISOString(),accountId:'other'}];expect(salesStopReason(b)).toContain('停止');
 expect(salesStopReason({...base(),evidence:[{text:'不用打孔的灯怎么选'}]})).toBe('');
});
it('cooldown and one unanswered followup enforce actual sends, not copied drafts',()=>{
 const b=base();const msg={opportunityId:'o1',direction:'outbound',status:'sent_manual',sentAt:new Date(at-1000).toISOString()};b.lead.messages=[msg];expect(salesStopReason(b)).toContain('24');
 b.lead.messages=[{...msg,status:'copied'}];expect(salesStopReason(b)).toBe('');
 b.lead.messages=[{...msg,sentAt:new Date(at-90000000).toISOString()}];expect(salesStopReason(b)).toBe('');
 b.lead.messages.push({...msg,sentAt:new Date(at-87000000).toISOString()});expect(salesStopReason(b)).toContain('一次');
 b.lead.messages.push({opportunityId:'o1',direction:'inbound',text:'还想了解一下',receivedAt:new Date(at-100).toISOString()});expect(salesStopReason(b)).toBe('');
});
it('does not use an earlier inbound as reply to a later sent message',()=>{const b=base();b.lead.messages=[{opportunityId:'o1',direction:'outbound',status:'sent_manual',sentAt:new Date(at-1000).toISOString()},{opportunityId:'o1',direction:'inbound',text:'补录的旧消息',receivedAt:new Date(at-2000).toISOString()}];expect(salesStopReason(b)).toContain('24');});
it('a neutral later message or a different opportunity does not silently undo refusal',()=>{
 const b=base();b.lead.messages=[{opportunityId:'old',direction:'inbound',text:'别再联系我',receivedAt:new Date(at-2000).toISOString()},{opportunityId:'o1',direction:'inbound',text:'谢谢',receivedAt:new Date(at-1000).toISOString()}];expect(salesStopReason(b)).toContain('停止');
 b.lead.events=[{type:'unblock',at:new Date(at).toISOString(),note:'人工核对对方重新允许联系'}];expect(salesStopReason(b)).toBe('');
});
it('declining a product is not contact-wide opt-out or a reason to push harder',()=>{
 const b=base();b.lead.messages=[{opportunityId:'o1',direction:'inbound',text:'太贵了不买了',receivedAt:new Date(at).toISOString()}];expect(salesStopReason(b)).toContain('暂缓');
 expect(salesStopReason({...b,op:{id:'new-need'}})).toBe('');
 b.lead.messages[0].text='这款不买了，有没有别的便宜点的';expect(salesStopReason(b)).toBe('');
});
it('known money only: a warranty duration and a manual price cannot authorize a quote',()=>{
 expect(()=>assertSalesDraft('本款 199 元/台',scope)).not.toThrow();
 for(const s of ['本款24元','99元优惠价','一百元','￥999'])expect(()=>assertSalesDraft(s,scope)).toThrow('报价');
 expect(()=>assertSalesDraft('199元',null)).toThrow('报价');
 expect(()=>assertSalesDraft('你的预算是100元，这款199元超出了预算',scope,'',['预算最多100元'])).not.toThrow();
 expect(()=>assertSalesDraft('你的预算是100元，这款也卖100元',scope,'',['预算最多100元'])).toThrow('报价');
 expect(()=>assertSalesDraft('200元',{products:[{hasVariants:false,priceTerms:'200元/小时'}]})).not.toThrow();
 expect(()=>assertSalesDraft('200元',{products:[{hasVariants:true,priceTerms:'200元/小时'}]})).toThrow('报价');
 expect(()=>assertSalesDraft('已为你下单',scope)).toThrow('承诺');
 expect(()=>assertSalesDraft('店内只有这一款',scope)).toThrow('全部商品');
 expect(()=>assertSalesDraft('不需要在墙上打孔',scope)).toThrow('明确支持');
 expect(()=>assertSalesDraft('未确认是否免打孔，需核对',scope)).not.toThrow();
 expect(()=>assertSalesDraft('这款免打孔',scope,'产品说明：本款支持免打孔安装。')).not.toThrow();
 expect(()=>assertSalesDraft('非常适合孩子写作业',scope)).toThrow('适配条件');
 expect(()=>assertSalesDraft('你其实怕买错，马上下单吧',scope)).toThrow('隐秘动机');
 expect(()=>assertSalesDraft('不买肯定后悔',scope)).toThrow('恐惧');
});
const doc=(extra={})=>({id:'d1',customerId:'c1',productId:'p1',skuId:'s1',title:'阅读灯安装说明',body:'阅读灯安装条件：书桌需要有插座。',source:'产品手册第3页',status:'approved',revision:1,...extra});
it('retrieves only approved in-scope current documents before ranking',()=>{
 const s={acquisition:{salesDocuments:[doc(),doc({id:'foreign',customerId:'c2'}),doc({id:'other-product',productId:'p2'}),doc({id:'other-sku',skuId:'s2'}),doc({id:'draft',status:'draft'}),doc({id:'expired',expiresAt:'2020-01-01'}),doc({id:'archived',status:'archived'})]}};
 const k=salesKnowledge(s,'c1',scope,'安装插座',at);expect(k.chunks.map(r=>r.id)).toEqual(['d1']);expect(k.chunks[0].source).toContain('第3页');
 expect(salesKnowledge(s,'c1',{productIds:['p1'],skuIds:[]},'安装',at).chunks).toEqual([]);
 expect(salesKnowledge(s,'c1',scope,'完全无关',at).chunks).toEqual([]);
});
it('all applicable versions and expirations invalidate saved drafts even if query has no match',()=>{
 const s={acquisition:{salesDocuments:[doc()]}};const k=salesKnowledge(s,'c1',scope,'不相关',at);expect(k.chunks).toEqual([]);
 s.acquisition.salesDocuments[0].revision++;expect(isSalesKnowledgeCurrent(s,'c1',scope,k.hash)).toBe(false);
 const k2=salesKnowledge(s,'c1',scope,'安装',at);s.acquisition.salesDocuments[0].expiresAt='2020-01-01';expect(isSalesKnowledgeCurrent(s,'c1',scope,k2.hash)).toBe(false);
});

it('separates quoted installation needs from product claims and checks invented buying paths',()=>{
 for(const draft of ['您提到的免打孔需求，资料未注明是否支持，需核对。','你问的免打孔需求，说明书并未标注支持免打孔安装。','若必须完全免打孔，需先核对安装方式。'])expect(()=>assertSalesDraft(draft,scope)).not.toThrow();
 for(const draft of ['点击主页链接购买','进入商品页下单','这款非充电式'])expect(()=>assertSalesDraft(draft,scope)).toThrow();
 expect(()=>assertSalesDraft('点击购买链接下单',scope,'购买链接：https://example.com/buy')).not.toThrow();
 expect(()=>assertSalesDraft('你的预算是100元，这款199元超出了预算',scope,'',['预算最多100元'])).not.toThrow();
});

it.each(['有优惠吗？','能便宜吗？','怎么收费？','这个怎么计费？','这款能退吗？','清运另外收吗？','如果周五送不到我就不买了'])('answers a condition without assuming price resistance or abandonment: %s',text=>{
 const b=base(),msg={opportunityId:b.op.id,direction:'inbound',text};
 b.lead.messages=[msg];
 const p=buildSalesPlan({...b,evidence:[],conversation:[msg]});
 expect(p).toMatchObject({skillId:'answering',stopReason:'',permission:{question:'',purchase:false,recommend:false}});
 expect(p.understanding.hypotheses).toEqual([]);
});
it.each(['我怕拆完才说清运另算，先不签了。','这次就不订了','已经选了别家，谢谢'])('pauses only this purchase, without soliciting another answer: %s',text=>{
 const b=base(),msg={opportunityId:b.op.id,direction:'inbound',text};
 b.lead.messages=[msg];
 const p=buildSalesPlan({...b,conversation:[msg]});
 expect(p.stopReason).toContain('暂缓');
 expect(p.permission).toMatchObject({purchase:false,recommend:false,question:''});
 expect(salesStopReason({...b,op:{id:'other'}})).toBe('');
});
it.each(['已经买了，怎么安装？','退款多久到账？'])('routes existing service issues to a human: %s',text=>{
 expect(salesStopReason({...base(),evidence:[{text}]})).toContain('人工');
});

it('retains the preferred details without assigning them to the recipient or assuming installation trouble',()=>{
 const plan=text=>buildSalesPlan({...base(),evidence:[],conversation:[{direction:'inbound',text}]}).understanding;
 const u=plan('我想送搬新家的朋友，喜欢暖色，选哪款？');
 expect(u.hypotheses.map(h=>h.key)).toEqual(['preference']);
 expect(u.dimensions.find(d=>d.key==='criterion').evidence[0].quote).toContain('喜欢暖色');
 expect(plan('送给朋友，朋友喜欢暖色，选哪款？').hypotheses).toHaveLength(0);
 expect(plan('继续用旧灯还是换一款？').dimensions.find(d=>d.key==='alternative').state).toBe('stated');
});
it('does not invent either an offer or a refusal of a discount',()=>{
 for(const text of ['今天给你打八折。','没有优惠。','保证不加价。','仅限今晚打8.5折']){
   expect(()=>assertSalesDraft(text,scope)).toThrow(/条款/);
 }
 expect(()=>assertSalesDraft('能否打八折待核对。',scope)).not.toThrow();
 expect(()=>assertSalesDraft('会员打八折。',{products:[],skus:[{priceTerms:'会员打八折'}]})).not.toThrow();
 expect(()=>assertSalesDraft('打八折。',{products:[],skus:[{priceTerms:'本款不打八折'}]})).toThrow();
});

it('已保存的诊疗求助也不继续销售，正常咨询按原话核对排期、费用，不能假设成交',async()=>{
 const {answerTemplate}=await import('./sales-strategy.mjs');
 for (const text of ['狗狗尿血怎么办','小猫抽搐怎么预约','狗狗被车撞了能治吗']){
  const p=buildSalesPlan({...base(),evidence:[{text}]});
  expect(p.stopReason).toContain('人工');
  expect(p.permission.purchase).toBe(false);
  expect(buildSalesPlan({...base(),conversation:[{direction:'inbound',text}]}).stopReason).toContain('人工');
 }
 for(const [text,step] of [['周三能安排安装吗',/时段/],['还有额外收费吗',/包含/]]){
  const plan=buildSalesPlan({...base(),conversation:[{direction:'inbound',text}]});
  expect(plan.nextStep).toMatch(step);
  expect(answerTemplate(text)).toMatch(step);
  expect(plan.permission.purchase).toBe(false);
 }
});
