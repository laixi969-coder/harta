import type { Comment, Job, LeadAssessment } from '../shared/types.ts';
import { businessFit, type FitCriteria } from '../shared/business-fit.ts';
export type CommentScope = 'note' | 'job' | 'all';
export function commentDate(value: string | null | undefined, dateOnly = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return '评论时间未知';
  const date = new Date(value);
  return `评论时间：${dateOnly ? date.toLocaleDateString('zh-CN') : date.toLocaleString('zh-CN', { hour12: false })}`;
}
export function scopedComments(
  comments: Comment[],
  noteId: string,
  scope: CommentScope,
  job?: Job,
) {
  const ids = new Set(job?.resultIds || []);
  return comments.filter(
    (c) =>
      scope === 'all' ||
      (c.noteId === noteId && (scope !== 'job' || (job?.noteId === noteId && ids.has(c.id)))),
  );
}
export function commentJob(jobs: Job[], noteId: string, selectedId: string) {
  return jobs
    .filter((j) => j.type === 'comments' && j.noteId === noteId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .find((j, _, all) => (selectedId ? j.id === selectedId : j === all[0]));
}

// Use elapsed time, not the rounded display age, for every date filter.
export function withinCommentWindow(createdAt: string, days: string, now = Date.now()) {
  if (days === 'all') return true;
  const at = Date.parse(createdAt),
    length = Number(days) * 24 * 60 * 60 * 1000;
  return (
    Number.isFinite(at) &&
    Number.isFinite(length) &&
    length > 0 &&
    at <= now &&
    now - at <= length
  );
}

// Apply the selected workflow's saved criteria, independent of the next search's draft.
export function workflowCommentReview(body: string, a: LeadAssessment, criteria: FitCriteria, filter: string) {
  const fit = businessFit(body, criteria);
  const accepted = a.recommended && a.withinSevenDays === true && fit.eligible;
  const excluded = a.exclusions.length > 0 || !fit.eligible;
  if (
    (filter === 'candidate' && !accepted) ||
    (filter === 'interest' && a.intentType !== 'interest') ||
    (filter === 'resolved' && a.stage !== 'resolved') ||
    (filter === 'excluded' && !excluded) ||
    (filter === 'model' && (excluded || accepted || !a.semantic || !['purchase', 'service'].includes(a.semantic.verdict)))
  ) return null;
  const reason = [
    a.reason,
    !fit.eligible && fit.reason,
    a.recommended && !a.withinSevenDays && '超出本流程近7天窗口',
  ].filter(Boolean).join(' · ');
  return { accepted, reason };
}
