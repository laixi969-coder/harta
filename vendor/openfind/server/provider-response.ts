import type { Note, Platform } from '../shared/types.ts';
import { platformComments } from './platforms/model.ts';
import { workLink } from '../shared/work-links.ts';

type Row = Record<string, any>;
type Provider = 'tikhub' | 'redfox';

// HTTP and gateway success do not imply that the platform returned a valid page.
export function unwrap(provider: Provider, payload: Row): Row {
  const expected = provider === 'tikhub' ? 200 : 2000;
  if (String(payload?.code) !== String(expected))
    throw new Error(`${provider} API 错误（${String(payload?.code ?? '未知状态')}），请核对密钥、余额及接口权限`);
  const check = (value: Row) => {
    if ([false, 0, '0', 'false'].includes(value.success) ||
        (value.status_code != null && String(value.status_code) !== '0') ||
        (value.code != null && !['0', '200', String(expected)].includes(String(value.code))))
      throw new Error(`${provider} 上游数据请求未成功`);
  };
  check(payload);
  const outer = payload.data;
  if (!outer || typeof outer !== 'object') throw new Error(provider + ' 返回空数据或无效结构');
  check(outer);
  if (provider !== 'tikhub' || !outer.data || typeof outer.data !== 'object') return outer;
  // Douyin search returns a data array alongside its cursor. XHS detail can
  // instead be an array of notes. Keep the sibling pagination fields.
  if (Array.isArray(outer.data)) return outer;
  const {data, ...metadata} = outer;
  check(data);
  return {...metadata, ...data};
}

export function detailFor(request: Note | string, platform: Platform, notes: Note[]): Note {
  const expected = typeof request === 'string' ? workLink(request).id :
    request.nativeId || request.id.replace(/^(?:dy|xhs):/, '');
  const found = notes.find(n=>n.platform===platform && (!expected || n.nativeId===expected));
  if (!found) throw new Error('返回详情与请求的作品不一致，已停止保存');
  return {...found, detailState:'complete'};
}

// Jobs save usable records before acting on paginationError. Reusing this
// path also prevents an incomplete page from becoming a successful cache hit.
export function pageIssue(invalid: number, saved: number, kind: '作品'|'评论') {
  if (!invalid) return;
  const message = `${invalid} 条${kind}字段无法识别或来源不一致，已停止采集`;
  if (!saved) throw new Error(message);
  return message;
}

export function commentPage(platform: Platform, payload: Row, noteId: string) {
  const issues = { invalid: 0, skippedComments: 0 };
  const items = platformComments(platform, payload, noteId, null, issues);
  const paginationError = pageIssue(issues.invalid, items.length, '评论');
  return { items, ...(issues.skippedComments ? { skippedComments: issues.skippedComments } : {}),
    ...(paginationError ? { paginationError } : {}) };
}

export function searchPage(rows: Row[], normalize: (row: Row) => Note|undefined,
                           noteType: 'all'|'image'|'video') {
  const items: Note[] = [];
  let invalid = 0;
  for (const row of rows) {
    // Mixed search pages may include recommendation cards or other modules.
    if (row?.model_type && row.model_type!=='note') continue;
    try {
      const note = normalize(row);
      if (!note || !note.nativeId || !/^[a-zA-Z0-9_-]+$/.test(note.nativeId)) {
        invalid++;
        continue;
      }
      if (noteType==='all' || note.type===noteType) items.push(note);
    } catch {
      invalid++;
    }
  }
  return {items, paginationError:pageIssue(invalid,items.length,'作品')};
}
