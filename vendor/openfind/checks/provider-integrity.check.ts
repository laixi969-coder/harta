import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Job, Note, Platform } from '../shared/types.ts';

const dir=mkdtempSync(join(tmpdir(),'harta-provider-results-'));
process.env.OPENFIND_DATA_DIR=dir;
process.env.NODE_ENV='test';
const { db, get, put }=await import('../server/store.ts');
const { saveDouyinSettings, douyinClient }=await import('../server/douyin-data.ts');
const { saveXhsSettings, xhsClient, XhsPendingError }=await import('../server/xhs-data.ts');
const { runJob }=await import('../server/index.ts');
const original=globalThis.fetch;
after(()=>{ globalThis.fetch=original; db.close(); rmSync(dir,{recursive:true,force:true}); });

const query={keyword:'柜体',limit:5,sort:'latest' as const,noteType:'all' as const,
  interval:250,mode:'live' as const,forceRefresh:true};
let serial=0;
async function collect(platform:Platform, payload:unknown, noteId?:string) {
  let requests=0;
  globalThis.fetch=async()=>{ requests++; return Response.json(payload); };
  const job:Job={id:'fixture-'+(++serial),platform,type:noteId?'comments':'search',noteId,
    keyword:query.keyword,source:'live',status:'running',count:0,pages:0,elapsed:0,
    createdAt:new Date().toISOString(),logs:[],resultIds:[]};
  await runJob(job,{...query,platform});
  assert.equal(requests,1);
  return job;
}

for(const platform of ['xiaohongshu','douyin'] as const){
  const xhs=platform==='xiaohongshu';
  const prefix=xhs?'xhs:':'dy:';
  const configure=xhs?saveXhsSettings:saveDouyinSettings;
  const client=xhs?xhsClient:douyinClient;
  const note={id:prefix+'101',nativeId:'101',source:'live',platform} as Note;

  test(platform+' 网关成功但上游报错时不记空页成功，真实空页可正常结束',async()=>{
    for(const provider of ['tikhub','redfox'] as const){
      configure({provider,apiKey:'fixture'});
      const code=provider==='redfox'?2000:200;
      const list=provider==='redfox'?{list:[]}:xhs?{items:[]}:{data:[]};
      const data=provider==='redfox'?{success:false,...list}:{data:{code:-1,...list}};
      assert.equal((await collect(platform,{code,data})).status,'failed');
      assert.equal((await collect(platform,{code,data:list})).status,'completed');
    }
  });
  test(platform+' 保留可识别的作品，坏记录不计入成功、不继续分页',async()=>{
    for(const provider of ['tikhub','redfox'] as const){
      configure({provider,apiKey:'fixture'});
      const data=provider==='redfox'?{list:[{workId:'101',workTitle:'标题',title:'标题'},{}]}:
        xhs?{items:[{id:'101',noteCard:{title:'标题'}},{note_card:{title:'无编号'}}]}:
        {data:[{aweme_info:{aweme_id:'101',desc:'标题'}},{aweme_info:{desc:'无编号'}}]};
      const result=await collect(platform,{code:provider==='redfox'?2000:200,data:{...data,has_more:true,cursor:2}});
      assert.equal(result.status,'failed');
      assert.deepEqual(result.resultIds,[note.id]);
      assert.equal(get<Note>('notes',note.id)?.title,'标题');
      assert.equal(result.cursor,null);
    }
  });
  test(platform+' 缺内容、其他作品及与旧记录冲突的评论不覆盖原文，保留同页有效评论',async()=>{
    configure({provider:'tikhub',apiKey:'fixture'});
    put('notes',note);
    const old={id:prefix+'collision',noteId:prefix+'100',body:'原话',source:'live',platform};
    put('comments',old);
    const result=await collect(platform,{code:200,data:{comments:[
      {id:'ok',content:'怎么量尺？'}, {id:'bad'}, {content:'无编号'},
      {id:'wrong',aweme_id:'999',note_id:'999',content:'另一篇评论'},
      {id:'collision',content:'不同人的话'},
    ]}},note.id);
    assert.equal(result.status,'failed');
    assert.deepEqual(result.resultIds,[prefix+'ok']);
    assert.deepEqual(get('comments',old.id),old);
    assert.equal(get('comments',prefix+'wrong'),undefined);
  });
  test(platform+' 可识别的无文字评论不打断分页，仍保留有正文的子回复',async()=>{
    configure({provider:'tikhub',apiKey:'fixture'});
    const data={comments:[{id:'media',content:' ',sub_comments:[{id:'child',content:'如何下单'}]}],has_more:true,cursor:2};
    const page=await client(undefined,async()=>Response.json({code:200,data})).comments(note,20,null);
    assert.equal(page.paginationError,undefined);
    assert.ok(page.nextCursor);
    assert.equal(page.skippedComments,1);
    assert.equal(page.items.length,1);
    assert.equal(page.items[0].parentId,prefix+'media');
  });
  test(platform+' 多条详情按作品身份匹配，没有对应作品时阻止错挂',async()=>{
    configure({provider:'tikhub',apiKey:'fixture'});
    const response=(ids:string[])=>client(undefined,async()=>Response.json({code:200,data:xhs?
      {items:ids.map(id=>({id,note_card:{title:'标题'}}))}:{aweme_list:ids.map(aweme_id=>({aweme_id,desc:'标题'}))}}));
    await assert.rejects(response(['202']).detail(note),/作品不一致/);
    assert.equal((await response(['202','101']).detail(note)).id,note.id);
  });
}

test('RedFox 部分可读任务复用时仍保留未完整提示，不再次提交或查询',async()=>{
  saveXhsSettings({provider:'redfox',apiKey:'fixture'});
  const note={id:'xhs:batch',nativeId:'batch'} as Note;
  let calls=0;
  const read=()=>xhsClient(undefined,async()=>Response.json({code:2000,data:++calls===1?
    {taskId:'task'}:{status:'completed',commentList:[{commentId:'use',content:'求链接'},{commentId:'empty'}]}})).comments(note,10,null);
  await assert.rejects(read(),XhsPendingError);
  for(const page of [await read(),await read()]){
    assert.equal(page.items.length,1);
    assert.match(page.paginationError||'',/无法识别/);
  }
  assert.equal(calls,2);
});

test('抖音自接服务拒绝失败页、跨平台记录和空白评论，保留分页异常提示',async()=>{
  const {schemas}=await import('../server/provider.ts');
  const comments=schemas.comments('dy:101');
  const page={items:[],nextCursor:null};
  for(const schema of [schemas.search,comments]){
    for(const flag of [{success:false},{ok:false}]) assert.equal(schema.safeParse({...page,...flag}).success,false);
    assert.equal(schema.safeParse(page).success,true);
    const warning=schema.parse({...page,paginationError:'upstream details'}).paginationError;
    assert.match(warning||'',/未能完成分页/);
    assert.doesNotMatch(warning||'',/upstream details/);
  }
  const row={id:'1',noteId:'dy:101',parentId:null,author:'测试',authorId:'user',body:'多少钱',region:'',createdAt:'',likes:0};
  assert.equal(comments.safeParse({...page,items:[row]}).success,true);
  for(const invalid of [{id:'xhs:1'},{platform:'xiaohongshu'},{body:'  '},{noteId:'dy:202'}]){
    assert.equal(comments.safeParse({...page,items:[{...row,...invalid}]}).success,false);
  }
});

test('字符串形式的分页结束标志不触发额外请求', async()=>{
  const {responseMore}=await import('../server/platforms/model.ts');
  for(const flag of ['false','0',false,0]){
    assert.equal(responseMore('douyin',{has_more:flag}),false);
    assert.equal(responseMore('xiaohongshu',{data:{hasMore:flag}}),false);
  }
});

test('RedFox 任务或作品不一致时不缓存错误评论，后续可查原任务且只提交一次', async()=>{
  saveXhsSettings({provider:'redfox',apiKey:'fixture'});
  const note={id:'xhs:301',nativeId:'301'} as Note;
  const result={taskId:'task-301',status:'completed',opusId:'301',commentList:[{commentId:'valid',content:'求链接'}]};
  const responses=[{taskId:result.taskId},{...result,taskId:'task-999'},{...result,opusId:'999'},result];
  const calls:string[]=[];
  const read=()=>xhsClient(undefined,async url=>{
    calls.push(new URL(String(url)).pathname);
    return Response.json({code:2000,data:responses.shift()});
  }).comments(note,10,null);
  await assert.rejects(read(),XhsPendingError);
  await assert.rejects(read(),/与请求不一致/);
  await assert.rejects(read(),/与请求不一致/);
  assert.deepEqual((await read()).items.map(c=>c.id),['xhs:valid']);
  assert.equal(calls.filter(url=>url.endsWith('commentSubmit')).length,1);
});

test('TikHub 拒绝整页作品编号不符的评论，作品列表缺字段时保留同页有效作品',async()=>{
  for(const platform of ['xiaohongshu','douyin'] as const){
    const xhs=platform==='xiaohongshu';
    (xhs?saveXhsSettings:saveDouyinSettings)({provider:'tikhub',apiKey:'fixture'});
    const id=xhs?'xhs:301':'dy:301';
    put('notes',{id,nativeId:'301',platform,source:'live'});
    const data={note_id:'999',aweme_id:'999',comments:[{id:'other',content:'错页'}]};
    const job=await collect(platform,{code:200,data},id);
    assert.equal(job.status,'failed');
    assert.equal(job.count,0);
  }
  const mixed=await collect('douyin',{code:200,data:{aweme_list:[{aweme_id:'301',desc:'标题'},{}]}});
  assert.equal(mixed.status,'failed');
  assert.deepEqual(mixed.resultIds,['dy:301']);
});
