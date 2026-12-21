import {unansweredMessages,messageTime} from '../js/conversation-state.js';
import {randomUUID} from 'node:crypto';
import {readWorkspace,writeWorkspace} from './workspace.mjs';
import {isRealEvidence} from '../js/evidence-kind.js';
import {acquisitionReport} from '../js/acquisition-report.js';
import {contactIdentity,leadMarketingBlocked,routes,verifiedRoutes} from '../js/contact-boundaries.js';

const safe=(value,n)=>{
  if(typeof value!=='string'||value.length>n)throw new Error('请核对输入长度');
  return value.trim();
};
function amount(value){
  if(value==='')return null;
  if(typeof value!=='string'||!/^\d{1,8}(?:\.\d{1,2})?$/.test(value))throw new Error('请填写非负金额与用时');
  return Number(value);
}
export function customerOperations(email,input){
  const space=readWorkspace(email),a=space.acquisition,customerId=input.customerId,at=new Date().toISOString();
  if(!space.customers.some(c=>c.id===customerId&&isRealEvidence(c)))throw new Error('请选择真实业务');
  const action=input.action;
  if(action==='spend'){
    const group=acquisitionReport(a,customerId,90).groups.find(x=>x.key===input.sourceKey);
    const cost=amount(input.cost),minutes=amount(input.minutes);
    if(!group || (cost==null&&minutes==null))throw new Error('请选择有效来源，金额或用时至少填一项');
    if(!/^[a-f0-9-]{36}$/.test(input.id))throw new Error('缺少投入编号');
    const spend=a.acquisitionSpend||=[];
    const prior=spend.find(x=>x.id===input.id&&x.customerId===customerId);
    if(prior&&(prior.cost!==cost||prior.minutes!==minutes||prior.sourceKey!==group.key))throw new Error('已登记过这笔投入，请刷新核对');
    if(!prior)spend.push({customerId,id:input.id,sourceKey:group.key,label:group.label,path:group.path,cost,minutes,at});
    return writeWorkspace(email,space);
  }
  const leads=a.leads.filter(l=>l.customerId===customerId&&isRealEvidence(l));
  const lead=leads.find(l=>l.id===input.leadId);
  if(!lead||Number(input.revision)!==(lead.operationRevision||0))throw new Error('客户记录已变化，请刷新后重试');
  const note=safe(input.note||'',500);
  if(action==='link'){
    const peer=leads.find(l=>l.id===input.peerId);
    if(!peer||!note||peer===lead||contactIdentity(lead)===contactIdentity(peer))throw new Error('请选择不同联系人并填写同一人的核实依据');
    const keys=[contactIdentity(lead),contactIdentity(peer)];
    const members=leads.filter(l=>keys.includes(contactIdentity(l)));
    const channels=new Map();
    for(const m of members.filter(m=>m.authorId&&!m.authorId.startsWith('source:'))){
      if(channels.has(m.platform)&&channels.get(m.platform)!==m.authorId)throw new Error('同平台稳定身份冲突');
      channels.set(m.platform,m.authorId);
    }
    const personId=randomUUID();
    for(const m of members){
      m.personId=personId;
      m.operationRevision=(m.operationRevision||0)+1;
      (m.events||=[]).push({type:'linked',id:randomUUID(),at,note,personId});
    }
  }else if(action==='route'){
    if(!routes.includes(input.route))throw new Error('请选择联系条件');
    const owner=safe(input.owner||'',60);
    if(input.route!=='待核实' && !note)throw new Error('请记录实际联系条件或失败原因');
    if(leadMarketingBlocked(a,lead)&&verifiedRoutes.includes(input.route))throw new Error('对方已拒绝联系');
    const routeConfirmedAt=verifiedRoutes.includes(input.route)?
      (verifiedRoutes.includes(lead.route)?lead.routeConfirmedAt||lead.createdAt||at:at):'';
    Object.assign(lead,{owner,route:input.route,routeNote:note,routeConfirmedAt,operationRevision:(lead.operationRevision||0)+1});
    (lead.events||=[]).push({type:'route',at,route:input.route,id:randomUUID(),note:[owner,input.route,note].filter(Boolean).join(' · ')});
  }else if(action==='reply'){
    const m=lead.messages?.find(m=>m.id===input.messageId&&m.direction==='inbound'&&isRealEvidence(m));
    if(!m||!note||input.confirmed!==true||leadMarketingBlocked(a,lead)||!unansweredMessages(lead.messages.filter(isRealEvidence)).includes(m))throw new Error('请核对原消息、联系权限和实际回复依据');
    const text=safe(input.text,3000);
    if(!text||lead.messages.some(r=>r.replyTo===m.id&&['sent_manual','sent_platform'].includes(r.status)))throw new Error('原消息已处理或缺少实际回复');
    const sent=Date.parse(input.sentAt);
    if(!Number.isFinite(sent)||sent<Math.floor(messageTime(m)/1000)*1000||sent>Date.now())throw new Error('回复时间必须在收到消息后且不能在未来');
    lead.messages.push({id:randomUUID(),replyTo:m.id,channel:m.channel,threadId:m.threadId||'',accountId:m.accountId,opportunityId:m.opportunityId||'',
      direction:'outbound',text,status:'sent_manual',createdAt:at,sentAt:new Date(Math.max(sent,messageTime(m))).toISOString(),source:'manual',evidence:note});
    for(const draft of lead.messages.filter(d=>d.replyTo===m.id&&['draft','copied'].includes(d.status))) draft.status='cancelled';
    lead.operationRevision=(lead.operationRevision||0)+1;
    (lead.events||=[]).push({type:'manual-reply',id:randomUUID(),at,note});
  }else throw new Error('未知客户操作');
  lead.updatedAt=at;
  return writeWorkspace(email,space);
}
