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

it('按省市层级匹配完整地址和简称，不把同省另一市算作本市，也不误判被否定的地址',()=>{
  const area=['河北省保定市'];
  for (const text of ['河北省保定市需要橱柜安装','保定市需要橱柜安装','保定需要橱柜安装']) {
    expect(check(area,text)).toMatchObject({tier:5,matchedProject:true});
  }
  expect(check(area,'河北省廊坊市能安装吗？').review).toBe(true);
  expect(check(['保定市'],'河北省保定市莲池区橱柜安装')).toMatchObject({tier:5});
  expect(check(['河北省保定市莲池区'],'河北省保定市莲池区橱柜安装')).toMatchObject({tier:5});
  expect(check(['江苏苏州'],'江苏省盐城市能上门吗？').review).toBe(true);
  expect(check(['江苏苏州'],'苏州橱柜安装')).toMatchObject({tier:5});
  expect(check(area,'我在山东省，可以上门吗？').review).toBe(true);
  expect(check(['浙江省杭州市'],'杭州橱柜安装')).toMatchObject({tier:5});
  expect(check(['河北省'],'石家庄橱柜安装')).toMatchObject({tier:5});
  expect(check(['杭州'],'我不在浙江省宁波市，我在杭州，橱柜安装怎么预约？')).toMatchObject({tier:5});
  expect(check(['杭州'],'不在浙江省宁波市，改到上海了，能上门吗？').reason).toContain('上海');
});

it('已声明的远程、寄送和现场范围不互相放宽，明确全国服务仍支持异地',()=>{
  const mixed=['杭州','可远程'];
  expect(check(mixed,'上海可以远程咨询吗？').review).toBeFalsy();
  expect(check(['杭州','线上'],'上海线下能上门吗？').review).toBe(true);
  expect(check(mixed,'上海不接受远程，可以上门吗？').review).toBe(true);
  expect(check(['杭州'],'我在上海，能线上咨询吗？').review).toBe(true);
  expect(check(['杭州','全国发货'],'能寄到上海吗？').review).toBeFalsy();
  expect(check(['杭州','全国发货'],'上海能上门吗？').review).toBe(true);
  expect(check(['杭州','全国范围内'],'上海能上门吗？').review).toBeFalsy();
  expect(inferBusinessScope({city:'杭州',pitch:'服务地区：全国，提供咨询'})).toMatchObject({
    areas:['全国'], services:['咨询'],
  });
});

it('排除项目要匹配买家的实际请求，否定和换序不把限制项当成想要的服务',()=>{
  const own={customerId:'a',areas:['全国'],services:['拉篮清洗'],excluded:['拉篮安装','大型配件']};
  const other={customerId:'b',areas:['长沙'],services:['拉篮安装'],excluded:['拉篮清洗']};
  const workspace={businessScopes:[other,own]};
  const match=demandScopeMatcher(workspace,{id:'a'});
  expect(match('我在杭州，拉篮可以帮我安装吗').review).toBe(true);
  expect(match('大型配件怎么买？').review).toBe(true);
  expect(match('不需要上门安装拉篮，只想拉篮清洗')).toMatchObject({matchedProject:true});
  expect(match('不是要拉篮安装，想问拉篮清洗')).toMatchObject({matchedProject:true});
  expect(demandScopeMatcher(workspace,{id:'b'})('长沙需要拉篮安装')).toMatchObject({tier:5});
  expect(inferBusinessScope({id:'a',pitch:'提供清洗，不包含安装、不销售大型配件'})).toMatchObject({
    services:['清洗'],excluded:['安装','大型配件']
  });
});
