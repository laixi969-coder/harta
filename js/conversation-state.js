import { isRealEvidence } from './evidence-kind.js';

// A reply acknowledges the latest incoming message in its account/channel/need thread.
export const messageTime = message => Date.parse(message.receivedAt || message.sentAt || message.createdAt) || 0;
export const threadKey = message => JSON.stringify([message.accountId || '', message.channel || '', message.opportunityId || '', message.threadId || '', message.intake?.entryId||'']);
export function replyBeforeInquiry(sent, incoming) {
  return sent.status==='sent_manual' && incoming?.direction==='inbound' && sent.replyTo===incoming.id &&
    messageTime(sent)<messageTime(incoming);
}

// A response in the same recorded minute may have preceded the send.
export function latestSendTime(message, at=messageTime(message)) {
  return message.sentPrecision==='minute' ? Math.floor(at/60000)*60000+59999 : at;
}

// Edits in a closed stage do not renew the date of the conversion.
export function currentStageEvent(target) {
  const stages=(target.events||[]).filter(e=>isRealEvidence(e)&&e.stage);
  return stages[stages.findLastIndex(e=>e.stage!==target.stage)+1];
}

// datetime-local omits zero seconds. A confirmed reply in that same minute
// cannot predate the message it answers. Never round an earlier minute up.
export function confirmedSentAt(value, incoming, precision) {
  const sent=typeof value==='string' ? Date.parse(value) : NaN;
  const received=incoming ? messageTime(incoming) : 0;
  const unit=precision==='minute' && sent%60000===0 ? 60000 : 1000;
  if(!Number.isFinite(sent) || sent<Math.floor(received/unit)*unit || Math.max(sent,received)>Date.now())
    throw new Error('回复时间必须在收到消息后且不能在未来');
  return new Date(Math.max(sent,received)).toISOString();
}

export function unansweredMessages(messages = []) {
  const latest = new Map();
  const real=messages.filter(isRealEvidence);
  for (const message of real.filter(m => m.direction === 'inbound').sort((a,b) => messageTime(a)-messageTime(b))) latest.set(threadKey(message), message);
  return [...latest.values()].filter(incoming => !real.some(message =>
    ['sent_manual','sent_platform'].includes(message.status) && message.replyTo === incoming.id && messageTime(message) >= messageTime(incoming)));
}

// Older records may only have the flag; once messages exist, their actual
// thread state is authoritative and an old flag must not revive a reply.
export function leadNeedsReply(lead = {}) {
  const messages=(lead.messages || []).filter(isRealEvidence);
  return messages.some(m=>m.direction==='inbound') ? unansweredMessages(messages).length>0 : Boolean(lead.needsReply);
}

export function followupLocalTime(value, seconds=false) {
  const date=new Date(value);
  return value && Number.isFinite(date.getTime()) ? new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,seconds?19:16) : '';
}

// Keep dates and local live-show plans as entered. Convert only instants,
// while the submitting browser still knows its time zone and DST offset.
export function interactionFormData(form) {
  const data=new FormData(form);
  for(const input of form.querySelectorAll('input[type="datetime-local"]:enabled')) {
    const {name,value}=input;
    if(!value || !['publishedAt','receivedAt','sentAt','nextAt','observedAt','priceExpiresAt','expiresAt'].includes(name))continue;
    if(name==='sentAt' && value.length===16)data.set('sentPrecision','minute');
    data.set(name,new Date(value).toISOString());
  }
  return data;
}
