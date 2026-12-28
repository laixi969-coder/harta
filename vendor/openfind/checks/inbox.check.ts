import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { NativeInbox, ReplyDraft, InboxMessage } from '../shared/messages.ts';
const dir = mkdtempSync(join(tmpdir(), 'openfind-inbox-'));
process.env.OPENFIND_DATA_DIR = dir;
process.env.NODE_ENV = 'test';
const { app } = await import('../server/index.ts');
const { db, get, put, all } = await import('../server/store.ts');
const { mergeNative, inboxTransport, pollInbox } = await import('../server/inbox.ts');
const { transcriptHash } = await import('../server/message-hash.ts');
const server = app.listen(0, '127.0.0.1');
await new Promise<void>((r) => server.once('listening', r));
const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/api';
async function req(path: string, body?: unknown, method?: string) {
  return fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
}
const msg = (id: string, text = '需要一个蓝色花瓶'): InboxMessage => ({
  nativeId: id,
  direction: 'incoming',
  text,
  timeLabel: '刚刚',
  kind: 'text',
});
const native = (accountId = 'me', messages = [msg('peer.me.1')]): NativeInbox => ({
  platform: 'xiaohongshu',
  accountId,
  accountName: '操作账号',
  threads: [
    { nativeId: 'peer', name: '同名用户', preview: messages.at(-1)?.text || '', timeLabel: '刚刚' },
  ],
  selected: { nativeId: 'peer', messages },
});
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
test('Message sync isolates accounts, preserves official IDs and ignores relative time changes', () => {
  const t = mergeNative(native())[0];
  const duplicate = mergeNative(native())[0];
  assert.equal(t.id, duplicate.id);
  assert.equal(t.revision, duplicate.revision);
  assert.equal(duplicate.messages.length, 1);
  assert.notEqual(mergeNative(native('another'))[0].id, t.id);
  assert.equal(
    transcriptHash([msg('1')]),
    transcriptHash([{ ...msg('1'), timeLabel: '10分钟前' }]),
  );
});
test('Private conversation binding rejects a nickname match without exact platform user identity', async () => {
  const t = mergeNative(native())[0];
  put('leads', {
    id: 'wrong',
    source: 'live',
    platform: 'xiaohongshu',
    authorId: 'different',
    name: '同名用户',
  });
  const r = await req(
    '/inbox/threads/' + t.id,
    { revision: t.revision, watching: false, autoSuggest: false, stopped: false, leadId: 'wrong' },
    'PUT',
  );
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /用户标识/);
});
test('New incoming messages invalidate a pending draft and prevent an external send', async () => {
  const t = mergeNative(native())[0];
  const d = await (
    await req('/inbox/threads/' + t.id + '/drafts', {
      revision: t.revision,
      text: '您想要多大尺寸？',
    })
  ).json();
  mergeNative(native('me', [msg('peer.me.1'), msg('peer.me.2', '已经买好了')]));
  let called = 0;
  inboxTransport.call = async () => {
    called++;
    return native();
  };
  const r = await req('/inbox/drafts/' + d.id + '/send', {
    confirmed: true,
    text: d.text,
    contextHash: d.contextHash,
  });
  assert.equal(r.status, 410);
  assert.equal(called, 0);
  assert.equal(get<ReplyDraft>('replyDrafts', d.id)?.status, 'stale');
});
test('System mutual-follow greeting does not trigger a model reply', async () => {
  const t = mergeNative(
    native('greeting', [msg('peer.greeting.1', '我们已相互关注，开始聊天吧')]),
  )[0];
  const r = await req('/inbox/threads/' + t.id + '/suggest', { confirmContextToModel: true });
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /真实来信/);
});
test('Customer opt-out blocks manual drafts even for an unbound conversation', async () => {
  const t = mergeNative(native('optout', [msg('peer.optout.1', '别再联系我了')]))[0];
  assert.equal(t.stopped, true);
  const r = await req('/inbox/threads/' + t.id + '/drafts', {
    revision: t.revision,
    text: '再看看吧',
  });
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /停止联系/);
});
test('Sending is disabled even with exact confirmation; drafts remain copyable', async () => {
  const t = mergeNative(native('manual-only'))[0];
  const d = await (
    await req('/inbox/threads/' + t.id + '/drafts', {
      revision: t.revision,
      text: '请手动发送这条草稿',
    })
  ).json();
  let calls = 0;
  inboxTransport.call = async () => {
    calls++;
    return native();
  };
  for (let i = 0; i < 2; i++) {
    const r = await req('/inbox/drafts/' + d.id + '/send', {
      confirmed: true,
      text: d.text,
      contextHash: d.contextHash,
    });
    assert.equal(r.status, 410);
  }
  assert.equal(calls, 0);
  assert.equal(get<ReplyDraft>('replyDrafts', d.id)?.status, 'pending');
});
test('Legacy watching cannot poll or re-enable account hosting', async () => {
  const t = mergeNative(native('legacy-watch'))[0];
  put('inboxThreads', { ...t, watching: true, autoSuggest: true });
  let calls = 0;
  inboxTransport.call = async () => {
    calls++;
    return native();
  };
  await pollInbox();
  await pollInbox();
  assert.equal(calls, 0);
  const r = await req(
    '/inbox/threads/' + t.id,
    { revision: t.revision, watching: true, autoSuggest: true, stopped: false },
    'PUT',
  );
  assert.equal(r.status, 410);
  const merged = mergeNative(native('legacy-watch'))[0];
  assert.equal(merged.watching, false);
  assert.equal(merged.autoSuggest, false);
});

test('XHS uses the same participant prefix for both directions; official bubble markers decide sender', async () => {
  const { xhsMessageDirection } = await import('../server/platforms/message-identity.ts');
  assert.equal(xhsMessageDirection('peer.me.101', 'me', 'peer', false, true), 'incoming');
  assert.equal(xhsMessageDirection('peer.me.102', 'me', 'peer', true, false), 'outgoing');
  assert.throws(
    () => xhsMessageDirection('peer.me.103', 'other-account', 'peer', true, false),
    /当前账号/,
  );
  assert.throws(() => xhsMessageDirection('peer.me.104', 'me', 'peer', true, true), /消息方向/);
});
test('Unknown sends can be reconciled by fresh official read without a second submit', async () => {
  const t = mergeNative(native('recover'))[0];
  const d = await (
    await req('/inbox/threads/' + t.id + '/drafts', { revision: t.revision, text: '唯一测试消息' })
  ).json();
  let sends = 0,
    reads = 0;
  inboxTransport.call = async (body: unknown) => {
    const b = body as any;
    if (b.operation === 'send') {
      sends++;
      throw new Error('lost receipt');
    }
    reads++;
    assert.equal(b.refresh, true);
    return native('recover', [
      msg('peer.me.1'),
      { ...msg('peer.recover.2', d.text), direction: 'outgoing' },
    ]);
  };
  const body = { confirmed: true, text: d.text, contextHash: d.contextHash };
  put('replyDrafts', {
    ...d,
    status: 'unknown',
    beforeMessageIds: t.messages.map((m) => m.nativeId),
  });
  assert.equal((await req('/inbox/drafts/' + d.id + '/send', body)).status, 410);
  assert.equal((await req('/inbox/drafts/' + d.id + '/reconcile', {})).status, 200);
  assert.equal(sends, 0);
  assert.equal(reads, 1);
  assert.equal(get<ReplyDraft>('replyDrafts', d.id)?.status, 'sent');
});

test('Explicit model review uses chat context, redacts contacts and never receives platform identities', async () => {
  const http = await import('node:http');
  let payload: any;
  const model = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    payload = JSON.parse(raw);
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                text: '已收到测试回复，谢谢配合。',
                rationale: '根据最后一条测试回复致谢，不判断购买意向。',
              }),
            },
          },
        ],
      }),
    );
  });
  model.listen(0, '127.0.0.1');
  await new Promise<void>((r) => model.once('listening', r));
  const { saveLlmSettings } = await import('../server/llm.ts');
  saveLlmSettings({
    enabled: false,
    baseUrl: 'http://127.0.0.1:' + (model.address() as any).port,
    model: 'test-model',
    maxComments: 100,
    apiKey: 'test-key',
  });
  try {
    const t = mergeNative(
      native('MODEL_ACCOUNT_ID_PRIVATE', [
        msg('peer.MODEL_ACCOUNT_ID_PRIVATE.1', '测试收到，请联系 test@example.com 13800138000'),
      ]),
    )[0];
    const r = await req('/inbox/threads/' + t.id + '/suggest', { confirmContextToModel: true });
    assert.equal(r.status, 200);
    const draft = await r.json();
    assert.equal(draft.status, 'pending');
    assert.equal(draft.text, '已收到测试回复，谢谢配合。');
    const sent = payload.messages.find((m: any) => m.role === 'user').content;
    assert.doesNotMatch(sent, /13800138000|test@example.com|MODEL_ACCOUNT_ID_PRIVATE/);
    assert.match(sent, /测试收到/);
    assert.equal(payload.store, false);
  } finally {
    await new Promise<void>((r) => model.close(() => r()));
  }
});
test('Medical topics are withheld from the model and a suggestion error does not pause inbox sync', async () => {
  const t = mergeNative(
    native('sensitive', [msg('peer.sensitive.1', '我确诊了HPV，想咨询治疗')]),
  )[0];
  const r = await req('/inbox/threads/' + t.id + '/suggest', { confirmContextToModel: true });
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /敏感主题/);
  assert.equal(get<any>('inboxThreads', t.id).error, '');
  assert.match(get<any>('inboxThreads', t.id).suggestionError, /敏感/);
});
test('Exact identity binding can be removed explicitly', async () => {
  const t = mergeNative(native('binding'))[0];
  put('leads', {
    id: 'exact',
    source: 'live',
    platform: 'xiaohongshu',
    authorId: 'peer',
    name: '同名用户',
  });
  const first = await req(
    '/inbox/threads/' + t.id,
    { revision: t.revision, watching: false, autoSuggest: false, stopped: false, leadId: 'exact' },
    'PUT',
  );
  assert.equal(first.status, 200);
  const linked = await first.json();
  const second = await req(
    '/inbox/threads/' + t.id,
    { revision: linked.revision, watching: false, autoSuggest: false, stopped: false, leadId: '' },
    'PUT',
  );
  assert.equal(second.status, 200);
  assert.equal((await second.json()).leadId, undefined);
});

test('Douyin identities require a direct conversation, current account, server ID and matching sender marker', async () => {
  const { douyinPeer, douyinMessageDirection } =
    await import('../server/platforms/message-identity.ts');
  const id = '0:1:123:456';
  assert.equal(douyinPeer(id, '123'), '456');
  assert.equal(douyinPeer(id, '456'), '123');
  assert.throws(() => douyinPeer(id, '789'));
  assert.throws(() => douyinPeer('0:2:123:456', '123'));
  assert.equal(
    douyinMessageDirection(id, '123', id, '456', false, '9999999999999999999'),
    'incoming',
  );
  assert.equal(
    douyinMessageDirection(id, '123', id, '123', true, '9999999999999999998'),
    'outgoing',
  );
  assert.throws(() => douyinMessageDirection(id, '123', id, '456', true, '99'));
  assert.throws(() => douyinMessageDirection(id, '123', id, '123', true, '0'));
  assert.throws(() => douyinMessageDirection(id, '123', '0:1:123:789', '123', true, '99'));
});
test('Douyin binds a lead using public peer identity, never conversation ID or nickname', async () => {
  const data: NativeInbox = {
    platform: 'douyin',
    accountId: '123',
    accountName: 'operator',
    threads: [
      {
        nativeId: '0:1:123:456',
        peerId: 'sec-peer',
        name: 'same name',
        preview: 'test',
        timeLabel: '',
      },
    ],
  };
  const t = mergeNative(data)[0];
  put('leads', { id: 'douyin-exact', source: 'live', platform: 'douyin', authorId: 'sec-peer' });
  const r = await req(
    '/inbox/threads/' + t.id,
    {
      revision: t.revision,
      watching: false,
      autoSuggest: false,
      stopped: false,
      leadId: 'douyin-exact',
    },
    'PUT',
  );
  assert.equal(r.status, 200);
  assert.equal((await r.json()).leadId, 'douyin-exact');
});
test('Douyin mutual-follow notice is not a real customer reply', async () => {
  const t = mergeNative(
    native('dy-greeting', [msg('greeting', '我们已互相关注，可以开始聊天了')]),
  )[0];
  const r = await req('/inbox/threads/' + t.id + '/suggest', { confirmContextToModel: true });
  assert.match((await r.json()).error, /真实来信/);
});

test('Native entry points cannot send, fill or publish even when called directly', async () => {
  const { messaging } = await import('../server/platforms/messages.ts');
  const { preparePublish, publishNative } = await import('../server/platforms/publish.ts');
  for (const platform of ['xiaohongshu', 'douyin']) {
    await assert.rejects(
      messaging({
        platform,
        operation: 'send',
        accountId: 'a',
        nativeId: 'b',
        text: 'blocked',
        expectedHash: 'hash',
      }),
      /发送已取消/,
    );
  }
  for (const action of [preparePublish, publishNative]) {
    await assert.rejects(action({} as any), /代发与代填已取消/);
  }
});

test('Binding after a real reply imports history once, even across reconnects', async () => {
  const data = native('late-link', [msg('g', '我们已互相关注'), msg('ask')]);
  const t = mergeNative(data)[0];
  put('leads', { id: 'late', source: 'live', platform: data.platform, authorId: 'peer' });
  const bind = (revision: number, leadId: string) => req('/inbox/threads/' + t.id,
    { revision, watching: false, autoSuggest: false, stopped: false, leadId }, 'PUT');
  const first = await bind(t.revision, 'late');
  assert.equal(first.status, 200);
  const record = () => get<import('../shared/sales.ts').SalesCase>('salesCases', 'late');
  assert.deepEqual(record()?.events.map(e => e.content), ['需要一个蓝色花瓶']);
  const rev = record()?.revision;
  const unlinked = await bind((await first.json()).revision, '');
  await bind((await unlinked.json()).revision, 'late');
  mergeNative(data);
  assert.equal(record()?.revision, rev);
  assert.equal(record()?.events.length, 1);
});

test('An explicit refusal survives a shortened transcript and a later link with stopped=false', async () => {
  const data = native('delayed-stop', [msg('stop', '别再联系我了')]);
  data.threads[0].peerId = 'refusing-peer';
  const t = mergeNative(data)[0];
  data.selected!.messages = [msg('last', '谢谢')];
  const newer = mergeNative(data)[0];
  put('leads', { id: 'refusal', source: 'live', platform: data.platform, authorId: 'refusing-peer' });
  const link = await req('/inbox/threads/' + t.id,
    { revision: newer.revision, watching: false, autoSuggest: false, stopped: false, leadId: 'refusal' }, 'PUT');
  assert.equal(link.status, 200);
  const linked = await link.json();
  assert.equal(linked.stopped, true);
  assert.equal(get<import('../shared/sales.ts').SalesCase>('salesCases', 'refusal')?.stopped, true);
  const draft = await req('/inbox/threads/' + t.id + '/drafts', {revision: linked.revision, text: '继续跟进'});
  assert.match((await draft.json()).error, /停止联系/);
});

test('Inbox and CRM agree on contact refusals without treating a request to call as an opt-out', async () => {
  const { refusedContact } = await import('../../../js/contact-boundaries.js');
  for (const text of ['退订', '请停止私信', '不要发了', '不需要再联系']) {
    const t = mergeNative(native('refusal-' + text, [msg('1', text)]))[0];
    assert.ok(t.stopped);
    assert.ok(refusedContact({}, [], [{text,direction:'inbound'}]));
  }
  const text = '特别希望你联系我';
  assert.equal(mergeNative(native('request', [msg('2', text)]))[0].stopped, false);
  assert.equal(refusedContact({}, [], [{text,direction:'inbound'}]), false);
});

test('Only per-message platform times survive linking, replay and history backfill', async () => {
  const { messageInstant } = await import('../server/platforms/douyin-message-dom.ts');
  const at = '2026-01-03T02:00:00.000Z';
  const ms = Date.parse(at);
  assert.equal(messageInstant(ms, ms), at);
  assert.equal(messageInstant(String(ms / 1000), ms), at);
  for (const raw of ['刚刚', '昨天 10:00', '10:00', '0', '', null, ms + 1]) {
    assert.equal(messageInstant(raw, ms), undefined);
  }
  const data = native('read-time', [msg('incoming'), { ...msg('outgoing'), direction: 'outgoing' }]);
  data.threads[0].peerId = 'verified-clock';
  const thread = mergeNative(data)[0];
  put('leads', { id: 'clock', source: 'live', platform: data.platform, authorId: 'verified-clock' });
  const result = await req('/inbox/threads/' + thread.id,
    { revision: thread.revision, watching: false, autoSuggest: false, stopped: false, leadId: 'clock' }, 'PUT');
  assert.equal(result.status, 200);
  const read = () => get<import('../shared/sales.ts').SalesCase>('salesCases', 'clock')!;
  assert.equal(read().events[0].platformMessage?.occurredAt, undefined);
  assert.equal(read().events[1].platformMessage?.previousIncomingId, 'incoming');
  data.selected!.messages[0].occurredAt = at;
  mergeNative(data);
  const revision = read().revision;
  mergeNative(data);
  assert.equal(read().revision, revision);
  assert.equal(read().events.length, 2);
  assert.equal(read().events[0].platformMessage?.occurredAt, at);
  data.selected!.messages[0].occurredAt = new Date(ms+1000).toISOString();
  mergeNative(data);
  assert.equal(read().events[0].platformMessage?.occurredAt, at);
});

const before = '2026-01-03T02:00:00.000Z', afterReply = '2026-01-03T02:10:00.000Z';
const sent = { ...msg('1001', '我先查一下可约时间。'), direction: 'outgoing' as const, occurredAt: before };
const reply = { ...msg('1002', '周末方便吗？'), occurredAt: afterReply };
function douyinInbox(accountId: string, count = 1) {
  const data: NativeInbox = {
    platform: 'douyin', accountId, accountName: '测试账号',
    threads: Array.from({length:count}, (_,i) => ({
      nativeId:'0:1:' + accountId + ':' + (i + 1),
      peerId:'MS4w' + accountId + '-' + i, name:'同名客户', timeLabel:'昨天', preview:'仅有预览',
    })),
  };
  const lead = (i: number, patch = {}) => {
    const id = accountId + '-lead-' + i;
    const noteId = 'dy:note-' + accountId, commentId = 'dy:' + id;
    const identity = {source:'live', platform:'douyin', authorId:data.threads[i].peerId};
    put('notes', {...identity, id:noteId, title:'公开作品', body:'', authorId:'author'});
    put('comments', {...identity,id:commentId,noteId,body:'怎么预约',createdAt:before});
    put('leads', { id, ...identity, commentId, noteId, name:'同名客户', ...patch });
    return id;
  };
  const reads: string[] = [];
  const serve = (messages = [sent,reply] as InboxMessage[], change?: (r:NativeInbox) => void) => {
    inboxTransport.call = async (input: any) => {
      assert.equal(input.platform, 'douyin');
      assert.equal(input.accountId, accountId);
      if (input.operation === 'list') return data;
      assert.equal(input.operation, 'read');
      assert.equal(input.peerId, data.threads.find(t => t.nativeId === input.nativeId)?.peerId);
      reads.push(input.nativeId);
      const result = structuredClone({...data, selected:{nativeId:input.nativeId, messages}});
      change?.(result);
      return result;
    };
  };
  const list = () => all<import('../shared/messages.ts').InboxThread>('inboxThreads').filter(t => t.accountId === accountId);
  return { data, reads, lead, serve, list, run: () => req('/inbox/douyin/sync', {accountId, matchLeads:true}) };
}
const sales = (id: string) => get<import('../shared/sales.ts').SalesCase>('salesCases',id);

test('An explicit Douyin batch reads unique live prospects only, preserves receipts and respects manual unlink', async () => {
  const f = douyinInbox('101', 8);
  const id = f.lead(0);
  f.lead(1);
  f.lead(1, {id:'ambiguous'});
  f.lead(2, {source:'demo'});
  f.lead(3, {platform:'xiaohongshu'});
  f.lead(4, {status:'archived'});
  f.lead(5, {assessment:{stage:'restricted'}});
  f.lead(6, {authorId:'MS4w-another-person'});
  f.serve();
  assert.deepEqual(await (await req('/inbox/douyin/sync', {accountId:'101'})).json(), {listed:8});
  assert.equal((await req('/inbox/douyin/sync', {accountId:'101',matchLeads:'true'})).status, 400);
  assert.equal(f.reads.length, 0);
  assert.equal(sales(id), undefined);
  assert.deepEqual(await (await f.run()).json(), {read:1,linked:1,remaining:0});
  const t = f.list().find(t => t.leadId === id)!;
  assert.equal(t.matchedByPeerId, true);
  const record = sales(id)!;
  assert.equal(record.stage, 'replied');
  assert.deepEqual(record.events.map(e => [e.kind,e.platformMessage?.accountId,e.platformMessage?.threadId,
    e.platformMessage?.messageId,e.platformMessage?.occurredAt]), [
    ['outgoing','101',t.id,sent.nativeId,before], ['incoming','101',t.id,reply.nativeId,afterReply],
  ]);
  assert.deepEqual(await (await f.run()).json(), {read:1,linked:0,remaining:0});
  assert.deepEqual(sales(id),record);
  assert.equal((await req('/inbox/threads/' + t.id,
    {revision:t.revision, watching:false, autoSuggest:false, stopped:false, leadId:''},'PUT')).status,200);
  assert.deepEqual(await (await f.run()).json(), {read:0,linked:0,remaining:0});
  assert.deepEqual(f.reads,[t.nativeId,t.nativeId]);
  assert.equal(f.list().some(r=>r.leadId), false);
});

test('A list needs the selected account and rejects a switch before saving previews or opening any thread', async () => {
  const f = douyinInbox('109');
  const id = f.lead(0);
  let calls = 0;
  inboxTransport.call = async (input: any) => {
    calls++;
    assert.equal(input.operation, 'list');
    assert.equal(input.accountId, '110');
    return f.data;
  };
  for (const body of [{}, {matchLeads:true}, {accountId:110}, {accountId:'0'}, {accountId:'110',threadId:'other'}])
    assert.equal((await req('/inbox/douyin/sync', body)).status, 400);
  assert.equal(calls, 0);
  const r = await req('/inbox/douyin/sync', {accountId:'110',matchLeads:true});
  assert.match((await r.json()).error, /账号或会话已变化/);
  assert.equal(calls, 1);
  assert.deepEqual(f.list(), []);
  assert.equal(sales(id), undefined);
});

test('Stopping a foreground batch discards the in-flight transcript, skips remaining reads and releases the lock', {timeout:5000}, async () => {
  const f = douyinInbox('111', 2);
  const ids = f.data.threads.map((_,i)=>f.lead(i));
  f.serve();
  const original = inboxTransport.call, stop = new AbortController();
  const closed = Promise.withResolvers<void>();
  inboxTransport.call = async (input: any, signal?: AbortSignal) => {
    if (input.operation === 'read') {
      stop.abort();
      await new Promise(resolve => signal!.addEventListener('abort',resolve,{once:true}));
      closed.resolve();
    }
    return original(input);
  };
  await assert.rejects(fetch(base+'/inbox/douyin/sync',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({accountId:'111',matchLeads:true}),signal:stop.signal,
  }),{name:'AbortError'});
  await closed.promise;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.reads.length, 1);
  assert.ok(ids.every(id => !sales(id)));
  assert.ok(f.list().every(t=>!t.leadId && !t.messages.length));
  f.serve();
  assert.deepEqual(await (await f.run()).json(), {read:2,linked:2,remaining:0});
});

test('A later batch prioritizes unread threads, never polls, and does not use a list timestamp as a message time', async () => {
  const f = douyinInbox('102', 7);
  const ids = f.data.threads.map((_,i)=>f.lead(i));
  f.serve([{...sent,occurredAt:undefined},msg('1002')]);
  assert.deepEqual(await (await f.run()).json(),{read:5,linked:5,remaining:2});
  assert.equal(f.reads.length,5);
  assert.equal(sales(ids[0])?.stage,'new');
  assert.equal(sales(ids[0])?.events[0].platformMessage?.occurredAt,undefined);
  assert.equal(sales(ids[6]),undefined);
  await pollInbox();
  assert.equal(f.reads.length,5);
  await f.run();
  assert.equal(new Set(f.reads).size,7);
  assert.ok(sales(ids[6]));
});

test('Account switches, a changed peer and ambiguous message identity stop the batch before linking', async () => {
  const f = douyinInbox('103', 2);
  const id = f.lead(0);
  f.lead(1);
  for (const edit of [
    (r:NativeInbox)=>r.accountId='104',
    (r:NativeInbox)=>r.threads[0].peerId='MS4w-other',
    (r:NativeInbox)=>r.selected!.nativeId=r.threads[1].nativeId,
    (r:NativeInbox)=>r.selected!.messages.push(sent),
    (r:NativeInbox)=>r.threads.push(r.threads[0]),
  ]) {
    f.serve([sent,reply], edit);
    const count = f.reads.length;
    assert.equal((await f.run()).status,500);
    assert.equal(f.reads.length, count+1);
    assert.equal(f.list().some(t => t.leadId),false);
    assert.equal(sales(id),undefined);
  }
  f.serve([sent]);
  await f.run();
  const record = sales(id);
  assert.equal(record?.stage,'contacted');
  f.serve([{...sent,direction:'incoming'}]);
  assert.equal((await f.run()).status,500);
  assert.deepEqual(sales(id),record);
});

test('A cross-tab unlink during an official read is authoritative, and a shorter replay cannot reverse refusal', async () => {
  const f = douyinInbox('105');
  const id = f.lead(0);
  f.serve([sent]);
  await f.run();
  const t=f.list()[0];
  const fetchOriginal = inboxTransport.call;
  inboxTransport.call=async (input:any)=>{
    if(input.operation==='read') {
      const unlink=await req('/inbox/threads/'+t.id,
        {revision:t.revision,watching:false,autoSuggest:false,stopped:false,leadId:''},'PUT');
      assert.equal(unlink.status,200);
    }
    return fetchOriginal(input);
  };
  assert.equal((await f.run()).status,500);
  assert.equal(f.list()[0].leadId,undefined);
  assert.equal(sales(id)?.events.length,1);
  const g=douyinInbox('106');
  const blocked=g.lead(0);
  g.serve([sent,{...reply,text:'不要再联系我'}]);
  await g.run();
  assert.equal(sales(blocked)?.stopped,true);
  assert.equal(sales(blocked)?.stage,'lost');
  g.serve([sent]);
  assert.equal((await (await g.run()).json()).read,0);
  assert.equal(sales(blocked)?.events.length,2);
});

test('A newly visible response advances a prior verified send on the same thread only and never overwrites a later sale', async()=>{
  const f=douyinInbox('107');
  const id=f.lead(0);
  f.serve([sent]);
  assert.equal((await f.run()).status,200);
  assert.equal(sales(id)?.stage,'contacted');
  f.serve([reply]);
  assert.equal((await f.run()).status,200);
  assert.equal(sales(id)?.stage,'replied');
  assert.equal(sales(id)?.events.length,2);
  put('salesCases',{...sales(id)!,stage:'won'});
  f.serve([{...reply,nativeId:'1003'}]);
  await f.run();
  assert.equal(sales(id)?.stage,'won');
});

test('No private read follows a missing original, a mismatched author, or a disabled platform', async()=>{
  const f=douyinInbox('108', 3);
  f.lead(0,{commentId:'not-found'});
  const second=f.lead(1);
  put('comments',{id:'dy:'+second,authorId:'someone-else',noteId:'dy:note-108',platform:'douyin',source:'live'});
  f.lead(2,{demo:true});
  f.serve();
  assert.equal((await (await f.run()).json()).read,0);
  assert.equal((await req('/inbox/xiaohongshu/sync',{matchLeads:true})).status,410);
  assert.equal(f.reads.length,0);
});

test('Rounded server IDs and unconfirmed local sends cannot become platform receipts', async()=>{
  const {readDouyinTranscript}=await import('../server/platforms/douyin-message-dom.ts');
  const account='123',conversationId='0:1:123:456';
  const read=(serverId:unknown)=>{
    const item={
      __reactFiber:{memoizedProps:{message:{serverId,sender:account,conversationId,createTime:Date.parse(before)}}},
      querySelector(selector:string){
        if(selector==='.messageMessageBoxisFromMe')return {};
        if(selector==='.TextMessageTexttextInnerContent')return {cloneNode:()=>({textContent:'需要预约',querySelectorAll:()=>[]})};
      }
    };
    const page={locator:()=>({evaluateAll:(fn:any)=>fn([item])})};
    return readDouyinTranscript(page as any,account,conversationId);
  };
  const id='7888999999999999999';
  assert.equal((await read(id))[0].nativeId,id);
  assert.deepEqual(await read(0),[]);
  await assert.rejects(read(Number(id)),/核实抖音消息身份/);
});
