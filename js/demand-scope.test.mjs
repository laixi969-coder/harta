import { expect, it } from 'vitest';
import { demandScopeMatcher, inferBusinessScope } from './demand-scope.js';
import { opportunities } from './opportunity-queue.js';

const scope=areas=>({businessScopes:[{customerId:'shop',areas,services:['橱柜安装'],excluded:[]}]});
const check=(areas,text)=>demandScopeMatcher(scope(areas),{id:'shop'})(text);

it.each([
  ['人在杭州，丽水市需要橱柜安装，可以上门吗？','丽水'],
  ['我住杭州，安装地址是衢州市，需要橱柜安装，可以上门吗？','衢州'],
  ['丽水市、杭州市都能上门吗？','丽水'],
  ['杭州市，漳州市都能送到吗？','漳州'],
  ['来河北吗？','河北'],
])('逐处核实买家原话中与杭州范围冲突的地名 %s',(text,area)=>{
  expect(check(['杭州'],text)).toMatchObject({review:true,reason:expect.stringContaining(area)});
});

it('明确异省、同省城市、省内服务及全国服务分开判断，不用 IP 或作品地名代替买家原话',()=>{
  expect(check(['重庆'],'来河北吗？')).toMatchObject({review:true,reason:expect.stringContaining('河北')});
  expect(check(['浙江省'],'江苏省能上门吗？').review).toBe(true);
  expect(check(['浙江省'],'来杭州吗？').review).toBeFalsy();
  expect(check(['河北省'],'河北省保定市能来吗？').review).toBeFalsy();
  expect(check(['杭州'],'浙江杭州可以上门吗？').review).toBeFalsy();
  expect(check(['浙江省杭州市'],'浙江宁波能上门吗？').review).toBe(true);
  expect(check(['全国'],'来河北吗？').review).toBeFalsy();
  expect(inferBusinessScope({pitch:'只接河北，橱柜安装'}).areas).toEqual(['河北']);
  const row={customerId:'shop',platform:'小红书',id:'s',ipRegion:'河北',text:'橱柜安装，明天能上门吗？',
    workId:'w',status:'pending',publishedAt:new Date().toISOString()};
  const result=opportunities({...scope(['重庆']),signals:[row],works:[{id:'w',customerId:'shop',title:'河北橱柜安装'}]},'shop');
  expect(result.ready[0]?.reason).toContain('服务地点待核实');
});

it.each(['杭州河北路能送到吗？','杭州，不在河北，可以上门吗？','杭州，不在漳州市，明天能来吗？','杭州市余杭区，能来安装吗？','杭州，什么时候上市？'])(
  '不把街道名、否定地点、同城地址或上市时间判为异地 %s',text=>{
    expect(check(['杭州'],text).review).toBeFalsy();
  });
