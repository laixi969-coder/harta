import {it,expect} from 'vitest';
import {businessActions} from './business-results.js';
import {opportunities,opportunityView} from './opportunity-queue.js';

const day=86400000, now=Date.parse('2026-12-20T08:00Z');
const at=offset=>new Date(now+offset).toISOString();
const base={customerId:'studio',platform:'小红书'};
const source={...base,sourceType:'manual_import',status:'pending'};
const thread={channel:'私信',accountId:'studio-account',threadId:'topic'};
const ask=(id,text,ms,extra={})=>({...source,id,text,authorId:id,publishedAt:at(-ms),...extra});
const result=a=>opportunityView(a,'studio',now);
const ids=a=>opportunities(a,'studio',now).ready.map(r=>r.id);
const counts=a=>result(a).calibration.groups;
const candidates=()=>[ask('newer','怎么报名',1000),ask('older','怎么预约',3000)];

function fixture(bookings=[],courses=[],replicate=false){
  const a={accounts:[{...base,id:thread.accountId}],leads:[],signals:candidates()};
  for(const [text,results] of [['怎么预约',bookings],['怎么报名',courses]]){
    for(const [i,stage] of results.entries()){
      const shift=replicate && i%2 ? 50*day : 0;
      const when=ms=>at(ms-shift);
      const id='p'+a.leads.length, leadId='l'+id;
      const signal=ask(id,text,11*day+shift,{status:'confirmed',leadId,review:{action:'triage',at:when(-10*day),source:'manual'}});
      a.signals.push(signal);
      const lead={...base,id:leadId,authorId:id,signalIds:[id],stage:'已联系',events:[],
        messages:[{...thread,id:'s',status:'sent_manual',direction:'outbound',sentAt:when(-9*day)}]};
      a.leads.push(lead);
      if(!stage)continue;
      const reply={...thread,id:'r',direction:'inbound',text:'我需要拍照，周六可以安排吗',receivedAt:when(-8*day)};
      lead.messages.push(reply);
      lead.qualification={fit:'yes',need:'specific',commitment:stage==='appointment'||stage==='won'?'appointment':'none',
        sourceKey:'message:r',quote:reply.text,observedAt:reply.receivedAt,updatedAt:when(-7*day),note:'核对客户来信',policyRevision:0};
      if(stage==='won'){
        lead.stage='已成交';
        lead.events.push({type:'followup',stage:lead.stage,at:when(-6*day)});
      }
    }
  }
  return a;
}
const replicated=(bookings,courses)=>fixture(Array(20).fill(bookings),Array(20).fill(courses),true);
const five=value=>Array(5).fill(value);
const unchanged=['newer','older'];

it.each([['reply',null],['appointment','reply'],['won','appointment']])('仅有 %s 这一层拉开差距也能让同分候选前移，保持原分数', (better,other)=>{
  const a=replicated(better,other), before=structuredClone(a);
  const {queue,calibration}=result(a);
  expect(queue.ready.map(s=>s.id)).toEqual(['older','newer']);
  expect(queue.ready[0].reason).toContain('同分前移');
  expect(queue.ready[0].reason).toContain({reply:'有效回复',appointment:'确认预约',won:'登记成交'}[better]);
  expect(queue.ready.map(s=>s.score)).toEqual(result(fixture()).queue.ready.map(s=>s.score));
  expect(calibration.promoted).toBe(1);
  expect(calibration.groups[0]).toMatchObject({attempts:20,progressed:20});
  expect(a).toEqual(before);
  a.leads.reverse();a.signals.reverse();
  expect(ids(a)).toEqual(['older','newer']);
});

it('样本稀疏、偶发成交、区间重叠或成交与有效沟通相冲突时，沿用原排序',()=>{
  for(const [bookings,courses] of [
    [five('won'),five(null)],[five('won'),[]],[five('won').slice(1),five(null)],[five('won'),five(null).slice(1)],
    [['won',null,null,null,null],five(null)],[five('reply'),['reply',null,null,null,null]],
    [five('reply'),['won',...five(null),...five(null)]]
  ]){
    const a=fixture(bookings,courses);
    expect(result(a).queue).toEqual(result(fixture()).queue);
  }
});

it('不挤占其他平台、来源、未知类型、已有关联以及更高优先级的候选位置',()=>{
  const a=replicated('won',null);
  a.works=[{...base,id:'work',title:'介绍',authorId:'host'}];
  a.signals.push(ask('urgent','明天可以预约吗',4000),ask('other','怎么预约',1500,{platform:'抖音'}),
    ask('comment','怎么预约',1700,{workId:'work'}),ask('link','想租一套两居室',1900),
    ask('again','怎么预约',2100,{authorId:'p0'}),ask('low','请问多少钱',2400),ask('expired','怎么预约',10*day));
  const cold=result({...a,leads:[{...base,id:'lp0',authorId:'p0'}]}).queue;
  const warm=result(a).queue;
  expect(cold.ready.map(s=>s.id)).toEqual(['urgent','newer','other','comment','link','again','older']);
  expect(warm.ready.map(s=>s.id)).toEqual(['urgent','older','other','comment','link','again','newer']);
  expect(warm.review).toEqual(cold.review);
  expect(warm.research).toEqual(cold.research);
});

it('同一个人只计第一次实际发送，其他账号后来成交不改变首次结果',()=>{
  const a=fixture([null],['won']);
  a.leads.forEach(l=>l.personId='one');
  a.leads[1].messages[0].sentAt=at(-9*day+1);
  expect(counts(a)).toMatchObject([{kind:'booking',attempts:1,won:0}]);
  a.leads.reverse();
  expect(counts(a)).toMatchObject([{kind:'booking',attempts:1,won:0}]);
  a.leads[0].messages[0].sentAt=at(-9*day);
  expect(counts(a)).toEqual([]);
});

it('其他业务、演示数据、作者自答、摘要、晚于发送的原话、未实发、未满七天均不能提供排序样本',()=>{
  for(const edit of [
    (s,l)=>l.customerId='other',(s,l)=>l.source='demo',s=>s.demo=true,s=>s.isAuthorReply=true,
    s=>Object.assign(s,{sourceType:'search_summary',searchVerification:{}}),s=>s.authorId='other',
    s=>s.leadId='other',s=>s.review.at=at(-8*day),s=>s.publishedAt=at(-8*day),
    (s,l)=>l.signalIds.push('unknown'),(s,l,m)=>m.status='copied',(s,l,m)=>m.sentAt=at(1),
    (s,l,m)=>m.direction='inbound',(s,l,m)=>m.demo=true,(s,l,m)=>m.accountId='foreign',
    (s,l,m)=>Object.assign(m,{sentAt:'',createdAt:at(-9*day),source:'openfind_inbox'}),
    (s,l,m,a)=>a.accounts[0].customerId='other',(s,l,m,a)=>a.accounts[0].platform='抖音'
  ]){
    const a=fixture(['won']);
    edit(a.signals[2],a.leads[0],a.leads[0].messages[0],a);
    expect(counts(a),String(edit)).toEqual([]);
  }
  const a=fixture([null]);
  a.leads[0].messages[0].sentAt=at(-7*day+1);
  expect(result(a).calibration).toMatchObject({pending:1,groups:[],promoted:0});
});

it('错会话、非原话、已撤销或售后的回复都不能算有效进展',()=>{
  for(const edit of [
    r=>r.threadId='other',r=>r.accountId='other',r=>r.opportunityId='other',r=>r.platform='抖音',
    r=>r.channel='表单',r=>r.intake={},r=>r.demo=true,r=>r.text='原文已变化',
    (r,f)=>f.cleared=true,(r,f)=>f.updatedAt=at(1),(r,f)=>f.need='exploring',
    (r,f)=>r.text=f.quote='我要退货，转人工'
  ]){
    const a=fixture(['appointment']), lead=a.leads[0];
    edit(lead.messages[1],lead.qualification,lead.messages[0]);
    expect(counts(a),String(edit)).toMatchObject([{attempts:1,progressed:0,replies:0,appointments:0}]);
  }
});

it('需要唯一对应的购买需求，不能把另一笔订单、联系人阶段或改绑前的发送算在一起',()=>{
  const a=fixture(['won']),lead=a.leads[0];
  const op={id:'need',customerId:'studio',leadId:lead.id,signalIds:lead.signalIds,createdAt:at(-10*day),stage:'比较中'};
  a.opportunities=[op,{...op,id:'another',signalIds:[],stage:'已成交',events:lead.events}];
  expect(counts(a)).toEqual([]);
  lead.messages[0].opportunityId=op.id;
  expect(counts(a)).toMatchObject([{attempts:1,progressed:0,won:0}]);
  op.signalsChangedAt=at(-7*day);
  expect(counts(a)).toEqual([]);
});

it('拒联后不再推荐或记功，实际首发仍计入人数，避免拒联越多反而排得越高',()=>{
  const a=fixture(Array(50).fill('won'),['reply',...Array(7).fill(null)]);
  for(const lead of a.leads.slice(5,50)){
    lead.messages.push({...thread,id:'stop',direction:'inbound',text:'不要再联系',receivedAt:at(-5*day)});
  }
  a.signals.push(ask('return','怎么预约',0,{authorId:'p10'}));
  expect(counts(a)[0]).toMatchObject({attempts:50,replies:5,won:5,progressed:5});
  expect(ids(a)).toEqual(unchanged);
});

it('旧标准、不明首发、回复其他入口、重复身份均不能把后续发送变成可比较的首次发送',()=>{
  for(const edit of [
    (a,l)=>l.qualification.policyRevision=1,
    a=>a.qualificationPolicies=[{customerId:'studio',revision:1,updatedAt:at(-2*day),actions:['appointment']}],
    (a,l)=>l.messages.unshift({...l.messages[0],status:'sent_platform',sentAt:'',source:'openfind_inbox'}),
    (a,l)=>l.messages.unshift({...l.messages[0],sentAt:at(-10*day),channel:'表单'}),
    (a,l)=>l.messages[0].replyTo='missing',
    (a,l)=>{l.messages[0].replyTo='live';l.messages.push({...l.messages[1],id:'live',liveSource:{id:'show'},receivedAt:at(-10*day)});},
    (a,l)=>a.leads.push({...l,id:'duplicate',messages:[],signalIds:[]})
  ]){
    const a=fixture(['appointment']);
    edit(a,a.leads[0]);
    expect(counts(a),String(edit)).toEqual([]);
    a.leads.reverse();
    a.leads.forEach(l=>l.messages.reverse());
    expect(counts(a),String(edit)).toEqual([]);
  }
});

it('发送精度为分钟时，回复不能利用向上取整多获得近一分钟的归因时间',()=>{
  const a=fixture(['appointment']),lead=a.leads[0];
  lead.messages[0].sentPrecision='minute';
  lead.messages[1].receivedAt=lead.qualification.observedAt=lead.qualification.updatedAt=at(-2*day+30000);
  expect(counts(a)).toMatchObject([{attempts:1,progressed:0}]);
});

it('仅明确关联、发布时间正确且链接一致的作品咨询可归因，撤销归因不被相同网址复活',()=>{
  const a=fixture(['won']),s=a.signals[2],url='https://www.xiaohongshu.com/explore/demo';
  a.works=[{...base,id:'work',authorId:'writer',url}];
  Object.assign(s,{workId:'work',url,sourceType:'openfind_live'});
  expect(counts(a)).toMatchObject([{source:'评论',won:1}]);
  a.publications=[{...base,id:'p',url,status:'published',publishedAt:at(-20*day)}];
  expect(counts(a)).toEqual([]);
  s.publicationAttribution={publicationId:'p',confirmedAt:at(-10*day)};
  expect(counts(a)).toMatchObject([{source:'作品咨询',won:1}]);
  s.url=url+'other';
  expect(counts(a)).toEqual([]);
  s.url=url;
  a.publications[0].publishedAt=at(-8*day);
  expect(counts(a)).toEqual([]);
  a.publications[0].publishedAt=at(-20*day);
  s.publicationAttributionHistory=[s.publicationAttribution];
  delete s.publicationAttribution;
  expect(counts(a)).toEqual([]);
  a.publications=[];
  expect(counts(a)).toEqual([]);
});

it.each([
  ['评论','小红书','求推荐装修公司','想问下装修多少钱'],
  ['求助原帖','抖音','我这边要采购30张办公椅，请报含税价','寻找有经验的开发团队，需驻场两个月'],
  ['录入','其他','求租园区附近一间办公室，月租五千以内','想找一家装修公司']
])('%s 来源可按不同业务的实际结果改变优先类型，调换结果后不偏爱固定词', (source,platform,first,second)=>{
  for(const reverse of [false,true]){
    const a=replicated(reverse?null:'won',reverse?'won':null);
    a.works=[];
    for(const row of [...a.accounts,...a.leads,...a.signals])row.platform=platform;
    for(const s of a.signals){
      s.text=s.text==='怎么预约'?first:second;
      if(source==='录入')continue;
      const post=source==='求助原帖';
      s.sourceType=post?'request_post':'openfind_live';
      s.workId='w'+s.id;
      s.url='https://example.org/'+s.id;
      a.works.push({...base,id:s.workId,platform,url:s.url,publishedAt:s.publishedAt,
        title:post?s.text:'公开作品',authorId:post?s.authorId:'writer'});
    }
    if(source==='求助原帖')a.signals=a.signals.filter(s=>s.status==='confirmed');
    const {queue,calibration}=result(a);
    expect(calibration.groups.map(g=>g.source)).toEqual([source,source]);
    expect(queue.ready.map(s=>s.text)).toEqual(reverse?[second,first]:[first,second]);
  }
});

it('主动首发与答复客户严格分离，包括缺失时间、同分钟、关联身份和跨渠道来信',()=>{
  for(const edit of [
    (l,r,m)=>m.replyTo=r.id,
    (l,r)=>delete r.receivedAt,
    (l,r)=>r.receivedAt=at(-10*day),
    (l,r,m)=>{m.sentPrecision='minute';r.receivedAt=at(-9*day+30000);},
    (l,r,m,a)=>{
      l.personId='buyer';
      a.leads.push({...base,id:'other',authorId:'other',personId:l.personId,messages:[{...r,channel:'评论',receivedAt:at(-12*day)}]});
    }
  ]){
    const a=fixture(['won']),l=a.leads[0];
    edit(l,l.messages[1],l.messages[0],a);
    expect(result(a).calibration).toMatchObject({groups:[],pending:0,total:{attempts:0}});
    a.leads.reverse();l.messages.reverse();
    expect(counts(a)).toEqual([]);
  }
});

it('只显示可核实的同会话来信，退回核实或拒联即时重算，观察中不计失败',()=>{
  const a=fixture(['appointment','reply',null,null]);
  const [first,second,third]=a.leads;
  delete first.qualification;
  delete second.qualification;
  second.messages[1].channel='评论';
  third.messages[0].sentAt=at(-7*day+1);
  expect(result(a).calibration).toMatchObject({pending:1,total:{attempts:3,replies:0},toReview:[{leadId:first.id}]});
  first.doNotContact=true;
  expect(result(a).calibration).toMatchObject({pending:1,total:{attempts:3,blocked:1},toReview:[]});
});

it('单期集中、账号渠道混杂、反向新趋势和多拒联均不可凭汇总率更改筛选',()=>{
  expect(ids(fixture(Array(100).fill('won'),Array(100).fill(null)))).toEqual(unchanged);
  for(const change of [
    a=>a.leads[0].messages[0].channel='评论',
    a=>{a.accounts.push({...base,id:'b'});for(const l of a.leads.slice(20))l.messages[0].accountId='b';},
    a=>a.leads[1].doNotContact=true,
    a=>{for(const l of a.leads.slice(0,20))l.qualification.commitment='none';},
    a=>{for(const l of a.leads.slice(0,20).filter((_,i)=>i%2))l.stage='已联系';}
  ]){
    const a=replicated('won','appointment');
    change(a);
    expect(ids(a),String(change)).toEqual(unchanged);
  }
});

const hour=day/24;
function comparison({late=false,ask=false,timing=false}={}){
  const a=replicated('reply',null);
  for(const s of a.signals)s.text='怎么预约';
  a.leads.forEach((l,i)=>{
    const [m,r]=l.messages,start=Date.parse(m.sentAt),when=h=>new Date(start+h*hour).toISOString();
    m.text='我先帮你核实可约时段和费用。'+(!timing && ask===(i<20)?'周几方便？':'');
    const delay=late===(i<20)?52:26;
    if(timing)l.messages.push({...m,followupOf:m.id,id:'second',sentAt:when(delay),text:'确认前要核对改期限制。'});
    if(r)r.receivedAt=l.qualification.observedAt=l.qualification.updatedAt=when(timing?delay+1:1);
  });
  a.signals.push(askSignal());
  a.leads.push({...base,id:'active',authorId:'test',signalIds:['test'],messages:[],stage:'值得跟进'});
  return a;
}
function askSignal(){
  return ask('test','怎么预约',4*day,{leadId:'active',status:'confirmed',review:{at:at(-3*day),action:'triage'}});
}
const compared=a=>result(a).calibration.groups[0].segments[0];
it.each([true,false])('实际开场随核实结果切换，只适用同来源同账号同类新客，问句领先 %s',ask=>{
  const a=comparison({ask});
  const guide=()=>result(a).calibration.guidance('active','',thread);
  expect(guide()).toMatchObject({choice:ask?'ask':'tell',reason:'有效回复 20/20 对 0/20'});
  expect(result(a).calibration.guidance('active','',{...thread,channel:'评论'})).toBeUndefined();
  expect(result(a).calibration.guidance('active','',{...thread,accountId:'foreign'})).toBeUndefined();
  a.signals.at(-1).text='怎么报名';
  expect(guide()).toBeUndefined();
  a.signals.at(-1).text='怎么预约';
  a.leads[0].messages[0].text='你好，多少钱？预约吗？';
  expect(guide()).toBeUndefined();
});
it('早期多回复却损失首周成交或产生更多拒联，撤回话术建议',()=>{
  const a=comparison({ask:true});
  expect(compared(a).advice.opening.choice).toBe('ask');
  const l=a.leads[22];
  l.stage='已成交';
  l.events=[{type:'followup',stage:'已成交',at:at(-5*day)}];
  expect(compared(a).advice.opening.choice).toBeUndefined();
  l.stage='已联系';
  expect(compared(a).advice.opening.choice).toBe('ask');
  a.leads[0].doNotContact=true;
  expect(compared(a).advice.opening.choice).toBeUndefined();
});
it('补充前已答复、约定、其他线程、跨时段的分钟时间及第三次发送不冒充二次转化',()=>{
  const baseline=comparison({timing:true,late:true});
  expect(compared(baseline).advice.timing.choice).toBe('late');
  for(const edit of [
    (l,m,r,repeat)=>r.receivedAt=repeat.sentAt,
    (l,m,r,repeat)=>repeat.threadId='unrelated',
    (l,m,r,repeat)=>repeat.followupOf='other',
    (l,m,r,repeat)=>{m.sentPrecision='minute';repeat.sentAt=at(-7*day);},
    (l,m,r,repeat)=>l.messages.push({...repeat,id:'other',sentAt:at(-9*day+hour)}),
    l=>{l.stage='已成交';l.events=[{stage:l.stage,at:at(-8*day)}];},
    l=>{l.qualification.sourceKey='note';l.qualification.commitment='appointment';l.qualification.observedAt=at(-8*day);}
  ]){
    const a=structuredClone(baseline),l=a.leads[0];
    edit(l,...l.messages);
    const row=compared(a);
    expect(row.timing[1].attempts,String(edit)).toBe(19);
    expect(row.advice.timing.choice).toBeUndefined();
  }
});
it('两组补充后观察同样长，72 小时外的来信只归首周，补充不新增首发人数',()=>{
  const a=comparison({timing:true,late:false}),[l]=a.leads;
  const [,r,repeat]=l.messages;
  r.receivedAt=l.qualification.observedAt=l.qualification.updatedAt=new Date(Date.parse(repeat.sentAt)+3*day+1).toISOString();
  expect(compared(a).timing).toMatchObject([{attempts:20,replies:19},{attempts:20,replies:0}]);
  expect(result(a).calibration.total).toMatchObject({attempts:40,replies:20});
});
it('推迟可选提醒到 48 小时，不抢跑、不覆盖既有安排、不压住新的咨询',()=>{
  const a=comparison({timing:true,late:true}),l=a.leads.at(-1);
  const from=now-26*hour;
  l.messages=[{...thread,id:'first',direction:'outbound',status:'sent_manual',sentAt:at(-26*hour),text:'我先帮你核实可约时段和费用。'}];
  const task=t=>businessActions(a,'studio',t,0).find(x=>x.id===l.id);
  expect(task(now)?.label).not.toBe('可补充一次');
  expect(task(from+48*hour)).toMatchObject({label:'可补充一次',time:from+48*hour});
  l.nextAt=at(-hour);
  expect(task(now)?.label).toContain('跟进到期');
  l.nextAt=at(day);
  l.messages.push({...thread,id:'incoming',direction:'inbound',text:'下午能约吗？',receivedAt:at(-hour)});
  expect(task(now)?.label).toBe('待回复');
  l.doNotContact=true;
  expect(task(now)).toBeUndefined();
});

it('补录只进入总览，未满七天可核对实际结果但不提前计算转化率',()=>{
  const a=fixture(['won','appointment']);
  a.signals[2].review.at=at(-8*day);
  expect(result(a).calibration).toMatchObject({
    total:{attempts:2,won:1},unclassified:{attempts:1,won:1},groups:[{attempts:1,won:0}]
  });
  const early=opportunityView(a,'studio',now-6*day).calibration;
  expect(early).toMatchObject({total:{attempts:0},groups:[],pending:2,observing:{attempts:2,replies:2,appointments:2,won:1}});
  expect(opportunityView(a,'studio',now-6*day-1).calibration.observing.won).toBe(0);
});

it('客户先回复、销售随即答复，仍计开场效果，不把销售的答复当作主动补充',()=>{
  const a=comparison({ask:true});
  const l=a.leads[0],[m,r]=l.messages;
  l.messages.push({...m,id:'answer',replyTo:r.id,sentAt:at(-9*day+2*hour)});
  const segment=compared(a);
  expect(segment.opening[0]).toMatchObject({attempts:20,replies:20});
  expect(segment.advice.opening.choice).toBe('ask');
  expect(segment.timing.map(x=>x.attempts)).toEqual([0,0]);
});

it('两组都收到来信但只核实一组，不能把登记差异当作获客优势',()=>{
  const a=replicated('reply','reply');
  for(const l of a.leads.slice(20))delete l.qualification;
  expect(ids(a)).toEqual(unchanged);
  expect(result(a).calibration.total).toMatchObject({attempts:40,replies:20,unverified:20});
  const b=comparison({ask:true});
  for(const l of b.leads.slice(20,40)){
    const at=new Date(Date.parse(l.messages[0].sentAt)+hour).toISOString();
    l.messages.push({...thread,id:'incoming',direction:'inbound',text:'可以周末拍吗？',receivedAt:at});
  }
  expect(compared(b).advice.opening).toEqual({reason:'先核实来信'});
});
