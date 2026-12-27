import { unwrap, detailFor, commentPage, pageIssue, searchPage } from './provider-response.ts';
export { unwrap } from './provider-response.ts';
import { reserveRequest } from './request-budget.ts';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Comment, Note, SearchInput } from '../shared/types.ts';
import { configGet, configSet, encrypt, decrypt, get, put } from './store.ts';
import { xhsNotes, count, parsePlatformJSON } from './platforms/model.ts';

type Row = Record<string, any>;
export type XhsProvider = 'tikhub' | 'redfox';
export class XhsPendingError extends Error {}
export const xhsConfigSchema = z
  .object({
    provider: z.enum(['tikhub', 'redfox']),
    apiKey: z.string().trim().max(4096).optional(),
    maxRequests: z.number().int().min(1).max(100).default(20),
  })
  .strict();
export function xhsProvider(): XhsProvider {
  return configGet('xhs.provider') === 'redfox' ? 'redfox' : 'tikhub';
}
export function xhsSettings() {
  return {
    provider: xhsProvider(),
    maxRequests: Number(configGet('xhs.maxRequests', '20')),
    hasKeys: { tikhub: !!configGet('xhs.key.tikhub'), redfox: !!configGet('xhs.key.redfox') },
  };
}
export function saveXhsSettings(input: unknown) {
  const v = xhsConfigSchema.parse(input);
  if (v.apiKey !== undefined) configSet('xhs.key.' + v.provider, v.apiKey ? encrypt(v.apiKey) : '');
  configSet('xhs.provider', v.provider);
  configSet('xhs.maxRequests', String(v.maxRequests));
  return xhsSettings();
}
export function xhsFingerprint() {
  return (
    xhsProvider() +
    ':' +
    createHash('sha256')
      .update(decrypt(configGet('xhs.key.' + xhsProvider())))
      .digest('hex')
      .slice(0, 16)
  );
}
export function xhsConfigured() {
  if (!configGet('xhs.key.' + xhsProvider()))
    throw new Error('请在设置 → 小红书 API 数据源填写 ' + xhsProvider() + ' API Key');
}
export function apiDate(value: unknown) {
  if (!value) return '';
  const s = String(value);
  const d = /^\d+$/.test(s)
    ? new Date(Number(s) * (s.length < 13 ? 1000 : 1))
    : new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? s.replace(' ', 'T') + '+08:00' : s);
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
}
export function redfoxNotes(rows: Row[]): Note[] {
  return rows.map((r) => {
    if (!r?.workId || !/^[a-zA-Z0-9_-]+$/.test(String(r.workId))) throw new Error('RedFox 作品数据缺少 workId');
    return {
      id: 'xhs:' + r.workId,
      nativeId: String(r.workId),
      platform: 'xiaohongshu',
      source: 'live',
      title: String(r.workTitle || '未命名作品'),
      body: String(r.workDesc || ''),
      author: String(r.accountNickname || ''),
      authorId: String(r.accountUserid || ''),
      type: ['video','视频'].includes(r.workType) ? 'video' : 'image',
      cover: String(r.coverUrl || ''),
      images: r.coverUrl ? [String(r.coverUrl)] : [],
      likes: count(r.workLikedCount),
      comments: count(r.workCommentsCount),
      commentCountKnown: r.workCommentsCount != null,
      saves: count(r.workCollectedCount),
      publishedAt: apiDate(r.workPublishTime),
      tags: [],
      url: String(r.workUrl || 'https://www.xiaohongshu.com/explore/' + r.workId),
      detailState: 'summary',
    };
  });
}
function list(data: Row, ...names: string[]): Row[] {
  for (const name of names) if (Array.isArray(data[name])) return data[name];
  throw new Error('API 响应缺少数据列表，已停止，避免误报采集成功');
}
function more(data: Row) {
  return [true, 1, '1', 'true'].includes(data.has_more ?? data.hasMore);
}
function tikNotes(rows: Row[]) {
  const notes = xhsNotes({
    data: {
      items: rows.map((r) => ({
        ...r,
        id: r.id || r.note_id || r.note?.id,
        note_card: r.note_card || r.noteCard || r.note || r,
      })),
    },
  });
  if (rows.length && !notes.length) throw new Error('TikHub 作品字段无法识别');
  return notes;
}
interface RedTask {
  id: string;
  taskId?: string;
  visibleAfterTime?: string;
  state: string;
  createdAt: string;
  result?: Comment[];
  fetchedAt?: string;
  paginationError?: string;
  skippedComments?: number;
}
export function xhsClient(signal?: AbortSignal, transport: typeof fetch = fetch) {
  const provider = xhsProvider();
  const fingerprint = xhsFingerprint();
  const key = decrypt(configGet('xhs.key.' + provider));
  const budget = xhsSettings().maxRequests;
  let requests = 0;
  const requestScope = randomUUID();
  async function call(path: string, params: Row, query = false, beforeSend?: () => void): Promise<Row> {
    if (!key) throw new Error('请先在设置中填写 ' + provider + ' API Key');
    signal?.throwIfAborted();
    if (requests >= budget)
      throw new Error(`已达到本步骤 API 请求上限 ${budget}，已保存现有结果；可在设置调整`);
    reserveRequest('xhs-data:' + provider, 'api', requestScope);
    requests++;
    beforeSend?.();
    const url = new URL(
      path,
      provider === 'tikhub' ? 'https://api.tikhub.io' : 'https://redfox.hk',
    );
    if (provider === 'tikhub' || query)
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const response = await transport(url, {
      method: provider === 'tikhub' ? 'GET' : 'POST',
      headers:
        provider === 'tikhub'
          ? { Authorization: 'Bearer ' + key }
          : { REDFOX_API_KEY: key, 'Content-Type': 'application/json' },
      body: provider === 'redfox' && !query ? JSON.stringify(params) : undefined,
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(45000)])
        : AbortSignal.timeout(45000),
    }).catch(() => {
      signal?.throwIfAborted();
      throw new Error(provider + ' 请求超时或网络不可用，未自动重试；请求可能已计费');
    });
    if (!response.ok)
      throw new Error(
        `${provider} HTTP ${response.status}，请检查密钥、余额或服务状态；未自动重试`,
      );
    return unwrap(provider, parsePlatformJSON(await response.text()));
  }
  const tik = (name: string, params: Row) => call('/api/v1/xiaohongshu/app_v2/' + name, params);
  return {
    provider,
    fingerprint,
    get requests() {
      return requests;
    },
    async search(input: SearchInput, cursor: string | null) {
      const state = cursor ? JSON.parse(cursor) : { page: 1, offset: 0 };
      if (provider === 'redfox') {
        const d = await call('/story/api/xhsUser/searchArticle', {
          keyword: input.keyword,
          offset: state.offset,
          sortType: { general: '_0', latest: '_2', popular: '_4' }[input.sort],
          exactMatch: false,
        });
        const page = searchPage(list(d,'list'), row=>redfoxNotes([row])[0], input.noteType);
        if (page.paginationError) return {...page,nextCursor:null};
        return {
          items:page.items,
          nextCursor: more(d) ? JSON.stringify({ offset: state.offset + 20 }) : null,
        };
      }
      const d = await tik('search_notes', {
        keyword: input.keyword,
        page: state.page,
        sort_type: {
          general: 'general',
          latest: 'time_descending',
          popular: 'popularity_descending',
        }[input.sort],
        note_type: { all: '不限', image: '普通笔记', video: '视频笔记' }[input.noteType],
        time_filter: '不限',
        search_id: state.search_id || '',
        search_session_id: state.search_session_id || '',
      });
      const page = searchPage(list(d,'items','notes'), row=>tikNotes([row])[0], input.noteType);
      if (page.paginationError) return {...page,nextCursor:null};
      return {
        items:page.items,
        nextCursor: more(d)
          ? JSON.stringify({
              page: state.page + 1,
              search_id: d.search_id || state.search_id,
              search_session_id: d.search_session_id || state.search_session_id,
            })
          : null,
      };
    },
    async comments(note: Note, limit: number, cursor: string | null) {
      const native = note.nativeId || note.id.replace(/^xhs:/, '');
      if (provider === 'redfox') {
        const id = fingerprint + ':' + native + ':' + limit;
        let task = get<RedTask>('xhs-api-tasks', id);
        if (!task) {
          // Persist before sending: a lost response must never cause an automatic second paid submission.
          task = { id, state: 'submitting', createdAt: new Date().toISOString() };
          const submitting = task;
          const d = await call('/story/api/xhs/commentSubmit', { opusId: native, dataNum: limit }, false, () => put('xhs-api-tasks', submitting));
          if (!d.taskId) throw new Error('RedFox 未返回任务编号，请在供应商后台核对，避免重复计费');
          task = {
            ...task,
            taskId: String(d.taskId),
            visibleAfterTime: String(d.visibleAfterTime || ''),
            state: 'pending',
          };
          put('xhs-api-tasks', task);
          throw new XhsPendingError(
            `RedFox 评论任务已提交（${task.taskId}），预计 ${task.visibleAfterTime || '24 小时后'} 可查询。稍后继续流程或重新采集同一作品、相同条数，将复用任务而不会重复提交。`,
          );
        }
        if (task.result) return { items: task.result, nextCursor: null, fetchedAt: task.fetchedAt || task.createdAt, paginationError:task.paginationError, skippedComments:task.skippedComments };
        if (!task.taskId)
          throw new XhsPendingError(
            'RedFox 提交结果不确定，已阻止重复扣费。请在设置中填入供应商后台任务编号后继续。记录：' +
              id,
          );
        const d = await call('/story/api/xhs/commentResult', { taskId: task.taskId }, true);
        if ((d.taskId != null && String(d.taskId) !== task.taskId) ||
            (d.opusId != null && String(d.opusId) !== native))
          throw new Error('RedFox 返回的评论任务或作品与请求不一致，未保存本次结果');
        if (['pending', 'processing'].includes(d.status))
          throw new XhsPendingError(
            `RedFox 评论任务 ${task.taskId} 等待完成，预计 ${task.visibleAfterTime || '提交后24小时'} 可见；请稍后继续。`,
          );
        if (d.status !== 'completed')
          throw new Error('RedFox 评论任务状态异常，请在供应商后台检查：' + task.taskId);
        const rows = list(d, 'commentList');
        let skippedComments = 0;
        const items: Comment[] = rows.filter(r => {
          if (!r?.commentId || !/^[a-zA-Z0-9_-]+$/.test(String(r.commentId)) ||
              typeof r.content!=='string' || (r.opusId != null && String(r.opusId)!==native)) return false;
          if (!r.content.trim()) { skippedComments++; return false; }
          return true;
        }).map((r) => {
          return {
            id: 'xhs:' + r.commentId,
            noteId: note.id,
            parentId: null,
            author: String(r.nickname || ''),
            authorId: String(r.commenterId || ''),
            body: String(r.content || ''),
            region: String(r.ipLocation || ''),
            createdAt: apiDate(r.createTime),
            likes: count(r.likeNum),
            source: 'live',
            platform: 'xiaohongshu',
          };
        });
        const paginationError = pageIssue(rows.length-items.length-skippedComments,items.length,'评论');
        const fetchedAt = new Date().toISOString();
        put('xhs-api-tasks', { ...task, state: 'completed', result: items, fetchedAt, paginationError, skippedComments });
        return { items, nextCursor: null, fetchedAt, paginationError, skippedComments };
      }
      const state = cursor ? JSON.parse(cursor) : { cursor: '', index: 0, pageArea: 'UNFOLDED' };
      const d = await tik('get_note_comments', {
        note_id: native,
        cursor: state.cursor,
        index: state.index,
        pageArea: state.pageArea,
        sort_strategy: 'latest_v2',
      });
      if (d.note_id != null && String(d.note_id) !== native)
        throw new Error('TikHub 返回的评论作品与请求不一致，未保存本次结果');
      list(d, 'comments');
      const page = commentPage('xiaohongshu', { data: d }, note.id);
      if (page.paginationError) return {...page,nextCursor:null};
      if (more(d) && (!d.cursor || d.cursor === state.cursor))
        return { ...page, nextCursor: null, paginationError: 'TikHub 评论分页游标无效，已保存本页并停止请求' };
      return {
        ...page,
        nextCursor: more(d)
          ? JSON.stringify({
              cursor: d.cursor,
              index: d.index ?? state.index + 1,
              pageArea: d.pageArea || state.pageArea,
            })
          : null,
      };
    },
    async detail(noteOrUrl: Note | string): Promise<Note> {
      const note = typeof noteOrUrl === 'string' ? undefined : noteOrUrl;
      const url = typeof noteOrUrl === 'string' ? noteOrUrl : noteOrUrl.url;
      if (provider === 'redfox') {
        const d = await call('/story/api/xhsUser/queryWorkDetail', { workLink: url });
        return detailFor(noteOrUrl,'xiaohongshu',redfoxNotes([d]));
      }
      const d = await tik(
        note?.type === 'video' ? 'get_video_note_detail' : 'get_image_note_detail',
        { share_text: url },
      );
      const rows = Array.isArray(d) ? d : d.items || d.notes || (Array.isArray(d.data) ? d.data : [d.note || d]);
      return detailFor(noteOrUrl,'xiaohongshu',tikNotes(rows));
    },
  };
}
