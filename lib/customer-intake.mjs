import crypto from 'node:crypto';
import {z} from 'zod';
import {applyReceipts,receiptRows} from './channel-receipts.mjs';
import {receiptChannels,receiptColumns} from '../js/channel-receipts.js';
import {csvRows} from '../js/csv.js';
import {readWorkspace,writeWorkspace} from './workspace.mjs';
import {findActiveUser,listUsersPublic,workspaceId} from './auth.mjs';
import {appendInquiry} from './acquisition-workspace.mjs';
import {isRealEvidence} from '../js/evidence-kind.js';

const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const text=n=>z.string().trim().min(1).max(n);
const optional=n=>z.string().trim().max(n).default('');
const now=()=>new Date().toISOString();
const create=z.object({
  customerId:text(150),publicationId:optional(150),title:text(72),
  kind:z.enum(['预约','报价','资料','选型','意向','广告',...receiptChannels]),
  question:optional(120),wecomUrl:optional(500)
}).strict();
const visitor=z.object({name:text(64),contact:text(120),need:text(1500),
  preferred:optional(100),consent:z.literal(true),eventId:z.uuid()}).strict();
const instant=z.iso.datetime({offset:true});
const channel=z.object({name:text(64),contact:text(120),need:text(1500),preferred:optional(100),
  consent:z.literal(true),eventId:text(180),externalId:optional(160),receivedAt:instant}).strict();
function requireValid(condition,message='入口不存在或已停用'){
  if(!condition)throw new Error(message);
}
function published(a,x){
  if(!x.publicationId)return;
  const p=a.publications?.find(p=>p.id===x.publicationId&&p.customerId===x.customerId&&isRealEvidence(p)&&p.status==='published');
  requireValid(p&&a.accounts?.some(acc=>isRealEvidence(acc)&&acc.id===p.accountId&&acc.customerId===x.customerId&&acc.platform===p.platform),'请核对发布记录和账号');
  return p;
}
export function manageIntake(email,input){
  const space=readWorkspace(email),a=space.acquisition||={};
  const entries=a.intakes||=[];
  const customer=space.customers.find(c=>isRealEvidence(c)&&c.id===input.customerId);
  requireValid(customer,'请先选择正式业务');
  if(input.repair){
    const entry=entries.find(x=>x.id===input.repair && x.customerId===customer.id && !x.disabledAt);
    requireValid(entry?.publicationId && entry.publicationId===input.publicationId);
    const pub=published(a,entry);
    requireValid(input.confirmed===true && entry.platform===pub.platform && input.accountId===pub.accountId &&
      input.version===(pub.metadataVersion||1),'发布信息已变化，请重新核对作品和账号');
    if(entry.accountId===pub.accountId)return {workspace:space};
    entry.accountId=pub.accountId;
    entry.repairedAt=now();
    return {workspace:writeWorkspace(email,space)};
  }
  if(input.bind){
    const parsed=z.object({customerId:text(150),bind:text(80),publicationId:text(150)}).strict().safeParse(input);
    requireValid(parsed.success,'请选择一篇已发布作品');
    const {customerId,bind,publicationId}=parsed.data;
    const entry=entries.find(x=>x.customerId===customerId&&x.id===bind&&!x.disabledAt);
    requireValid(entry);
    requireValid(!entry.publicationId||entry.publicationId===publicationId,'入口已关联其他作品');
    if(entry.publicationId)return {workspace:space};
    const pub=published(a,{customerId,publicationId});
    Object.assign(entry,{unboundAccountId:entry.accountId,publicationId,accountId:pub.accountId,platform:pub.platform,boundAt:now()});
    return {workspace:writeWorkspace(email,space)};
  }
  if(input.disable){
    const entry=entries.find(x=>x.customerId===customer.id&&x.id===input.disable);
    requireValid(entry);
    entry.disabledAt ||= now();
    return {workspace:writeWorkspace(email,space)};
  }
  const parsed=create.safeParse(input);
  requireValid(parsed.success,'请填写入口名称、类型，检查问题长度');
  const values=parsed.data,pub=published(a,values);
  if(values.wecomUrl){
    const u=new URL(values.wecomUrl);
    requireValid(values.kind==='企微'&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
      u.hostname==='work.weixin.qq.com','请使用企微官方 HTTPS 获客链接');
  }
  const id=workspaceId(email)+'-'+crypto.randomBytes(24).toString('hex');
  const secret=[...receiptChannels,'广告'].includes(values.kind)?crypto.randomBytes(32).toString('hex'):null;
  let accountId=pub?.accountId;
  if(!pub){
    const accounts=a.accounts||=[];
    accountId=accounts.find(ac=>ac.customerId===customer.id&&ac.mode==='intake'&&isRealEvidence(ac))?.id;
    if(!accountId){
      accountId=crypto.randomUUID();
      accounts.push({id:accountId,customerId:customer.id,name:'自有咨询入口',mode:'intake',platform:'其他',status:'connected',capabilities:[],createdAt:now()});
    }
  }
  const entry={...values,id,accountId,platform:pub?.platform||'其他',createdAt:now(),secretHash:secret?digest(secret):null};
  entries.push(entry);
  return {workspace:writeWorkspace(email,space),secret};
}
function activeEntry(space,key){
  const a=space.acquisition;
  const entry=a?.intakes?.find(e=>e.id===key && !e.disabledAt && isRealEvidence(e));
  requireValid(entry && space.customers.some(c=>c.id===entry.customerId && isRealEvidence(c)));
  const pub=published(a,entry);
  requireValid(pub ? pub.accountId===entry.accountId && pub.platform===entry.platform :
    a.accounts?.some(acc=>isRealEvidence(acc) && acc.id===entry.accountId && acc.customerId===entry.customerId && acc.platform===entry.platform));
  return {entry,pub};
}
export function resolveIntake(key){
  requireValid(/^[a-f0-9]{16}-[a-f0-9]{48}$/.test(key));
  const email=listUsersPublic().find(u=>workspaceId(u.email)===key.slice(0,16))?.email;
  requireValid(email&&findActiveUser(email));
  const space=readWorkspace(email),{entry}=activeEntry(space,key);
  return {space,email,entry};
}
export function ingest({email,entry:resolved},body,authorization=null){
  // A previously resolved form is a routing hint, never a writable snapshot.
  const space=readWorkspace(email),{entry}=activeEntry(space,resolved.id);
  requireValid(entry.customerId===resolved.customerId);
  const isFeed=authorization!==null;
  if(isFeed){
    const hash=digest(authorization.replace(/^Bearer /,''));
    requireValid(authorization.startsWith('Bearer ')&&entry.secretHash&&
      crypto.timingSafeEqual(Buffer.from(hash),Buffer.from(entry.secretHash)),'渠道密钥无效');
  }
  if(isFeed && Array.isArray(body?.events)){
    requireValid(Object.keys(body).length===1,'请只提交回执列表');
    const {added,skipped}=applyReceipts(space,entry,body.events,'push');
    if(added)writeWorkspace(email,space);
    return {added,skipped};
  }
  requireValid(!isFeed||['企微','广告'].includes(entry.kind),'请提交跟进回执');
  if(appendEvent(space,entry,body,isFeed?'push':'form'))writeWorkspace(email,space);
}

export const invalidContact='请填写可回复的手机号、邮箱或微信号';
function contactType(value){
  const digits=value.replace(/[\s()（）-]/g,'');
  if(/^(?:(?:\+86|0086)?1[3-9]\d{9}|\+[1-9]\d{7,14}|0\d{9,11})$/.test(digits))return '电话';
  if(z.email().safeParse(value).success)return '邮箱';
  if(/^(?:(?:微信号?|wx|wechat)\s*[:：]?\s*)?[a-z][a-z0-9_-]{5,19}$/i.test(value))return '微信';
  throw new Error(invalidContact);
}

// Channel preferences can also be free text. Only normalize unambiguous
// instants for replay matching; never infer a zone from the server clock.
function preference(value){
  return instant.safeParse(value).success && Number.isFinite(Date.parse(value))?new Date(value).toISOString():value;
}
function appendEvent(space,entry,body,method){
  const isFeed=method!=='form';
  const event=(isFeed?channel:visitor).safeParse(body);
  requireValid(event.success,'请核对联系信息、需求、时间和咨询授权');
  const v=event.data;
  requireValid(!isFeed||Date.parse(v.receivedAt)<=Date.now()+60000,'咨询时间无效');
  const a=space.acquisition;
  for(const key of ['leads','logs','accounts','publications','signals'])a[key]||=[];
  const messageId='in:'+digest(JSON.stringify([entry.id,isFeed,v.eventId]));
  const receivedAt=isFeed?new Date(v.receivedAt).toISOString():now();
  const canonical={...v,preferred:preference(v.preferred),...(isFeed?{receivedAt}:{})};
  const fingerprint=digest(JSON.stringify(canonical));
  const previous=a.leads.filter(l=>l.customerId===entry.customerId && isRealEvidence(l)).flatMap(l=>l.messages||[])
    .find(m=>m.platformMessageId===messageId && m.intake?.entryId===entry.id && isRealEvidence(m));
  if(previous){
    // Old receipts stored the original preference spelling. Match that
    // spelling only when it denotes the same instant, never a changed slot.
    const {fingerprint:saved,preferred}=previous.intake;
    requireValid(saved===fingerprint || saved===digest(JSON.stringify(v)) ||
      (preference(preferred)===canonical.preferred && saved===digest(JSON.stringify({...canonical,preferred}))),
      '重复编号的内容不同');
    return false;
  }
  const type=contactType(v.contact);
  if(!isFeed&&entry.kind==='预约')requireValid(instant.safeParse(v.preferred).success&&Date.parse(v.preferred)>Date.now(),'请选择将来的预约时间');
  // Late imports retain the source in force when the channel received the inquiry.
  const beforeBinding=entry.boundAt && Date.parse(receivedAt)<Date.parse(entry.boundAt);
  const accountId=beforeBinding ? entry.unboundAccountId ||
    a.accounts.find(x=>x.customerId===entry.customerId && isRealEvidence(x) && x.mode==='intake')?.id : entry.accountId;
  // The visitor cannot assert a platform identity or choose a different source.
  const authorId=isFeed&&v.externalId?'source:'+digest(JSON.stringify([entry.id,v.externalId])):'';
  const origin={kind:isFeed?'channel_event':'consultation',entryId:entry.id,channel:entry.kind,
    title:entry.title,method,contact:v.contact,contactType:type,preferred:v.preferred,consentAt:now(),fingerprint};
  appendInquiry(space,{customerId:entry.customerId,authorName:v.name,authorId,messageId,channel:'表单',
    text:v.need,receivedAt,accountId,platform:beforeBinding?'其他':entry.platform,publicationId:beforeBinding?'':entry.publicationId,
    evidence:entry.title+' · '+({csv:'授权名单导入',push:'授权渠道回传',form:'自助提交'})[method]},origin);
  return true;
}
const escape=s=>String(s||'').replace(/[&<>"']/g,ch=>'&#'+ch.charCodeAt(0)+';');
export function intakePage(e,business){
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escape(e.title)}</title><link rel="stylesheet" href="/css/intake.css">
  <main><header>Harta <span>/ ${escape(e.kind)}咨询</span></header><h1>${escape(e.title)}</h1>
  <form method="post" action="/api/consult/${escape(e.id)}" data-event-id="${crypto.randomUUID()}"><label>怎么称呼你<input required autocomplete="name" name="name" maxlength="64"></label>
  <label>回复方式（手机、邮箱或微信）<input required name="contact" maxlength="120"></label>
  <label>${escape(e.question||'想咨询什么？')}<textarea required name="need" maxlength="1500" rows="4"></textarea></label>
  ${e.kind==='预约'?'<label>希望预约的日期和时间<input type="datetime-local" required name="preferred"></label>':''}
  <label class="agree"><input type="checkbox" required name="consent">我同意将填写的信息交给「${escape(business)}」，仅用于回复本次咨询。</label>
  <button>提交${e.kind==='预约'?'预约申请':'咨询'}</button>
  ${e.wecomUrl?'<a rel="noopener noreferrer" href="'+escape(e.wecomUrl)+'">通过企业微信咨询 ↗</a>':''}</form>
  <p role="status" aria-live="polite"></p></main><script type="module" src="/js/intake.js"></script></html>`;
}

const fields={
  eventId:['事件编号','线索ID','咨询ID'],name:['称呼','姓名','昵称'],contact:['联系方式','手机号','手机号码'],
  need:['咨询原文','需求','留言'],receivedAt:['咨询时间','提交时间','创建时间'],consent:['已授权','同意联系'],
  externalId:['渠道用户ID','外部联系人ID'],preferred:['希望预约时间']
};
const batch=z.object({customerId:text(150),entryId:text(80),csv:text(128*1024),confirm:optional(64)}).strict();

// Both passes apply the same validation to a fresh workspace snapshot. Only a
// confirmed, unchanged batch is written, after every row has succeeded.
export function importChannel(email,input){
  const parsed=batch.safeParse(input);
  requireValid(parsed.success,'请检查入口和 CSV 文件大小');
  const {customerId,entryId,csv,confirm}=parsed.data;
  const space=readWorkspace(email);
  const {entry,pub}=activeEntry(space,entryId);
  requireValid(entry.customerId===customerId && entry.secretHash);
  const [header,...rows]=csvRows(csv);
  requireValid(rows.length&&rows.length<=100,'每次导入 1 至 100 条咨询');
  if(header.some(h=>['type',receiptColumns.type].includes(h.trim()))){
    const {added,skipped,types,basis}=applyReceipts(space,entry,receiptRows(header,rows),'csv');
    const receipt=digest(JSON.stringify([customerId,entryId,entry.publicationId,entry.accountId,csv,basis]));
    const totals={added,skipped,types,results:true};
    if(!confirm)return {...totals,receipt};
    requireValid(receipt===confirm,'记录已变化，请重新预览导入');
    return {...totals,workspace:added?writeWorkspace(email,space):space};
  }
  requireValid(['企微','广告'].includes(entry.kind),'请使用跟进回执模板');
  const columns={};
  for(const [key,aliases] of Object.entries(fields)){
    const matched=header.flatMap((h,i)=>[key,...aliases].includes(h.trim())?[i]:[]);
    requireValid(matched.length<2,'存在重复列「'+aliases[0]+'」');
    if(matched.length)columns[key]=matched[0];
    else requireValid(['externalId','preferred'].includes(key),'缺少列「'+aliases[0]+'」');
  }
  const added=[],types={};
  for(const [index,row] of rows.entries()){
    try{
      requireValid(row.length===header.length,'列数和表头不一致');
      const event=Object.fromEntries(Object.entries(columns).map(([key,i])=>[key,row[i].trim()]));
      requireValid(/^(?:已授权|是|true|1)$/i.test(event.consent),'请核实本次咨询授权');
      event.consent=true;
      event.receivedAt=event.receivedAt.replace(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)(:\d\d)?$/,(_,date,hm,sec)=>date+'T'+hm+(sec||':00')+'+08:00');
      if(appendEvent(space,entry,event,'csv')){
        added.push(index);
        const type=contactType(event.contact);
        types[type]=(types[type]||0)+1;
      }
    }catch(error){throw new Error('第 '+(index+2)+' 行，'+error.message);}
  }
  const receipt=digest(JSON.stringify([customerId,entryId,entry.publicationId,entry.accountId,entry.boundAt,
    pub?.metadataVersion,pub?.revision,csv,added]));
  const totals={added:added.length,skipped:rows.length-added.length,types};
  if(!confirm)return {...totals,receipt};
  requireValid(receipt===confirm,'记录已变化，请重新预览导入');
  return {...totals,workspace:added.length?writeWorkspace(email,space):space};
}
