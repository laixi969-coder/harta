import { isRealEvidence } from './evidence-kind.js';
import { contactIdentity, verifiedLeadSignal } from './contact-boundaries.js';

export function publicationPrecedes(publishedAt, interactionAt) {
  return Date.parse(publishedAt) <= Date.parse(interactionAt);
}
export const commentTime = s => s.publishedAt || s.collectedAt || s.review?.at;

// Count locally recorded evidence only; manual inquiries and imported comments
// can describe the same interaction and must not be added together.
export function publicationAttributionCounts(publicationId, customerId, leads=[], signals=[], works=null, publishedAt) {
  const realLeads=leads.filter(l=>l.customerId===customerId && isRealEvidence(l));
  const people=new Map(realLeads.map(l=>[l.id,contactIdentity(l)]));
  const valid=at=>publishedAt===undefined || publicationPrecedes(publishedAt,at);
  const messages=realLeads.flatMap(l=>(l.messages||[]).filter(m=>isRealEvidence(m)&&m.direction==='inbound'&&m.publicationId===publicationId&&valid(m.receivedAt)).map(()=>people.get(l.id)));
  const workIds=works && new Set(works.filter(w=>w.customerId===customerId&&isRealEvidence(w)).map(w=>w.id));
  const comments=signals.filter(s=>s.customerId===customerId && people.has(s.leadId) && s.sourceType!=='request_post' &&
    verifiedLeadSignal(s,workIds) && s.publicationAttribution?.publicationId===publicationId && valid(commentTime(s)));
  return {messages:messages.length,contacts:new Set(messages).size,comments:comments.length,commentContacts:new Set(comments.map(s=>people.get(s.leadId))).size};
}
