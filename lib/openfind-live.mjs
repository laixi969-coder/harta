import { recordClosingGrade } from './lead-qualification.mjs';
import { blockedContactIdentities, contactIdentity } from '../js/contact-boundaries.js';
import { isRealEvidence } from '../js/evidence-kind.js';
import { businessFit } from '../vendor/openfind/shared/business-fit.ts';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readWorkspace, writeWorkspace } from './workspace.mjs';
import { demandLanguage } from '../js/demand-rules.js';
import { threadKey, unansweredMessages } from '../js/conversation-state.js';
import { importOpenFind } from './openfind-import.mjs';
import { platformUrl } from './platform-connector.mjs';
import { browserExecutable } from './hosted-browser-runtime.mjs';
import { findActiveUser, isAdmin } from './auth.mjs';
const upstream = '8532f51ec89fefedb5a9eee53703097629f931ae';
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now = () => new Date().toISOString();
const root = () => path.join(process.cwd(), 'data', 'openfind');
const scopeKey = (email, customerId) => hash([email.toLowerCase(), customerId]);
function owner(email, customerId) {
  if (!readWorkspace(email).customers.some(c => c.id === customerId)) throw new Error('找不到当前业务');
  return scopeKey(email, customerId);
}
function readScope(key) { try { return JSON.parse(fs.readFileSync(path.join(root(), key, 'harta.json'), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
function saveScope(row) {
  const dir = path.join(root(), row.key); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'harta.json'), temp = file + '.' + crypto.randomUUID() + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(row), { mode: 0o600 }); fs.renameSync(temp, file);
}
function scope(email, customerId) {
  const key = owner(email, customerId);
  return readScope(key) || { key, email, customerId, enabled: false, hashes: {}, createdAt: now(), schedule: { enabled: false } };
}
export function spawnOpenFind(row) {
  const child = fork(fileURLToPath(new URL('./openfind-worker.mjs', import.meta.url)), [], {
    env: { ...process.env, HARTA_MODEL_ACCOUNT: row.email, OPENFIND_DATA_DIR: path.join(root(), row.key, 'engine'), OPENFIND_EMBEDDED: '1', OPENFIND_DEMO: '0', NODE_ENV: 'production',
      OPENFIND_ALLOW_LOCAL_ADAPTER: isAdmin(findActiveUser(row.email)) ? '1' : '0' },
    execArgv: ['--experimental-strip-types'], stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const pending = new Map(); let readyResolve, readyReject, exited = false;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  const bootTimer = setTimeout(() => { readyReject(new Error('获客引擎启动超时')); child.kill(); }, 20000);
  child.stderr.on('data', () => {}); // Platform diagnostics are kept in its scoped store, never streamed into public responses.
  child.on('message', message => {
    if (message.ready) { clearTimeout(bootTimer); readyResolve(); return; }
    const p = pending.get(message.id); if (!p) return; pending.delete(message.id); clearTimeout(p.timer);
    message.error ? p.reject(new Error(message.error)) : p.resolve(message.result);
  });
  function failed() {
    exited = true; clearTimeout(bootTimer); const error = new Error('获客引擎已退出；已保存结果保留，重新连接后可继续暂停的流程'); readyReject(error);
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(error); } pending.clear();
  }
  child.on('error', failed); child.on('exit', failed);
  return {
    get exited() { return exited; },
    async call(action, input = {}) {
      await ready; if (exited) throw new Error('获客引擎已关闭');
      return new Promise((resolve, reject) => {
        const id = crypto.randomUUID();
        const timer = setTimeout(() => { pending.delete(id); reject(new Error('平台响应超时，已停止引擎；重新连接后核对任务状态')); child.kill(); }, 100000);
        pending.set(id, { resolve, reject, timer }); child.send({ id, action, input }, error => { if (error) { clearTimeout(timer); pending.delete(id); reject(error); } });
      });
    },
    close() {
      if (exited) return Promise.resolve();
      return new Promise(resolve => {
        const timeout = setTimeout(() => child.kill('SIGKILL'), 4000); timeout.unref();
        child.once('exit', () => { clearTimeout(timeout); resolve(); }); child.kill();
      });
    },
  };
}
// Resolve the account list at dispatch so archived works fall out and newly
// saved works enter without rewriting the schedule.
function watchScope(a,customerId,platform){
  const eligible=x=>x.customerId===customerId&&isRealEvidence(x)&&!x.organization?.archived&&x.platform===(platform==='douyin'?'抖音':'小红书');
  const works=(a?.works||[]).filter(w=>eligible(w)&&w.url);
  const targets=new Set((a?.targets||[]).filter(t=>eligible(t)&&t.recordId).map(t=>t.id));
  return {works,targets};
}
function sourceIssue(source,expected) {
  if(!source)return '暂时无法读取数据源配置';
  if(expected&&source.provider!==expected)return '数据源已切换，请确认采集方式和费用后重新开启';
  if(source.status==='unsupported')return '抖音 RedFox 仅支持搜索和详情，监测评论请更换数据源';
  if(source.status==='missing')return '当前业务尚未配置所选数据源';
  if(source.status==='challenge')return '请先在平台完成人工验证';
  if(!['configured','ready'].includes(source.status))return '请先连接抖音并核实登录状态';
  return '';
}
function publicState(row, state = {}) {
  return { customerId: row.customerId, available: true, browserAvailable: Boolean(browserExecutable()), upstream, enabled: row.enabled, error: row.error || '', syncedAt: row.syncedAt || '', sync: row.sync || {}, schedule: row.schedule,
    sources:state.sources || (row.enabled?row.sources:null),
    connections: (state.connections || row.connections || []).map(({ platform, status, accountName, message, checkedAt, network }) => ({ platform, status, accountName, message, checkedAt, network })),
    jobs: (state.jobs || row.jobs || []).slice(0, 30).map(j => ({ id: j.id, type: j.type, platform: j.platform, status: j.status, keyword: j.keyword, count: j.count, pages: j.pages, error: j.error, createdAt: j.createdAt, logs: (j.logs || []).slice(-8) })),
    workflows: (state.workflows || row.workflows || []).slice(0, 20).map(w => ({ id: w.id, status: w.status, stage: w.stage, keyword: w.input.keyword, platform: w.input.platform, message: w.message, selected: w.selectedNoteIds?.length || 0, completed: w.completedNoteIds?.length || 0, logs: (w.logs || []).slice(-8) })), protection: state.protection || row.protection || {} };
}
// A display divider ("昨天", "10:00") and the import clock cannot date a message.
function observedInstant(value,importedAt){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value))return '';
  const at=Date.parse(value);
  return at>=Date.UTC(2016,0,1) && at<=Date.parse(importedAt) && at<=Date.now() && new Date(at).toISOString().slice(0,19)===value.slice(0,19)?new Date(at).toISOString():'';
}

const hasText=value=>typeof value==='string'&&!!value.trim();
const messageKey=(accountId,messageId)=>JSON.stringify([accountId,messageId]);
const boundAt=op=>Date.parse(op.signalsChangedAt||op.createdAt);

// A platform identity is scoped to one sender and native conversation. Reject
// conflicting copies together instead of choosing whichever arrived first.
function platformReceipts(record,customerId,platform){
  const events=new Map();
  for(const e of record.events||[]){
    const pm=e?.platformMessage;
    if(!isRealEvidence(e)||!isRealEvidence(pm)||!hasText(pm.threadId)||!hasText(pm.messageId)||pm.platform!==platform||
       !['incoming','outgoing'].includes(e.kind)||!hasText(e.content))continue;
    const known=hasText(pm.accountId);
    const accountId='of-'+hash([customerId,platform,known?pm.accountId:pm.threadId]).slice(0,28);
    const messageId=hash([pm.threadId,pm.messageId]);
    const key=messageKey(accountId,messageId);
    const instant=known && observedInstant(e.createdAt,record.updatedAt) && observedInstant(pm.occurredAt,e.createdAt);
    const prior=events.get(key);
    if(prior===null)continue;
    if(prior && (prior.e.kind!==e.kind || prior.e.content!==e.content ||
       prior.instant && instant && prior.instant!==instant ||
       prior.pm.previousIncomingId!==pm.previousIncomingId)){
      events.set(key,null);
      continue;
    }
    if(!prior || !prior.instant && instant)events.set(key,{key,e,pm,accountId,messageId,instant});
  }
  return [...events.values()].filter(Boolean);
}

function syncPlatformConversation(a,lead,op,record,platform,owners){
  const messages=lead.messages ||= [];
  const previous=new Map(),receipts=[],accepted=new Set();
  const existing=new Map(messages.filter(m=>m.platformMessageId).map(m=>[messageKey(m.accountId,m.platformMessageId),m]));
  let changed=false;
  for(const {key,e,pm,accountId,messageId,instant} of platformReceipts(record,lead.customerId,platform)){
    if(owners.has(key) && owners.get(key)!==lead.id)continue;
    const account=a.accounts?.find(acc=>acc.id===accountId);
    if(account && (!isRealEvidence(account)||account.customerId!==lead.customerId||account.platform!==lead.platform||account.mode!=='inbox'))continue;
    const inbound=e.kind==='incoming',direction=inbound?'inbound':'outbound',field=inbound?'receivedAt':'sentAt';
    const createdAt=observedInstant(e.createdAt,record.updatedAt)||observedInstant(record.updatedAt,now())||now();
    const text=e.content.slice(0,6000);
    const opportunityId=op && boundAt(op)<=Date.parse(instant)?op.id:'';
    let m=existing.get(key);
    if(m){
      if(m.source!=='openfind_inbox'||m.text!==text||m.direction!==direction||m.threadId!==pm.threadId||
         (m.openfindSalesId && m.openfindSalesId!==record.id) || (m[field]&&instant&&m[field]!==instant))continue;
    }else{
      m={id:crypto.randomUUID(),platform:lead.platform,platformMessageId:messageId,threadId:pm.threadId,accountId,channel:'私信',
        opportunityId,text,createdAt,source:'openfind_inbox',timeLabel:pm.timeLabel||'',direction,status:inbound?'received':'sent_platform'};
      messages.push(m);
      owners.set(key,lead.id);
      existing.set(key,m);
      changed=true;
      if(inbound)for(const d of messages){
        if(threadKey(d)===threadKey(m)&&['draft','copied'].includes(d.status)){d.stale=true;d.staleReason='有新来信，请重新起草';}
      }
    }
    if(!account){
      (a.accounts||=[]).push({id:accountId,customerId:lead.customerId,platform:lead.platform,
        name:lead.platform+'私信 · '+accountId.slice(-6),mode:'inbox',status:'unverified',capabilities:[],createdAt:now()});
      changed=true;
    }
    if(!m.openfindSyncedAt){
      Object.assign(m,{openfindSalesId:record.id,openfindEventId:e.id,openfindRevision:record.revision,openfindSyncedAt:now()});
      changed=true;
    }
    if(!m[field] && instant){
      m[field]=instant;
      // A missing clock can be enriched later. Keep any local assessment
      // and its evidence together rather than silently moving it to a need.
      if(opportunityId&&!m.opportunityId&&!lead.qualification&&!messages.some(r=>r.replyTo===m.id&&r.source!=='openfind_inbox'))
        m.opportunityId=opportunityId;
      changed=true;
    }
    accepted.add(e);
    if(inbound)previous.set(threadKey(m),m);
    else receipts.push([m,pm.previousIncomingId,previous.get(threadKey(m))]);
  }
  for(const [m,priorId,fallback] of receipts){
    const prior=priorId===undefined?(messages.find(r=>r.id===m.replyTo && threadKey(r)===threadKey(m)) || fallback):
      priorId && existing.get(messageKey(m.accountId,hash([m.threadId,priorId])));
    const sent=Date.parse(m.sentAt),received=Date.parse(prior?.receivedAt);
    const valid=prior && prior.direction==='inbound' && prior.openfindSalesId===record.id && threadKey(prior)===threadKey(m) &&
      (sent>received || sent===received && hasText(priorId));
    const replyTo=valid?prior.id:'';
    if(m.replyTo!==replyTo){m.replyTo=replyTo;changed=true;}
  }
  if(changed)lead.needsReply=unansweredMessages(messages).length>0;
  return {changed,accepted};
}

// SalesCase.won is an operator registration, not a payment-provider receipt.
// Replaying a later edit must not manufacture a new conversion date.
function verifiedSale(record,accepted,since){
  const wonAt=observedInstant(record.updatedAt,now()) && observedInstant(record.wonAt,record.updatedAt);
  if(record.stage!=='won'||!wonAt||Date.parse(wonAt)<since||!hasText(record.orderReference)||
     !Number.isFinite(record.amount)||record.amount<=0||!hasText(record.need)||!hasText(record.timing))return;
  const evidence=record.events.filter(e=>isRealEvidence(e)&&hasText(e.content)&&observedInstant(e.createdAt,wonAt)&&
    (!e.platformMessage||accepted.has(e)));
  if(!evidence.some(e=>e.kind==='quote')||!evidence.some(e=>e.kind==='order'))return;
  // A manually confirmed interaction can support a registered order. Two
  // unrelated platform conversations cannot impersonate a two-way exchange.
  const outgoing=evidence.filter(e=>e.kind==='outgoing');
  const paired=evidence.some(e=>e.kind==='incoming'&&outgoing.some(m=>{
    const r=e.platformMessage,s=m.platformMessage;
    return !r || !s || hasText(s.accountId) && r.accountId===s.accountId && r.threadId===s.threadId;
  }));
  if(paired)return wonAt;
}

function applySales(a,lead,signal,op,record,conversation,event){
  const target=op||lead;
  const {id,stage,revision,need,timing,budget,objection,nextAction,nextFollowUp,orderReference,amount}=record;
  const previous=target.openfindSales;
  const sameCase=previous?.id===id;
  const wasWon=target.stage==='已成交';
  const last=target.events?.findLast(e=>isRealEvidence(e)&&e.stage);
  const closedHere=wasWon && sameCase && previous.ownsSale && last?.type==='openfind-sales-sync' && last.openfindSalesId===id;
  // Another case, a separate intake, or a local correction owns its own result.
  if(wasWon&&!closedHere)return;
  const wonAt=verifiedSale(record,conversation.accepted,op?boundAt(op):Date.parse(signal.publishedAt));
  const sale=!!wonAt;
  if(!sale && !sameCase && Date.parse(previous?.updatedAt)>=Date.parse(event.at))return;
  const transcript=(lead.messages||[]).filter(m=>isRealEvidence(m)&&(m.opportunityId||'')===(op?.id||'') && m.openfindSalesId===id);
  const transition=!sameCase || previous.stage!==stage || (stage==='won' && sale!==!!previous.saleVerified);
  const before=op && {...op};
  if(!lead.doNotContact && !record.stopped && !target.manualTakeover){
    if(!op && conversation.changed && ['new','contacted'].includes(stage) && ['待核实','值得跟进','已联系'].includes(lead.stage)){
      if(transcript.some(m=>m.direction==='inbound'))lead.stage='沟通中';
      else if(transcript.some(m=>m.status==='sent_platform'))lead.stage='已联系';
    }
    if(transition && target.stage!=='已结束'){
      const next=op ? {quoted:'询价中',lost:'已结束'}[stage] :
        {contacted:'已联系',replied:'沟通中',qualified:'沟通中',quoted:'沟通中',lost:'暂不跟进'}[stage];
      if(sale)target.stage='已成交';
      else if(next && !(next==='已联系'&&target.stage==='沟通中'))target.stage=next;
    }
    // An appointment or a locally edited plan takes priority over the remote plan.
    const incomingPlan=sameCase
      ? previous.nextAction!==nextAction || previous.nextFollowUp!==nextFollowUp
      : nextAction || nextFollowUp;
    const localPlan=target.qualification?.appointmentAt && target.qualification.appointmentAt===target.nextAt ||
      (sameCase && (previous.nextAction || previous.nextFollowUp) &&
        ((target.nextStep||'')!==(previous.nextAction||'') || (target.nextAt||'')!==(previous.nextFollowUp||'')));
    if(incomingPlan && !localPlan && (sameCase || !target.nextAt&&!target.nextStep)){
      target.nextStep=nextAction||'';
      target.nextAt=nextFollowUp||'';
    }
  }
  // Correct a remote order even for an opted-out buyer. Never re-enable outreach.
  if(closedHere && !sale && target.stage==='已成交')target.stage=op?'比较中':lead.doNotContact||record.stopped?'暂不跟进':'沟通中';
  const ownsSale=sale && target.stage==='已成交';
  const sameFacts=sameCase && previous.need===need && previous.timing===timing && ['qualified','quoted','won'].includes(previous.stage);
  const qualifiedObservedAt=sameFacts?(previous.qualifiedObservedAt||previous.updatedAt||event.at):event.at;
  const intent=demandLanguage(need||'');
  const corroborated=isRealEvidence(signal.review) && signal.review.action==='confirm' && target.signalIds.length===1 && target.signalIds[0]===signal.id &&
    intent.demand && !intent.seller && !intent.resolved && !intent.reported && hasText(timing) &&
    transcript.filter(m=>m.direction==='inbound' && m.text===need && Date.parse(m.receivedAt)<=Date.parse(qualifiedObservedAt));
  const verifiedReplyId=corroborated?.length===1 ? corroborated[0].id : undefined;
  target.openfindSales={ownsSale,saleVerified:sale,verifiedReplyId,qualifiedObservedAt,id,revision,stage,need,timing,budget,objection,
    nextAction,nextFollowUp,orderReference,amount,updatedAt:event.at,wonAt};
  if(ownsSale&&!closedHere){
    event.at=wonAt;
    event.note='销售登记成交（非平台支付回执） · '+amount+' · '+orderReference;
  }
  if(ownsSale)Object.assign(event,{amount,orderReference});
  if(op){
    if(ownsSale)op.amount=amount;
    else if(closedHere && op.amount===previous.amount)op.amount=null;
    event.opportunityId=op.id;
    op.events=[...(op.events||[]),{...event,stage:op.stage}];
    op.revision=(op.revision||0)+1;
    if(!(Date.parse(op.updatedAt)>=Date.parse(record.updatedAt)))op.updatedAt=record.updatedAt;
    recordClosingGrade(a,before,op);
    for(const m of lead.messages||[])if(m.opportunityId===op.id&&['draft','copied'].includes(m.status)){
      m.stale=true;m.staleReason='购买需求已更新，请重新起草';
    }
  }else event.stage=lead.stage;
}

// Sales records update only an already verified Harta contact. Candidate scoring never creates CRM contacts.
export function syncOpenFindSales(email, customerId, snapshot, hashes) {
  owner(email, customerId);
  const space = readWorkspace(email), a = space.acquisition || {};
  const labels = { outgoing:'人工登记已发沟通', incoming:'人工登记客户回复', note:'内部备注', quote:'人工登记方案/报价', order:'人工登记订单', optout:'拒绝联系' };
  if(!snapshot.salesCases?.length)return 0;
  const owners=new Map();
  for(const lead of a.leads||[])if(lead.customerId===customerId)for(const m of lead.messages||[]){
    if(m.source==='openfind_inbox')owners.set(messageKey(m.accountId,m.platformMessageId),lead.id);
  }
  let changed = 0;
  for (const record of snapshot.salesCases || []) {
    if (!isRealEvidence(record) || !hasText(record.id) || !Array.isArray(record.events) || !Number.isSafeInteger(record.revision) || record.revision < 1) continue;
    const fingerprint = hash(['inbox-v3',record]), hashKey = 'sales:' + record.id;
    if (hashes[hashKey] === fingerprint) continue;
    const source = (snapshot.leads || []).find(l => l.id === record.id && l.source === 'live');
    if (!isRealEvidence(source) || !hasText(source.authorId)) continue;
    const work = (a.works || []).find(w => w.customerId === customerId && isRealEvidence(w) && w.openfindIds?.includes(source.noteId));
    if (!work || !['抖音','小红书'].includes(work.platform)) continue;
    const platform = work.platform === '抖音' ? 'douyin' : 'xiaohongshu';
    const commentId = String(source.commentId || '');
    if ((source.platform && source.platform !== platform) || commentId.startsWith(platform === 'douyin' ? 'xhs:' : 'dy:')) continue;
    const signal = (a.signals || []).find(s => s.customerId === customerId && isRealEvidence(s) && s.status === 'confirmed' &&
      !s.isAuthorReply && s.authorId===source.authorId && s.workId === work.id && s.platform === work.platform && s.recordId === commentId.replace(/^(dy|xhs):/, ''));
    const lead = (a.leads || []).find(l => l.customerId === customerId && isRealEvidence(l) && l.platform === work.platform &&
      l.authorId === source.authorId && (l.id === signal?.leadId || record.stopped));
    if (!lead) continue;
    const last=lead.events?.findLast(e=>e.openfindSalesId===record.id);
    const revision=last?.openfindRevision ?? (lead.openfindSales?.id===record.id?lead.openfindSales.revision:0);
    const stale=revision>=record.revision;
    if (stale && (!record.stopped || lead.doNotContact)) {
      if(revision===record.revision)hashes[hashKey]=fingerprint;
      continue;
    }
    const linked=!stale && signal && signal.leadId===lead.id && lead.signalIds?.includes(signal.id);
    if(!linked && !record.stopped)continue;
    const at = observedInstant(record.updatedAt,now()) || now();
    const ops=(a.opportunities||[]).filter(o=>isRealEvidence(o)&&o.customerId===customerId&&o.leadId===lead.id);
    const matching=ops.filter(o=>o.signalIds?.includes(signal?.id));
    const op=matching.length===1&&matching[0].signalIds.length===1&&boundAt(matching[0])<=Date.parse(at)?matching[0]:null;
    const conversation=linked && syncPlatformConversation(a,lead,op,record,platform,owners);
    const recent=linked && record.events.findLast(e=>isRealEvidence(e)&&(!e.platformMessage || conversation.accepted.has(e)));
    const pm=recent?.platformMessage;
    const provenance=pm?'Harta 平台私信记录同步（平台时间：'+String(pm.timeLabel||'未知').slice(0,100)+'）':'Harta 沟通记录同步（人工登记，非平台发送回执）';
    const label=pm?({incoming:'客户来信',outgoing:'已核对发送记录'}[recent.kind]):labels[recent?.kind];
    const event={id:crypto.randomUUID(),at,type:'openfind-sales-sync',openfindSalesId:record.id,openfindRevision:stale?revision:record.revision,
      note:provenance+' · '+(recent?(label||'跟进')+'：'+String(recent.content||'').slice(0,3000):'更新下一步与阶段')};
    if(pm)event.openfindPlatformMessage={platform:pm.platform,threadId:pm.threadId,messageId:pm.messageId,timeLabel:pm.timeLabel};
    // Creating a new need later cannot move or orphan an existing order.
    const saleOwner=[lead,...ops].find(t=>t.openfindSales?.id===record.id && t.openfindSales.ownsSale);
    if(linked && (saleOwner||!ops.length||op))applySales(a,lead,signal,saleOwner===lead?null:saleOwner||op,record,conversation,event);
    if(record.stopped || lead.doNotContact){
      lead.doNotContact=true;
      if(lead.stage!=='已成交')lead.stage='暂不跟进';
      lead.nextAt='';lead.nextStep='已禁止联系，停止主动联系';
      for(const message of lead.messages||[])if(['draft','copied'].includes(message.status))message.status='cancelled';
      if(event.stage)event.stage=lead.stage;
    }
    (lead.events ||= []).push(event);
    lead.operationRevision=(lead.operationRevision||0)+1;
    if (!(Date.parse(lead.updatedAt) >= Date.parse(at))) lead.updatedAt = at;
    hashes[hashKey] = fingerprint; changed++;
  }
  if (changed) writeWorkspace(email, space);
  return changed;
}
export function syncSnapshot(email, customerId, snapshot, previous = {}) {
  owner(email, customerId);
  const liveNotes = (snapshot.notes || []).filter(n => n.source === 'live');
  const notes = liveNotes.filter(n => previous['n:' + n.id] !== hash(['media-v1', n]));
  const liveComments = (snapshot.comments || []).filter(c => c.source === 'live');
  const skippedComments = liveComments.filter(c => typeof c.body !== 'string' || !c.body.trim()).length;
  const comments = liveComments.filter(c => typeof c.body === 'string' && c.body.trim() && previous['c:' + c.id] !== hash(c));
  let addedWorks = 0, addedComments = 0;
  // Import works before comments; each transaction is atomic. Retrying after interruption is idempotent.
  for (let i = 0; i < notes.length; i += 100) {
    const s = importOpenFind(email, { customerId, kind: 'notes', data: notes.slice(i, i + 100), source: '实时引擎自动同步' }, { liveSync: true });
    addedWorks += s.acquisition.tasks.at(-1).importReport.worksAdded;
  }
  for (let i = 0; i < comments.length; i += 1000) {
    const s = importOpenFind(email, { customerId, kind: 'comments', data: comments.slice(i, i + 1000), source: '实时引擎自动同步' }, { liveSync: true });
    addedComments += s.acquisition.tasks.at(-1).importReport.commentsAdded;
  }
  // Attribute only comments actually present in the selected work of a live batch.
  if(snapshot.workflows?.length){
    const space=readWorkspace(email),a=space.acquisition;
    const works=new Map((a.works||[]).filter(w=>w.customerId===customerId).map(w=>[w.id,w]));
    let changed=false;
    const comments=new Map((a.signals||[]).filter(s=>s.customerId===customerId&&s.sourceType==='openfind_live')
      .map(s=>[(s.platform==='抖音'?'dy:':'xhs:')+s.recordId,s]));
    for(const f of [...snapshot.workflows].sort((x,y)=>Date.parse(x.createdAt)-Date.parse(y.createdAt))){
      if(f.input?.mode!=='live')continue;
      const keyword=f.input.links?.length?'':String(f.input.keyword||'').trim().slice(0,100);
      const selected=new Set(f.selectedNoteIds||[]);
      for(const w of works.values()){
        if(w.originBatch||!w.openfindIds?.some(id=>selected.has(id))||Date.parse(w.createdAt||w.importedAt)<Date.parse(f.createdAt))continue;
        w.originBatch=f.id;w.keyword=keyword;changed=true;
      }
      for(const id of f.commentIds||[]){
        const s=comments.get(id),work=works.get(s?.workId);
        if(!work?.openfindIds?.some(n=>f.selectedNoteIds?.includes(n))||s.originBatch||Date.parse(s.collectedAt)<Date.parse(f.createdAt))continue;
        s.originBatch=f.id;s.keyword=keyword;
        if(f.input.needTerms)s.needTerms=f.input.needTerms;
        s.fitExcluded=!businessFit(s.text,f.input).eligible;
        changed=true;
      }
    }
    if(changed)writeWorkspace(email,space);
  }
  const hashes = { ...previous };
  for (const n of liveNotes) hashes['n:' + n.id] = hash(['media-v1', n]);
  for (const c of snapshot.comments || []) if (c.source === 'live') hashes['c:' + c.id] = hash(c);
  const semanticSynced = syncOpenFindSemantics(email, customerId, snapshot);
  const salesSynced = syncOpenFindSales(email, customerId, snapshot, hashes);
  return { hashes, addedWorks, addedComments, skippedComments, salesSynced, semanticSynced, changed: notes.length + comments.length + salesSynced + semanticSynced };
}

// Suggestions remain separate from the human review and contact stage. Only the
// private worker supplies current, citation-checked reviews; JSON imports cannot.
function syncOpenFindSemantics(email, customerId, snapshot) {
  if (!Array.isArray(snapshot.semanticReviews)) return 0;
  const space = readWorkspace(email), a = space.acquisition;
  if (!a) return 0;
  let changed = 0;
  for (const signal of (a.signals || []).filter(s => s.customerId === customerId)) {
    const work = (a.works || []).find(w => w.id === signal.workId && w.customerId === customerId);
    const source = snapshot.semanticReviews.find(r => work?.openfindIds?.includes(r.noteId) && String(r.commentId).replace(/^(dy|xhs):/, '') === signal.recordId);
    const valid = source?.managedBy === 'harta' && ['purchase','service','interest','discussion','resolved'].includes(source.verdict) &&
      Array.isArray(source.quotes) && source.quotes.some(q => typeof q === 'string' && q.length > 0 && signal.text.includes(q));
    const review = valid ? {
      verdict:source.verdict, reason:String(source.reason || '').slice(0,1000),
      quotes:source.quotes.filter(q => typeof q === 'string').slice(0,5).map(q => q.slice(0,500)),
      limitations:(Array.isArray(source.limitations) ? source.limitations : []).filter(q => typeof q === 'string').slice(0,6).map(q => q.slice(0,500)),
      model:String(source.model || '').slice(0,200), providerName:String(source.providerName || '').slice(0,200),
      reviewedAt:source.reviewedAt, inputHash:source.inputHash,
    } : undefined;
    if (hash(signal.openfindSemantic || null) !== hash(review || null)) {
      if (review) signal.openfindSemantic = review; else delete signal.openfindSemantic;
      changed++;
    }
  }
  if (changed) writeWorkspace(email, space);
  return changed;
}
export function createOpenFindService({ spawn = spawnOpenFind, canRun = email => Boolean(findActiveUser(email)), clock = Date.now } = {}) {
  const workerOwners = new Map();
  const workers = new Map(), refreshing = new Map(), blockSync = new Map(), actions = new Set(), proxyLeases = new Map(), closingWorkers = new Map(); let timer, ticking = false, stopped = false;
  function worker(row) {
    if (stopped) throw new Error('获客引擎正在停止');
    if (closingWorkers.has(row.key)) throw new Error('获客引擎正在关闭，请稍后重试');
    let worker = workers.get(row.key);
    if (worker?.exited) { workers.delete(row.key); workerOwners.delete(row.key); blockSync.delete(row.key); worker = null; }
    if (!worker) {
      if ([...workers.keys()].filter(key => workerOwners.get(key) === row.email).length >= 2) throw new Error('每个账号最多同时运行2个获客引擎，请先关闭一个业务');
      if (workers.size >= 3) throw new Error('最多同时运行 3 个业务的获客引擎，请先关闭不用的引擎');
      worker = spawn(row); workers.set(row.key, worker); workerOwners.set(row.key,row.email);
    }
    return worker;
  }
  function currentWorker(key, client) {
    return workers.get(key) === client && !closingWorkers.has(key) && !client.exited;
  }
  function closeWorker(key) {
    if (closingWorkers.has(key)) return closingWorkers.get(key);
    const client = workers.get(key);
    if (!client) return;
    const closing = Promise.resolve().then(() => client.close()).finally(() => {
      workers.delete(key);
      workerOwners.delete(key);
      blockSync.delete(key);
      closingWorkers.delete(key);
    });
    closingWorkers.set(key, closing);
    return closing;
  }
  async function syncBlocks(row, client) {
    const a=readWorkspace(row.email).acquisition||{};
    const stopped=blockedContactIdentities(a,row.customerId);
    const blocked = (a.leads || []).filter(l => l.customerId === row.customerId && isRealEvidence(l) && stopped.has(contactIdentity(l)) && l.authorId && !l.authorId.startsWith('source:') && ['抖音','小红书'].includes(l.platform)).map(l => ({platform:l.platform === '抖音' ? 'douyin' : 'xiaohongshu',authorId:l.authorId}));
    const fingerprint = hash(blocked), old = blockSync.get(row.key);
    if (old?.client === client && old.fingerprint === fingerprint) return;
    await client.call('harta-blocks', {blocked});
    if (currentWorker(row.key, client)) blockSync.set(row.key, {client,fingerprint});
  }
  async function refresh(row) {
    if (refreshing.has(row.key)) return refreshing.get(row.key);
    const promise = (async () => {
      let client, snapshot;
      try {
        client = worker(row); await syncBlocks(row, client);
        snapshot = await client.call('state');
        const current = readScope(row.key) || row;
        // Disconnect may have happened while the request was in flight.
        if (!current.enabled || !currentWorker(row.key, client) || !canRun(row.email)) return publicState(current);
        const result = syncSnapshot(current.email, current.customerId, snapshot, current.hashes);
        Object.assign(current, { hashes: result.hashes, sync: { skippedComments: result.skippedComments, addedWorks: (current.sync?.addedWorks || 0) + result.addedWorks, addedComments: (current.sync?.addedComments || 0) + result.addedComments }, syncedAt: now(), error: '', sources:snapshot.sources, connections: snapshot.connections, jobs: snapshot.jobs?.slice(0, 30), workflows: snapshot.workflows?.slice(0, 20), protection: snapshot.protection });
        saveScope(current); return publicState(current, snapshot);
      } catch (error) {
        const current = readScope(row.key) || row;
        if (current.enabled && (!client || currentWorker(row.key, client))) {
          current.error = error.message;
          if (snapshot) Object.assign(current, { connections: snapshot.connections, jobs: snapshot.jobs?.slice(0, 30), workflows: snapshot.workflows?.slice(0, 20), protection: snapshot.protection });
          saveScope(current);
        }
        throw error;
      }
    })().finally(() => refreshing.delete(row.key));
    refreshing.set(row.key, promise);
    return promise;
  }
  async function state(email, customerId) {
    const row = scope(email, customerId);
    if (row.enabled) { try { return await refresh(row); } catch {} }
    return publicState(readScope(row.key) || row);
  }
  async function action(email, input) {
    let row = scope(email, input.customerId); const action = input.action;
    row.lastActivityAt = clock(); saveScope(row);
    if (actions.has(row.key)) throw new Error('当前业务正在处理平台操作，请稍候');
    if (action === 'disconnect') {
      actions.add(row.key);
      try {
      row.enabled = false; row.schedule = { ...row.schedule, enabled: false }; row.connections = []; row.error = '';
      row.jobs = (row.jobs || []).map(j => j.status === 'running' ? { ...j, status: 'stopped' } : j);
      row.workflows = (row.workflows || []).map(w => w.status === 'running' ? { ...w, status: 'paused', message: '引擎已关闭，重新连接后可继续' } : w);
      saveScope(row); await closeWorker(row.key); return publicState(row);
      } finally { actions.delete(row.key); }
    }
    if (!['login', 'status', 'frame', 'pointer', 'search', 'workflow', 'comments', 'detail', 'pause', 'resume', 'stop-job', 'resume-platform', 'sync', 'sources', 'schedule', 'network'].includes(action)) throw new Error('未知获客操作');
    actions.add(row.key);
    try {
      async function inspectSources(){
        const client=worker(row);
        try{return await client.call('sources');}
        finally{
          if(!row.enabled&&!proxyLeases.has(row.key)&&currentWorker(row.key,client))await closeWorker(row.key);
        }
      }
      if(action==='sources')return publicState(row,{sources:await inspectSources()});
      if (action === 'schedule') {
        if (typeof input.enabled !== 'boolean') throw new Error('定时采集开关无效');
        if (input.enabled) {
          const minutes = Number(input.minutes), keyword = String(input.keyword || '').trim();
          if (!Number.isInteger(minutes) || minutes < 15 || minutes > 1440 || keyword.length > 100 || !['douyin', 'xiaohongshu'].includes(input.platform)) throw new Error('请核对搜索词长度、平台和 15–1440 分钟间隔');
          if(input.workIds!==undefined&&!Array.isArray(input.workIds))throw new Error('请重新选择作品');
          const workIds=[...new Set(input.workIds||[])];
          const {works,targets}=watchScope(readWorkspace(email).acquisition,row.customerId,input.platform);
          if(workIds.length>10 || workIds.some(id=>!works.some(w=>w.id===id)))throw new Error('请选择同平台的业务作品，最多 10 篇');
          if(input.targetIds!==undefined&&!Array.isArray(input.targetIds))throw new Error('请重新选择账号');
          const targetIds=[...new Set(input.targetIds||[])];
          if(targetIds.some(id=>!targets.has(id)||!works.some(w=>w.targetId===id)))throw new Error('请选择当前业务同平台且已采集作品的账号');
          const keywords=[...new Set(keyword.split(/[，,、]/).map(t=>t.trim()).filter(Boolean))];
          if((!keywords.length&&!workIds.length&&!targetIds.length)||keywords.length>10)throw new Error('请选择作品或输入最多 10 个关键词');
          const sources=await inspectSources(), source=sources[input.platform];
          const issue=sourceIssue(source,input.provider);
          if(issue)throw new Error(issue);
          row=readScope(row.key)||row;
          row.error='';row.sources=sources;
          row.enabled = true; row.schedule = { enabled: true, provider:source.provider, minutes, keyword, keywords, workIds, targetIds, cursor:0, platform: input.platform, nextAt: clock() + minutes * 60000 };
        } else row.schedule = { ...row.schedule, enabled: false, pauseReason:'' };
        saveScope(row); return publicState(row);
      }
      row.enabled = true; row.error = ''; saveScope(row);
      if (action === 'sync') return refresh(row);
      if (action === 'network') {
        if (!['system', 'direct'].includes(input.mode)) throw new Error('网络模式无效');
        const snapshot = await worker(row).call('state');
        if (snapshot.jobs?.some(j => j.platform === input.platform && j.status === 'running') || snapshot.workflows?.some(w => w.input?.platform === input.platform && w.status === 'running')) throw new Error('请先暂停该平台采集，再修复网络');
      }
      if (['comments', 'detail'].includes(action)) {
        const work = (readWorkspace(email).acquisition?.works || []).find(w => w.customerId === row.customerId && w.id === input.workId);
        if (!work || !['抖音','小红书'].includes(work.platform)) throw new Error('找不到当前业务的实时引擎作品');
        const platform = work.platform === '抖音' ? 'douyin' : 'xiaohongshu';
        const url = platformUrl(work.url, work.platform, 'work'), nativeId = new URL(url).pathname.split('/').filter(Boolean).at(-1);
        const noteId = work.openfindIds?.[0] || `${platform === 'douyin' ? 'dy' : 'xhs'}:${nativeId}`;
        await worker(row).call('seed-note', { note: { id: noteId, nativeId, platform, source:'live', hartaSeed:true, organization:work.organization, url, title:work.title, body:work.description||'', author:work.authorName||'', authorId:work.authorId||(readWorkspace(email).acquisition.targets||[]).find(t=>t.id===work.targetId)?.recordId||'', type:work.type||'video', images:work.images||[], cover:work.cover||'', videoUrl:work.videoUrl||'', tags:work.tags||[], likes:work.metrics?.likes??null, comments:work.metrics?.comments??null, saves:work.metrics?.saves??null, publishedAt:work.publishedAt||'', detailState:'summary' } });
        input = { ...input, noteId };
      }
      if (['pause', 'stop-job'].includes(action)) { row.schedule = { ...row.schedule, enabled: false }; saveScope(row); }
      const result = await worker(row).call(action, input);
      if (action === 'frame') return result;
      if (action === 'pointer') return result;
      const current = await refresh(row);
      return { ...current, result };
    } finally { actions.delete(row.key); }
  }
  async function tick() {
    if (stopped || ticking || !fs.existsSync(root())) return;
    ticking = true;
    try {
    for (const key of fs.readdirSync(root()).filter(k => /^[a-f0-9]{64}$/.test(k))) {
      let row = readScope(key); if (!row?.enabled || actions.has(key) || refreshing.has(key) || closingWorkers.has(key)) continue;
      try {
        if (!canRun(row.email)) { await closeWorker(key); continue; }
        owner(row.email, row.customerId);
        const busy = row.jobs?.some(j => j.status === 'running') || row.workflows?.some(w => w.status === 'running');
        if (!busy && !proxyLeases.has(key) && !row.schedule?.enabled && clock() - (row.lastActivityAt || Date.parse(row.createdAt)) > 10 * 60000) {
          row.enabled = false; saveScope(row); await closeWorker(key); continue;
        }
        await refresh(row); row = readScope(key);
        if (!row?.enabled || !canRun(row.email)) continue;
        const running = row.jobs?.some(j => j.status === 'running') || row.workflows?.some(w => w.status === 'running');
        const paused = row.workflows?.some(w => w.status === 'paused');
        if (row.schedule?.enabled && row.schedule.nextAt <= clock() && !running && !paused) {
          const {platform,keyword,keywords=[keyword],workIds:pinned=[],targetIds=[],cursor=0}=row.schedule;
          const source=row.sources?.[platform];
          const issue=sourceIssue(source,row.schedule.provider);
          if(issue){
            row.schedule.enabled=false;row.schedule.pauseReason=issue;saveScope(row);continue;
          }
          if (row.protection?.[platform]?.paused) continue;
          const {works,targets}=watchScope(readWorkspace(row.email).acquisition,row.customerId,platform);
          const workIds=works.filter(w=>pinned.includes(w.id)||(targets.has(w.targetId)&&targetIds.includes(w.targetId))).map(w=>w.id);
          if(!keywords.length&&!workIds.length){
            row.schedule.enabled=false;row.schedule.pauseReason='请重新选择可用作品或账号';saveScope(row);continue;
          }
          const index=cursor%(keywords.length+workIds.length);
          // Reserve next tick before dispatch, so overlapping refreshes never launch two workflows.
          row.schedule.provider=source.provider;
          row.schedule.cursor=index+1;
          row.schedule.nextAt = clock() + row.schedule.minutes * 60000; saveScope(row);
          const request=index<keywords.length
            ? {customerId:row.customerId,action:'workflow',keyword:keywords[index],platform}
            : {customerId:row.customerId,action:'comments',workId:workIds[index-keywords.length],platform};
          try {
            const started=await action(row.email,request);
            const latest=readScope(key);
            if(latest?.schedule?.enabled&&latest.schedule.nextAt===row.schedule.nextAt){
              latest.schedule.lastRun={at:clock(),kind:request.action,id:started.result?.id};
              saveScope(latest);
            }
          }catch(error){
            const latest=readScope(key);
            if(latest?.schedule?.enabled&&latest.schedule.nextAt===row.schedule.nextAt){
              latest.schedule.lastRun={at:clock(),kind:request.action,error:error.message};
              saveScope(latest);
            }
            throw error;
          }
        }
      } catch (error) { const latest = readScope(key) || row; latest.error = error.message; saveScope(latest); }
    }
    } finally { ticking = false; }
  }
  function startWorker() { stopped = false; if (!timer) { timer = setInterval(() => { void tick(); }, 4000); timer.unref(); } }
  async function prepareMaintenance() {
    if (ticking || actions.size || refreshing.size || proxyLeases.size || closingWorkers.size) return false;
    clearInterval(timer); timer = null;
    try {
      const states = await Promise.all([...workers.values()].map(w => w.call('state')));
      if (states.some(s => s.jobs?.some(j => j.status === 'running') || s.workflows?.some(w => w.status === 'running'))) { startWorker(); return false; }
      return true;
    } catch { startWorker(); return false; }
  }
  function stop() { stopped = true; clearInterval(timer); timer = null; return Promise.allSettled([...workers.keys()].map(closeWorker)); }
  async function endpoint(email, customerId, { activate = false, settingsOnly = false } = {}) {
    if (!canRun(email)) throw new Error('请先登录已授权的 Harta 账号');
    const row = scope(email, customerId);
    if (!row.enabled && !activate && !settingsOnly) throw new Error('引擎已关闭，请重新打开 Harta 工作台');
    const client = worker(row); await syncBlocks(row, client);
    const endpoint = await client.call('endpoint');
    if (!currentWorker(row.key, client) || !canRun(email)) throw new Error('引擎连接已变化，请重新打开 Harta 工作台');
    const latest = scope(email, customerId);
    if (activate) latest.enabled = true;
    latest.lastActivityAt = clock(); saveScope(latest);
    return endpoint;
  }
  async function acquireEndpoint(email,customerId,{activate=false,settingsOnly=false}={}) {
    const row=scope(email,customerId),key=row.key;proxyLeases.set(key,(proxyLeases.get(key)||0)+1);
    try{if(closingWorkers.has(key))await closingWorkers.get(key);return await endpoint(email,customerId,{activate,settingsOnly});}
    catch(error){await releaseEndpoint(email,customerId);throw error;}
  }
  async function releaseEndpoint(email,customerId) {
    const key = scopeKey(email, customerId), leases = proxyLeases.get(key);
    if (!leases) return;
    if (leases > 1) { proxyLeases.set(key, leases - 1); return; }
    proxyLeases.delete(key);
    const row = readScope(key);
    if (row?.enabled) {
      row.lastActivityAt = clock();
      saveScope(row);
    } else if (!actions.has(key) && !refreshing.has(key)) await closeWorker(key);
  }
  async function handoff(email, customerId, input) {
    const row = scope(email, customerId);
    if (!row.enabled) throw new Error('请先连接 Harta');
    await refresh(row);
    const space = readWorkspace(email), a = space.acquisition || {};
    const work = (a.works || []).find(w => w.customerId === customerId && w.openfindIds?.includes(input.noteId));
    if (!work) throw new Error('这篇作品尚未同步到 Harta，请刷新后重试；演示作品不进入真实业务');
    const record = String(input.commentId || '').replace(/^(dy|xhs):/, '');
    const signal = (a.signals || []).find(s => s.customerId === customerId && s.workId === work.id && s.recordId === record);
    if(input.intent==='topic' && !signal)throw new Error('评论尚未同步到 Harta，请刷新后重试');
    return { customerId, workId: work.id, signalId: signal?.id || '', intent: ['reference','topic'].includes(input.intent) ? input.intent : 'review' };
  }
  function suspendSchedule(email, customerId) {
    const row = scope(email, customerId);
    row.schedule = { ...row.schedule, enabled: false }; saveScope(row);
  }
  return { state, action, endpoint, acquireEndpoint, releaseEndpoint, handoff, suspendSchedule, tick, startWorker, stop, prepareMaintenance };
}
export const openFind = createOpenFindService();
