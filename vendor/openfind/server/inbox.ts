import { Router } from 'express';
import { refusal } from '../../../js/contact-boundaries.js';
import { isRealEvidence } from '../../../js/evidence-kind.js';
import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import type { InboxThread, ReplyDraft, NativeInbox, InboxMessage } from '../shared/messages.ts';
import type { Platform, Lead, Comment, Note } from '../shared/types.ts';
import type { SalesCase, SalesProfile } from '../shared/sales.ts';
import { emptySalesProfile } from '../shared/sales.ts';
import { get, put, all, configGet } from './store.ts';
import { browserCall } from './platforms/client.ts';
import { douyinPeer } from './platforms/message-identity.ts';
import { transcriptHash, threadHash } from './message-hash.ts';
import { suggestPrivateReply } from './llm.ts';
import { intentScore } from './domain.ts';
import { readCase, restricted } from './sales.ts';
import { protectionStatus } from './protection.ts';
export const inboxTransport = {
  call: (body: unknown, signal?: AbortSignal) => browserCall<NativeInbox>('/messaging', body, signal),
};
const platformSchema = z.enum(['xiaohongshu', 'douyin']);
const router = Router();
const locks = new Set<Platform>();
const draftHash = (t: InboxThread) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        threadHash(t),
        configGet('sales:profile'),
        configGet('llm:revision'),
        'reply-policy-2',
      ]),
    )
    .digest('hex');
function thread(id: string) {
  const t = get<InboxThread>('inboxThreads', id);
  if (!t) throw new Error('会话不存在');
  return t;
}
const stableId = (p: Platform, a: string, id: string) =>
  createHash('sha256')
    .update(JSON.stringify([p, a, id]))
    .digest('hex');
export const isSystemGreeting = (m: InboxMessage) =>
  /^(我们已相互关注，开始聊天吧|我们已互相关注|你们已互相关注|你们已成为好友)/.test(m.text);
function assertContact(t: InboxThread) {
  if (t.leadId && !get<Lead>('leads', t.leadId))
    throw new Error('关联原线索已删除，请解除关联后继续');
  if (t.stopped || (t.leadId && readCase(t.leadId).stopped))
    throw new Error('已停止联系，不能生成或发送');
  if (t.leadId && restricted(t.leadId)) throw new Error('敏感主题线索不用于个人营销联系');
}
function peerRefused(messages: InboxMessage[]) {
  return messages.some(m => m.direction === 'incoming' && refusal(m.text));
}

// The merchant may link the conversation before or after reading it.
function syncLinkedMessages(t: InboxThread) {
  if (!t.leadId) return;
  const lead = get<Lead>('leads', t.leadId);
  if (!lead || lead.source !== 'live' || (lead.platform || 'xiaohongshu') !== t.platform ||
      lead.authorId !== (t.peerId || t.nativeId)) return;
  const record = readCase(t.leadId);
  const seen = new Map(record.events.map(e => [e.id,e]));
  let previousIncomingId = '', enriched = false;
  const at = new Date().toISOString();
  const additions = t.messages.flatMap(m => {
    const id = `im:${t.id}:${m.nativeId}`;
    if (!m.nativeId || isSystemGreeting(m) || m.kind !== 'text' || !m.text.trim()) return [];
    const old = seen.get(id);
    if (m.direction === 'incoming') previousIncomingId = m.nativeId;
    if (old) {
      const pm = old.platformMessage;
      if (!pm || old.kind !== m.direction || old.content !== m.text || pm.platform !== t.platform ||
          pm.threadId !== t.id || pm.accountId !== t.accountId || pm.messageId !== m.nativeId)
        throw new Error('同一平台消息编号对应的内容或身份冲突，请核实原会话');
      if (!pm.occurredAt && m.occurredAt) {
        pm.occurredAt = m.occurredAt;
        enriched = true;
      }
      if (m.direction === 'outgoing' && previousIncomingId && !pm.previousIncomingId) {
        pm.previousIncomingId = previousIncomingId;
        enriched = true;
      }
      return [];
    }
    const event = {
      id, kind: m.direction, channel: 'message' as const, content: m.text, createdAt: at,
      platformMessage: {
        platform: t.platform, accountId: t.accountId, threadId: t.id,
        messageId: m.nativeId, timeLabel: m.timeLabel, occurredAt: m.occurredAt,
        ...(m.direction === 'outgoing' ? { previousIncomingId } : {}),
      },
    };
    seen.set(id,event);
    return [event];
  });
  if (!additions.length && !enriched && (!t.peerOptedOut || record.stopped)) return;
  // The virtualized list can contain only a new reply on a later visit.
  // Compare verified clocks in the same thread, never the order of imports.
  const events = [...record.events, ...additions];
  let stage = record.stage;
  if (!record.stopped && ['new','contacted'].includes(stage) && lead.commentId && !restricted(lead.id)) {
    let sentAt = Infinity, receivedAt = 0;
    for (const e of events) {
      const pm = e.platformMessage;
      if (pm?.threadId !== t.id || pm.accountId !== t.accountId || pm.platform !== t.platform ||
          !pm.occurredAt || !isRealEvidence(e) || !isRealEvidence(pm)) continue;
      const when = Date.parse(pm.occurredAt);
      if (!(when >= Date.UTC(2016, 0, 1) && when <= Date.parse(e.createdAt) && when <= Date.parse(at)) ||
          new Date(when).toISOString() !== pm.occurredAt) continue;
      if (e.kind === 'outgoing') sentAt = Math.min(sentAt, when);
      if (e.kind === 'incoming') receivedAt = Math.max(receivedAt, when);
    }
    if (Number.isFinite(sentAt)) stage = receivedAt > sentAt ? 'replied' : 'contacted';
  }
  put<SalesCase>('salesCases', {
    ...record, stage, events,
    revision: record.revision + 1, updatedAt: at,
    ...(t.peerOptedOut ? {
      stopped: true, nextFollowUp: '', nextAction: '停止主动联系',
      stage: record.stage === 'won' ? 'won' : 'lost',
    } : {}),
  });
}
export function mergeNative(data: NativeInbox, matchedLeadId?: string): InboxThread[] {
  if (!data.accountId) throw new Error('没有可验证的登录身份');
  if (new Set(data.threads.map(r => r.nativeId)).size !== data.threads.length ||
      data.threads.some(r => !r.nativeId)) throw new Error('平台会话标识缺失或重复');
  const messages = data.selected?.messages;
  if (messages && (new Set(messages.map(m => m.nativeId)).size !== messages.length ||
      messages.some(m => !m.nativeId || !['incoming', 'outgoing'].includes(m.direction))))
    throw new Error('平台消息标识或方向不明确，暂停同步');
  const updates = data.threads.map((row, position) => {
    const id = stableId(data.platform, data.accountId, row.nativeId);
    const old = get<InboxThread>('inboxThreads', id);
    const selected = data.selected?.nativeId === row.nativeId ? data.selected.messages : undefined;
    const messages = selected || old?.messages || [];
    const link = selected && matchedLeadId && !old?.leadId;
    const changed = selected && transcriptHash(messages) !== transcriptHash(old?.messages || []);
    if (old?.peerId && row.peerId && old.peerId !== row.peerId)
      throw new Error('平台会话用户身份变化，请重新核实');
    const peerOptedOut = !!old?.peerOptedOut || peerRefused(old?.messages || []) || peerRefused(messages);
    const next: InboxThread = {
      ...old,
      id,
      platform: data.platform,
      accountId: data.accountId,
      accountName: data.accountName,
      nativeId: row.nativeId,
      peerId: row.peerId || old?.peerId,
      name: row.name,
      preview: row.preview,
      timeLabel: row.timeLabel,
      position,
      messages,
      ...(link ? { leadId: matchedLeadId, matchedByPeerId: true } : {}),
      ...(selected ? { messagesReadAt: new Date().toISOString() } : {}),
      revision: (old?.revision || 0) + (changed || link ? 1 : 0),
      watching: false,
      autoSuggest: false,
      peerOptedOut,
      stopped: old?.stopped || peerOptedOut,
      syncedAt: new Date().toISOString(),
      error: selected ? '' : old?.error || '',
    };
    return { next, selected, invalidate: changed || link };
  });
  // Verify all identities and any historical receipt before changing the list.
  const selected = updates.find(u => u.selected);
  if (selected) syncLinkedMessages(selected.next);
  return updates.map(({next, invalidate}) => {
    put('inboxThreads', next);
    if (invalidate) {
      for (const d of all<ReplyDraft>('replyDrafts').filter(
        (d) => d.threadId === next.id && d.status === 'pending',
      ))
        put('replyDrafts', { ...d, status: 'stale' });
    }
    return next;
  });
}
function assertAvailable(platform: Platform) {
  if (protectionStatus(platform).paused) throw new Error('平台保护暂停，请先在设置处理验证或异常');
}

async function readThread(t: InboxThread, automatic = false, signal?: AbortSignal) {
  assertAvailable(t.platform);
  const result = await inboxTransport.call({
    platform: t.platform, operation: 'read', accountId: t.accountId, nativeId: t.nativeId,
    peerId: t.peerId, refresh: !automatic,
  }, signal);
  signal?.throwIfAborted();
  const row = result.threads.find(r => r.nativeId === t.nativeId);
  if (result.platform !== t.platform || result.accountId !== t.accountId || result.selected?.nativeId !== t.nativeId ||
      !row || (t.peerId && row.peerId !== t.peerId) || thread(t.id).revision !== t.revision)
    throw new Error('平台身份或会话变化，请重新核实');
  return result;
}

// A list refresh alone never opens a private conversation. Each opted-in
// foreground batch is pinned to the selected operator account.
function matchedLead(t: InboxThread, leads: Lead[]) {
  if (!t.peerId || !/^MS4w[\w-]+$/.test(t.peerId) || t.explicitlyUnlinked || t.stopped) return;
  const peers = leads.filter(l => isRealEvidence(l) && l.source === 'live' && l.platform === 'douyin' && l.authorId === t.peerId);
  const lead = t.leadId && !t.matchedByPeerId
    ? peers.find(l => l.id === t.leadId)
    : peers.length === 1 ? peers[0] : undefined;
  if (!lead?.commentId || !lead.noteId || (t.leadId && t.leadId !== lead.id) || lead.status === 'archived') return;
  const comment = get<Comment>('comments', lead.commentId), note = get<Note>('notes', lead.noteId);
  if (!comment || !note || !isRealEvidence(comment) || !isRealEvidence(note) ||
      comment.source !== 'live' || note.source !== 'live' || note.platform !== t.platform ||
      comment.platform !== t.platform || comment.noteId !== note.id || comment.authorId !== t.peerId ||
      note.authorId === t.peerId || lead.assessment?.stage === 'restricted' ||
      restricted(lead.id) || readCase(lead.id).stopped) return;
  return lead.id;
}

async function syncMatches(rows: InboxThread[], signal: AbortSignal) {
  const leads = all<Lead>('leads');
  const queue = rows.flatMap(t => {
    douyinPeer(t.nativeId, t.accountId);
    if (rows.some(other => other !== t && other.peerId === t.peerId)) return [];
    const id = matchedLead(t, leads);
    return id ? [{t, id}] : [];
  }).sort((a,b) => (a.t.messagesReadAt || '').localeCompare(b.t.messagesReadAt || ''));
  let read = 0, linked = 0;
  for (const {t,id} of queue.slice(0, 5)) {
    signal.throwIfAborted();
    // The lead may have been archived, manually unlinked or made ambiguous
    // while a different tab was waiting for the official conversation.
    if (thread(t.id).revision !== t.revision || matchedLead(t, all<Lead>('leads')) !== id) continue;
    try {
      const result = await readThread(t, true, signal);
      if (matchedLead(t, all<Lead>('leads')) !== id ||
          result.threads.filter(r => r.peerId === t.peerId).length !== 1)
        throw new Error('关联线索已变化，请重新核实');
      mergeNative(result, id);
      read++;
      if (!t.leadId) linked++;
    } catch (e) {
      throw new Error('已读取 ' + read + ' 个会话，本次同步暂停。' + (e as Error).message);
    }
  }
  return { read, linked, remaining: queue.length - read };
}

const syncSchema = z.union([
  z.object({ threadId: z.string().min(1) }).strict(),
  z.object({ accountId: z.string().regex(/^[1-9]\d{0,31}$/), matchLeads: z.boolean().optional() }).strict(),
]);
async function syncInbox(input: z.infer<typeof syncSchema>, signal: AbortSignal) {
  const platform = 'douyin';
  if (locks.has(platform)) throw new Error('该平台私信操作进行中，请稍后');
  assertAvailable(platform);
  locks.add(platform);
  try {
    if ('threadId' in input) {
      const t = thread(input.threadId);
      if (t.platform !== platform) throw new Error('平台与会话不符');
      return mergeNative(await readThread(t, false, signal));
    }
    const result = await inboxTransport.call({ platform, operation: 'list', refresh: true, accountId: input.accountId }, signal);
    signal.throwIfAborted();
    if (result.platform !== platform || result.accountId !== input.accountId || result.selected)
      throw new Error('抖音账号或会话已变化，请重新连接');
    for (const row of result.threads) douyinPeer(row.nativeId, input.accountId);
    const rows = mergeNative(result);
    return input.matchLeads ? await syncMatches(rows, signal) : { listed: rows.length };
  } finally {
    locks.delete(platform);
  }
}
function draftView(t: InboxThread, d: ReplyDraft) {
  return d.status === 'pending' && d.contextHash !== draftHash(t)
    ? { ...d, status: 'stale' as const }
    : d;
}
router.get('/inbox', (_req, res) =>
  res.json({
    threads: all<InboxThread>('inboxThreads')
      .map((t) => ({ ...t, suggestionGenerating: suggesting.has(t.id) }))
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    drafts: all<ReplyDraft>('replyDrafts').map((d) => draftView(thread(d.threadId), d)),
  }),
);
router.post('/inbox/:platform/sync', async (req, res) => {
  const platform = platformSchema.parse(req.params.platform);
  if (platform === 'xiaohongshu') {
    res.status(410).json({error:'小红书浏览器读取已停用，请通过授权渠道回传'});
    return;
  }
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  res.json(await syncInbox(syncSchema.parse(req.body), abort.signal));
});
router.put('/inbox/threads/:id', async (req, res) => {
  const input = z
    .object({
      revision: z.number().int(),
      watching: z.boolean(),
      autoSuggest: z.boolean(),
      leadId: z.string().optional(),
      stopped: z.boolean(),
    })
    .strict()
    .parse(req.body);
  if (input.watching || input.autoSuggest) {
    res.status(410).json({ error: '自动托管已取消，请手动同步或生成草稿。' });
    return;
  }
  const t = thread(String(req.params.id));
  if (input.revision !== t.revision) {
    res.status(409).json({ error: '会话已变化，请刷新后设置' });
    return;
  }
  if (input.leadId) {
    const lead = get<Lead>('leads', input.leadId);
    if (
      !lead ||
      lead.source !== 'live' ||
      (lead.platform || 'xiaohongshu') !== t.platform ||
      lead.authorId !== (t.peerId || t.nativeId)
    )
      throw new Error('只能关联同平台且用户标识完全一致的真实线索，昵称匹配无效');
  }
  const peerOptedOut = !!t.peerOptedOut || peerRefused(t.messages);
  const next = {
    ...t,
    ...input,
    peerOptedOut,
    stopped: input.stopped || peerOptedOut,
    leadId: input.leadId === undefined ? t.leadId : input.leadId || undefined,
    ...(input.leadId !== undefined && input.leadId !== t.leadId
      ? { explicitlyUnlinked: !input.leadId, matchedByPeerId: false } : {}),
    revision: t.revision + 1,
  };
  syncLinkedMessages(next);
  put('inboxThreads', next);
  res.json(next);
});
async function generateSuggestionInternal(id: string) {
  const t = thread(id);
  assertContact(t);
  const messages = t.messages.filter((m) => m.kind === 'text' && !isSystemGreeting(m));
  if (!messages.length || messages.at(-1)?.direction !== 'incoming')
    throw new Error('尚无新的真实来信，不能生成客户回复建议');
  const originalComment = t.leadId ? get<Lead>('leads', t.leadId)?.content || '' : '';
  if (
    intentScore('', '', originalComment + '\n' + messages.map((m) => m.text).join('\n')).stage ===
    'restricted'
  )
    throw new Error('该会话含敏感主题，保留人工处理，不发送给模型');
  const hash = draftHash(t);
  const profile: SalesProfile = JSON.parse(
    configGet('sales:profile', JSON.stringify(emptySalesProfile)),
  );
  const result = await suggestPrivateReply({ originalComment, profile: { ...profile }, messages });
  const latest = thread(id);
  assertContact(latest);
  if (draftHash(latest) !== hash) throw new Error('生成期间会话已变化，请重新生成');
  const draft: ReplyDraft = {
    id: randomUUID(),
    threadId: id,
    contextHash: hash,
    ...result,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  put('replyDrafts', draft);
  return draft;
}
const suggesting = new Set<string>();
export async function generateSuggestion(id: string) {
  if (suggesting.has(id)) throw new Error('该会话正在生成建议，请等待');
  suggesting.add(id);
  try {
    const result = await generateSuggestionInternal(id);
    put('inboxThreads', { ...thread(id), suggestionError: '' });
    return result;
  } catch (e) {
    put('inboxThreads', { ...thread(id), suggestionError: (e as Error).message });
    throw e;
  } finally {
    suggesting.delete(id);
  }
}
router.post('/inbox/threads/:id/suggest', async (req, res) => {
  if (req.body.confirmContextToModel !== true)
    throw new Error('请确认将脱敏聊天上下文发往所配置的模型服务');
  res.json(await generateSuggestion(String(req.params.id)));
});
router.post('/inbox/threads/:id/drafts', (req, res) => {
  const t = thread(String(req.params.id));
  assertContact(t);
  const input = z
    .object({ text: z.string().trim().min(1).max(1000), revision: z.number().int() })
    .strict()
    .parse(req.body);
  if (input.revision !== t.revision) throw new Error('会话已变化，请刷新后保存草稿');
  const draft: ReplyDraft = {
    id: randomUUID(),
    threadId: t.id,
    contextHash: draftHash(t),
    text: input.text,
    rationale: '人工编写；尚未发送',
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  put('replyDrafts', draft);
  res.json(draft);
});
router.post('/inbox/drafts/:id/send', (_req, res) => {
  res.status(410).json({ error: '平台发送已取消，请复制草稿后自行到官方平台发送。' });
});
router.post('/inbox/drafts/:id/reconcile', async (req, res) => {
  const d = get<ReplyDraft>('replyDrafts', String(req.params.id));
  if (!d || d.status !== 'unknown' || !d.beforeMessageIds)
    throw new Error('此草稿没有可核对的发送记录');
  const t = thread(d.threadId);
  if (locks.has(t.platform)) throw new Error('平台操作进行中，请稍后');
  locks.add(t.platform);
  try {
    const data = await inboxTransport.call({
      platform: t.platform,
      operation: 'read',
      accountId: t.accountId,
      nativeId: t.nativeId,
      refresh: true,
    });
    if (
      data.platform !== t.platform ||
      data.accountId !== t.accountId ||
      data.selected?.nativeId !== t.nativeId ||
      !data.threads.some((r) => r.nativeId === t.nativeId)
    )
      throw new Error('平台身份或会话变化');
    mergeNative(data);
    const matches = data.selected.messages.filter(
      (m) =>
        m.direction === 'outgoing' &&
        m.text === d.text &&
        !d.beforeMessageIds!.includes(m.nativeId),
    );
    if (matches.length !== 1) throw new Error('刷新官方会话后仍无法唯一核对，保持锁定，未重发');
    put('replyDrafts', { ...d, status: 'sent', sentMessageId: matches[0].nativeId });
    res.json({ ok: true, messageId: matches[0].nativeId });
  } finally {
    locks.delete(t.platform);
  }
});
for (const d of all<ReplyDraft>('replyDrafts').filter((d) => d.status === 'sending'))
  put('replyDrafts', { ...d, status: 'unknown' });
// Compatibility for old callers: background platform access is permanently disabled.
export async function pollInbox() {}
for (const t of all<InboxThread>('inboxThreads')) {
  if (t.watching || t.autoSuggest)
    put('inboxThreads', { ...t, watching: false, autoSuggest: false });
}
export default router;
