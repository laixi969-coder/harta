import { careRequest } from './service-intent.js';
import { withoutConditionalDecision } from './demand-rules.js';
import { isRealEvidence } from './evidence-kind.js';
import { messageTime } from './conversation-state.js';

export const verifiedRoutes=['私信可用','可公开回复','客户已授权联系'];
export const routes=[...verifiedRoutes,'无法联系','待核实'];

// Consent to a reply does not prove the address works. A real conversation
// or a manual channel check supplies that separate piece of evidence.
export function reachableAt(lead,now=Date.now()){
  if(lead.route==='无法联系')return 0;
  // A failed channel check invalidates earlier sends as proof of current reachability.
  let failedAt=0;
  for(const e of lead.events||[]){
    if(e.type!=='route'||e.route!=='无法联系'||!isRealEvidence(e))continue;
    const at=Date.parse(e.at);
    if(at<=now)failedAt=Math.max(failedAt,at);
  }
  let first=Infinity;
  const record=t=>{if(t>failedAt&&t<=now)first=Math.min(first,t);};
  if(verifiedRoutes.includes(lead.route))record(Date.parse(lead.routeConfirmedAt||lead.createdAt));
  for(const m of lead.messages||[]){
    if(!isRealEvidence(m))continue;
    if(['sent_manual','sent_platform'].includes(m.status))record(messageTime(m)||Date.parse(lead.createdAt));
    else if(m.direction==='inbound'&&!m.intake&&m.channel!=='表单')record(messageTime(m));
  }
  return Number.isFinite(first)?first:0;
}

// Apply the same contact preference before and after linking a platform thread.
export function refusal(value) {
  const text = String(value ?? '').replace(/特别|分别|区别|识别|差别|类别/g,'');
  return /(?:别|不要|不再|停止|禁止|不用|不需要).{0,5}(?:联系|打扰|推销|发消息|私信)|(?:不要|别)(?:再发|发了)|退订|拉黑/.test(text);
}
const restoredAt = lead => (lead.events || []).reduce((last,e) =>
  e.type==='unblock' && isRealEvidence(e) ? Math.max(last,Date.parse(e.at)||0) : last,0);

// A new purchasing need does not cancel a contact-wide opt-out.
export function refusedContact(lead, signals = [], messages = lead.messages || []) {
  const restored = restoredAt(lead);
  const afterRestore = date => !restored || Date.parse(date) > restored;
  return messages.some(m => isRealEvidence(m) && m.direction === 'inbound' && refusal(m.text) && afterRestore(m.receivedAt || m.createdAt))
    || signals.some(s => isRealEvidence(s) && !s.isAuthorReply && refusal(s.text) && afterRestore(s.publishedAt || s.review?.at || s.collectedAt));
}

export function conversationHold(text = '') {
  if (careRequest(text) || /转人工|找人工|人工客服|投诉|(?:我要|我需要|我想|请帮我|给我|麻烦|申请|要求|办理)(?:办理)?(?:退款|退货|退一下款)|(?:退款|退货)(?:流程|进度|多久到|什么时候到)|起诉/.test(text)
    || /(?:已买|已经买|已下单|已经下单|收到货|买回来).{0,24}(?:怎么安装|不会用|怎么用|坏了|无法|不能用|维修|退货)/.test(text)) return 'service';
  const alternative = /(?:还有|有没有|换|推荐).{0,6}(?:别的|其他|便宜|款)|现在.{0,6}(?:怎么买|下单)/.test(text);
  const declined = /不买了|不考虑了|不需要了|不感兴趣|不订了|先不签|暂不签|暂缓签约|(?:已经|已|决定)(?:选了?|定了?|订了?|找了?|买了?)(?:别家|其他家|另一家)/;
  if (!alternative && declined.test(withoutConditionalDecision(text))) return 'paused';
  return '';
}

export function verifiedLeadSignal(signal, workIds) {
  return isRealEvidence(signal) && signal.status === 'confirmed' && !signal.isAuthorReply &&
    (!signal.workId || workIds===null || workIds.has(signal.workId)) && (signal.sourceType !== 'search_summary' || Boolean(signal.searchVerification));
}

// The service hashes [entryId, externalId]. Linking an entry to a post changes
// its attribution platform, never the issuing channel's customer identifier.
export function channelEntry(lead) {
  if (!/^source:[a-f0-9]{64}$/.test(lead.authorId)) return '';
  return lead.channelEntryId || lead.messages?.find(m => isRealEvidence(m) && m.intake?.kind === 'channel_event')?.intake.entryId || '';
}

export function contactIdentity(lead) {
  if (lead.personId) return JSON.stringify(['person',lead.personId]);
  const entry = channelEntry(lead);
  return JSON.stringify(entry ? ['channel',entry,lead.authorId] : lead.authorId && lead.platform
    ? ['platform',lead.platform,lead.authorId] : ['record',lead.id]);
}

// Excluding a business opportunity is not permission to resume contact.
export function pendingRefusals(acquisition,customerId,now=Date.now()) {
  const works=new Map((acquisition.works||[]).filter(w=>w.customerId===customerId && isRealEvidence(w)).map(w=>[w.id,w]));
  const latest=new Map();
  for (const s of acquisition.signals||[]) {
    if (s.customerId!==customerId || !isRealEvidence(s) || !['pending','excluded'].includes(s.status) || s.isAuthorReply ||
        !s.platform || !s.authorId?.trim() || s.sourceType==='search_summary' || !refusal(s.text)) continue;
    const work=works.get(s.workId);
    if (s.workId ? !work || work.platform!==s.platform || work.authorId===s.authorId :
        s.sourceType!=='manual_import' || !s.url) continue;
    const at=Date.parse(s.publishedAt||s.collectedAt);
    if (!(at>0 && at<=now)) continue;
    const key=contactIdentity({platform:s.platform,authorId:s.authorId});
    latest.set(key,Math.max(latest.get(key)||0,at));
  }
  return latest;
}

export function blockedContactIdentities(acquisition,customerId,leads,signals,refusals=pendingRefusals(acquisition,customerId)) {
  const scoped = key => (acquisition[key] || []).filter(row=>row.customerId===customerId && isRealEvidence(row));
  if(!signals) {
    const works=new Set(scoped('works').map(w=>w.id));
    signals=new Map(scoped('signals').filter(s=>verifiedLeadSignal(s,works)).map(s=>[s.id,s]));
  }
  const blocked=new Set();
  for(const lead of leads || scoped('leads')) {
    const linked=(lead.signalIds || []).map(id=>signals.get(id)).filter(s=>s && (!s.leadId || s.leadId===lead.id));
    const pending=lead.authorId && refusals.get(contactIdentity({platform:lead.platform,authorId:lead.authorId}));
    if(lead.doNotContact || refusedContact(lead,linked) || (pending && pending>restoredAt(lead))) blocked.add(contactIdentity(lead));
  }
  return blocked;
}

export function leadMarketingBlocked(acquisition, lead) {
  const key=contactIdentity(lead);
  const peers=(acquisition.leads || []).filter(l=>l.customerId===lead.customerId && isRealEvidence(l) && contactIdentity(l)===key);
  return blockedContactIdentities(acquisition,lead.customerId,peers.length ? peers : [lead]).has(key);
}
