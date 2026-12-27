import { assessComment, intentScore } from '../../../js/demand-assessment.js';
export { assessComment, intentScore, qualificationVersion, commentThread } from '../../../js/demand-assessment.js';
import { businessFit } from '../shared/business-fit.ts';
import type { AcquisitionWorkflow, Comment, Lead, Note, LeadAssessment } from '../shared/types.ts';
export function parseIntent(text: string) {
  const n = text.match(/(\d+)\s*[篇条个]/);
  const cn = text.match(/([一二两三四五六七八九十]+)\s*[篇条个]/)?.[1];
  const digits: Record<string, number> = {
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  const cnCount = cn
    ? cn.includes('十')
      ? (digits[cn.split('十')[0]] || 1) * 10 + (digits[cn.split('十')[1]] || 0)
      : digits[cn]
    : 0;
  const limit = /不限|所有|全部/.test(text)
    ? 0
    : n
      ? Math.min(500, Math.max(1, Number(n[1])))
      : cnCount || 20;
  const known = ['医美', '家具', '装修', '家居', '咖啡', '健身', '教育', '宠物', '美妆', '穿搭'];
  const keyword =
    known.find((k) => text.includes(k)) ||
    text
      .replace(
        /帮我|请|找到|搜索|采集|最热门|热门|高互动|作品|笔记|并展示结果|找|\d+\s*[篇条个]/g,
        '',
      )
      .trim() ||
    '家居';
  return {
    keyword,
    limit,
    sort: /热门|爆款|高互动|最火/.test(text)
      ? ('popular' as const)
      : /最新|最近/.test(text)
        ? ('latest' as const)
        : ('general' as const),
    noteType: /视频/.test(text)
      ? ('video' as const)
      : /图文/.test(text)
        ? ('image' as const)
        : ('all' as const),
    explanation: `搜索「${keyword}」的${limit === 0 ? '全部' : limit + '篇'}${/视频/.test(text) ? '视频' : '作品'}，按${/热门|爆款|高互动|最火/.test(text) ? '热度' : /最新|最近/.test(text) ? '发布时间' : '相关性'}排序`,
  };
}
export const defaultOutreach = (name: string, content: string) =>
  `你好，${name}，看到你在相关笔记下提到「${content.slice(0, 36)}」，如果你还在了解，我可以分享一些资料供你参考。`;

export function toLead(c: Comment, note?: Note, comments: Comment[] = []): Lead {
  const assessment = assessComment(c, note, Date.now(), comments);
  return {
    id: `${c.source}:${c.authorId || c.id}:${c.noteId}`,
    commentId: c.id,
    noteId: c.noteId,
    platform: c.platform,
    name: c.author,
    authorId: c.authorId,
    region: c.region,
    content: c.body,
    score: assessment.score,
    reason: assessment.reason,
    assessment,
    commentCreatedAt: c.createdAt,
    status: assessment.stage === 'resolved' ? 'archived' : 'new',
    memo: '',
    outreach: defaultOutreach(c.author,c.body),
    source: c.source,
    createdAt: new Date().toISOString(),
  };
}
// A contact is shared across batches. Its latest comment is not necessarily
// the evidence selected by this workflow. Recheck that evidence before export.
export function workflowLeads(w: AcquisitionWorkflow, leads: Lead[], comments: Comment[], notes: Note[]) {
  const contacts = new Map(leads.map(l => [l.id,l]));
  const selected = new Set(w.selectedNoteIds);
  const scope = new Set(w.commentIds);
  const works = new Map(notes.filter(n => selected.has(n.id) && n.source===w.input.mode && n.platform===w.input.platform).map(n => [n.id,n]));
  const byId = new Map(comments.map(c => [c.id,c]));
  return w.leadIds.flatMap(id => {
    const saved = contacts.get(id);
    if (!saved) return [];
    const commentId = w.candidateComments?.[id] ?? saved.commentId;
    const c = byId.get(commentId), note = c && works.get(c.noteId);
    if (!scope.has(commentId) || !c || !note || c.source!==note.source || (c.platform && c.platform!==note.platform)) return [];
    const fit = businessFit(c.body,w.input);
    const row = toLead(c,note,comments);
    if (row.id!==id || !row.assessment?.recommended || !row.assessment.withinSevenDays || !fit.eligible) return [];
    return [{...row,createdAt:saved.createdAt,status:saved.status,memo:saved.memo,
      outreach:commentId===saved.commentId && saved.content===c.body ? saved.outreach : row.outreach,
      businessFit:{workflowId:w.id,reason:fit.reason},reason:row.reason+'；'+fit.reason}];
  });
}

/** Sampling priority, not a lead score or an estimate of conversion. */
export function acquisitionPriority(note: Note, comments: Comment[], now = Date.now()) {
  const context = [note.title, note.body, ...(note.tags || [])].join('\n');
  if (intentScore('', '', context, now).stage === 'restricted')
    return { tier: -1, weight: 0, reason: '敏感主题：仅作内容研究，不建立个人营销画像' };
  const sample = comments.filter((c) => c.noteId === note.id && c.source === note.source);
  const recent = sample.filter((c) => {
    const a = assessComment(c, note, now, sample);
    return a.withinSevenDays === true && !a.exclusions.length && !!c.body.trim();
  });
  const needs = recent.filter((c) => assessComment(c, note, now, sample).recommended);
  const people = new Set(needs.map((c) => c.authorId || c.id)).size;
  if (people)
    return {
      tier: 3,
      weight: Math.min(people, 20),
      reason: `已读样本中有 ${people} 位近7天明确需求者，优先复核`,
    };
  if (recent.length)
    return {
      tier: 2,
      weight: Math.min(recent.length, 20),
      reason: `已读样本有 ${recent.length} 条近7天讨论，暂未发现明确需求`,
    };
  const time = Date.parse(note.publishedAt);
  const age =
    Number.isFinite(time) && time <= now + 300000 ? Math.max(0, (now - time) / 86400000) : null;
  const freshness = age === null ? 0 : age <= 7 ? 10 : age <= 30 ? 5 : 0;
  if (note.commentCountKnown === false)
    return {
      tier: 1,
      weight: freshness + 3,
      reason: '搜索页未提供评论数，需小样本采集核实；不等于零评论',
    };
  if (note.comments > 0)
    return {
      tier: 1,
      weight: freshness + Math.min(10, Math.log2(note.comments + 1)),
      reason: sample.length
        ? '已读样本未见近7天需求；可按需补查，勿当作确认客户'
        : `平台显示 ${note.comments} 条评论，日期与需求待采样核实`,
    };
  return { tier: 0, weight: freshness, reason: '暂无评论信号，暂缓采集；点赞不等于购买需求' };
}
export function viralScore(n: Note) {
  return Math.round(n.likes + n.comments * 3 + n.saves * 2);
}
