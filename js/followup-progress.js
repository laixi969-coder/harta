import {activeReceipts} from './channel-receipts.js';
import { outreachMoment } from './sales-timing.js';
import { currentStageEvent, latestSendTime, messageTime, threadKey } from './conversation-state.js';
import { conversationHold, refusal } from './contact-boundaries.js';
import { isRealEvidence } from './evidence-kind.js';

const time=value=>Date.parse(value)||0;
// Both follow-up editors submit the snapshot the operator actually reviewed.
export const followupBasis=lead=>JSON.stringify([lead.stage,lead.nextStep||'',lead.nextAt||'',lead.doNotContact===true,
  lead.messages?.length||0,lead.events?.length||0]);
export const sameConversation=(reply,sent,lead)=>Boolean(reply && !reply.intake && !reply.publicationId && !reply.liveSource &&
  (!reply.platform || reply.platform===lead.platform) && threadKey(reply)===threadKey(sent));

// Read the answers independently of the current stage. A later quote does not
// undo an earlier appointment. A correction or a withdrawal explicitly can.
export function milestonesFor(lead,scope,policy,now,{during,replyTo,localMessages,sent}){
  const target=scope.opportunity||lead;
  const close=currentStageEvent(target);
  const matches=r=>!sent || r.conversationKey===sent.threadId && sent.source==='channel_receipt';
  const won=target.stage==='已成交' && during(close?.at) && (close?.type!=='channel-payment' ||
    activeReceipts(target,'paid',now).some(r=>r.eventKey===close.eventKey && matches(r)));
  const facts=new Map();
  function record(f){
    if(!isRealEvidence(f) || !time(f.updatedAt) || time(f.updatedAt)>now)return;
    if(f.cleared || f.fit==='no')facts.clear();
    else if(during(f.observedAt))facts.set(f.sourceKey==='note'?f.observedAt:f.sourceKey,f);
  }
  for(const e of lead.events||[]){
    if(e.type==='qualification' && isRealEvidence(e) && (e.opportunityId||'')===scope.scopeId &&
      time(e.at)>0 && time(e.at)<=now)record(e.assessment);
  }
  record(scope.assessment);
  let replied=false,appointment=activeReceipts(target,'booked',now).some(r=>matches(r) && during(r.occurredAt));
  for(const f of facts.values()){
    if(f.fit!=='yes' || f.need!=='specific' || !f.note?.trim() || time(f.updatedAt)<time(f.observedAt))continue;
    if(f.policyRevision!==policy.revision || (scope.opportunity && f.productBasis!==scope.productBasis))return null;
    if(f.sourceKey!=='note'){
      if(!f.sourceKey?.startsWith('message:'))continue;
      const id=f.sourceKey.slice(8),reply=replyTo(id);
      // A confirmed inbound booking is visible on the customer even when
      // there was no outbound campaign. It cannot earn that campaign credit.
      const evidence=reply || localMessages?.get(id);
      if(!evidence?.text?.trim() || evidence.text!==f.quote || time(evidence.receivedAt)!==time(f.observedAt) ||
        refusal(evidence.text) || conversationHold(evidence.text))continue;
      if(reply)replied=true;
    }
    if(f.commitment==='appointment')appointment=true;
  }
  // An already verified sales record can corroborate the exact customer
  // message. Never train on an inferred intent, a summary, or a copied draft.
  const sale=!scope.assessment && target.openfindSales;
  if(sale?.verifiedReplyId && sale.need?.trim() && sale.timing?.trim() && ['qualified','quoted','won'].includes(sale.stage)){
    const reply=replyTo(sale.verifiedReplyId);
    if(reply && reply.text===sale.need && during(reply.receivedAt) && time(reply.receivedAt)<=time(sale.qualifiedObservedAt) &&
      time(sale.qualifiedObservedAt)<=now && !refusal(reply.text) && !conversationHold(reply.text))replied=true;
  }
  return {replied,appointment,won};
}

export function conversationProgress(lead,messages,now){
  const sends=new Map(),responses=new Set();
  const incoming=new Map(messages.filter(m=>m.direction==='inbound'&&m.id).map(m=>[m.id,m]));
  let sent=false;
  for(const m of messages){
    if(m.direction!=='outbound'||!['sent_manual','sent_platform'].includes(m.status) || messageTime(m)>now)continue;
    sent=true;
    const at=time(m.sentAt),key=threadKey(m),prior=incoming.get(m.replyTo);
    // Historical manual conversations sometimes have neither channel nor
    // account. Only the same legacy thread can match them.
    if(!at || m.channel==='表单' || m.intake || (m.status==='sent_platform' && (!m.accountId || !m.channel)) ||
      (m.platform && m.platform!==lead.platform) ||
      (m.replyTo && (!sameConversation(prior,m,lead)||!time(prior.receivedAt)||time(prior.receivedAt)>at)))continue;
    const through=latestSendTime(m,at);
    if(!sends.has(key)||sends.get(key).through>through)sends.set(key,{m,through});
  }
  for(const m of messages){
    if(m.direction!=='inbound')continue;
    const send=sends.get(threadKey(m)),at=time(m.receivedAt);
    if(send && at>send.through && at<=now && sameConversation(m,send.m,lead))responses.add(m);
  }
  return {sent,responses,incoming};
}

export function followupProgress(lead,scope,policy,now=Date.now(),guidance){
  const messages=(lead.messages||[]).filter(m=>isRealEvidence(m)&&(m.opportunityId||'')===scope.scopeId);
  const {sent,responses,incoming}=conversationProgress(lead,messages,now);
  const facts=milestonesFor(lead,scope,policy,now,{during:value=>time(value)>0&&time(value)<=now,replyTo:id=>responses.has(incoming.get(id))&&incoming.get(id),localMessages:incoming});
  const active=['pending','A','B','C'].includes(scope.code) && lead.stage!=='暂不跟进' && lead.route!=='无法联系';
  const latest=scope.sources.find(r=>!r.key.startsWith('sales:')),message=latest?.key.startsWith('message:')&&incoming.get(latest.key.slice(8));
  const canConfirm=active && message && (!message.intake || message.intake.preferred) && time(message.receivedAt)>0 && time(message.receivedAt)<=now &&
    !refusal(message.text) && !conversationHold(message.text) && !scope.assessment?.cleared &&
    (!scope.assessment || (scope.assessment.commitment==='none' && (scope.assessment.sourceKey!==latest.key || scope.assessment.fit==='yes' && scope.assessment.need==='specific')));
  const latestSend=messages.filter(m=>m.status==='sent_manual' && m.direction==='outbound' && time(m.sentAt)>0 && !m.threadId &&
    ['私信','评论','其他'].includes(m.channel)).sort((a,b)=>time(b.sentAt)-time(a.sentAt))[0];
  const awaiting=active && latestSend && !messages.some(m=>m.direction==='inbound' && (!time(m.receivedAt)||time(m.receivedAt)>=time(latestSend.sentAt)))?latestSend:null;
  const canVerify=!!(canConfirm && responses.has(message) && !facts?.replied);
  const moment=outreachMoment(lead,scope,now,guidance);
  return {sent,awaiting,canVerify,moment,responded:responses.size>0,effective:!!facts?.replied,appointment:!!facts?.appointment,
    won:(scope.opportunity||lead).stage==='已成交',active,confirm:canConfirm?message:null,
    canStart:active && !facts?.appointment && moment.phase==='opening' && !messages.some(m=>m.direction==='inbound'||['draft','copied','sent_manual','sent_platform'].includes(m.status)) &&
      scope.sources.some(s=>s.key.startsWith('signal:'))};
}
