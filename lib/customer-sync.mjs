import fs from 'node:fs';
import QRCode from 'qrcode';
import {manageIntake} from './customer-intake.mjs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {readWorkspace,writeWorkspace} from './workspace.mjs';
import {findActiveUser} from './auth.mjs';
import {encryptSecretValue,decryptSecretValue} from './secret-config.mjs';
import {isRealEvidence} from '../js/evidence-kind.js';
import {applyDirectMessages,ReceiptError} from './channel-receipts.mjs';
import {listKfAccounts,readKfPage,KfError} from './wecom-kf.mjs';
import {createXhsCredentials,verifyXhsRequest} from './xhs-service.mjs';

const kf='wecom-kf', xhs='xhs-service';
const minute=60000, history=3*24*60*minute;
const now=()=>new Date().toISOString();
const hash=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const scopeOf=(email,customerId,connector)=>hash([email.toLowerCase(),customerId,connector]);
const dir=()=>path.resolve('data/customer-sync');
const fileFor=scope=>path.join(dir(),scope+'.json');
const id=z.string().trim().min(1).max(150);
const field=z.string().trim().regex(/^[A-Za-z0-9_-]+$/).max(128);
const command=z.discriminatedUnion('action',[
  z.object({customerId:id,action:z.literal('form'),channel:z.enum(['小红书','抖音','企微'])}).strict(),
  z.object({customerId:id,action:z.literal('accounts'),corpId:field,secret:z.string().trim().min(1).max(512)}).strict(),
  z.object({customerId:id,action:z.literal('connect'),ticket:z.uuid(),accountId:id,consent:z.literal(true)}).strict(),
  z.object({customerId:id,action:z.literal('setup'),appId:field,consent:z.literal(true)}).strict(),
  z.object({customerId:id,action:z.enum(['pause','resume','sync','disconnect']),connector:z.enum([kf,xhs]),revision:z.uuid()}).strict()
]);
export class ConnectionError extends Error {name='ConnectionError';}
function check(test,message='连接已变化，请刷新后重试'){
  if(!test)throw new ConnectionError(message);
}
function save(row){
  const file=fileFor(row.scope),tmp=file+'.'+randomUUID()+'.tmp';
  const payload=encryptSecretValue(file,JSON.stringify(row));
  try{
    fs.writeFileSync(tmp,JSON.stringify({nextAt:row.paused?0:row.nextAt,payload}),{mode:0o600});
    fs.renameSync(tmp,file);
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function load(scope){
  if(!/^[a-f0-9]{64}$/.test(scope))return null;
  const file=fileFor(scope);
  if(!fs.existsSync(file))return null;
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  const row=JSON.parse(decryptSecretValue(file,data.payload));
  check(row.scope===scope && scopeOf(row.email,row.customerId,row.connector)===scope);
  return row;
}
function owned(email,customerId){
  check(findActiveUser(email),'当前账号不可用');
  const space=readWorkspace(email);
  check(space.customers.some(c=>c.id===customerId && isRealEvidence(c)),'请先选择正式业务');
  return space;
}
function publicError(e){
  return e instanceof ConnectionError || e instanceof KfError || e instanceof ReceiptError
    ?e.message:'同步未完成，请检查服务连接后重试';
}

export function createCustomerSync({list=listKfAccounts,page=readKfPage,publicOrigin=''}={}){
  const pending=new Map(),tickets=new Map();
  const origin=/^https:\/\/[a-z0-9.-]+\/?$/i.test(publicOrigin)?new URL(publicOrigin).origin:'';
  const callbackUrl=row=>origin+'/api/xhs-service/'+row.scope;
  function checkAccount(space,row){
    for(const other of space.customers){
      if(other.id===row.customerId||!isRealEvidence(other))continue;
      const bound=load(scopeOf(row.email,other.id,row.connector));
      check(!bound||bound.accountId!==row.accountId||bound.corpId!==row.corpId,
        '该账号已连接「'+other.name+'」，请先核对业务归属');
    }
  }
  function state(email,customerId){
    const space=owned(email,customerId);
    const connections=[];
    for(const connector of [kf,xhs]){
      const row=load(scopeOf(email,customerId,connector));
      if(!row)continue;
      const {revision,title,paused,verifiedAt,lastSync,error,nextAt,gap,receivedAt}=row;
      const source=space.acquisition.channelSources?.find(s=>s.customerId===customerId&&s.id===row.id);
      connections.push({connector,revision,title,paused,verifiedAt,lastSync,error,nextAt,gap,receivedAt,
        busy:pending.has(row.scope),count:source?.receiptCount||0,lastReceiptAt:source?.lastReceiptAt});
    }
    return {connections,publicOrigin:origin};
  }

  // Only advance the encrypted cursor AFTER persisting a fresh workspace.
  // A crash between writes causes a harmless replay of the same message IDs.
  async function sync(row){
    const {scope,email,customerId,revision}=row;
    check(!row.paused && !pending.has(scope),'同步已暂停或正在进行');
    const controller=new AbortController();
    pending.set(scope,controller);
    const valid=()=>!controller.signal.aborted && load(scope)?.revision===revision;
    try{
      const result={added:0,ignored:0,recalled:0};
      const cursors=new Set();
      if(Date.now()-Date.parse(row.startedAt)>history){
        row.gap=row.startedAt;
        row.startedAt=now();
        row.cursor='';
      }
      for(let i=0;i<3;i++){
        cursors.add(row.cursor);
        const data=await page({corpId:row.corpId,secret:row.secret,accountId:row.accountId,cursor:row.cursor,signal:controller.signal});
        check(valid());
        check(!data.hasMore || !cursors.has(data.nextCursor),'微信客服同步位置重复，已停止翻页');
        const space=owned(email,customerId);
        const {added,recalled,changed}=applyDirectMessages(space,row,data.events,data.revoked);
        if(changed)writeWorkspace(email,space);
        result.added+=added;
        result.ignored+=data.ignored;
        result.recalled+=recalled;
        row.verifiedAt ||= now();
        if(!data.hasMore)row.startedAt=now();
        row.throttled=false;
        row.cursor=data.nextCursor;
        row.lastSync={...result,at:now(),hasMore:data.hasMore};
        row.error='';
        row.failures=0;
        row.nextAt=Date.now()+(data.hasMore?1:5)*minute;
        save(row);
        if(!data.hasMore)return;
      }
    }catch(e){
      if(!valid())throw new ConnectionError('已停止本次同步');
      row.error=publicError(e);
      row.throttled=e.code===45009;
      row.failures=(row.failures||0)+1;
      row.paused=[40001,40013,48002,60020,95000,95012,95017].includes(e.code);
      row.nextAt=row.paused?0:Date.now()+Math.min(60,5*2**row.failures)*minute;
      save(row);
    }finally{
      if(pending.get(scope)===controller)pending.delete(scope);
    }
  }

  async function action(email,input){
    const parsed=command.safeParse(input);
    check(parsed.success,'请检查账号信息并确认读取授权');
    const v=parsed.data,{customerId,action}=v;
    const workspace=owned(email,customerId);
    if(action==='form'){
      const title=v.channel+'咨询';
      let entry=workspace.acquisition.intakes?.find(e=>e.customerId===customerId && e.kind==='意向' && e.title===title &&
        !e.disabledAt && !e.publicationId && isRealEvidence(e));
      if(!entry)entry=manageIntake(email,{customerId,kind:'意向',title}).workspace.acquisition.intakes.at(-1);
      const path='/consult/'+entry.id;
      return {path,qr:origin?await QRCode.toDataURL(origin+path,{width:220,margin:3}):null};
    }
    const connector=v.connector || (action==='setup'?xhs:kf);
    const scope=scopeOf(email,customerId,connector),current=load(scope);
    const next={scope,connector,customerId,email,revision:randomUUID(),paused:false};
    if(action==='accounts'){
      check(!current,'请先断开已连接的微信客服');
      const accounts=await list({corpId:v.corpId,secret:v.secret});
      check(accounts.length,'没有可管理的微信客服，请检查应用授权和客服账号的 API 管理权限');
      owned(email,customerId);
      check(!load(scope));
      const ticket=randomUUID();
      tickets.set(scope,{ticket,expires:Date.now()+5*minute,accounts,corpId:v.corpId,secret:v.secret});
      setTimeout(()=>{if(tickets.get(scope)?.ticket===ticket)tickets.delete(scope);},5*minute).unref();
      return {ticket,accounts};
    }
    if(action==='connect'){
      const choice=tickets.get(scope);
      const account=choice?.accounts.find(a=>a.id===v.accountId);
      check(!current && account && choice.expires>Date.now() && choice.ticket===v.ticket,'客服选择已过期，请重新获取账号');
      const row={...next,id:hash([scope,choice.corpId,account.id]),title:account.name,accountId:account.id,
        corpId:choice.corpId,secret:choice.secret,startedAt:now(),cursor:'',nextAt:Date.now()};
      checkAccount(workspace,row);
      tickets.delete(scope);
      save(row);
      await sync(row);
    }else if(action==='setup'){
      check(origin,'请先为 Harta 配置公网 HTTPS 地址');
      check(!current,'请先断开现有小程序');
      const credentials=createXhsCredentials();
      const row={...next,id:hash([scope,v.appId]),title:'小程序 '+v.appId,accountId:v.appId,...credentials};
      checkAccount(workspace,row);
      save(row);
      return {...state(email,customerId),setup:{url:callbackUrl(row),...credentials}};
    }else{
      check(current && current.revision===v.revision);
      if(action==='disconnect'){
        pending.get(scope)?.abort();
        fs.unlinkSync(fileFor(scope));
        tickets.delete(scope);
      }else{
        check(connector===kf,'小程序推送仅支持断开');
        if(action==='pause'){
          pending.get(scope)?.abort();
          save({...current,revision:next.revision,paused:true});
        }else{
          check(!pending.has(scope),'正在同步，请稍后刷新');
          check(!current.throttled||current.nextAt<=Date.now(),'微信客服正在限频，将在稍后自动重试');
          if(action==='resume'){
            check(current.paused);
            Object.assign(current,{paused:false,revision:next.revision,nextAt:Date.now()});
            save(current);
          }
          await sync(current);
        }
      }
    }
    return state(email,customerId);
  }

  function callback(scope,request){
    const row=load(scope);
    check(row?.connector===xhs && origin);
    const {response,event}=verifyXhsRequest({...request,appId:row.accountId,token:row.token,encodingAESKey:row.encodingAESKey});
    const space=owned(row.email,row.customerId);
    if(request.method==='GET'){
      if(!row.verifiedAt){row.verifiedAt=now();save(row);}
    }else{
      check(row.verifiedAt,'请先验证回调地址');
      const result=event?applyDirectMessages(space,row,[event]):null;
      if(result?.changed)writeWorkspace(row.email,space);
      if(event)row.receivedAt=now();
      row.lastSync={at:now(),added:result?.added||0,ignored:event?0:1};
      save(row);
    }
    return response;
  }

  async function tick(){
    if(!fs.existsSync(dir()))return;
    let earliest;
    for(const file of fs.readdirSync(dir())){
      if(!/^[a-f0-9]{64}\.json$/.test(file))continue;
      const scope=file.slice(0,-5);
      if(pending.has(scope))continue;
      try{
        const {nextAt}=JSON.parse(fs.readFileSync(fileFor(scope),'utf8'));
        if(!nextAt||nextAt>Date.now()||nextAt>=earliest?.nextAt)continue;
        const row=load(scope);
        if(!row||row.connector!==kf||row.paused||row.nextAt>Date.now())continue;
        owned(row.email,row.customerId);
        earliest=row;
      }catch{/* A disabled workspace or disconnected account cannot block other accounts. */}
    }
    if(earliest)await sync(earliest);
  }
  return {state,action,callback,tick,hasJobs:()=>pending.size>0,publicError};
}
