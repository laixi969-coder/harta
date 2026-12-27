import { reserveRequest } from './request-budget.ts';
import { z } from 'zod';
import { Agent, fetch, type Dispatcher } from 'undici';
import { parseDataEndpoint, readDataText } from '../../../lib/data-endpoint.mjs';
import { publicLookup } from '../../../lib/recon.mjs';
import { db, configGet, configSet, decrypt, encrypt } from './store.ts';
// The custom HTTP adapter only serves Douyin. Bare legacy IDs remain valid,
// but a namespaced XHS record must never enter this collection.
const douyinId = z.string().trim().min(1).refine(id => !id.startsWith('xhs:'));
const noteSchema = z.object({
  id: douyinId,
  title: z.string(),
  body: z.string(),
  author: z.string(),
  authorId: z.string(),
  platform: z.literal('douyin'),
  type: z.enum(['image', 'video']),
  images: z.array(z.string()),
  cover: z.string(),
  likes: z.number().nonnegative(),
  comments: z.number().nonnegative(),
  saves: z.number().nonnegative(),
  publishedAt: z.string(),
  tags: z.array(z.string()),
  url: z.string(),
});
const commentSchema = z.object({
  id: douyinId,
  platform: z.literal('douyin').optional(),
  noteId: z.string().min(1),
  parentId: douyinId.nullable(),
  author: z.string(),
  authorId: z.string(),
  body: z.string().refine(value => Boolean(value.trim())),
  region: z.string(),
  createdAt: z.string(),
  likes: z.number(),
});
const page = z.object({
  ok: z.literal(true).optional(),
  success: z.literal(true).optional(),
  nextCursor: z.string().nullable(),
  paginationError: z.string().nullish().transform(value => value ? '数据服务未能完成分页，已保留本页结果' : undefined),
});
export const schemas = {
  search: page.extend({ items: z.array(noteSchema) }),
  comments: (noteId: string) => page.extend({
    items: z.array(commentSchema.extend({ noteId: z.literal(noteId) })),
  }),
  health: z.object({
    ok: z.literal(true),
    accountId: z.string().optional(),
    accountName: z.string().optional(),
  }),
  publish: z.object({
    id: z.string().min(1),
    url: z.url().refine((value) => /^https?:\/\//.test(value), '发布回执必须是 HTTP(S) URL'),
  }),
};
const sessionCookies = new Map<string, string>();
export const setSessionCookie = (value: string, id = configGet('accountId', 'demo-account')) => {
  if (value) sessionCookies.set(id, value);
  else sessionCookies.delete(id);
};
export const hasCookie = (id = configGet('accountId', 'demo-account')) =>
  !!(sessionCookies.get(id) || configGet('cookie:' + id));
export const getCookie = (id = configGet('accountId', 'demo-account')) =>
  sessionCookies.get(id) || decrypt(configGet('cookie:' + id));

const providerAgent = new Agent({ connect: { lookup: publicLookup, timeout: 10000 } });
function providerBase(raw: string): string {
  if (!raw) return '';
  const allowLocal = process.env.OPENFIND_EMBEDDED !== '1' || process.env.OPENFIND_ALLOW_LOCAL_ADAPTER === '1';
  try {
    const { url } = parseDataEndpoint(raw, allowLocal);
    if (url.href.includes('?')) throw new Error('请填写不带查询参数的数据服务根地址');
    const base = url.href.replace(/\/+$/, '');
    if (base.length > 2048) throw new Error('数据服务根地址编码后超过 2048 字符');
    return base;
  } catch (error) {
    throw new z.ZodError([{ code: 'custom', path: ['providerUrl'], message: (error as Error).message }]);
  }
}

export function saveProviderConnection(input: {
  providerUrl: string; accountId: string; rememberCookie: boolean; cookie?: string; token?: string;
}) {
  const base = providerBase(input.providerUrl);
  let changed: boolean;
  let cookie: string;
  db.exec('BEGIN IMMEDIATE');
  try {
    const saved = configGet('providerUrl');
    let previous: string | undefined;
    // Older installations may contain an address rejected by the current policy.
    try { previous = providerBase(saved); } catch { /* Force credential rotation. */ }
    changed = base !== previous;
    cookie = input.cookie ?? (changed ? '' : getCookie(input.accountId));
    if (changed) db.exec("DELETE FROM config WHERE key IN ('token','cookie') OR key GLOB 'cookie:*' OR key GLOB 'rememberCookie:*'");
    configSet('providerUrl', base);
    if (input.token !== undefined) configSet('token', input.token ? encrypt(input.token) : '');
    configSet('cookie:' + input.accountId, input.rememberCookie && cookie ? encrypt(cookie) : '');
    configSet('rememberCookie:' + input.accountId, String(input.rememberCookie));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (changed) sessionCookies.clear();
  setSessionCookie(cookie, input.accountId);
}

export async function providerCall<T>(
  path: '/health' | '/search' | '/comments',
  body: unknown,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
  dispatcher: Dispatcher = providerAgent,
): Promise<T> {
  const base = providerBase(configGet('providerUrl'));
  if (!base) throw new Error('请先在连接设置中配置真实数据服务地址');
  const token = decrypt(configGet('token'));
  const cookie = getCookie();
  signal?.throwIfAborted();
  reserveRequest('http-provider');
  let response;
  try {
    response = await fetch(base + path, {
      method: 'POST', dispatcher, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ...(body as object), ...(cookie ? { cookie } : {}) }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
    });
  } catch {
    signal?.throwIfAborted();
    throw new Error('数据服务连接失败，请检查地址和网络');
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status >= 300 && response.status < 400) throw new Error('数据服务返回跳转，请填写最终服务地址');
    throw new Error(`数据服务返回 HTTP ${response.status}，请检查连接与账号状态`);
  }
  const text = await readDataText(response, 8 * 1024 * 1024, '数据服务单次响应超过 8 MiB，请减少每页数量');
  try { return schema.parse(JSON.parse(text)); }
  catch { throw new Error('数据服务响应与接口格式不符'); }
}
