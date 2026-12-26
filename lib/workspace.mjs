import { contentDigest, createContentRun, deleteContentRun, readContentRun, runContentSteps } from './content-checkpoints.mjs';
import { contentUsage, withModelAccount } from './model-spend.mjs';
import { researchFingerprint } from './research.mjs';
import { packAsSent } from './pack-edits.mjs';
import { feedbackVersion, refreshPlaybook } from './writing-knowledge.mjs';
import {markProblemSources,observationView,problemSource,demandSourceCurrent} from './problem-observation-data.mjs';
import {topicBoardRows} from './topic-board-data.mjs';
import {researchCustomer} from './topic-pool.mjs';
import {isRealEvidence} from '../js/evidence-kind.js';
import {publicationVersionChanged} from '../js/creator-review.js';
import {benchmarkObservation} from './benchmark-observations.mjs';
import { normalizeCreationIntent, creationPlatformError } from '../js/creation-intent.js';
import { withBusinessModelBudget } from './model-budget.mjs';
import { assertComparisonCurrent } from './keyword-comparison.mjs';
import { assertComparisonCopy } from '../js/comparison-copy.js';
import { productScope, isScopeCurrent, scopeHash } from './product-scope.mjs';
import { hartaAcquisitionDisplay } from './harta-display.mjs';
import { creationDocuments, creationEvidenceBasis } from './creation-evidence.mjs';
import { workReferences } from './work-references.mjs';
import { radarHookBasisFromContext, radarHookContext } from './radar-hook-basis.mjs';
import { teamMemberOverview } from '../js/team-overview.js';
import { cachedKeywordBasis } from './keyword-basis-cache.mjs';
import { CUSTOMER_STAGES, customerStage } from '../js/customer-stage.js';
import { customerAttributions } from "../js/acquisition.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ADMIN_EMAIL, workspaceId, isWhitelisted, findUser } from "./auth.mjs";
import { packFromHunt } from "./pack-from-hunt.mjs";
import { collectRepairs, generateBoards, generatePack, generateTodayDrop, sentenceRepairCount } from "./generate.mjs";
import { buildDesk, isTrack } from "./desk.mjs";
import { checkPack } from "./check.mjs";
import { copyKey, shellKey } from "./pack-edits.mjs";
import { CONTENT_STATUSES, contentItemKey } from "./content-workflow.mjs";
import { safeHuntName } from "./industry.mjs";
import { adminSeedWorkspace, SEED_VERSION } from "./pitch-seed.mjs";
import { today } from "./today.mjs";
import { materialTextForPack, readMaterialBatch, deleteMaterialBatch } from "./materials.mjs";
import { INPUT_LIMITS, textField } from "./input-limits.mjs";
import { CONTENT_FIELDS, deliveryFields, platformKind, titleCount } from '../js/platform-content.js';

const dir = () => path.join(process.cwd(), "data", "workspaces");
const materialIds = c => [...new Set([...(c.materialBatchIds || []), c.materialBatchId].filter(Boolean))];
export const customerCreationDocuments = (email, space, customer, scope) => creationDocuments(email, space, customer, scope, readMaterialBatch);
export const customerMaterialText = (email, c) => materialIds(c).map(id => materialTextForPack(readMaterialBatch(email, id))).filter(Boolean).join('\n\n【补充资料】\n');

function emptyWorkspace() {
  return {
    customers: [],
    ledger: [],
    feedback: {},
    contentStates: {},
    usingId: "",
  };
}

function fileFor(email) {
  fs.mkdirSync(dir(), { recursive: true });
  return path.join(dir(), `${workspaceId(email)}.json`);
}

function normalize(space, email) {
  const next = {
    customers: (space.customers || []).map((c) => {
      const packs = (Array.isArray(c.packs) ? c.packs : []).map((pack) => ({
        ...pack,
        // 行业包和红线会更新。旧档每次读出来都按当前规则重查，不能继续带着旧检查结果复制。
        checks: checkPack(pack, c.hunt),
      }));
      const drops = (Array.isArray(c.drops) ? c.drops : []).map((drop) => ({
        ...drop,
        checks: checkPack(drop, c.hunt),
      }));
      return { ...c, materialReady: c.materialReady ?? (c.materialBatchId ? materialTextForPack(readMaterialBatch(email, c.materialBatchId)).trim().length >= 60 : false), packs, drops };
    }),
    ledger: (space.ledger || []).map((r) => ({ ...r })),
    feedback: space.feedback || {},
    contentStates: space.contentStates || {},
    usingId: space.usingId || "",
    seedVersion: space.seedVersion || 0,
    acquisition: space.acquisition || { tasks: [], signals: [], leads: [], publications: [], accounts: [], logs: [] },
  };
  // Older corrections updated the publication but left its original outcomes
  // active. Reconcile on read before any customer-only report or creator brief.
  const index=rows=>new Map((rows||[]).map(p=>[JSON.stringify([p.customerId,p.id]),p]));
  const publications=index(space.acquisition?.publications),accounts=index(space.acquisition?.accounts);
  for(const customer of next.customers){
    const check=row=>{
      if(!row?.publicationId)return;
      const pub=publications.get(JSON.stringify([customer.id,row.publicationId]));
      const account=accounts.get(JSON.stringify([customer.id,row.accountId]));
      // Older workspaces may have links but no publication catalogue. A
      // missing entry proves removal only for a versioned, tracked source.
      const removed=!pub && Array.isArray(space.acquisition?.publications) &&
        (row.revision || (Number.isSafeInteger(row.publicationVersion) && row.publicationVersion>0));
      if(removed || (account&&!isRealEvidence(account)) || (pub&&(!isRealEvidence(pub) ||
          (pub.status && pub.status!=='published') || publicationVersionChanged(row,pub)))){
        row.publicationUnavailable=true;
      }else delete row.publicationUnavailable;
    };
    for(const row of customer.accountReviewOutcomes||[])check(row);
    for(const window of customer.orderReviewWindows||[])for(const row of window.rows||[])check(row);
    for(const pack of [...customer.drops,...customer.packs])for(const rows of Object.values(pack.outcomes||[]))for(const row of rows||[])check(row);
  }
  /* 早先种进超管本子的三条演示台账没打标记，真记一笔之后就分不出来了。
   * 按内容精确认领补上标记：认的是原话，别的行不会被误伤。 */
  const DEMO_TALKS = new Set([
    "先把朋友圈那条发我",
    "基台是原厂的吗，先发我报价单",
    "先别发效果图，把适应症和分项价发我",
  ]);
  for (const r of next.ledger) {
    if (!r.demo && DEMO_TALKS.has(r.talk)) r.demo = true;
  }
  return next;
}

function shouldSeedAdmin(email, space) {
  return (
    String(email || "").toLowerCase() === ADMIN_EMAIL &&
    space.customers.length === 0 &&
    space.seedVersion !== SEED_VERSION
  );
}

export function readWorkspace(email) {
  const file = fileFor(email);
  if (!fs.existsSync(file)) {
    const blank = emptyWorkspace();
    const data = shouldSeedAdmin(email, blank) ? adminSeedWorkspace() : blank;
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
    return data;
  }
  const raw = normalize(JSON.parse(fs.readFileSync(file, "utf8")), email);
  if (shouldSeedAdmin(email, raw)) {
    const seeded = adminSeedWorkspace();
    fs.writeFileSync(file, JSON.stringify(seeded, null, 2) + "\n");
    return seeded;
  }
  // Recompute permission and source status from current records, including
  // expiring documents. Never write this transient flag into historical packs.
  for(const customer of raw.customers)markProblemSources(customer,raw.acquisition);
  return raw;
}

export function writeWorkspace(email, data) {
  const { desk: _desk, ...rest } = data || {};
  void _desk;
  const file = fileFor(email);
  const temporary = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(rest, null, 2) + "\n");
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
  return data;
}

export function publicWorkspace(space) {
  const worksByCustomer=new Map();
  for(const work of space.acquisition?.works||[]){if(!worksByCustomer.has(work.customerId))worksByCustomer.set(work.customerId,new Map());worksByCustomer.get(work.customerId).set(work.id,work);}
  return { ...space, acquisition: hartaAcquisitionDisplay(space.acquisition), customers: space.customers.map(c => {
    markProblemSources(c,space.acquisition);
    const decorate=p=>{
      if(p.problemSourceCurrent===false)p={...p,problemSourceCurrent:false};
      if(!p.productScope)return p;
      let scope,comparisonStale='';
      try{scope=productScope(space,c.id,p.productScope);}catch{}
      try{assertComparisonCurrent(space,c.id,p.productComparison);}catch(error){comparisonStale=error.message;}
      return {...p,...(comparisonStale?{comparisonStale}:{}),productReview:{required:Boolean(comparisonStale)||!scope||scope.hash!==p.productScope.hash,currentHash:scope?.hash||'',contentHash:scopeHash([p.shells,p.edits])}};
    };
    const hookEntries=Object.entries(c.radarHooks||{}).filter(([,h])=>h?.text),radarHookStatuses=Object.create(null),context=hookEntries.length?radarHookContext(c,{}):null,works=worksByCustomer.get(c.id);
    for(const [id,hook] of hookEntries){const work=works?.get(id);radarHookStatuses[id]=!isRealEvidence(work) || !['小红书','抖音','公众号','TikTok'].includes(work.platform)?'missing':hook.basis===radarHookBasisFromContext(context,work)?'current':'stale';}
    const {creativeLab: _privateLab, ...visibleCustomer}=researchCustomer(c,space.acquisition);
    return {...visibleCustomer,...(_privateLab?{hasCreativeHistory:true}:{}),problemObservation:observationView(c,space.acquisition,space.feedback),benchmarkGroups:(c.benchmarkGroups||[]).map(g=>({...g,observation:benchmarkObservation(g,c.id,space.acquisition)})),packs:(c.packs||[]).map(decorate),drops:(c.drops||[]).map(decorate),keywordOpportunities:cachedKeywordBasis(c),radarHookStatuses,topicBoard:topicBoardRows(c,space.acquisition)};
  }), desk: buildDesk(space) };
}

/* ——— 出档是个长活，得在后台跑 ———
 * 实测一份快档 96 秒，一份补给档 155 秒。让 HTTP 请求等着有两个毛病：
 * 销售盯着转圈两分半，以及——更要命的——中途他改了别的东西，
 * 出档那条线握着两分钟前读出来的工作区写回去，把人家的改动整个盖掉。
 *
 * 所以规矩是：模型跑的时候手里不许攥着工作区。先跑模型，跑完再重新读一次，
 * 改完立刻写。 */

const running = new Map();
// 超时清除界面上的任务锁不等于上游请求已经结束。资源名额必须跟随真实 Promise。
const activeJobs = new Map();
const activeRecovery = new Map();
export const hasContentJobs = () => activeJobs.size > 0;
const JOB_ACCOUNT_LIMIT = 2;
const JOB_GLOBAL_LIMIT = 8;
const accountKey = email => String(email || '').trim().toLowerCase();
function jobCapacityError(email) {
  const account = accountKey(email);
  if ([...activeJobs.values()].filter(owner => owner === account).length >= JOB_ACCOUNT_LIMIT) {
    return { error: '已有两项内容任务正在处理，请等其中一项完成后再试', status: 429, retryAfter: 30 };
  }
  if (activeJobs.size >= JOB_GLOBAL_LIMIT) {
    return { error: '当前内容任务较多，请稍后再试', status: 429, retryAfter: 30 };
  }
  return null;
}

function jobKey(email, customerId) {
  return `${accountKey(email)}:${customerId}`;
}

/** 改一个客户身上的一小块，读改写就地完成，不跨越 await。 */
function touchCustomer(email, customerId, fn) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return null;
  fn(c, space);
  writeWorkspace(email, space);
  return space;
}

/**
 * 后台出一份档。立刻返回，让界面先画出「正在出档」。
 * make() 只负责跑模型，不许碰工作区。
 * apply 决定结果怎么落：默认是往 packs 头上插一份新档；
 * 补分镜这种改老档的活，传自己的 apply，在最新读出来的客户上改。
 */
function startJob(email, customerId, kind, make, apply, recovery) {
  const key = jobKey(email, customerId);
  if (running.has(key)) return { error: "这个客户正在出档，等它跑完" };
  const capacityError = jobCapacityError(email);
  if (capacityError) return capacityError;
  const jobId = `j-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const startedAt = Date.now();

  const started = touchCustomer(email, customerId, (c) => {
    c.job = {
      id: jobId,
      ...(recovery ? {recoveryId: recovery.id} : {}),
      kind,
      startedAt,
      updatedAt: startedAt,
      progress: 5,
      stage: "已排队，准备开始",
    };
    delete c.lastFail;
  });
  if (!started) {
    return { error: "没有这个客户" };
  }
  running.set(key, jobId);
  activeJobs.set(jobId, accountKey(email));
  if(recovery)activeRecovery.set(jobId,recovery.id);

  /* extra 是生成层顺路报上来的计数字段（如 copiesDone/shellsDone），
   * 原样铺进 job，界面拿它显示「文案 2/3」这种真实份数。 */
  const report = (progress, stage, extra = null) => {
    touchCustomer(email, customerId, (c) => {
      if (c.job?.id !== jobId) return;
      const next = Math.max(Number(c.job.progress) || 0, Math.min(96, Math.round(Number(progress) || 0)));
      c.job = {
        ...c.job,
        ...(extra && typeof extra === "object" ? extra : null),
        progress: next,
        stage: String(stage || c.job.stage || `正在${kind}`),
        updatedAt: Date.now(),
      };
    });
  };

  (async () => {
    try {
      const generate=()=>make(started.customers.find(x=>x.id===customerId),report);
      const made = await withBusinessModelBudget(email, customerId, 'content-generation', ()=>
        recovery ? withModelAccount(email,()=>runContentSteps(email,customerId,recovery.id,recovery.confirmed,generate)) : generate(), recovery?.id || jobId);
      const usage=recovery ? contentUsage(email,recovery.id) : null;
      if (usage) made.modelUsage={...usage,elapsedMs:Date.now()-recovery.created,posts:made.execution?.length || 0};
      report(96, "内容已生成，正在保存");
      let applied=false;
      touchCustomer(email, customerId, (c, space) => {
        if (c.job?.id !== jobId) return;
        if (apply) {
          apply(c, space, made);
        } else {
          made.shareToken = "";
          made.sharePath = "";
          c.packs = [made, ...(c.packs || [])];
        }
        c.lastRun = {
          kind,
          status: "done",
          ...(usage ? {usage:made.modelUsage} : {}),
          startedAt,
          finishedAt: Date.now(),
          message: `${kind}已完成`,
        };
        c.job = null;
        applied=true;
      });
      if(recovery && applied)deleteContentRun(email,customerId,recovery.id);
    } catch (err) {
      const info=recovery && !/已变化/.test(err.message) ? contentRecovery(email,customerId,recovery.id) : null;
      const message = (info?.stage ? info.stage+'中断。' : '')+(err.message || "这次没出成");
      touchCustomer(email, customerId, (c) => {
        if (c.job?.id !== jobId) return;
        c.job = null;
        c.lastFail = message;
        c.lastRun = {
          kind,
          status: "failed",
          ...(info ? {recovery:info} : {}),
          startedAt,
          finishedAt: Date.now(),
          message,
        };
      });
    } finally {
      if (running.get(key) === jobId) running.delete(key);
      activeJobs.delete(jobId);
      activeRecovery.delete(jobId);
    }
  })().catch(() => {
    // 连错误状态都无法落盘时，不能让后台 Promise 拒绝终止整个服务。
    // 不记录上游原始错误（可能含凭证）；持久化任务由 sweepStaleJobs 在恢复后清理。
    console.error('Harta 后台任务状态保存失败，请检查工作区存储。');
  });

  return { workspace: started };
}

/* 进程重启会把内存里的 running 清空，硬盘上的 job 却还写着「跑着」。
 * 那种档永远不会自己回来，界面上得说清楚，不能一直转圈。
 * running 是在写 job 之前就挂上的：只要这台进程没在跑它，超出一小段宽限就是死档。
 * 宽限留 90 秒，兜住读文件的钟差；模型真挂在手里的情况另有 25 分钟上限。 */
const JOB_STALE_MS = 25 * 60 * 1000;
const JOB_GRACE_MS = 90 * 1000;

function contentRecovery(email,customerId,id) {
  const row=readContentRun(email,customerId,id);
  if (!row || Date.now()-row.created>=86400000) return null;
  return {id:row.id,stage:row.stage||'准备资料',uncertain:row.uncertain,expiresAt:row.created+86400000};
}

export function sweepStaleJobs(email) {
  const space = readWorkspace(email);
  let dirty = false;
  for (const c of space.customers || []) {
    if (!c.job) continue;
    const age = Date.now() - (c.job.startedAt || 0);
    const dead =
      age > JOB_STALE_MS || (!running.has(jobKey(email, c.id)) && (c.job.recoveryId || age > JOB_GRACE_MS));
    if (dead) {
      if (running.get(jobKey(email, c.id)) === c.job.id) running.delete(jobKey(email, c.id));
      const startedAt = Number(c.job.startedAt) || Date.now();
      const kind = c.job.kind || "生成任务";
      const info=c.job.recoveryId ? contentRecovery(email,c.id,c.job.recoveryId) : null;
      c.job = null;
      c.lastFail = info ? info.stage+'中断，已完成的步骤已保存。' : "上次出档中断了（服务重启或超时），点重出再来一次";
      c.lastRun = {
        kind,
        status: "failed",
        ...(info ? {recovery:info} : {}),
        startedAt,
        finishedAt: Date.now(),
        message: c.lastFail,
      };
      dirty = true;
    }
  }
  if (dirty) writeWorkspace(email, space);
  return space;
}

export function addCustomer(email, input) {
  const space = readWorkspace(email);
  const batch = input.materialBatchId ? readMaterialBatch(email, input.materialBatchId) : null;
  if (input.materialBatchId && !batch) return { error: "这批资料不存在或不属于当前账号，请重新上传" };
  const track = String(input.track || "").trim();
  if (!isTrack(track)) return { error: "建档时要说清是拓新还是存量" };
  // 拓新建档会立即启动任务；拒绝必须发生在写入客户之前，避免重试时重复建档。
  if (track === '拓新') {
    const capacityError = jobCapacityError(email);
    if (capacityError) return capacityError;
  }
  const fields = {
    name: textField(input.name, "客户名", INPUT_LIMITS.customerName, { required: true }),
    city: textField(input.city, "城市", INPUT_LIMITS.city),
    pitch: textField(input.pitch, "一句话卖点", INPUT_LIMITS.pitch, { required: true }),
    link: textField(input.link, "客户网页链接", INPUT_LIMITS.materialUrl),
    material: textField(input.material, "销售补充", INPUT_LIMITS.salesMaterial),
  };
  const invalid = Object.values(fields).find((field) => field.error);
  if (invalid) return { error: invalid.error };
  const customer = {
    id: `c${Date.now()}-${crypto.randomBytes(6).toString('hex')}`,
    name: fields.name.text,
    firstResults: {startedAt:new Date().toISOString()},
    hunt: String(input.hunt || "").trim(),
    pitch: fields.pitch.text,
    city: fields.city.text,
    link: fields.link.text,
    track,
    stage: track === '存量' ? 'cooperating' : 'new',
    materials: batch
      ? (batch.sources || []).map(({ text, storedName, ...source }) => source)
      : [],
    materialAnalysis: batch?.analysis || null,
    materialReady: materialTextForPack(batch).trim().length >= 60,
    materialBatchId: batch?.id || "",
    salesMaterial: fields.material.text,
    using: true,
    packs: [],
    drops: [],
  };
  const hunt = safeHuntName(customer.hunt);
  if (!hunt) return { error: "猎场名只能是中英文数字，24 个字以内" };
  customer.hunt = hunt;

  // 客户先落地：销售刚填完一整张表，不能让他等模型，更不能因为模型没回就让他重填
  space.customers = space.customers.map((c) => ({ ...c, using: false }));
  space.customers.push(customer);
  space.usingId = customer.id;
  writeWorkspace(email, space);

  if (track === "存量") return { workspace: space };

  // 销售亲手补的原话优先放前面；生成层控制上下文时也不会先吞掉这段。
  const material = [fields.material.text, materialTextForPack(batch)]
    .filter(Boolean)
    .join("\n\n【已读取的附件与网页】\n");
  return startJob(email, customer.id, "出判断", (c, report) =>
    generatePack(c, { link: c.link, material, onProgress: report }),
  );
}

export function setGrowthDirection(email, customerId, direction) {
  const field = textField(direction, "调整方向", 2000);
  if (field.error) return { error: field.error };
  const space = readWorkspace(email);
  const customer = (space.customers || []).find((c) => c.id === customerId);
  if (!customer) return { error: "没有这个客户" };
  customer.growthDirection = field.text;
  customer.directionUpdatedAt = new Date().toISOString();
  writeWorkspace(email, space);
  return { workspace: space };
}

export function setTrack(email, customerId, track) {
  if (!isTrack(track)) return { error: "种类只认拓新还是存量" };
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return { error: "没有这个客户" };
  const stage = track === '存量' ? 'cooperating' : customerStage(c) === 'following' ? 'following' : 'new';
  return setCustomerStage(email, customerId, stage);
}

export function setCustomerStage(email, customerId, stage) {
  if (!Object.hasOwn(CUSTOMER_STAGES, stage)) return { error: '请选择有效的客户阶段' };
  const space = readWorkspace(email);
  const customer = space.customers.find(c => c.id === customerId);
  if (!customer) return { error: '没有这个客户' };
  if (customer.job) return { error: '当前任务完成后再调整客户阶段' };
  const previous = customerStage(customer);
  customer.stage = stage;
  customer.track = stage === 'cooperating' ? '存量' : '拓新';
  if (previous !== stage) {
    customer.stageHistory = [...(customer.stageHistory || []), { from: previous, to: stage, at: new Date().toISOString() }];
  }
  writeWorkspace(email, space);
  return { workspace: space };
}

export function updateCustomerBusiness(email, customerId, input) {
  const fields = {
    pitch: textField(input.pitch, '业务简介', INPUT_LIMITS.pitch, { required: true }),
    city: textField(input.city, '城市', INPUT_LIMITS.city),
    salesMaterial: textField(input.salesMaterial, '业务补充', INPUT_LIMITS.salesMaterial),
  };
  const invalid = Object.values(fields).find(f => f.error);
  if (invalid) return { error: invalid.error };
  const space = readWorkspace(email);
  const customer = space.customers.find(c => c.id === customerId);
  if (!customer) return { error: '没有这个客户' };
  for (const [key, field] of Object.entries(fields)) customer[key] = field.text;
  writeWorkspace(email, space);
  return { workspace: space };
}

/* 资料包裹的删除与重建。新资料来了要能整批换掉：删的是归档原件、抽取正文、
 * 语音转写和资料梳理，之后出档不再带这些资料；历史出档不受影响。
 * 批次目录只有在没有任何客户引用时才真删，防止两个客户共用一批时误删。 */
function freeMaterialBatch(space, email, batchId, keepBatchId = "") {
  if (!batchId || batchId === keepBatchId) return;
  const stillUsed = (space.customers || []).some((c) => materialIds(c).includes(batchId));
  if (!stillUsed) deleteMaterialBatch(email, batchId);
}

export function clearCustomerMaterials(email, customerId) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return { error: "没有这个客户" };
  if (!c.materialBatchId && !(c.materials || []).length) {
    return { error: "这个客户还没有归档资料" };
  }
  const old = materialIds(c);
  c.materials = [];
  c.materialAnalysis = null;
  c.materialReady = false;
  c.materialBatchId = "";
  c.materialBatchIds = [];
  // 先摘引用再释放：客户自己还挂着旧批次时，"仍被引用"永远为真
  writeWorkspace(email, space);
  old.forEach(id => freeMaterialBatch(space, email, id));
  return { workspace: space };
}

export function replaceCustomerMaterials(email, customerId, batchId, { append = false } = {}) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return { error: "没有这个客户" };
  const batch = readMaterialBatch(email, batchId);
  if (!batch) return { error: "这批资料不存在或不属于当前账号，请重新上传" };
  const old = materialIds(c);
  if (append && old.includes(batch.id)) return { workspace: space };
  // 每批的源文件编号都从 s1 开始，合并时必须带批次，避免摘要串到另一份文件。
  const qualify = (row, batchId) => ({...row, id: String(row.id).includes(':') ? row.id : `${batchId}:${row.id}`});
  const prior = append && c.materialAnalysis ? {...c.materialAnalysis, sourceNotes:(c.materialAnalysis.sourceNotes || []).map(row=>qualify(row,c.materialBatchId))} : null;
  const analysis = batch.analysis ? {...batch.analysis, sourceNotes:(batch.analysis.sourceNotes || []).map(row=>qualify(row,batch.id))} : null;
  c.materials = [...(append ? (c.materials || []).map(row=>qualify(row,c.materialBatchId)) : []), ...(batch.sources || []).map(({ text, storedName, ...source }) => qualify(source,batch.id))];
  c.materialAnalysis = analysis;
  if (prior) {
    c.materialAnalysis ||= {};
    c.materialAnalysis.overview = [prior.overview, batch.analysis?.overview].filter(Boolean).join('\n\n');
    for (const key of ['offer','audience','proof','risks','missing','sourceNotes']) c.materialAnalysis[key] = [...(prior[key] || []), ...(analysis?.[key] || [])];
  }
  c.materialReady = (append && c.materialReady) || materialTextForPack(batch).trim().length >= 60;
  c.materialBatchId = batch.id;
  c.materialBatchIds = append ? [...old, batch.id] : [batch.id];
  writeWorkspace(email, space);
  if (!append) old.forEach(id => freeMaterialBatch(space, email, id, batch.id));
  return { workspace: space };
}

/* 包裹页的删除：过时的、出废的档整份拿掉。甲方分享链接随之失效；
 * 台账记录和已记的回音不动——那是发生过的事，不跟着档一起消失。 */
export function removePack(email, customerId, packId) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return { error: "没有这个客户" };
  const id = String(packId || "");
  const hadPack = (c.packs || []).some((p) => p.id === id);
  const hadDrop = (c.drops || []).some((p) => p.id === id);
  if (!hadPack && !hadDrop) return { error: "这份档已经不在了" };
  c.packs = (c.packs || []).filter((p) => p.id !== id);
  c.drops = (c.drops || []).filter((p) => p.id !== id);
  writeWorkspace(email, space);
  return { workspace: space };
}

/** 重出：上次没出成，或者出的不满意，照同一份资料再跑一次。新的排在最前面。 */
export function repack(email, customerId, input = {}) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return { error: "没有这个客户" };
  if (!isTrack(c.track)) return { error: "先标明这家是拓新还是存量" };
  if (c.track === "存量") return { error: '合作客户请使用内容生成入口，诊断接口不会启动内容任务' };
  const extra = textField(input.material, "本次补充", INPUT_LIMITS.salesMaterial);
  if (extra.error) return { error: extra.error };
  return startJob(email, customerId, "重出", (cur, report) => {
    const archived = customerMaterialText(email, cur);
    const material = [cur.salesMaterial, extra.text, archived]
      .filter(Boolean)
      .join("\n\n【补充资料】\n");
    return generatePack(cur, { link: cur.link, material, onProgress: report });
  });
}

/**
 * 补给：给一个已经在用素材的客户补一批新的。
 * 新的一批排到最前面成为当前档，上一批留在历史里能翻回去看。
 * 手动点，不定时跑：客户没在发的时候补货等于对着空气烧钱。
 */
export function refillPack(email, customerId) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return { error: "没有这个客户" };
  if (!isTrack(c.track)) return { error: "先标明这家是拓新还是存量" };
  if (c.track === "存量") return dropToday(email, customerId);
  return { error: "拓新客户出判断，不出每日内容" };
}

function applyTodayDrop(c, _space, made) {
  const day = today();
  made.date = day;
  made.shareToken = "";
  made.sharePath = "";
  const sameDay = (c.drops || []).filter((d) => d.date === day || d.deliveredAt === day || d.createdAt === day);
  made.batch = sameDay.length + 1;
  c.drops = [made, ...(c.drops || [])];
  c.lastDropAt = day;
  c.lastFail = undefined;
}

// Capture only inputs used by this batch, excluding job progress and unrelated
// customers. A long-running generation must not silently save an obsolete draft.
function todayDropBasis(email, customer, space, scope) {
  const fields=['name','hunt','city','pitch','salesMaterial','factCards','materialAnalysis','growthDirection','growthGoal','growthCriteria','creatorProfile','creatorMemories','creatorPackSettings','creationStandards','painClusters','benchmarkTeardowns','huntCalibration','playbook','research','keywordLibraries','packs','drops'];
  const business=Object.fromEntries(fields.map(key=>[key,customer[key] ?? null]));
  const ids=[...(customer.packs||[]),...(customer.drops||[])].map(pack=>`${pack.id}-`);
  const feedback=Object.fromEntries(Object.entries(space.feedback||{}).filter(([key])=>ids.some(id=>key.startsWith(id))).sort(([a],[b])=>a.localeCompare(b)));
  const businessScope=space.acquisition?.businessScopes?.find(row=>row.customerId===customer.id);
  const basis=[business,feedback,customerMaterialText(email,customer),creationEvidenceBasis(customerCreationDocuments(email,space,customer,scope))];
  if(businessScope)basis.push(businessScope);
  return JSON.stringify(basis);
}

export function dropToday(email, customerId, scopeInput) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => x.id === customerId);
  if (!c) return { error: "没有这个客户" };
  const requestedId=scopeInput?.resumeJobId;
  const confirmed=scopeInput?.confirmUnknown===true;
  let resume;
  if (requestedId) {
    if (typeof requestedId!=='string' || c.lastRun?.recovery?.id!==requestedId || c.job) return {error:'找不到这项可继续的内容任务，请刷新'};
    resume=readContentRun(email,customerId,requestedId);
    if (!resume || Date.now()-resume.created>=86400000) return {error:'研究快照已超过24小时，请重新创建内容'};
    if(resume.uncertain && !confirmed) return {error:'上次请求可能已计费，确认重新请求后可继续',status:409};
    if([...activeRecovery.values()].includes(requestedId))return {error:'上一次请求仍在进行，请稍后查看',status:409};
    scopeInput=resume.input;
  }
  if (scopeInput === undefined && !isTrack(c.track)) return { error: "先标明这家是拓新还是存量" };
  if (scopeInput === undefined && c.track !== "存量") return { error: "拓新客户出判断，不出每日内容" };
  const scope=productScope(space,customerId,scopeInput||{});
  const problemKey=scopeInput?.problemKey || '';
  const problem=problemKey ? problemSource(c,space.acquisition,problemKey,scope) : null;
  if(problemKey && (!problem?.snapshot.review || problem.snapshot.status!=='ready' || !problem.snapshot.answerEvidence?.length || problem.basis!==scopeInput?.problemBasis)) return {error:'问题或答案依据已变化，或不适用于所选产品规格，请刷新后重新选题'};
  const topic=scopeInput?.demandTopicId || scopeInput?.demandTopicBasis
    ? {demandTopicId:scopeInput.demandTopicId,demandTopicBasis:scopeInput.demandTopicBasis} : undefined;
  if(topic && (problemKey || !demandSourceCurrent(c,space.acquisition,topic)))return {error:'匿名选题已变化或不可再用于创作，请重新选择',status:409};
  const readerQuestion=scopeInput?.readerQuestion || '';
  if(typeof readerQuestion!=='string'||readerQuestion.length>300) return {error:'读者问题最多300字'};
  const creationIntent=normalizeCreationIntent(scopeInput||{});
  const requestedPlatform=scopeInput?.creationPlatform || '';
  const requestedFormat=scopeInput?.creationFormat || '';
  const platformError=creationPlatformError(requestedPlatform,requestedFormat);
  if(platformError)return {error:platformError};
  const feedback = space.feedback || {};
  const referenceIds=scopeInput?.referenceWorkIds || [];
  const references=workReferences(space,customerId,referenceIds);
  const capacity=jobCapacityError(email);
  if(capacity || running.has(jobKey(email,customerId)))return capacity || {error:'这个客户正在出档，等它跑完'};
  const generationBasis=todayDropBasis(email,c,space,scope);
  const sourceBasis=()=>researchFingerprint({});
  const configBasis=sourceBasis();
  const basis=contentDigest([generationBasis,configBasis,scope.hash,references,problem?.basis || '',readerQuestion,creationIntent,requestedPlatform,requestedFormat,...(topic?[topic]:[])]);
  if(resume && resume.basis!==basis){
    const error='业务资料、模型、研究来源或选题已变化，请用当前资料重新创建内容';
    touchCustomer(email,customerId,customer=>{
      if(customer.lastRun?.recovery?.id!==resume.id)return;
      delete customer.lastRun.recovery;
      customer.lastRun.message=customer.lastFail=error;
    });
    deleteContentRun(email,customerId,resume.id);
    return {error,status:409};
  }
  const input={...creationIntent,...topic,creationPlatform:requestedPlatform,creationFormat:requestedFormat,productIds:scope.productIds,skuIds:scope.skuIds,referenceWorkIds:referenceIds,readerQuestion,problemKey,problemBasis:problem?.basis};
  const prior=c.lastRun?.recovery;
  if(!resume && prior?.expiresAt>Date.now() && ![...activeRecovery.values()].includes(prior.id)){
    const last=readContentRun(email,customerId,prior.id);
    if(last?.basis===basis){
      if(last.uncertain)return {error:'这批内容有未确认的供应商请求，请在生成任务中确认后继续',status:409};
      resume=last;
    }
  }
  const researchAt=resume?.created || Date.now();
  const recovery={id:resume?.id || createContentRun(email,customerId,basis,input,researchAt),created:researchAt,confirmed:!!resume && confirmed};
  return startJob(
    email,
    customerId,
    "出今日",
    async (cur, report) => {
      const scoped={...(scope.products.length?{...cur,pitch:scope.products.map(p=>p.name).join('、'),salesMaterial:scope.text,factCards:[],materialAnalysis:null}:cur),
        creationDocuments:customerCreationDocuments(email,space,cur,scope),creationScopeNames:scope.skus.map(s=>s.name)};
      const made=await generateTodayDrop({...scoped,...creationIntent,businessScope:space.acquisition?.businessScopes?.find(row=>row.customerId===customerId),reviewedProblem:problem?.snapshot,readerQuestion:problem?'':readerQuestion.trim(),workReferences:references,requestedPlatform,requestedFormat}, feedback, { material:scope.products.length?scope.text:customerMaterialText(email,cur), ledger:space.ledger,learningSpace:space,onProgress:report,researchAt });
      made.origin={...(made.origin||{}),...creationIntent,requestedPlatform,requestedFormat};
      if(problem) made.topicSnapshot={id:'problem:'+problemKey,title:problem.snapshot.title,source:problem.snapshot,sourceBasis:problem.basis};
      else if(readerQuestion.trim()) made.origin.readerQuestion=readerQuestion.trim();
      made.productScope=scope;
      made.workReferences=references;
      return made;
    },
    (cur,latest,made)=>{
      if(sourceBasis()!==configBasis || todayDropBasis(email,cur,latest,scope)!==generationBasis)throw new Error("生成期间业务资料或创作依据已变化，请按最新资料重新生成");
      if(!demandSourceCurrent(cur,latest.acquisition,topic))throw new Error('生成期间匿名选题已变化或撤回，请重新选择');
      if(problem && problemSource(cur,latest.acquisition,problemKey,scope)?.basis!==problem.basis) throw new Error('生成期间问题或答案依据已变化，请重新核对');
      made.productReviewRequired=!isScopeCurrent(latest,customerId,scope);applyTodayDrop(cur,latest,made);
    },
    recovery,
  );
}

export function setFeedback(email, key, value) {
  const space = readWorkspace(email);
  const entry = (space.customers || []).flatMap(customerAttributions).find((entry) => entry.key === key);
  if (!entry || !["replied", "dead"].includes(value)) return space;
  space.feedback = space.feedback || {};
  space.feedback[key] = value;
  const customer=space.customers.find(c=>[...(c.drops||[]),...(c.packs||[])].some(p=>p.id===entry.packId));
  const pack=[...(customer.drops||[]),...(customer.packs||[])].find(p=>p.id===entry.packId);
  pack.feedbackVersions||={};
  const version=feedbackVersion(customer,pack,entry,space);
  if(!pack.feedbackVersions[key] || version.publicationId)pack.feedbackVersions[key]=version;
  markPublished(space, entry.contentKeys);
  refreshPlaybook(space,customer);
  writeWorkspace(email, space);
  return space;
}

function contentKeys(pack) {
  const keys = new Set();
  for (const [group, lines] of Object.entries(pack?.copies || {})) {
    for (let i = 0; i < (lines || []).length; i += 1) {
      keys.add(contentItemKey(pack.id, copyKey(group, i)));
    }
  }
  for (const [platform, items] of Object.entries(pack?.shells || {})) {
    for (let i = 0; i < (items || []).length; i += 1) {
      const item = typeof items[i] === "string" ? { title: items[i] } : items[i] || {};
      for (const field of CONTENT_FIELDS) {
        if (item[field] || pack.edits?.[shellKey(platform,i,field)]?.now) keys.add(contentItemKey(pack.id, shellKey(platform, i, field)));
      }
    }
  }
  return keys;
}

function markPublished(space, keys) {
  space.contentStates ||= {};
  for (const key of keys) {
    const previous = space.contentStates[key] || {};
    space.contentStates[key] = { ...previous, status: "published", publishedAt: previous.publishedAt || new Date().toISOString() };
  }
}

function validDate(value) {
  if (!value) return "";
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text ? null : text;
}

/** 内容库批量状态。只认当前账号真实拥有的行 key，避免跨客户写状态。 */
export function setContentState(email, { packId, keys, status, plannedAt } = {}) {
  const list = [...new Set((Array.isArray(keys) ? keys : []).map(String))];
  if (!list.length) return { error: "先勾选要处理的内容" };
  if (list.length > 200) return { error: "一次最多处理 200 条" };
  if (!CONTENT_STATUSES.includes(status)) return { error: "内容状态不对" };
  const plan = validDate(plannedAt);
  if (plan === null) return { error: "计划日期不对" };
  const space = readWorkspace(email);
  let pack = null;
  for (const c of space.customers || []) {
    pack = [...(c.drops || []), ...(c.packs || [])].find((row) => row.id === packId);
    if (pack) break;
  }
  if (!pack || pack.tier !== "今日") return { error: "找不到这份内容批次" };
  const owner=space.customers.find(c=>[...(c.drops||[]),...(c.packs||[])].some(p=>p.id===packId));
  if(status==='published'&&pack.productComparison){
    try{
      assertComparisonCurrent(space,owner.id,pack.productComparison);
      for(const posts of Object.values(packAsSent(pack).shells))for(const post of posts)assertComparisonCopy(pack.productComparison,{script:post.body});
    }catch(error){return {error:error.message};}
  }
  if(status==='published'&&!isScopeCurrent(space,owner.id,pack.productScope))return {error:'产品资料已变化，请核对当前内容后再登记发布'};
  const allowed = contentKeys(pack);
  if (list.some((key) => !allowed.has(key))) return { error: "所选内容不属于这份批次" };
  space.contentStates = space.contentStates || {};
  const now = new Date().toISOString();
  for (const key of list) {
    const previous = space.contentStates[key] || {};
    const next = {
      ...previous,
      status,
      plannedAt: plannedAt === undefined ? (previous.plannedAt || "") : plan,
    };
    if (status === "published") next.publishedAt = previous.publishedAt || now;
    else delete next.publishedAt;
    if (status === "pending" && !next.plannedAt) delete space.contentStates[key];
    else space.contentStates[key] = next;
  }
  writeWorkspace(email, space);
  return { workspace: space, updated: list.length };
}

export function scheduleContent(email, {customerId,packId,keys,expectedStatus,expectedDate,plannedAt} = {}) {
  if (!Array.isArray(keys) || !keys.length || !['pending','selected','paused'].includes(expectedStatus) || typeof expectedDate!=='string' || typeof plannedAt!=='string') return {error:'排期信息不完整'};
  const space=readWorkspace(email), customer=space.customers.find(c=>c.id===customerId);
  const pack=[...(customer?.drops || []),...(customer?.packs || [])].find(p=>p.id===packId);
  if(!pack) return {error:'找不到该业务的内容批次'};
  const allowed=contentKeys(pack);
  if(keys.some(key=>typeof key!=='string' || !allowed.has(key) || !key.startsWith(`${packId}::`) || !key.slice(packId.length+2).includes('|'))) return {error:'所选内容不属于这份批次'};
  if(keys.some(key=>{const state=space.contentStates?.[key];return (state?.status || 'pending')!==expectedStatus || (state?.plannedAt || '')!==expectedDate;})) return {error:'内容状态或排期已改变，请刷新后重试'};
  return setContentState(email,{packId,keys,status:expectedStatus==='pending'?'selected':expectedStatus,plannedAt});
}

export function setUsing(email, customerId) {
  const space = readWorkspace(email);
  if (!space.customers.some((c) => c.id === customerId)) {
    return { error: "没有这个客户" };
  }
  space.usingId = customerId;
  space.customers = space.customers.map((c) => ({ ...c, using: c.id === customerId }));
  writeWorkspace(email, space);
  return { workspace: space };
}

/* 记成问价/有兴趣/成交，且销售点明了是哪条带来的，那条就不用再点一遍「有回音」。
 * 台账和打法两条线在这里合上，进步的依据才算齐。没下文不算，不挂线也不算。 */
const POSITIVE_RESULTS = new Set(["问了价", "有兴趣", "成交"]);

/** 交上来的行 key 只有真实存在于这个客户名下的档里才认，别的 key 一律不写——
 *  不给人从台账口子伪造反馈的通道。 */

export function addLedger(email, row) {
  const space = readWorkspace(email);
  const quote = textField(row.quote, "报价", INPUT_LIMITS.ledgerQuote);
  const talk = textField(row.talk, "客户原话", INPUT_LIMITS.ledgerTalk, { required: true });
  if (quote.error || talk.error) return { error: quote.error || talk.error };
  const candidates = (space.customers || []).filter((c) => row.customerId ? c.id === row.customerId : c.name === row.client);
  if (candidates.length !== 1) return { error: "请选择一个明确的客户；同名客户请重新选择" };
  const customer = candidates[0];
  if (!["问了价", "有兴趣", "成交", "没下文"].includes(row.result)) return { error: "请选择跟进结果" };
  const entries = customerAttributions(customer);
  const entry = entries.find((entry) => entry.key === row.line);
  const platform = entry?.platform || String(row.platform || "");
  const allowed = new Set(entries.map((entry) => entry.platform).filter(Boolean));
  if (platform && !allowed.has(platform)) return { error: "请选择该客户内容使用的平台" };
  space.ledger.unshift({
    id: crypto.randomUUID(), date: today(), customerId: customer.id,
    client: customer.name, hunt: customer.hunt, result: row.result,
    quote: quote.text, talk: talk.text, platform,
    line: entry?.key || "", packId: entry?.packId || "", content: entry?.text || "",
  });
  const marked = POSITIVE_RESULTS.has(row.result) && entry;
  if (marked) {
    space.feedback ||= {};
    space.feedback[entry.key] = "replied";
    markPublished(space, entry.contentKeys);
  }
  writeWorkspace(email, space);
  return { workspace: space, marked: Boolean(marked) };
}

/* ——— 全组一屏：只有超管进得来 ———
 * 负责人不天天开台子，他隔一阵要看的是一件事：哪条猎场真有回音。
 * 行业汇总和成员只读概况仅供管理员查看，成员工作区仍然隔离；
 * 演示台账行不吃进任何数字。 */
export function groupOverview(emails = []) {
  const hunts = new Map();
  const row = (hunt) => {
    const key = String(hunt || "").trim() || "未填猎场";
    let h = hunts.get(key);
    if (!h) {
      h = {
        hunt: key,
        sales: new Set(),
        customers: 0,
        packs: 0,
        replied: 0,
        dead: 0,
        asked: 0,
        deals: 0,
      };
      hunts.set(key, h);
    }
    return h;
  };
  const talks = [], members = [];
  for (const email of emails) {
    let space;
    try {
      space = readWorkspace(email);
    } catch {
      continue;
    }
    members.push(teamMemberOverview(email,space));
    for (const c of space.customers || []) {
      const h = row(c.hunt);
      h.sales.add(email);
      h.customers += 1;
      h.packs += (c.packs || []).length + (c.drops || []).length;
      for (const entry of customerAttributions(c)) {
        const fb = space.feedback?.[entry.key];
        if (fb === "replied") h.replied++;
        else if (fb === "dead") h.dead++;
      }
    }
    for (const r of space.ledger || []) {
      if (r.demo) continue;
      const h = row(r.hunt);
      if (r.result === "成交") h.deals += 1;
      else if (r.result === "问了价" || r.result === "有兴趣") h.asked += 1;
      if (r.talk) {
        talks.push({ date: r.date, client: r.client, hunt: r.hunt, result: r.result, talk: r.talk });
      }
    }
  }
  const out = [...hunts.values()].map((h) => ({ ...h, sales: h.sales.size }));
  out.sort(
    (a, b) => b.replied * 2 + b.deals * 5 + b.asked - (a.replied * 2 + a.deals * 5 + a.asked),
  );
  talks.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  members.sort((a,b)=>String(b.lastRecorded||'').localeCompare(String(a.lastRecorded||'')) || a.email.localeCompare(b.email));
  return { hunts: out, talks: talks.slice(0, 5), members };
}

/** 甲方页只认 token，认不出就是认不出，不做模糊匹配。 */
const shareDirectory = () => path.join(process.cwd(), 'data', 'share-index');
export function setReportShare(email, packId, enabled) {
  const space = readWorkspace(email);
  const customer = space.customers.find(c => c.packs?.some(p => p.id === packId));
  const pack = customer?.packs.find(p => p.id === packId);
  if (!pack) throw new Error('找不到这份报告');
  const old = pack.shareToken;
  pack.shareToken = enabled ? crypto.randomBytes(16).toString('hex') : '';
  pack.sharePath = enabled ? '/p/' + pack.shareToken : '';
  pack.shareExpiresAt = enabled ? Date.now() + 7 * 86400000 : 0;
  writeWorkspace(email, space);
  fs.mkdirSync(shareDirectory(), {recursive:true,mode:0o700});
  if (/^[a-f0-9]{32}$/.test(old || '')) fs.rmSync(path.join(shareDirectory(), old + '.json'), {force:true});
  if (enabled) fs.writeFileSync(path.join(shareDirectory(), pack.shareToken + '.json'), JSON.stringify({email,packId,expiresAt:pack.shareExpiresAt,shareEpoch:findUser(email)?.shareEpoch || 0}), {flag:'wx',mode:0o600});
  return {sharePath:pack.sharePath,expiresAt:pack.shareExpiresAt};
}
export function findShared(token) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) return null;
  try {
    const ref = JSON.parse(fs.readFileSync(path.join(shareDirectory(), token + '.json'), 'utf8'));
    const account = findUser(ref.email);
    if (!(ref.expiresAt > Date.now()) || !isWhitelisted(ref.email) || !account?.passwordHash || (account.shareEpoch || 0) !== (ref.shareEpoch || 0)) return null;
    // Direct lookup: never scan all tenants for a public request.
    const space = JSON.parse(fs.readFileSync(fileFor(ref.email),'utf8'));
    for (const customer of space.customers || []) {
      const pack = customer.packs?.find(p => p.id === ref.packId && p.shareToken === token && p.shareExpiresAt === ref.expiresAt);
      if (pack) return {customer,pack};
    }
  } catch { return null; }
  return null;
}

/* 改一条。存改动，不覆盖原句——原句是模型写的，改后是人写的，
 * 两个都留着才知道模型系统性差在哪。
 * 改完立刻重跑检查：销售完全可能改出一条红线，台子得当场说。 */
export function editLine(email, packId, key, text) {
  const now = String(text || "").trim();
  if (!now) return { error: "改成空的就等于删了，删不如不发" };
  if (now.length > INPUT_LIMITS.lineEdit) return { error: `这一条最多 ${INPUT_LIMITS.lineEdit} 个字` };

  const space = readWorkspace(email);
  for (const c of space.customers || []) {
    const pack = [...(c.packs || []), ...(c.drops || [])].find((p) => p.id === packId);
    if (!pack) continue;
    const was = originalOf(pack, key);
    if (was === null) return { error: "这一条不在这份档里" };
    const changed = now !== (pack.edits?.[key]?.now ?? was);
    const parts=String(key).split('|');
    if(parts.length===3 && parts[2]==='title' && platformKind(parts[0])==='xiaohongshu' && titleCount(now)>20) return {error:`小红书标题最多20字，当前${titleCount(now)}字（英文、数字、标点也计入）；请缩短后保存`};
    if (parts[0] === "landing") {
      if (now !== was) applyLandingEdit(pack, key, now);
      pack.checks = checkPack(pack, c.hunt);
      writeWorkspace(email, space);
      return { workspace: space };
    }
    pack.edits = pack.edits || {};
    if (now === was) delete pack.edits[key];
    else pack.edits[key] = { was, now, at: today() };
    if (changed) resetEditedPublication(space, pack, key);
    pack.checks = checkPack(pack, c.hunt);
    writeWorkspace(email, space);
    return { workspace: space };
  }
  return { error: "找不到这份档" };
}

// 一篇内容的封面、标题和正文共同组成一次发布；修改其中一项后，新稿需要重新发布。
function resetEditedPublication(space, pack, key) {
  const parts = String(key).split('|');
  const keys = parts.length === 3 && pack.shells?.[parts[0]]
    ? CONTENT_FIELDS.map(field => shellKey(parts[0], Number(parts[1]), field))
    : [key];
  for (const fieldKey of keys) {
    const state = space.contentStates?.[contentItemKey(pack.id, fieldKey)];
    if (state?.status !== 'published') continue;
    state.status = 'selected';
    delete state.publishedAt;
  }
}

/** key 指向的原句。指不到就是指不到，不猜。 */
function originalOf(pack, key) {
  if (String(key).startsWith("landing|")) {
    const landing = pack.landing || {};
    const [, field, idxRaw] = String(key).split("|");
    const idx = Number(idxRaw);
    if (field === "firstScreen") return landing.firstScreen ?? null;
    if (field === "reward") return landing.reward ?? null;
    if (field === "form") return Array.isArray(landing.form) && Number.isInteger(idx) && landing.form[idx] != null ? landing.form[idx] : null;
    if (field === "open") return landing.firstTouch?.open?.[idx]?.say ?? null;
    if (field === "pushback") return landing.firstTouch?.pushback?.[idx]?.reply ?? null;
    if (field === "rewardOutline") return Array.isArray(landing.rewardOutline) && landing.rewardOutline[idx] != null ? landing.rewardOutline[idx] : null;
    return null;
  }
  for (const [group, lines] of Object.entries(pack.copies || {})) {
    for (let i = 0; i < (lines || []).length; i += 1) {
      if (copyKey(group, i) === key) return lines[i];
    }
  }
  for (const [plat, items] of Object.entries(pack.shells || {})) {
    for (let i = 0; i < (items || []).length; i += 1) {
      const item = typeof items[i] === "string" ? { title: items[i] } : items[i] || {};
      for (const f of CONTENT_FIELDS) {
        if (shellKey(plat, i, f) === key && (item[f] || deliveryFields(plat,{format:pack.origin?.format}).some(field=>field.key===f))) return item[f] || '';
      }
    }
  }
  return null;
}

/** 全档：客户有反应了才补分镜。不主动对没反应的客户跑。
 * 一样是后台任务：分镜要跑一两分钟，攥着整份工作区等模型，
 * 期间销售的反馈和改动会在写回时被旧快照整个盖掉。 */
export function upgradeToFull(email, packId) {
  const space = readWorkspace(email);
  const c = (space.customers || []).find((x) => (x.packs || []).some((p) => p.id === packId));
  if (!c) return { error: "找不到这份档" };
  if ((c.packs || []).find((p) => p.id === packId)?.boards?.length) {
    return { workspace: space };
  }
  return startJob(email, c.id, "补分镜", (cur, report) => {
    const pack = (cur.packs || []).find((p) => p.id === packId);
    if (!pack) throw new Error("这份档不在了，刷新一下再试");
    return generateBoards(pack, cur, { onProgress: report });
  }, (cur, _space, boards) => {
    // 在最新读出来的客户身上找档再改：中间进来的反馈、新档都动不了
    const pack = (cur.packs || []).find((p) => p.id === packId);
    if (!pack) return;
    pack.boards = boards;
    pack.tier = pack.tier === "侦察档" ? "侦察档 + 分镜" : "全档";
    // 分镜是新出的话，检查要连它一起重跑，不然口播没人查
    pack.checks = checkPack(pack, cur.hunt);
  });
}

/* 承接的伪 key（landing|form|0 这类）没有 edits 覆盖层，直接改字段。 */
function applyLandingEdit(pack, key, now) {
  const landing = pack.landing || {};
  const [, field, idx] = String(key).split("|");
  if (field === "firstScreen") landing.firstScreen = now;
  else if (field === "reward") landing.reward = now;
  else if (field === "form" && Array.isArray(landing.form)) landing.form[Number(idx)] = now;
  else if (field === "open" && landing.firstTouch?.open?.[Number(idx)]) landing.firstTouch.open[Number(idx)].say = now;
  else if (field === "pushback" && landing.firstTouch?.pushback?.[Number(idx)]) landing.firstTouch.pushback[Number(idx)].reply = now;
  else if (field === "rewardOutline" && Array.isArray(landing.rewardOutline)) landing.rewardOutline[Number(idx)] = now;
}

/**
 * 一键修复一份已有档里的硬伤（红线词 / 超限 / 敏感表单收集）。
 * 给「自动修复上线之前生成的旧档」用：文案和外壳走 edits 覆盖层
 * （原句和改句都留着），承接直接改字段（修复记录里有 was/now）。
 * 返回 { workspace, fixed, repairable }。
 * fixed 是这次改成的句数。repairable 是改完后仍能按句修的硬伤；
 * 为 0 时剩下的是换皮、跨平台同句，或者已经没有硬伤。
 */
export async function fixPack(email, packId) {
  const space = readWorkspace(email);
  for (const c of space.customers || []) {
    const pack = [...(c.packs || []), ...(c.drops || [])].find((p) => p.id === packId);
    if (!pack) continue;
    const fixes = await withBusinessModelBudget(email, c.id, 'content-generation', () => collectRepairs(pack, c));
    const latest = readWorkspace(email);
    const currentCustomer = latest.customers.find(row => row.id === c.id);
    const current = [...(currentCustomer?.packs || []), ...(currentCustomer?.drops || [])].find(row => row.id === packId);
    if (!current) return { error: '这份报告已删除，修复结果未写入' };
    if (!fixes.length) return { workspace: latest, fixed: 0, repairable: sentenceRepairCount(current, currentCustomer.hunt) };
    current.edits = current.edits || {};
    const landingUnchanged = JSON.stringify(pack.landing) === JSON.stringify(current.landing);
    const applied = [];
    for (const f of fixes) {
      if (String(f.key).startsWith("landing|")) {
        if (!landingUnchanged) continue;
        applyLandingEdit(current, f.key, f.now);
      } else {
        if (JSON.stringify(pack.edits?.[f.key]) !== JSON.stringify(current.edits?.[f.key]) || originalOf(pack, f.key) !== originalOf(current, f.key)) continue;
        const was = originalOf(current, f.key) ?? f.text;
        const changed = f.now !== (current.edits[f.key]?.now ?? was);
        if (was !== f.now) current.edits[f.key] = { was, now: f.now, at: today() };
        else delete current.edits[f.key];
        if (changed) resetEditedPublication(latest, current, f.key);
      }
      applied.push({ key: f.key, where: f.where, was: f.text, now: f.now });
    }
    current.checks = checkPack(current, currentCustomer.hunt);
    current.origin = { ...(current.origin || {}), repairs: [...(current.origin?.repairs || []), ...applied] };
    writeWorkspace(email, latest);
    return { workspace: latest, fixed: applied.length, repairable: sentenceRepairCount(current, currentCustomer.hunt) };
  }
  return { error: "找不到这份档" };
}

/** 只在异步解析完成后读写当前客户，保留同时发生的方向/内容变更。 */
export function saveKeywordLibrary(email, customerId, batch) {
  const space = readWorkspace(email);
  const customer = space.customers.find(c => c.id === customerId);
  if (!customer) return { error: '没有这个客户，或不属于当前账号' };
  const libraries = customer.keywordLibraries || [];
  if (libraries.length >= 10 || libraries.reduce((n, x) => n + x.items.length, 0) + batch.items.length > 10000) return { error: '每个业务最多10批、合计10000条关键词，请移除不再使用的批次后导入' };
  customer.keywordLibraries = [...libraries, batch];
  customer.keywordsUpdatedAt = new Date().toISOString();
  writeWorkspace(email, space);
  return { workspace: space };
}
export function removeKeywordLibrary(email, customerId, batchId) {
  const space = readWorkspace(email);
  const customer = space.customers.find(c => c.id === customerId);
  if (!customer) return { error: '没有这个客户，或不属于当前账号' };
  if (!(customer.keywordLibraries || []).some(b => b.id === batchId)) return { error: '没有这批关键词' };
  customer.keywordLibraries = customer.keywordLibraries.filter(b => b.id !== batchId);
  customer.keywordsUpdatedAt = new Date().toISOString();
  writeWorkspace(email, space);
  return { workspace: space };
}
