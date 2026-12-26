import { packAsSent } from './pack-edits.js';
import { productionDraft } from './production-workflow.js';
import { isRealEvidence } from './evidence-kind.js';
import { CREATION_ENTRIES, DISTRIBUTION_INTENTS } from './creation-intent.js';
import { studioCreationEntrances, studioPackPreview } from './studio-overview.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g,
  c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

// Both paths use the same eligible angles. An anonymous customer question
// without answer evidence is a writing prompt, never a verified answer.
export function reviewedAngles(customer) {
  return (customer.problemObservation?.problems || [])
    .filter(p => p.current && !p.archived && !p.mergedInto && p.status === 'ready' && p.review && p.answerEvidence?.length)
    .sort((a,b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .flatMap(p => (p.options || p.angles || []).map(a => ({p, a, key:p.id+'|'+a.id})));
}

// Keep provenance alongside the text across navigation. Clearing the input
// explicitly starts a new, independent question.
export const demandSourceFields = '<input type="hidden" name="demandTopicId"><input type="hidden" name="demandTopicBasis">';
export function demandRevision(customer, id) {
  return customer?.problemObservation?.catalog?.find(item => item.id === 'demand:'+id)?.revision;
}
export function setDemandSource(form, id='', basis='') {
  form.elements.demandTopicId.value = id;
  form.elements.demandTopicBasis.value = basis;
}
export function checkDemandSource(form, customer) {
  const { demandTopicId, demandTopicBasis, readerQuestion, title } = form.elements;
  if (!demandTopicId?.value || demandRevision(customer,demandTopicId.value) === demandTopicBasis.value) return;
  const message = '匿名选题已变化或撤回，请重新选择或输入新问题。';
  const field = readerQuestion || title;
  field.value = '';
  field.setCustomValidity(message);
  form.querySelector('.cm-error').textContent = message;
}

function creationTopics(customer) {
  const topics = new Map();
  const add = (title, row) => {
    if (title && !topics.has(title)) topics.set(title, { title, ...row });
  };
  for (const {p,a,key} of reviewedAngles(customer)) {
    if (!p.angleBasis?.[a.id]) continue;
    add(p.question, {label:'已核对', action:'start-problem', id:key});
    break;
  }
  // Only the server's current observation catalog contains source-checked
  // references. Neither conversation contents nor raw comments are rendered.
  const usable = new Set((customer.problemObservation?.catalog || []).map(s => s.id));
  for (const t of customer.demandTopics || []) {
    if (!usable.has('demand:'+t.id)) continue;
    add(t.title, {label:t.kind === 'comment' ? '评论灵感' : '匿名提问', action:'write-topic', id:t.id});
    if (topics.size >= 3) break;
  }
  return [...topics.values()];
}

function recentPreview(customer) {
  for (const pack of customer.drops || []) {
    if (!isRealEvidence(pack) || pack.problemSourceCurrent === false || pack.productReview?.required) continue;
    const shells = packAsSent(pack).shells;
    for (const [platform, posts] of Object.entries(shells)) {
      const post = posts[0];
      if (!post) continue;
      const draft = productionDraft(pack, platform, 0);
      const fields = draft && JSON.stringify(draft.sourceContent) === JSON.stringify(post) ? draft.fields : null;
      const title = fields?.cover || fields?.title || post.cover || post.title;
      if (!title) continue;
      const bundle = pack.productionAssets?.[platform+'|0'];
      const url = fields && bundle && bundle.version === draft.version && bundle.format === draft.format
        ? studioPackPreview(customer.id, pack).url : '';
      return { title, body: fields?.script ?? post.body, platform, id:pack.id, draft:!!fields, url };
    }
  }
}

export function creationPreview(customer, recent) {
  return `<div class="creation-preview" aria-label="内容预览">
    <div class="creation-sheet">
      <div class="creation-byline"><span>${esc(customer.name)}</span><span data-preview-mode></span></div>
      ${recent?.url ? `<img src="${esc(recent.url)}" alt="制作稿封面" loading="lazy">` : ''}
      <strong data-preview-heading></strong>
      <p data-preview-body></p>
      <div class="creation-byline" data-preview-caption></div>
      <dl data-preview-review hidden></dl>
    </div>
    ${recent ? `<button type="button" class="btn ghost" data-cm="open-pack" data-preview-open data-id="${esc(recent.id)}">继续制作</button>` : ''}
  </div>`;
}

export function creationHome(customer, form) {
  const recent = recentPreview(customer);
  const topics = creationTopics(customer);
  return `<section class="creation-start" aria-label="从问题开始创作">
    ${creationPreview(customer, recent)}
    ${form('creation-start', `
      <div class="creation-question-head">
        <label for="creation-starter">这篇想回答什么问题？</label>
        <button type="button" data-cm="manual-start">手动建稿</button>
      </div>
      <textarea id="creation-starter" rows="2" name="starter" maxlength="300" placeholder="写下客户的问题，去掉姓名和联系方式"></textarea>
      ${topics.length ? `<div class="creation-questions">${topics.map(t =>
        `<button type="button" data-cm="${t.action}" data-id="${esc(t.id)}"><span>${esc(t.label)}</span><strong>${esc(t.title)}</strong><span aria-hidden="true">↗</span></button>`
      ).join('')}</div>` : ''}
      ${studioCreationEntrances()}
    `, customer.id)}
  </section>`;
}

export function syncCreationPreview(form, customer) {
  const panel = form?.parentElement?.querySelector('.creation-preview');
  if (!panel || !customer || form.dataset.id !== customer.id) return;
  const {starter, readerQuestion, problemKey, creationPlatform, creationFormat, creationEntry, distributionIntent} = form.elements;
  const selection = problemKey?.value ? reviewedAngles(customer).find(item => item.key === problemKey.value) : null;
  const question = selection ? selection.a.title : (starter || readerQuestion)?.value.trim();
  const recent = starter && !question && recentPreview(customer);
  const idea = starter && !question && !recent && creationTopics(customer)[0];
  const intent = [CREATION_ENTRIES[creationEntry?.value], DISTRIBUTION_INTENTS[distributionIntent?.value]].filter(Boolean).join(' · ');
  const format = {image:'图文',video:'短视频'}[creationFormat?.value];
  const mode = [creationPlatform?.value, format].filter(Boolean).join(' · ');
  panel.querySelector('[data-preview-mode]').textContent = recent ? recent.platform : mode || '选题预览';
  panel.querySelector('[data-preview-heading]').textContent = recent?.title || question || idea?.title || '客户最常问什么？';
  panel.querySelector('[data-preview-body]').textContent = recent?.body || selection?.p.coreAnswer || '';
  panel.querySelector('[data-preview-caption]').textContent = recent ? (recent.draft ? '已保存的制作稿' : '最近作品')
    : intent || (idea ? idea.label : question ? '自拟问题 · 答案待核对' : '填写问题后实时预览');
  const evidence = panel.querySelector('[data-preview-review]');
  evidence.hidden = !selection;
  if (selection) {
    const {reader, takeaway, uncertainties} = selection.p;
    evidence.innerHTML = [['读者', reader], ['读完能做什么', takeaway], ['适用范围与待核对项', uncertainties?.join('；')]]
      .filter(([,text]) => text).map(([label, text]) => `<dt>${label}</dt><dd>${esc(text)}</dd>`).join('');
  }
  const image = panel.querySelector('img');
  if (image) image.hidden = !recent;
  const open = panel.querySelector('[data-preview-open]');
  if (open) open.hidden = !recent;
}
