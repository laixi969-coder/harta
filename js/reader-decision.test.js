import {it,expect} from 'vitest';
import {decisionBrief,decisionClues} from './reader-decision.js';

it('期待和限制各自引用原话，保留否定，不能把搜索词拼成购买者经历',()=>{
  const e={kind:'own',quote:'想给朋友留个纪念，但不想太张扬，如果周五拿不到就算了。'};
  const clues=decisionClues(e);
  expect(clues.map(x=>x.quote)).toEqual(['如果周五拿不到就算了','但不想太张扬','想给朋友留个纪念']);
  expect(clues.every(x=>e.quote.includes(x.quote))).toBe(true);
  const evidence=[e,{kind:'customer',quote:'预算以内就可以'},{kind:'market',quote:'希望大卖'}];
  const brief=decisionBrief({evidence,status:'ready'});
  expect(brief).toContain('"record":2');
  expect(brief).toContain('待验证');
  expect(brief).not.toContain('大卖');
  expect(decisionBrief({evidence,status:'explore'})).toBe('');
  for(const kind of ['market','search','answer','hypothesis'])expect(decisionClues({...e,kind})).toEqual([]);
});
