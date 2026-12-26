import {beforeAll,afterAll,beforeEach,expect,it} from 'vitest';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {writeWorkspace,readWorkspace,publicWorkspace} from './workspace.mjs';
import {importSignals,reviewSignal,attributeSignalPublication,saveDemandTopic,leadAction} from './acquisition-workspace.mjs';
import {observationAction} from './problem-observation.mjs';
import {observationCatalog} from './problem-observation-data.mjs';
import {decideTopic,topicPoolFor} from './research-tools.mjs';
import {topicSource} from './topic-board-data.mjs';
import {previewSignalCsv} from '../js/signal-csv.js';
import {opportunities} from '../js/opportunity-queue.js';
import {leadMarketingBlocked} from '../js/contact-boundaries.js';
import {publicationAttributionCounts} from '../js/publication-attribution.js';
import {acquisitionReport} from '../js/acquisition-report.js';
import {businessResults} from '../js/business-results.js';

const root=process.cwd(),email='records@example.test',customerId='kitchen',platform='小红书';
const url='https://www.xiaohongshu.com/explore/review-123';
const workId='k1',publicationId='post1',text='想找师傅明天上门量尺，可以吗？';
const at=minutes=>new Date(Date.now()-minutes*60000).toISOString();
const raw=(fields={})=>({platform,url,text,authorId:'A',recordId:'r1',publishedAt:at(5),...fields});
const put=rows=>importSignals(email,{customerId,source:'平台原始评论',rows});
const read=()=>readWorkspace(email).acquisition;
const review=(extra={})=>reviewSignal(email,{customerId,signalId:read().signals[0].id,action:'confirm',note:'核对作品、原话和适配',...extra});
const link=(signalId,action)=>attributeSignalPublication(email,{signalId,action,publicationId,note:'核对来源',confirmed:true});
let dir;
beforeAll(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'harta-prospecting-'));
  fs.symlinkSync(path.join(root,'vendor'),path.join(dir,'vendor'));
  process.chdir(dir);
});
afterAll(()=>{process.chdir(root);fs.rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>writeWorkspace(email,{
  seedVersion:999,customers:[{id:customerId,name:'家装',city:'杭州',pitch:'厨房翻新',growthDirection:'我自己写的方向',packs:[],drops:[]}],
  acquisition:{
    works:[{id:workId,customerId,platform,url,title:'厨房报价',authorId:'seller'}],
    accounts:[{id:'store',customerId,platform,name:'门店'}],
    publications:[{id:publicationId,customerId,accountId:'store',platform,url,status:'published',content:{title:'厨房报价'},publishedAt:at(60)}]
  }
}));

it('CSV 同作品同文不同人均可核实，重放不多计，两位客户后续拒联都暂停',()=>{
  const csv=message=>previewSignalCsv(['平台,原始链接,需求原文,用户ID,发表时间',
    ...['A','B'].map(author=>[platform,url,message,author,at(4)].join(','))].join('\n')).map(record=>{
      expect(record.errors).toEqual([]);
      return record.row;
    });
  const rows=csv(text);
  put(rows);
  const legacy=readWorkspace(email);
  legacy.acquisition.signals[0].fingerprint='legacy';
  writeWorkspace(email,legacy);
  put(rows.toReversed());
  expect(read().tasks.at(-1).coverage).toMatchObject({added:0,duplicate:2});
  expect(opportunities(read(),customerId).ready.map(s=>s.authorId).sort()).toEqual(['A','B']);
  for(const s of read().signals)review({signalId:s.id});
  expect(read().leads).toHaveLength(2);
  put(csv('不要联系我了'));
  const a=read();
  expect(a.leads.map(l=>leadMarketingBlocked(a,l))).toEqual([true,true]);
  review({signalId:a.signals.find(s=>s.text==='不要联系我了'&&s.authorId==='A').id,action:'exclude'});
  const rejected=read();
  const lead=rejected.leads.find(l=>l.authorId==='A');
  expect(leadMarketingBlocked(rejected,lead)).toBe(true);
  leadAction(email,{leadId:lead.id,action:'unblock',note:'客户本人重新授权本次沟通'});
  const restored=read();
  expect(restored.leads.filter(l=>leadMarketingBlocked(restored,l)).map(l=>l.authorId)).toEqual(['B']);
});

it('同名且无编号的记录按批内出现次数保留，重复导入不增量',()=>{
  const row=raw({authorId:'',recordId:'',authorName:'同名'});
  put([row,row]);put([row,row]);
  expect(read().signals).toHaveLength(2);
  expect(opportunities(read(),customerId).ready).toHaveLength(2);
});

it('相同评论编号重导仅补空，冲突不部分保存，既有核实不会被覆盖',()=>{
  put([raw({authorId:'',publishedAt:'',authorName:'原昵称'})]);
  const before=read().signals[0];
  expect(opportunities(read(),customerId).review[0].reason).toContain('日期待确认');
  const enriched=raw({authorName:'修改过的昵称'});
  put([enriched]);
  expect(read().tasks.at(-1).coverage).toMatchObject({added:0,enriched:1});
  expect(read().signals).toMatchObject([{id:before.id,authorName:'原昵称',authorId:'A',publishedAt:enriched.publishedAt}]);
  expect(opportunities(read(),customerId).ready.map(s=>s.id)).toEqual([before.id]);
  review();
  const checked=read();
  put([raw({publishedAt:at(45)})]);
  expect(read().tasks.at(-1).coverage).toMatchObject({added:0,enriched:0});
  expect(read().signals).toEqual(checked.signals);
  expect(()=>put([raw({recordId:'r2'}),raw({authorId:''}),raw({authorId:'B'})])).toThrow('身份冲突');
  expect(()=>put([raw({text:'改过的原文'})])).toThrow('原文');
  expect(read().signals).toEqual(checked.signals);
});

it('重导补上同一作品作者身份后，原回复不再作为客户需求',()=>{
  put([raw({workId,authorId:''})]);
  put([raw({workId,authorId:'seller'})]);
  expect(read().signals[0]).toMatchObject({isAuthorReply:true,status:'excluded'});
  expect(()=>review()).toThrow('作者回复');
});

it('排除研究不会撤销人工归因或销售证据，旧匿名选题不可继续采用，恢复后原记录可用',async()=>{
  put([raw({workId})]);
  review({publicationId});
  const {id:signalId,leadId}=read().signals[0];
  const topic={kind:'signal',leadId,evidenceId:signalId,topic:'上门量尺要准备什么',confirmed:true};
  saveDemandTopic(email,topic);
  const view=()=>topicPoolFor(email,{customerId}).pool;
  const key=view().topics[0].key;
  const counts=()=>{
    const a=read();
    return publicationAttributionCounts(publicationId,customerId,a.leads,a.signals,a.works,a.publications[0].publishedAt);
  };
  expect(counts()).toMatchObject({comments:1,commentContacts:1});
  const change=(use,expectedUse)=>observationAction(email,{customerId,id:signalId,action:'research-use',use,expectedUse,note:'按本次授权核对'});
  await change('exclude','');
  expect(counts()).toMatchObject({comments:1,commentContacts:1});
  expect(acquisitionReport(read(),customerId).groups.find(g=>g.path==='内容').newPeople).toBe(1);
  const space=readWorkspace(email);
  expect(publicWorkspace(space).customers[0].demandTopics).toEqual([]);
  expect(space.customers[0].demandTopics).toHaveLength(1);
  expect(space.customers[0].growthDirection).toBe('我自己写的方向');
  expect(view().topics).toEqual([]);
  expect(topicSource(space.customers[0],space.acquisition,'pool',key)).toBeNull();
  expect(()=>decideTopic(email,{customerId,key,action:'use'})).toThrow('不在池子');
  expect(()=>saveDemandTopic(email,{...topic,topic:'另存选题'})).toThrow('研究用途');
  await change('include','exclude');
  expect(view().topics[0].key).toBe(key);
});

it('核实线索与内容研究可分别决定，排除找客也能保留选题素材',()=>{
  put([raw({workId}),raw({workId,recordId:'r2',authorId:'B',text:'上门测量如何预约？'})]);
  review({researchUse:'exclude'});
  review({signalId:read().signals[1].id,action:'exclude',researchUse:'include'});
  const space=readWorkspace(email), a=space.acquisition;
  expect(a.leads.map(l=>l.authorId)).toEqual(['A']);
  const catalog=observationCatalog(space.customers[0],a);
  expect(catalog.some(item=>item.text===text)).toBe(false);
  expect(catalog.some(item=>item.text===a.signals[1].text)).toBe(true);
});

it.each([true,false])('撤销发布归因后仅保留真正的主动找客来源（初次按内容核实 %s）',initialContent=>{
  put([raw({workId})]);
  review(initialContent?{publicationId}:{});
  const signalId=read().signals[0].id;
  if(!initialContent)link(signalId,'link');
  link(signalId,'unlink');
  for(const legacy of [false,true]){
    const a=read();
    if(legacy)delete a.signals[0].review.sourcePath;
    expect(businessResults(a,customerId).paths[initialContent?'unknown':'active'].contacts).toBe(1);
    const groups=acquisitionReport(a,customerId).groups.filter(g=>g.newPeople);
    expect(groups.map(g=>g.path)).toEqual([initialContent?'未知':'主动']);
  }
});
