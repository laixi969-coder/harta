import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commentDate, commentJob, scopedComments, withinCommentWindow, workflowCommentReview } from '../src/comment-scope.ts';
import { intentScore } from '../server/domain.ts';
import type { Comment, Job } from '../shared/types.ts';
const comments = [
  { id: 'a1', noteId: 'a' },
  { id: 'a2', noteId: 'a' },
  { id: 'b1', noteId: 'b' },
] as Comment[];
const jobs = [
  {
    id: 'old',
    type: 'comments',
    noteId: 'a',
    createdAt: '2026-10-01',
    resultIds: ['a1', 'b1'],
  },
  {
    id: 'new',
    type: 'comments',
    noteId: 'a',
    createdAt: '2026-10-02',
    resultIds: ['a2'],
  },
  {
    id: 'other',
    type: 'comments',
    noteId: 'b',
    createdAt: '2026-10-03',
    resultIds: ['b1'],
  },
] as Job[];
test('missing and malformed platform dates stay visibly unknown', () => {
  assert.equal(commentDate(''), '评论时间未知');
  assert.equal(commentDate('not a date'), '评论时间未知');
  assert.match(commentDate('2026-10-18T14:00:00Z'), /^评论时间：/);
});
test('switching target cannot display an unrelated task; saved scope includes earlier collections', () => {
  assert.equal(commentJob(jobs, 'a', '')?.id, 'new');
  assert.equal(commentJob(jobs, 'a', 'other'), undefined);
  assert.deepEqual(
    scopedComments(comments, 'a', 'note').map((c) => c.id),
    ['a1', 'a2'],
  );
  assert.deepEqual(
    scopedComments(comments, 'a', 'job', jobs[0]).map((c) => c.id),
    ['a1'],
  );
  assert.deepEqual(scopedComments(comments, 'a', 'job', jobs[2]), []);
  assert.deepEqual(scopedComments(comments, 'no-task', 'note'), []);
  assert.equal(scopedComments(comments, 'a', 'all').length, 3);
});

test('comment filters enforce exact rolling windows and reject unknown or future dates', () => {
  const now = Date.parse('2026-10-18T14:00:00Z'),
    day = 86400000;
  assert.equal(withinCommentWindow(new Date(now - 7 * day).toISOString(), '7', now), true);
  assert.equal(withinCommentWindow(new Date(now - 7 * day - 1).toISOString(), '7', now), false);
  assert.equal(withinCommentWindow(new Date(now - 7.9 * day).toISOString(), '7', now), false);
  assert.equal(withinCommentWindow(new Date(now - 3 * day - 1).toISOString(), '3', now), false);
  assert.equal(
    withinCommentWindow(new Date(now - 30 * day - 1).toISOString(), '30', now),
    false,
  );
  assert.equal(withinCommentWindow(new Date(now + 1).toISOString(), '7', now), false);
  assert.equal(withinCommentWindow('', '7', now), false);
  assert.equal(withinCommentWindow('invalid', '7', now), false);
  assert.equal(withinCommentWindow('', 'all', now), true);
});

test('批次复核用该批的业务条件，业务排除不被误报为超时或模型候选', () => {
  const body = '安装橱柜想买拉篮，求链接';
  const at = '2026-10-18T14:00:00Z';
  const assessment = intentScore(body, at, '', Date.parse(at));
  assert.equal(assessment.recommended, true);
  const scored = { ...assessment, semantic: {
    verdict: 'purchase' as const, reason: '询问购买方式', quotes: ['求链接'],
    limitations: [], model: 'fixture', reviewedAt: at, inputHash: 'fixture',
  } };
  for (const [criteria, reason] of [
    [{ needTerms: '橱柜', excludeTerms: '吊柜，拉篮' }, '命中业务排除条件：拉篮'],
    [{ needTerms: '水槽、洗碗机' }, '未命中本业务需求词'],
  ] as const) {
    const review = (filter: string) => workflowCommentReview(body, scored, criteria, filter);
    assert.equal(review('candidate'), null);
    assert.equal(review('model'), null);
    assert.equal(review('all')?.accepted, false);
    assert.deepEqual(review('excluded'), review('all'));
    assert.ok(review('excluded')?.reason.includes(reason));
    assert.doesNotMatch(review('all')!.reason, /超出本流程/);
  }
  const matching = {needTerms:'厨房、拉篮',excludeTerms:'水槽'};
  assert.equal(workflowCommentReview(body, assessment, matching, 'candidate')?.accepted, true);
  assert.equal(workflowCommentReview(body, assessment, matching, 'excluded'), null);
});

test('未设业务条件时保留原有七天窗口与已购排除判断', () => {
  const body = '安装橱柜想买拉篮，求链接';
  const at = '2026-10-18T14:00:00Z';
  const cutoff = Date.parse(at) + 7 * 86400000;
  const current = intentScore(body, at, '', cutoff);
  assert.equal(workflowCommentReview(body, current, {}, 'candidate')?.accepted, true);
  const expired = intentScore(body, at, '', cutoff + 1);
  assert.equal(workflowCommentReview(body, expired, {}, 'candidate'), null);
  assert.match(workflowCommentReview(body, expired, {}, 'all')!.reason, /超出本流程/);
  const resolved = intentScore('已经买好了', at, '', cutoff);
  assert.equal(workflowCommentReview('已经买好了', resolved, {}, 'excluded')?.accepted, false);
});
