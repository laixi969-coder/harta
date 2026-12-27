import { demandScopeMatcher, serviceSubjects } from '../../../js/demand-scope.js';
import { customerVoice } from '../../../js/customer-voice.js';
export interface FitCriteria { serviceArea?: string; needTerms?: string; excludeTerms?: string }
export function businessFit(text: string, criteria: FitCriteria) {
 const terms = (s='') => s.normalize('NFKC').split(/[,，、\n]/).map(v=>v.trim().toLowerCase()).filter(Boolean);
 const normalized=customerVoice(text).own.toLowerCase();
 const excluded=terms(criteria.excludeTerms).find(t=>normalized.includes(t));
 if(excluded)return {eligible:false,reason:'命中业务排除条件：'+excluded};
 const needed=serviceSubjects(terms(criteria.needTerms)),match=needed.find(t=>normalized.includes(t));
 if(needed.length&&!match)return {eligible:false,reason:'未命中本业务需求词，保留原文供人工复核'};
 if(criteria.serviceArea?.trim()){
   const area = demandScopeMatcher({}, {id:'workflow',city:criteria.serviceArea})(normalized);
   if(area.review)return {eligible:false,reason:area.reason};
 }
 return {eligible:true,reason:(match?'需求词：'+match+'；':'')+(criteria.serviceArea?'服务范围 '+criteria.serviceArea+'，实际服务地点需人工核实（不以 IP 属地推断）':'服务地点未限定')};
}
