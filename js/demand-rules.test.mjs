import { it, expect } from 'vitest';
import { demandLanguage, demandTime, demandKeywords, topicRelevant } from './demand-rules.js';
import { demandEvidence } from './discovery.js';
const now=Date.parse('2026-10-17T12:00:00Z');
it('recognizes provider selection and colloquial prices without treating replies or resolved needs as prospects',()=>{
  const emergency='急急急！狗狗尿血看哪个好啊！！';
  expect(demandLanguage(emergency).demand).toBeTruthy();
  expect(demandEvidence({text:emergency,publishedAt:new Date(now-60000).toISOString()},now).recent).toBe(false);
  for(const text of ['重庆猫咪绝育有推荐吗','礼貌问价','300块吗？','怎么预约','我家有只猫，想做绝育，怎么预约','你约的哪家呀？我下周也要带我家宝宝去绝育。']) {
    expect(demandLanguage(text).demand).toBeTruthy();
    expect(demandEvidence({text,publishedAt:new Date(now-60000).toISOString()},now).recent).toBe(true);
  }
  for(const text of ['已经找到医院了，多少钱','私我报价','有的亲，发给你链接','感谢推荐','有没有人觉得可爱']) expect(demandEvidence({text,publishedAt:new Date(now).toISOString()},now).recent).toBe(false);
});
it('uses an exact seven-day window and never substitutes collection time for an absent or future publication date',()=>{
  expect(demandTime(new Date(now-7*86400000).toISOString(),now).recent).toBe(true);
  for(const date of ['',new Date(now+1).toISOString(),new Date(now-7*86400000-1).toISOString()]) expect(demandTime(date,now).recent).toBe(false);
});
it('keeps veterinary service searches distinct from unrelated adoption posts and uses the selected business city',()=>{
  expect(topicRelevant('重庆已绝育蓝猫无偿领养','重庆猫咪绝育')).toBe(false);
  expect(topicRelevant('南岸母猫绝育有医院推荐吗','重庆猫咪绝育')).toBe(true);
  expect(topicRelevant('无偿领养','重庆猫咪领养')).toBe(true);
  expect(demandKeywords({city:'重庆',hunt:'宠物医院'})).toContain('重庆 猫咪绝育 多少钱');
  expect(demandKeywords({city:'杭州',hunt:'家装'}).every(k=>k.startsWith('杭州'))).toBe(true);
  expect(demandKeywords({city:'杭州',hunt:'宠物摄影'})).toContain('杭州 宠物摄影 怎么预约');
});

it('distinguishes delivery conditions from actual refusals across acquisition and review',async()=>{
  const {intentScore}=await import('./demand-assessment.js');
  const query='如果周五送不到我就不买了，请问能送到吗？';
  const date=new Date(now).toISOString();
  for(const body of ['旧柜拉篮遇到合页就卡住，单独拆换行不行？','宽度不到三十厘米还能放进去么']) {
    expect(intentScore(body,date,'',now).score).toBeGreaterThan(intentScore('求链接',date,'',now).score);
  }
  expect(intentScore('解决了，谢谢',date,'',now).intentType).toBe('resolved');
  expect(intentScore('想问下解决了吗？',date,'',now).intentType).not.toBe('resolved');
  expect(demandLanguage(query).resolved).toBeFalsy();
  expect(intentScore(query,date,'',now).intentType).not.toBe('resolved');
  for(const s of ['我已选了别家','如果不能就不买了。现在已经下单','如果送不到就不买了，后来我不买了']){
    expect(demandLanguage(s).resolved).toBeTruthy();
    expect(intentScore(s,date,'',now).intentType).toBe('resolved');
  }
  for(const s of ['有没有优惠？','请问怎么收费？','多少钱']) {
    const result=intentScore(s,date,'',now);
    expect(result.recommended).toBe(false);
    expect(result.limitations.join()).toContain('仅有问价');
  }
  expect(intentScore(query,date,'治疗',now).stage).toBe('restricted');
});
