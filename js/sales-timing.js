import {activeReceipts} from './channel-receipts.js';
import { demandLanguage } from './demand-rules.js';
import { salesAdvice } from './sales-advice.js';
import { conversationHold, refusedContact } from './contact-boundaries.js';
import { customerVoice } from './customer-voice.js';
import { currentStageEvent, latestSendTime, messageTime, threadKey, unansweredMessages } from './conversation-state.js';
import { isRealEvidence } from './evidence-kind.js';
import { careRequest, supplierLanguage } from './service-intent.js';

const day=86400000;
export const deferredRequest=text=>/(?:过几天|改天|下周|下个?月|明天|到时|之后|晚点|稍后|再过.{1,4}天).{0,8}(?:联系|找我|聊|提醒|回访)|(?:再联系我|再来找我)/.test(customerVoice(text).own);
export const waitForCustomer=text=>/(?:有需要|需要时|想好|考虑好|确定了|决定好了).{0,6}(?:我|我们)?(?:自己|主动)?(?:会|再)?(?:找|联系|通知)[你您]|等我(?:通知|消息|回复)/.test(customerVoice(text).own);

export const acknowledgement=text=>/^(?:好的?|好哒|谢谢你?|感谢|收到(?:了)?|了解了|知道了|明白了|嗯|多谢|辛苦了|OK)+$/i.test(text.replace(/[，,。！!~～\s]/g,''));
export const supplyHold='原话可能来自供给方，先核对交易方向，停止营销';
export function requestHold(text){
  const {own,conditional}=customerVoice(text);
  if(supplierLanguage(own))return supplyHold;
  const hold=conversationHold(own);
  if(hold==='service')return '涉及人工服务或售后，请由人工处理';
  if(hold==='paused'||(!conditional && /(?:^|[，,。\s])(?:谢谢[，, ]*)?(?:我们?)?(?:真?不用了|先不做了|不打算买(?:这款)?了?)(?:$|[，,。！!\s])/.test(own)))
    return '本次需求暂缓跟进，停止劝购，保留其他需求';
  return '';
}

// Only actual sends consume the contact budget. A genuine new question can
// be answered immediately, even when a reminder is scheduled for later.
export function salesTiming({lead,op,evidence=[],messages=lead.messages||[],at=Date.now()}){
  const hold=reason=>({phase:'hold',reason});
  const target=op||lead;
  if(lead.doNotContact||refusedContact(lead,evidence,messages))return hold('对方已拒绝联系，请停止营销');
  if(lead.route==='无法联系')return hold('当前无法联系，先核实渠道');
  if(lead.manualTakeover||op?.manualTakeover)return hold('已由人工接管，请先核对会话');
  if(['已成交','已结束'].includes(target.stage))return hold('本次需求已结束；新购买意向请另建需求');
  if(lead.stage==='暂不跟进')return hold('已暂缓跟进，有新需求时先核实并恢复跟进');
  if(target.qualification?.fit==='no'&&!target.qualification.cleared)return hold('本次需求已确认不适配，停止推荐，条件变化后再复核');
  const history=messages.filter(m=>isRealEvidence(m)&&(m.opportunityId||'')===(op?.id||'')&&
    (m.direction==='inbound'||['sent_manual','sent_platform'].includes(m.status))).sort((a,b)=>messageTime(a)-messageTime(b));
  const incoming=history.filter(m=>m.direction==='inbound');
  const latest=incoming.at(-1);
  if(latest && (typeof latest.text!=='string'||!latest.text.trim()))return hold('来信缺少原文，先核实会话');
  const text=incoming.findLast(m=>typeof m.text==='string'&&m.text&&!acknowledgement(m.text))?.text || evidence.map(e=>e.text).join('\n');
  if(careRequest(text)||evidence.some(e=>careRequest(e.text,e.video)))return hold('涉及诊疗求助，请由人工处理，停止营销');
  const pause=requestHold(text);
  if(pause)return hold(pause);
  const {own}=customerVoice(text);
  if(waitForCustomer(own))
    return hold('客户表示会主动联系，等待对方发来新需求');
  const sends=history.filter(m=>m.direction==='outbound');
  const last=sends.at(-1);
  const nextAt=Date.parse(target.nextAt);
  if(last && (!Date.parse(last.sentAt)||Date.parse(last.sentAt)>at))return hold('请先核对实际发送时间');
  if(last && latest && (!Date.parse(latest.receivedAt)||Date.parse(latest.receivedAt)>at))return hold('请先核对实际来信时间');
  const reply=latest && (!last || messageTime(latest)>latestSendTime(last));
  if(reply)return {phase:'reply',message:latest};
  if(latest && acknowledgement(latest.text))return hold('客户已结束本轮交流，等待新的问题');
  if(latest && /(?:先看看|只是看看|先了解一下|考虑一下|考虑考虑|再看看|暂时不买|先不买|暂时没预算|暂时不需要)/.test(own) && !nextAt)
    return hold('客户希望先考虑，等客户回复或约定回访时间');
  if(deferredRequest(own) && !(nextAt>messageTime(latest||{})))return hold('客户指定了回访时间，请先核对并登记约定时间');
  if(target.qualification?.commitment==='appointment'||activeReceipts(target,'booked',at).length)return hold('已有确认预约，按约接待，不重复邀约');
  if(last){
    const unanswered=sends.filter(m=>!latest||latestSendTime(m)>=messageTime(latest));
    if(unanswered.length>=2)return hold('已联系并跟进一次，等待客户回复后再继续');
    if(latest && threadKey(latest)!==threadKey(last))return hold('有其他会话的来信，请先核实原会话');
  }
  if(nextAt>at)return {phase:'wait',dueAt:nextAt,reason:'尚未到约定的跟进时间'};
  if(!last)return {phase:'opening'};
  const through=latestSendTime(last);
  if(at<through+day)return {phase:'wait',dueAt:through+day,reason:'上一条联系未满 24 小时，等待回复后再继续'};
  // Match the reporting window. A dated plan supersedes the default review
  // window, but cannot grant an unlimited license to chase a silent buyer.
  const dueAt=Math.max(through+day,nextAt||0);
  if(at>Math.max(through,nextAt||0)+7*day)return hold('沟通记录已过期，先核实是否仍有需求');
  return {phase:'followup',last,dueAt};
}

// Project the same state onto the work list, the editor and the write boundary.
export function outreachMoment(lead,scope,at=Date.now(),guidance){
  const op=scope.opportunity;
  const evidence=scope.sources.filter(s=>s.key.startsWith('signal:')).map(s=>({text:s.text,publishedAt:s.at}));
  const timing=salesTiming({lead,op,evidence,at});
  if(timing.phase!=='followup')return timing;
  const {last}=timing;
  if(!last.id||!last.accountId||!['私信','评论','其他'].includes(last.channel)||scope.review||
     (lead.messages||[]).some(m=>isRealEvidence(m)&&(m.opportunityId||'')===scope.scopeId && !m.stale && ['draft','copied'].includes(m.status)))
    return {phase:'hold',reason:'先核对当前需求和已有沟通记录'};
  const source=scope.sources.find(s=>s.key.startsWith('message:'))||evidence[0];
  const advice=salesAdvice(source?.text||'',evidence.map(s=>s.text));
  if(!advice || repeatsTouch(advice.extra,last.text))return {phase:'hold',reason:'没有新的补充信息，等待客户回复'};
  // A historical preference can defer a reminder. It must never block
  // recording an actual send, advance a deadline or override a promise.
  const target=op||lead;
  const hint=!target.nextAt && !target.nextStep && guidance?.(lead.id,scope.scopeId,last);
  if(hint){
    const days=hint.choice==='late'?2:1;
    if(at<Date.parse(last.sentAt)+(days+1)*day)return {...timing,advice,
      suggestedAt:latestSendTime(last)+days*day,suggestion:'建议首发后 '+hint.label+' 补充一次 · '+hint.reason};
  }
  return {...timing,advice};
}

export function repeatsTouch(a,b){
  const clean=t=>String(t||'').normalize('NFKC').replace(/[\p{P}\s]/gu,'').toLowerCase();
  return clean(a)===clean(b);
}

// A past loss is not a reason to solicit. Only the customer's new, timed
// question can surface a review, and the operator still decides whether to reopen.
export function renewedInquiry(lead,scope,at=Date.now()){
  const target=scope.opportunity||lead;
  if(!['暂不跟进','已结束'].includes(target.stage)||!['paused','closed'].includes(scope.code)||
    lead.doNotContact||lead.route==='无法联系'||(scope.opportunity&&lead.stage==='暂不跟进')||
    (scope.assessment?.fit==='no'&&!scope.assessment.cleared))return;
  const closed=Date.parse(currentStageEvent(target)?.at);
  const latest=unansweredMessages(lead.messages).filter(m=>(m.opportunityId||'')===scope.scopeId).at(-1);
  if(!latest||latest.intake||!(Date.parse(latest.receivedAt)>closed&&Date.parse(latest.receivedAt)<=at))return;
  const d=demandLanguage(latest.text);
  if(!d.demand||d.reported||d.seller||d.resolved||d.conditional||requestHold(latest.text)||
    waitForCustomer(latest.text)||deferredRequest(latest.text)||refusedContact(lead))return;
  return latest;
}
