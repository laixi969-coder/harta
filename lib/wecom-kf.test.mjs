import {it,expect,vi} from 'vitest';
import {KfError,listKfAccounts,readKfPage} from './wecom-kf.mjs';
import {applyDirectMessages} from './channel-receipts.mjs';

// Synthetic data mirrors the documented WeCom response fields. No real API calls.
const credentials={corpId:'ww-shop',secret:'example-secret',accountId:'wk-store'};
const connection={id:'link',customerId:'shop',connector:'wecom-kf',accountId:'wk-store',title:'门店客服'};
const token={access_token:'example-token',expires_in:7200};
const received={msgtype:'text',msgid:'from_msgid_1',open_kfid:'wk-store',external_userid:'wm-user',origin:3,
  send_time:1615478585,text:{content:'周五能预约吗？'}};
const sent={...received,origin:5,msgid:'to_msgid_1',send_time:1615478592,servicer_userid:'ZhangSan',text:{content:'几点方便？'}};
const account={open_kfid:'wk-store',name:'服务台',manage_privilege:true};
const page=(msg_list=[],extra={})=>({next_cursor:'cursor-2',has_more:0,msg_list,...extra});
function mock(...queue){
  const fetchImpl=vi.fn(async()=>{
    if(!queue.length)throw new Error('Unexpected request');
    return Response.json({errcode:0,...queue.shift()});
  });
  return {...credentials,fetchImpl};
}

it('只列出授权应用能管理的客服，翻页看原始条数，连接和同步共用同一应用凭证',async()=>{
  const accounts=Array.from({length:100},(_,i)=>({...account,open_kfid:'wk-other-'+i,manage_privilege:false}));
  const opts=mock(token,{account_list:accounts},{account_list:[account,{...account,open_kfid:'wk-hidden',manage_privilege:undefined}]},page());
  expect(await listKfAccounts(opts)).toEqual([{id:account.open_kfid,name:account.name}]);
  await readKfPage(opts);
  const calls=opts.fetchImpl.mock.calls;
  expect(calls.map(([url])=>url)).toEqual([
    'https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=ww-shop&corpsecret=example-secret',
    'https://qyapi.weixin.qq.com/cgi-bin/kf/account/list?access_token=example-token',
    'https://qyapi.weixin.qq.com/cgi-bin/kf/account/list?access_token=example-token',
    'https://qyapi.weixin.qq.com/cgi-bin/kf/sync_msg?access_token=example-token'
  ]);
  for(const [,params] of calls){
    expect(params.redirect).toBe('error');
    expect(params.signal).toBeInstanceOf(AbortSignal);
  }
  expect(calls.slice(1).map(([,params])=>JSON.parse(params.body))).toEqual([
    {offset:0,limit:100},{offset:100,limit:100},{open_kfid:'wk-store',limit:100}
  ]);
});

it('空页有更多时继续使用原始游标，入库只认客户文本和人工客服回复，重试不重复',async()=>{
  const opts=mock(token,page([],{has_more:1,next_cursor:'before'}),page([
    {...received,msgtype:'image'},{...received,text:{content:'咨询',menu_id:'101'}},
    {...sent,servicer_userid:undefined},{...sent,origin:4},{...sent,origin:6},
    {origin:4,msgtype:'event',event:{event_type:'msg_send_fail',fail_msgid:'api_message'}},
    {origin:4,msgtype:'event',event:{event_type:'enter_session'}},received,sent
  ]));
  const first=await readKfPage(opts);
  expect(first).toEqual({hasMore:true,nextCursor:'before',ignored:0,events:[],revoked:[]});
  const result=await readKfPage({...opts,cursor:first.nextCursor});
  expect(JSON.parse(opts.fetchImpl.mock.calls[2][1].body)).toEqual({cursor:'before',open_kfid:'wk-store',limit:100});
  expect(result).toMatchObject({hasMore:false,ignored:7,events:[
    {type:'received',text:received.text.content,externalId:'wm-user',eventId:received.msgid,accountId:'wk-store',
      occurredAt:new Date(received.send_time*1000).toISOString()},
    {type:'sent',text:sent.text.content,eventId:sent.msgid,occurredAt:new Date(sent.send_time*1000).toISOString()}
  ]});
  const space={acquisition:{}};
  expect(applyDirectMessages(space,connection,result.events)).toMatchObject({added:2});
  expect(applyDirectMessages(space,connection,result.events)).toMatchObject({added:0,changed:false});
  const {leads}=space.acquisition;
  expect(leads).toHaveLength(1);
  expect(leads[0].needsReply).toBe(false);
  expect(leads[0].messages[1].receipt.operatorId).toBe('ZhangSan');
  expect(leads[0].messages[1].replyTo).toBe(leads[0].messages[0].id);
  expect(JSON.stringify(leads)).not.toContain('wm-user');
});

it('历史客服回复被撤回后重新显示待回复，重拉早期页面不能恢复已撤回文本',async()=>{
  const space={acquisition:{}};
  const recall={origin:4,msgtype:'event',event:{event_type:'servicer_recall_msg',open_kfid:'wk-store',
    external_userid:sent.external_userid,recall_msgid:sent.msgid,servicer_userid:sent.servicer_userid}};
  const opts=mock(token,page([received,sent],{has_more:1}),page([recall],{next_cursor:'cursor-3'}));
  const first=await readKfPage(opts);
  const second=await readKfPage({...opts,cursor:first.nextCursor});
  const apply=batch=>applyDirectMessages(space,connection,batch.events,batch.revoked);
  expect(apply(first)).toMatchObject({added:2});
  expect(apply(second)).toMatchObject({recalled:1,changed:true});
  expect(apply(first)).toMatchObject({added:0,changed:false});
  expect(apply(second)).toMatchObject({recalled:0,changed:false});
  expect(space.acquisition.channelSources[0].receiptCount).toBe(1);
  expect(space.acquisition.leads[0].needsReply).toBe(true);
  expect(JSON.stringify(space)).not.toContain(sent.text.content);
});

it('同页撤回只匹配相同账号、客户、方向与消息编号，并返回历史撤回依据',async()=>{
  const recall=(client,id,user='wm-user')=>({origin:4,msgtype:'event',event:{
    event_type:client?'user_recall_msg':'servicer_recall_msg',open_kfid:'wk-store',external_userid:user,recall_msgid:id
  }});
  const opts=mock(token,page([recall(true,received.msgid),sent,received,recall(false,sent.msgid,'wm-other'),recall(true,sent.msgid),recall(false,'old')]));
  const result=await readKfPage(opts);
  expect(result.events).toMatchObject([{type:'sent',eventId:sent.msgid}]);
  expect(result.revoked).toContainEqual({type:'received',eventId:received.msgid,externalId:'wm-user'});
  expect(result.revoked).toContainEqual({type:'sent',eventId:'old',externalId:'wm-user'});
  expect(result.ignored).toBe(5);
});

it.each([
  page([{...received,open_kfid:'other'}]),
  page([{...received,external_userid:''}]),
  page([{...received,send_time:Date.now()}]),
  page([{...received,msgid:123}]),
  page([{msgtype:'event',origin:4,event:{event_type:'user_recall_msg',open_kfid:'other',recall_msgid:'m',external_userid:'c'}}]),
  page(null),page(Array(101).fill(received)),page([],{has_more:true}),page([],{next_cursor:'cursor-1',has_more:1}),
  page([],{next_cursor:'密'.repeat(25)}),page([received],{next_cursor:''})
])('错账号、畸形响应和卡住的游标不得推进进度 %#',async malformed=>{
  await expect(readKfPage({...mock(token,malformed),cursor:'cursor-1'})).rejects.toThrow('未推进同步位置');
});

it('失效凭证只刷新一次，企业和应用凭证隔离，限流不立即重试',async()=>{
  const failure={errcode:40014,errmsg:'token=example-token secret=example-secret'};
  const opts=mock(token,failure,{...token,access_token:'refresh'},page(),token,page(),token,page(),
    {errcode:45009},failure,token,{...failure,errcode:42001});
  await readKfPage(opts);
  expect(opts.fetchImpl.mock.calls[3][0]).toContain('access_token=refresh');
  await readKfPage({...opts,corpId:'ww-other'});
  await readKfPage({...opts,secret:'another-secret'});
  await expect(readKfPage(opts)).rejects.toMatchObject({code:45009});
  await expect(readKfPage(opts)).rejects.toMatchObject({code:42001,message:expect.not.stringContaining('example-')});
  expect(opts.fetchImpl).toHaveBeenCalledTimes(12);
});

it('中断、重定向及异常响应均不暴露上游凭证，也不会静默记成空列表',async()=>{
  const controller=new AbortController();
  const opts=mock(token);
  opts.fetchImpl.mockRejectedValueOnce(new Error(credentials.secret))
    .mockResolvedValueOnce(new Response(credentials.secret,{status:307}))
    .mockResolvedValueOnce(new Response(credentials.secret))
    .mockResolvedValueOnce(new Response('x'.repeat(2*1024*1024+1)))
    .mockResolvedValueOnce(Response.json({errcode:60020,errmsg:credentials.secret}));
  for(let i=0;i<5;i++){
    await expect(listKfAccounts(opts)).rejects.toMatchObject({message:expect.not.stringContaining(credentials.secret)});
  }
  opts.fetchImpl.mockImplementationOnce(async()=>{controller.abort(credentials.secret);return Response.json({errcode:0,...token});});
  await expect(readKfPage({...opts,signal:controller.signal})).rejects.toThrow('已取消');
  await expect(readKfPage({...opts,signal:controller.signal})).rejects.toBeInstanceOf(KfError);
  expect(opts.fetchImpl).toHaveBeenCalledTimes(6);
});
