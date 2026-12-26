import {it,expect} from 'vitest';
import {assessComment} from './demand-assessment.js';
import {opportunities} from './opportunity-queue.js';
import {inferBusinessScope} from './demand-scope.js';

const now=Date.parse('2026-12-21T06:00:00Z');
const at=minutes=>new Date(now-minutes*60000).toISOString();
const base={customerId:'store',platform:'小红书'};
const work={...base,id:'cabinet',authorId:'designer',title:'厨房翻新',url:'https://www.xiaohongshu.com/explore/cabinet',publishedAt:at(10)};
const signal=(id,text,minutes,extra={})=>({...base,id,recordId:id,status:'pending',sourceType:'openfind_live',
  text,authorId:'owner',authorName:'小王',publishedAt:at(minutes),workId:work.id,...extra});
const request=signal('a','急需定制橱柜，能上门量尺吗？怎么预约？',7);
const reply=signal('b','哪天方便呢？',6,{parentRecordId:'a',authorId:'designer',isAuthorReply:true});
const conclusion=signal('c','已经找了别家，不用了',5,{parentRecordId:'b'});
const queue=(...signals)=>opportunities({works:[work],signals},base.customerId,now);

it('同串追评结束原需求，保留同人后续新需求，不推断同名人、未来或其他串',()=>{
  expect(queue(conclusion,request,reply).ready).toEqual([]);
  expect(queue(conclusion,request,reply,signal('d','车库柜子也想定制，能上门吗？',3)).ready.map(r=>r.id)).toEqual(['d']);
  for(const other of [{authorId:'another'},{authorId:''},{publishedAt:at(8)},{publishedAt:at(-1)},{parentRecordId:''},{customerId:'else'},{demo:true},{sourceType:'search_summary'},{platform:'抖音'},{text:'如果周五送不到我就不买了'}]){
    expect(queue(request,reply,{...conclusion,...other}).ready.map(r=>r.id)).toEqual(['a']);
  }
  const thread=[request,reply,conclusion].map(s=>({id:s.id,noteId:s.workId,parentId:s.parentRecordId,
    authorId:s.authorId,source:'live',body:s.text,createdAt:s.publishedAt}));
  const result=assessComment(thread[0],work,now,thread);
  expect(result.recommended).toBe(false);
  expect(result.threadEvidence.at(-1).text).toBe(conclusion.text);
});

it('本人明确拒联会撤下同一平台身份的优先候选，不影响同名他人',()=>{
  const stop={...conclusion,text:'别再联系我'};
  const other=signal('e','这款怎么买？',3,{authorId:'another'});
  expect(queue(request,reply,stop,signal('d','求链接',4),other).ready.map(r=>r.id)).toEqual(['e']);
});

it('把具体条件放在泛求链接之前，口语问价降至人工判断，保留真正的商家排除',()=>{
  const requests=['求链接','我家有个旧橱柜想换，能上门量尺吗？','请问一下多少钱？','求报价','礼貌问价','我家有现货，求链接请私我','报价多少？','这个多少钱啊姐妹'];
  const q=queue(...requests.map((s,i)=>signal(String(i),s,1,{authorId:'owner'+i})));
  expect(q.ready.map(r=>r.text)).toEqual([requests[1],requests[0]]);
  expect(q.review.map(r=>r.text).sort()).toEqual(requests.filter((_,i)=>[2,3,4,6,7].includes(i)).sort());
});

it('求助帖作者跟评已解决时移除原帖，不让其他评论者代为决定',()=>{
  const post={...work,title:'求推荐能改造橱柜的师傅'};
  const q=authorId=>opportunities({works:[post],signals:[{...conclusion,authorId,isAuthorReply:true}]},base.customerId,now);
  expect(q(post.authorId).ready).toEqual([]);
  expect(q('other').ready.map(r=>r.id)).toEqual(['post:cabinet']);
});

it('优先核实相符业务和带尺寸的原话，含糊追问回到上文，未知日期仍不可直推',()=>{
  const q=queue(...['这个怎么买？','宽30厘米的怎么买？','拉篮在哪里买？','这套下来多少呀？','这套下来多少呀？'].map((t,i)=>
    signal('r'+i,t,i+1,{keyword:'拉篮 求推荐',authorId:'a'+i,...(i>=3?{publishedAt:'',parentRecordId:'earlier'}:{}),...(i===4?{fitExcluded:true}:{})})));
  expect(q.ready.map(r=>r.id)).toEqual(['r2','r1','r0']);
  expect(q.review.map(r=>r.id)).toEqual(['r3']);
  expect(q.review[0].reason).toMatch(/日期待确认.*上文/);
});

it('先看本人原话中的项目和地点，异地或明确不接保留原因，IP 和作品信息不能代替本人地址',()=>{
  const scope={customerId:'store',areas:['杭州市'],services:['拉篮安装'],excluded:['整屋装修']};
  const candidates=[
    '宽 30 厘米，明天可以上门吗？',
    '旧柜想换拉篮，能上门吗？',
    '杭州拱墅想换拉篮，能上门吗？',
    '宁波想换拉篮，明天能上门吗？',
    '杭州，想做整屋装修，可以上门吗？',
    '杭州拉篮怎么预约？',
    '杭州拉篮怎么预约？',
    '杭州拉篮怎么预约？'
  ].map((body,i)=>signal(String(i),body,i+1,{authorId:'p'+i,ipRegion:'杭州',
    ...([{},{},{},{},{},{publishedAt:''},{sourceType:'search_summary'},{fitExcluded:true}][i])}));
  const q=opportunities({businessScopes:[scope],works:[{...work,title:'杭州拉篮安装',keyword:'杭州 拉篮'}],signals:candidates},'store',now);
  expect(q.ready.map(x=>x.id)).toEqual(['2','1','0']);
  expect(q.ready[0].reason).toMatch(/拉篮.*杭州/);
  expect(q.ready[1].reason).toMatch(/服务地点待核实/);
  expect(q.review.map(x=>x.id).sort()).toEqual(['3','4','5','6','7']);
  expect(q.review.find(x=>x.id==='3').reason).toMatch(/宁波.*杭州/);
  expect(q.review.find(x=>x.id==='4').reason).toContain('整屋装修');
});

it('不同业务、归档产品和资料推断互相隔离，手动留空后按原排序，不再沿用推断',()=>{
  const customer={id:'store',city:'杭州',pitch:'厨房翻新，不接整屋装修',hunt:'家装'};
  const products=[{customerId:'else',name:'衣柜',status:'active'},{customerId:'store',name:'衣柜',status:'archived'},
    {customerId:'store',name:'滑轨',status:'active'}];
  const a={products,works:[work],signals:['我想换衣柜，明天能上门吗？','滑轨怎么买？','宁波想做厨房翻新，怎么预约？',
    '整屋装修怎么预约？'].map((body,i)=>signal(String(i),body,i+1,{authorId:'person'+i}))};
  const suggested=opportunities(a,'store',now,customer);
  expect(suggested.ready.map(x=>x.id)).toEqual(['1','0']);
  expect(suggested.ready[0].reason).toMatch(/滑轨.*推测/);
  expect(suggested.review.map(x=>x.id).sort()).toEqual(['2','3']);
  const saved={customerId:'store',areas:[],services:[],excluded:[]};
  const unscoped=opportunities({...a,businessScopes:[saved]},'store',now,customer);
  expect(unscoped.review).toHaveLength(0);
  expect(unscoped.ready.map(x=>x.id)).toEqual(opportunities({works:[work],signals:a.signals},'store',now).ready.map(x=>x.id));
});

it('作者本人求助与评论接受同一范围核对，全国服务不误判外地客户',()=>{
  const a={works:[{...work,title:'上海求推荐能改造橱柜的师傅'}],businessScopes:[{customerId:'store',services:['橱柜'],areas:['杭州'],excluded:[]}]};
  expect(opportunities(a,'store',now).review[0]).toMatchObject({id:'post:cabinet',reason:expect.stringContaining('上海')});
  a.businessScopes[0].areas=['全国'];
  expect(opportunities(a,'store',now).ready[0].id).toBe('post:cabinet');
});

it('城市附带区名不放宽异地核对，明确只服务一地时不把登记地址当作可承接地区',()=>{
  const customer={id:'store',city:'北京',pitch:'仅在杭州承接橱柜改造服务'};
  const signals=['北京橱柜改造，怎么预约？','杭州市余杭区橱柜改造，怎么预约？'].map((text,i)=>
    signal(String(i),text,1,{authorId:'u'+i}));
  for(const areas of [null,['杭州','余杭'],['杭州市余杭区']]){
    const businessScopes=areas?[{customerId:customer.id,areas,services:['橱柜改造'],excluded:[]}]:[];
    const q=opportunities({businessScopes,works:[work],signals},customer.id,now,customer);
    expect(q.ready.map(s=>s.id)).toEqual(['1']);
    expect(q.review.map(s=>s.id)).toEqual(['0']);
  }
});

it('资料按整组识别不接项目，否定句和街道名称不作为异地或项目冲突',()=>{
  const c={id:'store',city:'杭州',pitch:'只做拉篮安装，暂不接全屋拆除、整屋装修，99元起'};
  const scope=inferBusinessScope(c);
  expect(scope).toEqual({areas:['杭州'],services:['拉篮安装'],excluded:['全屋拆除','整屋装修']});
  const q=opportunities({works:[work],businessScopes:[{...scope,customerId:c.id}],signals:[
    signal('local','杭州中山路，不做整屋装修，想换拉篮，能上门吗？',2),
    signal('other','我在宜昌市，想换拉篮，能上门吗？',3,{authorId:'else'})
  ]},c.id,now,c);
  expect(q.ready.map(r=>r.id)).toEqual(['local']);
  expect(q.review[0].reason).toContain('宜昌');
});

it('已排除研究的讨论不再列为选题线索，本人的找客需求仍可核实',()=>{
  const q=queue(signal('a','安装的时候要注意什么？',2,{researchUse:'exclude'}),
    signal('b','清理滑轨要注意什么？',2),
    signal('c','什么时候方便上门，如何预约？',2,{researchUse:'exclude'}));
  expect(q.research.map(s=>s.id)).toEqual(['b']);
  expect(q.ready.map(s=>s.id)).toEqual(['c']);
});

it('从完整介绍与销售资料分出地点、项目和排除项，先看同城明确项目，导入顺序不影响结果',()=>{
  const customer={id:'store',city:'杭州',hunt:'厨房翻新',pitch:'只在杭州提供橱柜改造和拉篮更换服务',
    salesMaterial:'只接杭州。只提供旧橱柜改造、拉篮更换。不接家电维修。'};
  expect(inferBusinessScope(customer)).toEqual({areas:['杭州'],services:['橱柜改造','拉篮更换','旧橱柜改造','厨房翻新'],excluded:['家电维修']});
  const rows=['我在北京朝阳，明天能上门维修空调吗？怎么收费？','杭州拱墅，橱柜拉篮可以单独换吗？',
    '广州天河有上门安装电视的师傅吗？要多少钱？','长沙想找师傅明天上门安装马桶，怎么预约？',
    '杭州老厨房换拉篮，有人做吗？','杭州西湖区橱柜铰链坏了，能单独换吗？','明天可以上门量房吗？'
  ].map((text,i)=>signal('c'+i,text,0,{workId:'',authorId:'u'+i,sourceType:'manual_import',url:'https://www.xiaohongshu.com/explore/work111'+i}));
  for(const signals of [rows,[...rows].reverse()]){
    const q=opportunities({signals},customer.id,now,customer);
    expect(q.ready.slice(0,2).map(s=>s.id).sort()).toEqual(['c1','c4']);
    for(const s of q.ready.slice(0,2))expect(s.reason).toMatch(/项目.*拉篮.*杭州.*推测/);
    expect(q.ready.slice(2).map(s=>s.id)).toEqual(['c5','c6']);
    expect(q.ready[2].reason).toContain('具体项目待核实');
    expect(q.ready[3].reason).toContain('项目和服务地点待核实');
    expect(q.review.map(s=>s.id).sort()).toEqual(['c0','c2','c3']);
  }
});

it('识别其他行业口语求助，不把经验交流、无项目的泛问或商家广告当作需求',()=>{
  const customer={id:'store',pitch:'本店只在成都提供沙发清洗和地毯翻新服务'};
  expect(inferBusinessScope(customer)).toEqual({areas:['成都'],services:['沙发清洗','地毯翻新'],excluded:[]});
  const signals=['成都清洗沙发，有师傅接单吗？','旧沙发清洗，有人做吗？','旧沙发清洗，有人做过吗？',
    '有人做吗？','私我报价，成都清洗沙发，有师傅接单吗？'
  ].map((text,i)=>signal(String(i),text,1,{authorId:'u'+i}));
  const q=opportunities({works:[work],signals},customer.id,now,customer);
  expect(q.ready.map(s=>s.id)).toEqual(['0','1']);
  expect(q.research.map(s=>s.id)).toEqual(['2','3']);
});

it('动作与项目必须相关，避免跨句拼出不承接的项目或给明确否定的项目加分',()=>{
  const customerId='store';
  const scope={customerId,areas:['杭州'],services:['拉篮更换'],excluded:['家电维修']};
  const signals=['杭州厨房装修后没装家电，我想换拉篮，能上门吗？','我买过家电，需要维修滑轨，怎么预约？',
    '我不换拉篮，可以上门量房吗？','杭州我想找人修家电，怎么预约？'
  ].map((text,i)=>signal(String(i),text,1,{authorId:'u'+i}));
  const q=opportunities({works:[work],businessScopes:[scope],signals},customerId,now);
  expect(q.review.map(s=>s.id)).toEqual(['3']);
  expect(q.review[0].reason).toContain('不承接项目');
  expect(q.ready[0].reason).toContain('拉篮');
  expect(q.ready.find(s=>s.id==='2').reason).not.toContain('拉篮');
});
