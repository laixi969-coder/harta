import {createHash} from 'node:crypto';

// https://developer.work.weixin.qq.com/document/path/91039, 94661, 94670.
// This adapter can only list customer-service accounts and read their inboxes.
const PAGE_SIZE=100; // Also the maximum size of a Harta receipt batch.
const sessions=new WeakMap();
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const identifier=(v,max=180)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\s\u0000-\u001f]/.test(v);
const cursorOK=v=>v===''||identifier(v,64)&&Buffer.byteLength(v)<=64;
export class KfError extends Error {}
const errors={
  40001:'请核对自建应用的 Secret',
  40013:'请核对企业 ID',
  40014:'调用凭证无效，请重新连接',
  42001:'调用凭证已过期，请重新连接',
  45009:'请求过于频繁，请稍后再同步',
  48002:'请在微信客服的「可调用接口的应用」中授权自建应用，并核对接待人员可见范围',
  60020:'请将当前服务器出口 IP 加入自建应用的企业可信 IP',
  95000:'客服账号不可用，请重新选择',
  95012:'请在企业微信中启用微信客服',
  95017:'请为客服账号开启 API 管理'
};
function check(valid){
  if(!valid)throw new KfError('微信客服返回的数据不完整或不匹配，未推进同步位置');
}
function active(signal){
  if(signal?.aborted)throw new KfError('微信客服同步已取消');
}

// Both URLs and upstream errors can contain credentials. Never propagate them.
async function request({fetchImpl=globalThis.fetch,signal},route,query,body){
  active(signal);
  const url=new URL('https://qyapi.weixin.qq.com/cgi-bin/'+route);
  url.search=new URLSearchParams(query);
  const timeout=AbortSignal.timeout(12000);
  const options={redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout};
  if(body)Object.assign(options,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  let data;
  try{
    const response=await fetchImpl(url.href,options);
    if(!response.ok)throw new KfError();
    const chunks=[];
    let size=0;
    for await(const bytes of response.body){
      size+=bytes.length;
      if(size>2*1024*1024)throw new KfError();
      chunks.push(bytes);
    }
    data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  }catch{
    active(signal);
    throw new KfError(timeout.aborted?'微信客服连接超时，请稍后再试':'微信客服暂时无法读取，请稍后再试');
  }
  active(signal);
  check(Number.isSafeInteger(data?.errcode));
  const code=data.errcode;
  if(code)throw Object.assign(new KfError('微信客服'+(errors[code]||'请求失败')+'（错误码 '+code+'）'),{code});
  return data;
}

// Token lifetimes belong to an app, not a corporation. Keep only a bounded
// in-memory cache keyed by a credential digest, never the secret itself.
async function call(options,route,body){
  const {corpId,secret,fetchImpl=globalThis.fetch}=options;
  if(!identifier(corpId,128)||!identifier(secret,512))throw new KfError('请填写有效的企业 ID 和应用 Secret');
  const key=digest([corpId,secret]);
  if(!sessions.has(fetchImpl))sessions.set(fetchImpl,new Map());
  const cache=sessions.get(fetchImpl);
  for(let attempt=1;;attempt++){
    let auth=cache.get(key);
    if(!auth||auth.until<=Date.now()){
      const {access_token:token,expires_in:ttl}=await request(options,'gettoken',{corpid:corpId,corpsecret:secret});
      check(identifier(token,512)&&Number.isSafeInteger(ttl)&&ttl>0);
      auth={token,until:Date.now()+1000*(Math.min(ttl,7200)-60)};
      if(cache.size>=128)cache.delete(cache.keys().next().value);
      cache.set(key,auth);
    }
    try{return await request(options,route,{access_token:auth.token},body);}
    catch(error){
      if(![40014,42001].includes(error.code))throw error;
      if(cache.get(key)===auth)cache.delete(key);
      if(attempt>=2)throw error;
    }
  }
}

export async function listKfAccounts(options){
  const accounts=[],seen=new Set();
  for(let offset=0;;offset+=PAGE_SIZE){
    const {account_list:rows}=await call(options,'kf/account/list',{offset,limit:PAGE_SIZE});
    check(Array.isArray(rows)&&rows.length<=PAGE_SIZE);
    for(const row of rows){
      check(identifier(row?.open_kfid)&&!seen.has(row.open_kfid));
      seen.add(row.open_kfid);
      // The account list can include accounts the app cannot read.
      if(row.manage_privilege!==true)continue;
      check(typeof row.name==='string'&&row.name.trim()&&row.name.length<=128);
      accounts.push({id:row.open_kfid,name:row.name.trim()});
    }
    if(rows.length<PAGE_SIZE)return accounts;
  }
}

// Caller obtains consent before reading. A send failure is for an API send,
// which sync_msg never returns as a human reply. It cannot revoke one.
export async function readKfPage(options){
  const {accountId,cursor=''}=options;
  if(!identifier(accountId)||!cursorOK(cursor))throw new KfError('微信客服账号或同步位置无效');
  const body={open_kfid:accountId,limit:PAGE_SIZE,...(cursor?{cursor}:{})};
  const {msg_list:rows,next_cursor:nextCursor,has_more:more}=await call(options,'kf/sync_msg',body);
  check(Array.isArray(rows)&&rows.length<=PAGE_SIZE&&[0,1].includes(more)&&cursorOK(nextCursor));
  check(nextCursor||(!more&&!rows.length&&!cursor));
  check(!more||nextCursor!==cursor);
  const revoked=[],messages=[];
  for(const row of rows){
    check(identifier(row?.msgtype));
    if(row.msgtype==='event'){
      const event=row.event;
      if(!['user_recall_msg','servicer_recall_msg'].includes(event?.event_type))continue;
      check(row.origin===4&&event.open_kfid===accountId&&identifier(event.external_userid)&&identifier(event.recall_msgid));
      revoked.push({eventId:event.recall_msgid,externalId:event.external_userid,type:event.event_type==='user_recall_msg'?'received':'sent'});
      continue;
    }
    if(row.msgtype!=='text'||![3,5].includes(row.origin)||row.text?.menu_id)continue;
    const {open_kfid,external_userid:externalId,msgid:eventId,send_time:seconds}=row;
    check(open_kfid===accountId&&identifier(externalId)&&!externalId.startsWith('source:')&&identifier(eventId));
    check(Number.isSafeInteger(seconds)&&seconds>0&&seconds*1000<=Date.now());
    if(row.origin===5&&!identifier(row.servicer_userid))continue;
    const text=row.text?.content;
    check(typeof text==='string'&&text.length<=6000);
    if(!text.trim())continue;
    const threadId=digest([accountId,externalId]);
    messages.push({eventId,externalId,accountId,threadId,name:'微信客户 · '+threadId.slice(0,8),
      type:row.origin===3?'received':'sent',...(row.origin===5?{operatorId:row.servicer_userid}:{}),occurredAt:new Date(seconds*1000).toISOString(),text,consent:true});
  }
  const events=messages.filter(m=>!revoked.some(r=>r.type===m.type&&r.externalId===m.externalId&&r.eventId===m.eventId));
  return {events,revoked,nextCursor,hasMore:more===1,ignored:rows.length-events.length};
}
