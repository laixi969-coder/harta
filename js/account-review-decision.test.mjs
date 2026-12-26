import {it,expect} from 'vitest';
import {reviewDecision,reviewEvidence} from './account-review-decision.js';
import {comparableOutcomes} from './creator-review.js';

function fixture(){
  const publications=['a','b'].map(id=>({id,customerId:'business',accountId:'shop',platform:'小红书',status:'published',
    publishedAt:'2025-12-31T16:30:00Z',origin:'manual_external',metadataVersion:1,goal:'leads',content:{title:id}}));
  const customer={id:'business',accountReviewOutcomes:publications.map((p,i)=>({
    ...p,publicationId:p.id,publicationVersion:1,id:'result'+i,start:'2026-01-01',end:'2026-01-07',timeZone:'Asia/Shanghai',
    criteria:'按联系人去重',source:'人工核实',workFormat:'image',offer:'量尺',trafficSource:'natural',
    metrics:i?{views:1100,qualifiedLeads:0}:{views:300,qualifiedLeads:4,cost:0}
  }))};
  const evidence=()=>reviewEvidence(customer,publications);
  const decide=(focus='',days='all',spend=[])=>reviewDecision(evidence(),comparableOutcomes(customer,focus),focus,days,spend);
  return {customer,publications,records:customer.accountReviewOutcomes,decide};
}

it('复盘按发布目标选依据，费用和来源用时区分未知、零和窗口外的登记',()=>{
  const {records,decide}=fixture();
  const event={sourceKey:'p:a',customerId:'business',at:'2025-12-31T16:00:00Z',minutes:8};
  const result=decide('leads','all',[event,{...event,minutes:3},{...event,demo:true},{...event,customerId:'another'},
    {...event,at:'2026-01-07T16:00:00Z'},{...event,sourceKey:'p:b',minutes:0}]);
  expect(result.keys).toEqual(['qualifiedLeads','views']);
  expect(result.sample).toMatchObject([{publicationId:'a',minutes:11,metrics:{cost:0}},{publicationId:'b',minutes:0,metrics:{qualifiedLeads:0}}]);
  expect(result.sample[1].metrics.cost).toBeUndefined();
  expect(decide().sample[0].minutes).toBeNull();
  expect(result.trial.label).toContain('有效客资');
  expect(decide('spread')).toBeNull();
  expect(decide('',7)).toBeNull();
  records.forEach(r=>r.goal='reach');
  expect(decide().sample[0].publicationId).toBe('b');
  records.forEach(r=>r.goal='sales');
  expect(decide().issue).toContain('归因订单数');
});

it('发布年龄、统计时区、产品和口径不一致时不推荐试验，缺项指出对应作品',()=>{
  const {decide,publications,records}=fixture();
  for(const [key,value,reason] of [['timeZone','UTC','统计时区'],['offer','安装','产品'],['criteria','按手机号','统计口径'],
    ['trafficSource','paid','流量来源'],['workFormat','article','作品形式'],['trafficSource','mixed','自然或付费']]){
    const previous=records[1][key];
    records[1][key]=value;
    expect(decide().issue).toContain(reason);
    records[1][key]=previous;
  }
  publications[1].publishedAt='2026-01-01T16:00:00Z';
  expect(decide().issue).toContain('观察天数');
  publications[1].metadataVersion++;
  expect(decide()).toMatchObject({issue:expect.stringContaining('更正'),pub:{id:'b'},canUpdate:true});
});

it('只用最新有效记录，不以旧结果或示例补齐，缺失不当成零',()=>{
  const {decide,records,customer}=fixture();
  customer.accountReviewOutcomes.unshift({...records[1],id:'correction',metrics:{views:1100}});
  expect(decide()).toMatchObject({issue:expect.stringContaining('有效客资'),pub:{id:'b'}});
  customer.accountReviewOutcomes[0].demo=true;
  expect(decide().trial).toBeTruthy();
  customer.accountReviewOutcomes[2].demo=true;
  expect(decide()).toMatchObject({issue:expect.stringContaining('同窗口'),pub:{id:'b'}});
  customer.accountReviewOutcomes=[];
  expect(decide().issue).toContain('还没有');
});

it('流量和客资的领先作品不同时，保留有同口径完整记录的非领先作品',()=>{
  const {customer,publications,records,decide}=fixture();
  for(const [id,views,qualifiedLeads,criteria] of [['c',600,2,'按联系人去重'],['d',2000,8,'按企业']]){
    publications.push({...publications[0],id});
    customer.accountReviewOutcomes.push({...records[0],id:'outcome-'+id,publicationId:id,criteria,metrics:{views,qualifiedLeads}});
  }
  records.forEach(r=>r.goal='reach_leads');
  const result=decide();
  expect(result.trial.id).toBe('dual:按联系人去重');
  expect(result.sample.map(r=>r.publicationId)).toEqual(['b','c','a']);
  expect(result.trial.evidenceIds).toEqual(['result1','outcome-c','result0']);
});

it('样本缺少独立的观察编号时，不把同一份证据画成两篇作品',()=>{
  const {records,decide}=fixture();
  records[1].id=records[0].id;
  expect(decide().trial).toBeUndefined();
  records[1].id='';
  expect(decide().trial).toBeUndefined();
});

it('订单窗口不借用异地日期对应的流量依据，示例订单不能参与对照',()=>{
  const {customer,records}=fixture();
  records.forEach(r=>r.goal='sales');
  const ledger=records.map(({id,trafficSource,workFormat,offer,...r})=>({...r,id:'ledger'+id,seriesId:'ledger:店',metrics:{orders:2}}));
  customer.orderLedger=[{shop:'店',timeZone:'America/New_York'}];
  customer.orderReviewWindows=[{id:'store',shop:'店',rows:ledger}];
  const group=()=>comparableOutcomes(customer,'sales')[0];
  expect(group().rows.every(r=>!r.trafficSource)).toBe(true);
  customer.orderLedger[0].timeZone='Asia/Shanghai';
  expect(group().rows.every(r=>r.trafficSource==='natural')).toBe(true);
  ledger[1].demo=true;
  expect(group()).toBeUndefined();
});
