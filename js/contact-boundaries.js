import { isRealEvidence } from './evidence-kind.js';
import { messageTime } from './conversation-state.js';

export const verifiedRoutes=['私信可用','可公开回复','客户已授权联系'];
export const routes=[...verifiedRoutes,'无法联系','待核实'];

// Consent to a reply does not prove the address works. A real conversation
// or a manual channel check supplies that separate piece of evidence.
export function reachableAt(lead,now=Date.now()){
  if(lead.route==='无法联系')return 0;
  let first=Infinity;
  const record=t=>{if(t>0&&t<=now)first=Math.min(first,t);};
  if(verifiedRoutes.includes(lead.route))record(Date.parse(lead.routeConfirmedAt||lead.createdAt));
  for(const m of lead.messages||[]){
    if(!isRealEvidence(m))continue;
    if(['sent_manual','sent_platform'].includes(m.status))record(messageTime(m)||Date.parse(lead.createdAt));
    else if(m.direction==='inbound'&&!m.intake&&m.channel!=='表单')record(messageTime(m));
  }
  return Number.isFinite(first)?first:0;
}

const refusal = value => /(?:别|不要|不再|停止|禁止|不用).{0,5}(?:联系|打扰|推销|发消息|私信)|(?:不要|别)再发|退订|拉黑/.test(value);

// A new purchasing need does not cancel a contact-wide opt-out.
export function refusedContact(lead, signals = [], messages = lead.messages || []) {
  const restored = Math.max(0, ...(lead.events || []).filter(e => e.type === 'unblock').map(e => Date.parse(e.at) || 0));
  const afterRestore = date => !restored || Date.parse(date) > restored;
  return messages.some(m => isRealEvidence(m) && m.direction === 'inbound' && refusal(m.text) && afterRestore(m.receivedAt || m.createdAt))
    || signals.some(s => isRealEvidence(s) && !s.isAuthorReply && refusal(s.text) && afterRestore(s.publishedAt || s.review?.at || s.collectedAt));
}

export function conversationHold(text = '') {
  if (/转人工|找人工|人工客服|投诉|(?:我要|申请|要求|办理)(?:退款|退货)|(?:退款|退货)(?:流程|进度)|起诉/.test(text)) return 'service';
  if (/不买了|不考虑了|不需要了|不感兴趣/.test(text) && !/(?:还有|有没有|有|换|推荐).{0,6}(?:别的|其他|便宜|款)|现在.{0,6}(?:怎么买|下单)/.test(text)) return 'paused';
  return '';
}

export function verifiedLeadSignal(signal, workIds) {
  return isRealEvidence(signal) && signal.status === 'confirmed' && !signal.isAuthorReply &&
    (!signal.workId || workIds.has(signal.workId)) && (signal.sourceType !== 'search_summary' || Boolean(signal.searchVerification));
}

export const contactIdentity = lead => JSON.stringify(lead.personId ? ['person',lead.personId] : lead.authorId && lead.platform
  ? ['platform',lead.platform,lead.authorId] : ['record',lead.id]);

export function blockedContactIdentities(acquisition,customerId,leads,signals) {
  const scoped = key => (acquisition[key] || []).filter(row=>row.customerId===customerId && isRealEvidence(row));
  if(!signals) {
    const works=new Set(scoped('works').map(w=>w.id));
    signals=new Map(scoped('signals').filter(s=>verifiedLeadSignal(s,works)).map(s=>[s.id,s]));
  }
  const blocked=new Set();
  for(const lead of leads || scoped('leads')) {
    const linked=(lead.signalIds || []).map(id=>signals.get(id)).filter(s=>s && (!s.leadId || s.leadId===lead.id));
    if(lead.doNotContact || refusedContact(lead,linked)) blocked.add(contactIdentity(lead));
  }
  return blocked;
}

export function leadMarketingBlocked(acquisition, lead) {
  const key=contactIdentity(lead);
  const peers=(acquisition.leads || []).filter(l=>l.customerId===lead.customerId && isRealEvidence(l) && contactIdentity(l)===key);
  return blockedContactIdentities(acquisition,lead.customerId,peers.length ? peers : [lead]).has(key);
}
