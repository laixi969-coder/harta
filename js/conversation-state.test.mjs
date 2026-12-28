import {describe,it,expect} from 'vitest';
import {leadNeedsReply,unansweredMessages} from './conversation-state.js';

describe('联系人待回复状态',()=>{
 it('有消息记录时按每个账号、渠道和需求的最新会话判断，忽略过期标记',()=>{
  const messages=[{id:'old',direction:'inbound',accountId:'a',channel:'私信',receivedAt:'2026-01-01'},
   {id:'new',direction:'inbound',accountId:'a',channel:'私信',receivedAt:'2026-01-02'},
   {id:'sent',direction:'outbound',status:'sent_manual',replyTo:'new',sentAt:'2026-01-03'}];
  expect(leadNeedsReply({needsReply:true,messages})).toBe(false);
  messages.push({id:'other',direction:'inbound',accountId:'b',channel:'私信',receivedAt:'2026-01-02'});
  expect(leadNeedsReply({needsReply:false,messages})).toBe(true);
 });
 it('没有来信记录的旧数据保留待回复标记，草稿不能视为回复',()=>{
  expect(leadNeedsReply({needsReply:true,messages:[]})).toBe(true);
  expect(leadNeedsReply({needsReply:false,messages:[{id:'x',direction:'inbound'},{status:'copied',replyTo:'x'}]})).toBe(true);
 });
});

describe('平台回执只处理可核对的原会话',()=>{
 const thread={platform:'小红书',accountId:'a',channel:'私信',opportunityId:'op',threadId:'x'};
 const inquiry={...thread,id:'q',direction:'inbound',receivedAt:'2025-01-01T01:00:00Z',createdAt:'2025-01-02T00:00:00Z'};
 const receipt={...thread,id:'s',replyTo:'q',direction:'outbound',status:'sent_platform',sentAt:inquiry.receivedAt,createdAt:'2025-01-03T00:00:00Z'};
 it.each(['openfind_inbox','channel_receipt'])('实发与来信顺序以平台时间为准（%s）',source=>{
  const sent={...receipt,source};
  expect(unansweredMessages([sent,inquiry])).toEqual([]);
  const next={...inquiry,id:'next',receivedAt:'2025-01-01T01:01:00Z'};
  expect(unansweredMessages([next,sent,inquiry])).toEqual([next]);
 });
 it.each([
  {channel:'评论'},{accountId:'b'},{platform:'抖音'},{opportunityId:'other'},{threadId:'y'},{intake:{entryId:'entry'}},
  {sentAt:''},{sentAt:'invalid'},{sentAt:'2025-01-01T00:59:59Z'},{sentAt:'2999-01-01T00:00:00Z'},
  {direction:'unknown'},{demo:true}
 ])('错配或缺失证据不清除待回复 %j',patch=>{
  expect(unansweredMessages([inquiry,{...receipt,...patch}])).toEqual([inquiry]);
 });
 it('来信没有真实时间或消息编号时不能只用同步时间消除待回复',()=>{
  expect(leadNeedsReply({messages:[{...inquiry,receivedAt:''},receipt]})).toBe(true);
  expect(leadNeedsReply({messages:[{...inquiry,id:''},{...receipt,replyTo:''}]})).toBe(true);
 });
});
