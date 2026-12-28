import {it,expect} from 'vitest';
import {opportunities} from './opportunity-queue.js';

const now=Date.parse('2026-12-21T06:00:00Z');
const at=minutes=>new Date(now-minutes*60000).toISOString();
const a={customerId:'store',platform:'小红书',authorId:'a'};
const b={...a,platform:'抖音',authorId:'b'};
const linked=[{...a,id:'one',personId:'p'},{...b,id:'two',personId:'p'}];
const ask=(account,id,text='宽30厘米的怎么买？',minutes=1)=>({...account,id,text,status:'pending',
  sourceType:'manual_import',url:'https://example.org/'+id,authorName:'小王',publishedAt:at(minutes)});
const queue=(leads,...signals)=>opportunities({leads,signals},'store',now);

it('同一账号的重复记录无法覆盖拒联，也不能借已关联的另一平台重新入队',()=>{
  for(const refused of [0,2]){
    const leads=[...linked,{...a,id:'duplicate'}].map((l,i)=>({...l,doNotContact:i===refused}));
    for(const order of [leads,[...leads].reverse()]){
      const q=queue(order,ask(a,'a'),ask(b,'b'),ask(a,'price','请问多少钱？'));
      expect(q.ready).toEqual([]);
      expect(q.review).toEqual([]);
    }
  }
});

it('同一个人的不同账号只保留原排序更靠前的原话和对应线索',()=>{
  const vague=ask(a,'vague','这个怎么买？'), concrete=ask(b,'concrete',undefined,10);
  const duplicate={...b,id:'duplicate'};
  for(const leads of [linked,[...linked,duplicate],[duplicate,...linked]]){
    for(const order of [[vague,concrete],[concrete,vague]]){
      expect(queue(leads,...order).ready.map(r=>[r.id,r.existingId])).toEqual([['concrete','two']]);
    }
  }
});

it('同一稳定账号关联到两个人时不自动选人，保留其他独立账号',()=>{
  const conflict={...a,id:'duplicate',personId:'different'};
  for(const leads of [[...linked,conflict],[conflict,...linked]]){
    const q=queue(leads,ask(a,'a'),ask(b,'b'),ask({...a,authorId:'other'},'other'));
    expect(q.ready.map(r=>r.id)).toEqual(['other']);
  }
});

it('同名、跨平台同号和无账号的记录不推断为同人，其他业务与演示拒联互不影响',()=>{
  const leads=[{...a,id:'else',customerId:'other',doNotContact:true},{...a,id:'demo',demo:true,doNotContact:true},
    {customerId:'store',id:'anonymous',platform:a.platform,doNotContact:true}];
  const q=queue(leads,ask(a,'first'),ask({...a,platform:'抖音'},'other'),ask({...a,authorId:''},'anonymous'));
  expect(q.ready.map(r=>r.id).sort()).toEqual(['anonymous','first','other']);
});

it('拒联后的明确恢复仍生效，恢复后的再次拒联覆盖所有关联账号',()=>{
  const leads=[{...linked[0],events:[{type:'unblock',at:at(5)}]},linked[1]];
  const stop=minutes=>ask(a,'stop','别再联系我',minutes);
  expect(queue(leads,ask(b,'buyer'),stop(6)).ready.map(r=>r.id)).toEqual(['buyer']);
  expect(queue(leads,ask(b,'buyer'),stop(4)).ready).toEqual([]);
});
