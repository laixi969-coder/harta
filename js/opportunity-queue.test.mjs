import {it,expect} from 'vitest';
import {assessComment} from './demand-assessment.js';
import {opportunities} from './opportunity-queue.js';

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
