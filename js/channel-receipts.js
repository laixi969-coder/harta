import {isRealEvidence} from './evidence-kind.js';

export const receiptChannels=['小红书','抖音','企微'];
export const receiptLabels={sent:'已发送',received:'客户来信',booked:'已确认预约',cancelled:'已取消预约',paid:'已支付',refunded:'已全额退款'};
export const receiptColumns={
  type:'回执类型',eventId:'事件编号',accountId:'接待账号ID',externalId:'渠道用户ID',threadId:'会话ID',
  occurredAt:'实际发生时间',consent:'已授权',name:'称呼',text:'消息原文',reference:'预约或订单编号',
  scheduledAt:'预约时间',amountFen:'实付金额分',opportunityId:'购买需求ID'
};

// Cancellations and full refunds are terminal for one reference. Import
// order must not change the result, including when a reversal arrives first.
export function activeReceipts(target,type,now=Date.now()){
  const records=(target.events||[]).filter(isRealEvidence).map(e=>e.receipt)
    .filter(r=>r && Date.parse(r.occurredAt)<=now);
  const reverse=type==='paid'?'refunded':'cancelled';
  const cancelled=new Set(records.filter(r=>r.type===reverse).map(r=>r.referenceKey));
  return records.filter(r=>r.type===type&&!cancelled.has(r.referenceKey))
    .sort((a,b)=>Date.parse(a.occurredAt)-Date.parse(b.occurredAt));
}
