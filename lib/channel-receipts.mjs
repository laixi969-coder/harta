import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {recordClosingGrade} from './lead-qualification.mjs';
import {newLead} from './acquisition-workspace.mjs';
import {channelEntry} from '../js/contact-boundaries.js';
import {isRealEvidence} from '../js/evidence-kind.js';
import {threadKey,unansweredMessages} from '../js/conversation-state.js';
import {activeReceipts,receiptChannels,receiptColumns,receiptLabels} from '../js/channel-receipts.js';

const hash=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const id=z.string().trim().min(1).max(180).regex(/^[^\s\u0000-\u001f]+$/);
const instant=z.iso.datetime({offset:true}).refine(v=>Number.isFinite(Date.parse(v))).transform(v=>new Date(v).toISOString());
const base=z.object({
  eventId:id,accountId:id,externalId:id,threadId:id,occurredAt:instant,consent:z.literal(true),
  name:z.string().trim().min(1).max(80).optional(),opportunityId:id.optional()
});
const message=base.extend({type:z.enum(['sent','received']),text:z.string().trim().min(1).max(6000)}).strict();
const kfMessage=message.extend({operatorId:id.optional()});
const purchase=base.extend({reference:id});
const schema=z.discriminatedUnion('type',[
  message,
  purchase.extend({type:z.literal('booked'),scheduledAt:instant}).strict(),
  purchase.extend({type:z.literal('paid'),amountFen:z.number().int().positive().max(999999999999)}).strict(),
  purchase.extend({type:z.enum(['cancelled','refunded'])}).strict()
]);
export class ReceiptError extends Error {}
function check(valid,reason){
  if(!valid)throw new ReceiptError(reason);
}

export function receiptRows(header,rows){
  const fields=Object.keys(receiptColumns);
  const keys=header.map(h=>fields.find(k=>k===h.trim()||receiptColumns[k]===h.trim()));
  check(keys.every(Boolean)&&new Set(keys).size===keys.length,'请使用跟进回执模板，检查未知列或重复列');
  return rows.map((row,i)=>{
    check(header.length===row.length,'第 '+(i+2)+' 行列数与表头不一致');
    const v=Object.fromEntries(keys.map((k,j)=>[k,row[j].trim()]).filter(([,val])=>val));
    v.type=Object.keys(receiptLabels).find(k=>receiptLabels[k]===v.type)||v.type;
    v.consent=/^(是|已授权|true|1)$/i.test(v.consent);
    if(/^[1-9]\d*$/.test(v.amountFen))v.amountFen=Number(v.amountFen);
    for(const k of ['occurredAt','scheduledAt'])if(v[k])
      v[k]=v[k].replace(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)(:\d\d)?$/,(_,d,t,s)=>d+'T'+t+(s||':00')+'+08:00');
    return v;
  });
}

// Paid evidence owns only the transition it made. A sales rep's later
// correction, an unrelated order or a manual close must survive a reversal.
function reconcilePayments(a,target,receipt,op){
  const events=target.events;
  const last=events.findLast(e=>isRealEvidence(e)&&e.stage);
  const owned=last?.type==='channel-payment' && target.stage==='已成交';
  const payments=activeReceipts(target,'paid'),first=payments[0];
  if(!owned && (!first || ['已成交','已结束','暂不跟进'].includes(target.stage) ||
     first.eventKey!==receipt.eventKey || Date.parse(last?.at)>=Date.parse(first.occurredAt)))return;
  const previous=owned?last.previousStage:target.stage;
  const before=op && {...op};
  const previousAmount=owned?last.previousAmount:op?.amount;
  if(op){
    const amount=payments.reduce((sum,r)=>sum+r.amountFen,0);
    check(Number.isSafeInteger(amount),'订单总金额超过可核对范围');
    op.amount=first?amount/100:previousAmount;
  }
  if(owned && first?.eventKey===last.eventKey)return;
  if(owned && first){
    // A second payment remains. Keep the original receipt trail immutable
    // and close the old interval before projecting the remaining payment.
    events.push({id:randomUUID(),type:'channel-reconcile',stage:previous,at:receipt.occurredAt});
  }
  target.stage=first?'已成交':previous;
  events.push({id:randomUUID(),type:first?'channel-payment':'channel-refund',stage:target.stage,previousStage:previous,previousAmount,
    at:first?.occurredAt||receipt.occurredAt,eventKey:first?.eventKey||receipt.eventKey,
    note:first?'已核对渠道实付记录':'渠道订单已全额退款'});
  if(op)recordClosingGrade(a,before,op);
}

function reconcileMessages(lead,message){
  // Rebuild from actual times so a later import of an older reply also
  // corrects the queue. An ambiguous tie is never proof of an answer.
  const messages=lead.messages.filter(m=>isRealEvidence(m)&&m.receipt && threadKey(m)===threadKey(message));
  const incoming=messages.filter(m=>m.direction==='inbound').sort((a,b)=>Date.parse(b.receivedAt)-Date.parse(a.receivedAt));
  for(const m of messages)if(m.direction==='outbound'){
    const i=incoming.findIndex(r=>Date.parse(r.receivedAt)<Date.parse(m.sentAt));
    m.replyTo=i>=0 && incoming[i+1]?.receivedAt!==incoming[i].receivedAt?incoming[i].id:'';
  }
  lead.needsReply=unansweredMessages(lead.messages).length>0;
}

// Called on a fresh, private workspace snapshot only after authenticating
// the entry. The caller writes once, after the entire batch has succeeded.
export function applyReceipts(space,entry,events,method){
  const direct=['wecom-kf','xhs-service'].includes(method) && method===entry.connector;
  check(receiptChannels.includes(entry.kind)&&(direct||entry.secretHash),'此入口不接收跟进回执');
  check(Array.isArray(events)&&events.length>0&&events.length<=100,'一次回传 1 至 100 条跟进回执');
  const a=space.acquisition,{customerId,kind}=entry;
  const scoped=row=>isRealEvidence(row)&&row.customerId===customerId;
  const leads=(a.leads||=[]).filter(scoped),ops=(a.opportunities||[]).filter(scoped);
  const seen=new Map(),threads=new Map(),refs=new Map();
  function index(r){
    seen.set(r.eventKey,r);
    threads.set(r.conversationKey,r);
    if(r.referenceKey){
      if(!refs.has(r.referenceKey))refs.set(r.referenceKey,[]);
      refs.get(r.referenceKey).push(r);
    }
  }
  for(const row of [...leads,...ops]){
    for(const item of [...(row.messages||[]),...(row.events||[])])if(isRealEvidence(item)&&item.receipt)index(item.receipt);
  }
  const types={},basis=[],created=new Set();
  const recordedAt=new Date().toISOString();
  for(const [i,raw] of events.entries()){
    try{
      const parsed=(method==='wecom-kf'?kfMessage:schema).safeParse(raw);
      check(parsed.success,'请核对回执类型、各项编号、授权、时间及凭证字段');
      const v=parsed.data;
      check(v.occurredAt<=recordedAt,'实际发生时间不能在未来');
      check(!v.scheduledAt||v.scheduledAt>v.occurredAt,'预约时间须晚于确认时间');
      const eventKey=hash([customerId,kind,v.accountId,v.eventId]),fingerprint=hash(v);
      const prior=seen.get(eventKey);
      if(prior){
        check(prior.entryId===entry.id && prior.fingerprint===fingerprint,'事件编号已使用，内容或入口不一致');
        continue;
      }
      const conversationKey=hash([customerId,kind,v.accountId,v.threadId]);
      const thread=threads.get(conversationKey);
      check(!v.externalId.startsWith('source:'),'请使用渠道原始用户 ID');
      // A mini-program OpenID is scoped to its app, not a public profile ID.
      const privateId=direct || kind==='企微';
      const authorId=privateId?'source:'+hash([entry.id,v.externalId]):v.externalId;
      const matches=leads.filter(l=>l.authorId===authorId && (privateId?channelEntry(l)===entry.id:!channelEntry(l)&&l.platform===kind));
      check(matches.length<=1,'渠道身份对应多个联系人，请先核实');
      let lead=matches[0];
      check(!thread || (thread.entryId===entry.id && thread.leadId===lead?.id),'会话已属于其他入口或联系人');
      const needs=lead?ops.filter(op=>op.leadId===lead.id):[];
      const scopeId=v.opportunityId||thread?.opportunityId||'';
      const op=scopeId && needs.find(o=>o.id===scopeId);
      check(!thread || thread.opportunityId===scopeId,'不能改绑已有会话的购买需求');
      const reversing=['cancelled','refunded'].includes(v.type);
      const referenceKey=v.reference && hash([customerId,kind,v.accountId,['paid','refunded'].includes(v.type)?'order':'booking',v.reference]);
      const related=refs.get(referenceKey)||[];
      // A new need or a later change of signal must not strand a refund.
      const reversal=reversing && related.length && related[0].opportunityId===scopeId;
      // Official chat messages without a purchase ID stay on the contact.
      check(scopeId?op && (reversal || Date.parse(op.signalsChangedAt||op.createdAt)<=Date.parse(v.occurredAt)):!needs.length||reversal||direct&&['received','sent'].includes(v.type),
        '请指定同一联系人的有效购买需求 ID');
      for(const old of related){
        check(old.conversationKey===conversationKey && old.type!==v.type,'订单或预约编号已使用，请核对会话和回执类型');
        check(reversing?old.occurredAt<=v.occurredAt:v.occurredAt<=old.occurredAt,'撤销不能早于原记录');
      }
      const platform=lead?.platform||(kind==='企微'?'其他':kind);
      const accountId='feed-'+hash([customerId,kind,v.accountId,platform]).slice(0,32);
      const existing=(a.accounts||=[]).find(acc=>acc.id===accountId);
      check(!existing || (scoped(existing)&&existing.platform===platform&&existing.mode==='inbox'),'接待账号不匹配');
      basis.push([i,created.has(lead)?'new':lead?.id,scopeId,op?.revision||0,lead?.operationRevision||0,lead?.stage]);
      if(!lead){
        lead=newLead(a,{id:customerId},{platform,authorId,authorName:v.name||kind+'用户'},'unknown');
        lead.createdAt=recordedAt;
        created.add(lead);
        if(privateId)lead.channelEntryId=entry.id;
        leads.push(lead);
      }
      if(!existing)a.accounts.push({customerId,id:accountId,platform,mode:'inbox',name:kind+' · '+v.accountId,
        status:'unverified',capabilities:[],createdAt:recordedAt});
      const target=op||lead;
      const {externalId,text,name,consent,...fields}=v;
      const receipt={...fields,method,channel:kind,entryId:entry.id,leadId:lead.id,opportunityId:scopeId,
        eventKey,conversationKey,referenceKey,fingerprint,recordedAt};
      const label=receiptLabels[v.type];
      const note=kind+' · '+label+' · '+(v.reference||v.eventId);
      if(text){
        const incoming=v.type==='received';
        const m={id:randomUUID(),direction:incoming?'inbound':'outbound',text,platform,accountId,
          channel:'私信',opportunityId:scopeId,threadId:conversationKey,source:'channel_receipt',receipt,createdAt:recordedAt,
          platformMessageId:eventKey,evidence:note,...(incoming?{status:'received',receivedAt:v.occurredAt}:{status:'sent_platform',sentAt:v.occurredAt})};
        (lead.messages||=[]).push(m);
        reconcileMessages(lead,m);
        if(['待核实','值得跟进','已联系'].includes(target.stage) && !op){
          if(incoming)lead.stage='沟通中';
          else if(lead.stage!=='沟通中')lead.stage='已联系';
        }
      }else{
        (target.events||=[]).push({id:randomUUID(),type:'channel-receipt',at:v.occurredAt,note,receipt});
        if(['paid','refunded'].includes(v.type))reconcilePayments(a,target,receipt,op);
      }
      for(const m of lead.messages||[])if((m.opportunityId||'')===scopeId && ['draft','copied'].includes(m.status)){
        m.stale=true;m.staleReason='收到渠道回执，请按最新记录重新核对';
      }
      lead.operationRevision=(lead.operationRevision||0)+1;
      lead.updatedAt=recordedAt;
      if(op){op.revision=(op.revision||0)+1;op.updatedAt=recordedAt;}
      types[label]=(types[label]||0)+1;
      index(receipt);
    }catch(e){
      if(!(e instanceof ReceiptError))throw e;
      throw new ReceiptError('第 '+(i+(method==='csv'?2:1))+' 条，'+e.message);
    }
  }
  if(basis.length){
    entry.lastReceiptAt=recordedAt;
    entry.receiptCount=(entry.receiptCount||0)+basis.length;
    (a.logs||=[]).push({id:randomUUID(),type:'channel-receipts',customerId,objectId:entry.id,at:recordedAt,detail:method+' '+basis.length});
  }
  return {added:basis.length,skipped:events.length-basis.length,types,basis};
}

// The private source survives a disconnect. A replay after a restart or a new
// authorization must neither reassign an OpenID nor resurrect recalled text.
export function applyDirectMessages(space,{id,customerId,accountId,connector,title},events,revoked=[]){
  const a=space.acquisition, sources=a.channelSources||=[];
  const kind=connector==='wecom-kf'?'企微':'小红书';
  check(['wecom-kf','xhs-service'].includes(connector)&&
    events.every(m=>m.accountId===accountId && (m.type==='received'||m.type==='sent')),'会话来源与授权不匹配');
  let source=sources.find(s=>s.customerId===customerId&&s.id===id);
  if(!source){
    source={id,customerId,kind,connector,title,createdAt:new Date().toISOString()};
    sources.push(source);
  }
  check(source.connector===connector && isRealEvidence(source),'接入来源已变化');
  const key=({externalId,type,eventId})=>hash([id,'source:'+hash([id,externalId]),type,eventId]);
  const withdrawn=new Set(source.withdrawn);
  const before=withdrawn.size;
  for(const r of revoked)withdrawn.add(key(r));
  let recalled=0;
  if(withdrawn.size!==before){
    source.withdrawn=[...withdrawn];
    for(const l of a.leads||[]){
      if(l.customerId!==customerId||channelEntry(l)!==id||!isRealEvidence(l))continue;
      const removed=l.messages.filter(m=>m.receipt?.entryId===id&&
        withdrawn.has(hash([id,l.authorId,m.receipt.type,m.receipt.eventId])));
      if(!removed.length)continue;
      l.messages=l.messages.filter(m=>!removed.includes(m));
      const at=new Date().toISOString();
      for(const m of removed){
        reconcileMessages(l,m);
        (l.events||=[]).push({id:randomUUID(),at,type:'platform-recall',note:'微信客服已撤回 · '+m.receipt.eventId,sourceTitle:source.title,originalAt:m.receipt.occurredAt});
        recalled++;
      }
      if(!l.events.some(e=>e.stage)&&['沟通中','已联系'].includes(l.stage)){
        const current=l.messages.filter(isRealEvidence);
        l.stage=current.some(m=>m.direction==='inbound')?'沟通中':
          current.some(m=>m.sentAt)?'已联系':'待核实';
      }
      source.receiptCount=Math.max(0,source.receiptCount-removed.length);
      l.operationRevision=(l.operationRevision||0)+1;
      l.updatedAt=at;
    }
  }
  const current=events.filter(r=>!withdrawn.has(key(r)));
  const added=current.length?applyReceipts(space,source,current,connector).added:0;
  return {added,recalled,changed:!!added||withdrawn.size!==before};
}
