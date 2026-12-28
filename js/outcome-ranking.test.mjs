import {it,expect} from 'vitest';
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

function fixture(bookings=[],courses=[]){
  const a={accounts:[{...base,id:thread.accountId}],leads:[],signals:candidates()};
  for(const [text,results] of [['怎么预约',bookings],['怎么报名',courses]]){
    for(const stage of results){
      const id='p'+a.leads.length, leadId='l'+id;
      const signal=ask(id,text,11*day,{status:'confirmed',leadId,review:{action:'triage',at:at(-10*day),source:'manual'}});
      a.signals.push(signal);
      const lead={...base,id:leadId,authorId:id,signalIds:[id],stage:'已联系',events:[],
        messages:[{...thread,id:'s',status:'sent_manual',direction:'outbound',sentAt:at(-9*day)}]};
      a.leads.push(lead);
      if(!stage)continue;
      const reply={...thread,id:'r',direction:'inbound',text:'我需要拍照，周六可以安排吗',receivedAt:at(-8*day)};
      lead.messages.push(reply);
      lead.qualification={fit:'yes',need:'specific',commitment:stage==='appointment'?'appointment':'none',
        sourceKey:'message:r',quote:reply.text,observedAt:reply.receivedAt,updatedAt:at(-7*day),note:'核对客户来信',policyRevision:0};
      if(stage==='won'){
        lead.stage='已成交';
        lead.events.push({type:'followup',stage:lead.stage,at:at(-6*day)});
      }
    }
  }
  return a;
}
const five=value=>Array(5).fill(value);
const unchanged=['newer','older'];

it.each([['reply',null],['appointment','reply'],['won','appointment']])('仅有 %s 这一层拉开差距也能让同分候选前移，保持原分数', (better,other)=>{
  const a=fixture(five(better),five(other)), before=structuredClone(a);
  const {queue,calibration}=result(a);
  expect(queue.ready.map(s=>s.id)).toEqual(['older','newer']);
  expect(queue.ready[0].reason).toContain('同分前移');
  expect(queue.ready[0].reason).toContain({reply:'有进展',appointment:'预约或成交',won:'登记成交'}[better]);
  expect(queue.ready.map(s=>s.score)).toEqual(result(fixture()).queue.ready.map(s=>s.score));
  expect(calibration.promoted).toBe(1);
  expect(calibration.groups[0]).toMatchObject({attempts:5,progressed:5});
  expect(a).toEqual(before);
  a.leads.reverse();a.signals.reverse();
  expect(ids(a)).toEqual(['older','newer']);
});

it('样本稀疏、偶发成交、区间重叠或成交与有效沟通相冲突时，沿用原排序',()=>{
  for(const [bookings,courses] of [
    [five('won'),[]],[five('won').slice(1),five(null)],[five('won'),five(null).slice(1)],
    [['won',null,null,null,null],five(null)],[five('reply'),['reply',null,null,null,null]],
    [five('reply'),['won',...five(null),...five(null)]]
  ]){
    const a=fixture(bookings,courses);
    expect(result(a).queue).toEqual(result(fixture()).queue);
  }
});

it('不挤占其他平台、来源、未知类型、已有关联以及更高优先级的候选位置',()=>{
  const a=fixture(five('won'),five(null));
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
  const a=fixture(['won']);
  a.leads[0].messages[0].sentAt=at(-7*day+1);
  expect(result(a).calibration).toMatchObject({pending:1,groups:[],promoted:0});
});

it('错会话、非原话、已撤销、售后或同分钟时间不明的回复都不能算有效进展',()=>{
  for(const edit of [
    r=>r.threadId='other',r=>r.accountId='other',r=>r.opportunityId='other',r=>r.platform='抖音',
    r=>r.channel='表单',r=>r.intake={},r=>r.demo=true,r=>r.text='原文已变化',r=>delete r.receivedAt,
    (r,f)=>f.cleared=true,(r,f)=>f.updatedAt=at(1),(r,f)=>f.need='exploring',
    (r,f)=>r.text=f.quote='我要退货，转人工',
    (r,f,m)=>{m.sentPrecision='minute';r.receivedAt=f.observedAt=at(-9*day+30000);}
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
    const a=fixture(five(reverse?null:'won'),five(reverse?'won':null));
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
