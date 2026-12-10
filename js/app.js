import { openProductionEditor } from './growth-ui.js';
import { creationIntentLabel } from './creation-intent.js';
import { openOperationsDashboard } from './operations-dashboard.js';
import { openCostSettings } from './cost-settings.js';
import { initPlatformDataSettings, openPlatformDataSettings } from './platform-data-settings.js';
import { openAcquisitionPage, acquisitionActiveSection, resumeAcquisitionRoute } from './openfind-workbench.js';
import { installCommerceUI, renderCommerceUI, resumeOpenFindHandoff, setContentWorkspaceTab, contentWorkspaceTab, preserveCommerceDrafts } from './commerce-ui.js';
import { installResponsiveNavigation } from './responsive-navigation.js';
import {productionInventory} from './image-pages.js';
import { renderGrowthSettings, renderPostGrowth, renderProduction, installGrowthUI, SIMPLE_GOALS } from './growth-ui.js';
import { installAcquisitionUI, renderAcquisitionUI, refreshAcquisition, openPublication, openAcquisitionContext } from './acquisition-ui.js';
import { renderRecommendation, renderMaterialSuggestion, renderCreationPlan } from './content-plan.js';
import { GROWTH_GOALS, growthGoal } from './growth.js';
import { arrangeWorkspace, arrangeContentReader } from './customer-workspace.js';
import { CUSTOMER_STAGES, customerStage } from './customer-stage.js';
import { deliveryFields, platformKind, titleCount } from './platform-content.js';
import { installKeywordComparison } from './keyword-comparison-ui.js';
import { keywordLibraryView } from './keyword-library-view.js';
import { attributionEntries, customerAttributions, platformOutcomes, shellFeedbackKey } from "./acquisition.js";
import { bindEyes } from "./eyes.js";
import { copyKey, editOf, edited, shellKey } from "./pack-edits.js";
import { lastEffective, rankCopyGroups, rankShells } from "./rank-feedback.js";
import {
  CONTENT_STATUS_LABELS,
  contentItemKey,
  contentStateCounts,
  contentStateOf,
  learningSummary,
} from "./content-workflow.js";
import {
  artifactsForCustomer,
  canExportJudgment,
  canRepackCustomer,
  clientPacksForCustomer,
  hardBlockCount,
  isJudgmentPack,
  selectedCustomerPack,
} from "./customer-view.js";

const updateNavigation = installResponsiveNavigation();
document.addEventListener('harta-content-tab',event=>{
  if(state.view!=='content-home')return;
  const active=event.detail==='review'?'account-review':'content-home';
  document.querySelectorAll('.rail [data-nav]').forEach(a=>{const on=a.dataset.nav===active;a.classList.toggle('on',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  updateNavigation(active);
  const heading=document.querySelector('#cm-content-home h1');if(heading)heading.textContent=event.detail==='review'?'账号复盘':'内容创作';
});
const state = {
  view: "workbench",
  customerStageFilter: 'all',
  businessDrafts: new Map(),
  theme: document.documentElement.getAttribute("data-theme") || "light",
  workspace: { customers: [], ledger: [], feedback: {}, usingId: "" },
  platformFields: {},
  packId: "",
  openedId: "",
  materials: { files: [], links: [], batch: null, busy: false, editing: false },
  /* 模型接口那页的界面态：选中的分类、折叠的卡、处于编辑态的密钥/地址行。
   * 都不进后端，重画时照这些恢复现场。 */
  llmTabs: {},
  llmFolded: {},
  llmKeyEdit: {},
  llmBaseEdit: {},
  llmAddOpen: {},
  llmFocus: "",
  contentSelection: new Set(),
  contentFilter: { query: "", status: "all", kind: "all", group: "all", platform: "all", plan: "all" },
  exportGroup: "",
};

const MATERIAL_MAX_FILE = 60 * 1024 * 1024;
const MATERIAL_MAX_TOTAL = 120 * 1024 * 1024;
const MATERIAL_MAX_FILES = 20;
const MATERIAL_MAX_LINKS = 20;

/* 图标统一从 index.html 顶部的 sprite 取，跟随文字颜色。只在导航、关键动作、回音状态用。 */
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const LINE_EDIT_MAX = 12000;
const MATERIAL_EXTS = new Set([
  "pdf", "docx", "doc", "pptx", "ppt", "xlsx", "xls", "odt", "rtf",
  "txt", "md", "csv", "json", "html", "htm",
  "jpg", "jpeg", "png", "webp", "gif", "heic", "heif",
  "mp4", "mov", "m4v", "webm", "avi", "mkv",
]);

/* 客户名、文案、模型出的内容都会进 innerHTML，跟甲方页同一套转义 */
const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/* 网页链接直接当名字展示时是一整串带追踪参数的长 URL，会把卡片撑到顶边。
 * 列表里只显示主机名加一段路径，完整链接留在 title 和存档数据里。 */
function linkName(name) {
  const value = String(name || "").trim();
  if (!/^https?:\/\//i.test(value)) return value;
  try {
    const url = new URL(value);
    const path = url.pathname.replace(/\/+$/, "");
    const clipped = path.length > 30 ? `${path.slice(0, 30)}…` : path;
    return `${url.hostname}${clipped}`;
  } catch {
    return value.length > 72 ? `${value.slice(0, 72)}…` : value;
  }
}

function toast(t) {
  const el = document.getElementById("toast");
  el.textContent = t;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

function filenameFromDisposition(header, fallback) {
  const raw = String(header || "");
  const utf = raw.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf?.[1]) {
    try {
      return decodeURIComponent(utf[1].trim().replace(/^"|"$/g, ""));
    } catch {
      /* keep falling through */
    }
  }
  const plain = raw.match(/filename\s*=\s*("?)([^";]+)\1/i);
  if (plain?.[2]) return plain[2].trim();
  return fallback;
}

async function saveBlobLocally(blob, filename) {
  const name = filename || "report";
  if (typeof window.showSaveFilePicker === "function") {
    try {
      const ext = name.includes(".") ? "." + name.split(".").pop() : "";
      const types = blob.type
        ? [{ description: "导出文件", accept: { [blob.type]: ext ? [ext] : [] } }]
        : undefined;
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        ...(types ? { types } : {}),
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return "saved";
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
      /* fall through to anchor download */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  return "downloaded";
}

async function exportReportLocally(url, fallbackName) {
  toast("正在导出…");
  try {
    const res = await fetch(url);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast(data.error || "导出失败");
      return;
    }
    const raw = await res.blob();
    const mime = (res.headers.get("content-type") || "").split(";")[0].trim() || raw.type;
    const blob = mime && raw.type !== mime ? new Blob([raw], { type: mime }) : raw;
    const filename = filenameFromDisposition(res.headers.get("content-disposition"), fallbackName);
    const result = await saveBlobLocally(blob, filename);
    if (result === "cancelled") toast("已取消另存");
    else if (result === "saved") toast("已另存到选择的位置");
    else toast("已下载到本地");
  } catch {
    toast("网络不通，导出失败");
  }
}

async function postExportLocally(url, body, fallbackName) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "导出失败");
  }
  const raw = await res.blob();
  const filename = filenameFromDisposition(res.headers.get("content-disposition"), fallbackName);
  const result = await saveBlobLocally(raw, filename);
  const included = Number(res.headers.get("x-harta-included") || 0);
  const excluded = Number(res.headers.get("x-harta-excluded") || 0);
  return { result, included, excluded };
}

async function runContentExport({ history = false } = {}) {
  const pack = currentPack();
  const customer = usingCustomer();
  if (!pack || !customer) return;
  const format = document.getElementById("content-export-format")?.value === "md" ? "md" : "xlsx";
  const button = document.getElementById(history ? "content-export-history" : "content-export");
  if (!button || button.disabled) return;
  const old = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `${icon("download")}正在另存…`;
  try {
    const body = history
      ? { customerId: customer.id, format }
      : {
          packId: pack.id,
          format,
          scope: document.getElementById("content-export-scope")?.value || "all",
          group: document.getElementById("content-export-group")?.value || "",
          kind: document.getElementById("content-export-kind")?.value || "all",
          includeRisky: Boolean(document.getElementById("content-include-risky")?.checked),
          selection: [...state.contentSelection],
        };
    if (!history && body.scope === "selected" && !body.selection.length) throw new Error("先勾选要导出的内容");
    if (!history && body.scope === "group" && !body.group) throw new Error("先选择要导出的方向");
    const stem = `${customer.name}_${history ? "内容库_全部历史" : pack.date || "内容批次"}.${format}`;
    const saved = await postExportLocally(history ? "/api/content/export-history" : "/api/content/export", body, stem);
    if (saved.result === "cancelled") toast("已取消另存");
    else toast(`${history ? "历史已备份" : `已导出 ${saved.included} 条`}${saved.excluded ? `，排除 ${saved.excluded} 条风险项` : ""}`);
  } catch (err) {
    toast(err.message || "导出失败");
  } finally {
    button.disabled = false;
    button.innerHTML = old;
  }
}

async function updateContentState(keys, status, plannedAt) {
  const pack = currentPack();
  if (!pack || !keys.length) return false;
  try {
  const res = await fetch("/api/content-state", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ packId: pack.id, keys, status, plannedAt }),
  });
  const data = await res.json();
  if (!res.ok) {
    toast(data.error || "状态没存上");
    return false;
  }
  state.workspace = data.workspace;
  return true;
  } catch { toast("连接中断，状态没有保存，请重试"); return false; }
}

async function runExport(button) {
  const url = button?.dataset.exportUrl;
  if (!url || button.disabled) return;
  const old = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `${icon("download")}正在另存…`;
  try {
    await exportReportLocally(url, button.dataset.exportName || "判断报告.pdf");
  } finally {
    button.disabled = false;
    button.innerHTML = old;
  }
}

const RECENT_JOB_MS = 10 * 60 * 1000;

/** 把一处硬伤说成人话：哪个位置、哪个词、超了多少字。导出口的提示要用它点名。 */
function hardRowLabel(row) {
  if (row.scope === "batch") return row.why || "这一批整体不合格";
  if (row.platform && row.field) return `${row.where} 有 ${row.n} 字（上限约 ${row.max} 字）`;
  if (row.words?.length) return `${row.where} 里的「${row.words.join("、")}」`;
  return `${row.where || "这一条"}：${row.why || "要先改"}`;
}

/** 检查区本身不改字。按钮跳到下方同一句，打开那一条的编辑框。 */
function editThisButton(text) {
  const body = String(text || "").trim();
  if (!body) return "";
  return `<button type="button" class="textish" data-check-edit="${encodeURIComponent(body)}">改这条</button>`;
}

function jobPercent(job) {
  const n = Number(job?.progress);
  return Number.isFinite(n) ? Math.max(1, Math.min(99, Math.round(n))) : 5;
}

function elapsedLabel(startedAt, finishedAt = Date.now()) {
  const seconds = Math.max(0, Math.floor((Number(finishedAt) - Number(startedAt || finishedAt)) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  return seconds % 60 ? `${minutes} 分 ${seconds % 60} 秒` : `${minutes} 分钟`;
}

function jobLabel(kind) {
  return ({ 出今日: "生成今日内容", 出判断: "生成报告", 重出: "重新生成报告", 补分镜: "生成分镜" })[kind] || kind || "生成内容";
}

function packLabel(tier) {
  return ({
    今日: "今日内容",
    快档: "获客建议报告",
    侦察档: "初步报告",
    补给档: "补充内容",
    全档: "完整报告",
    "侦察档 + 分镜": "初步报告（含分镜）",
  })[tier] || tier || "报告";
}

function batchUsageDetails(usage) {
  if(!usage?.attempts)return '';
  const elapsed=usage.modelElapsedMs==null?'未知':Math.round(usage.modelElapsedMs / 1000)+' 秒';
  const stages=(usage.stages || []).map(s=>`<li>${esc(s.stage)} · ${esc(s.attempts)} 次 · ${s.elapsedMs==null?'等待时间未知':Math.round(s.elapsedMs/1000)+' 秒已记录'}${s.unknown?' · '+esc(s.unknown)+' 次结果待核实':''}${s.rejected?' · '+esc(s.rejected)+' 次供应商报错':''}</li>`).join('');
  const estimate=usage.pricedCalls ? `<p>${esc(usage.pricedCalls)} 次有费率可查，估算 $${Number(usage.estimatedUsd).toFixed(6)}</p>` : '';
  const posts=usage.posts ? `${esc(usage.posts)} 篇内容 · ` : '';
  return `<details><summary>本批生成用量</summary><p>${posts}${esc(usage.attempts)} 次模型请求 · ${esc(usage.timedCalls ?? 0)} 次有耗时记录，合计 ${elapsed}</p>
    <p>供应商返回的输入 / 输出 Token：${esc(usage.inputTokens ?? '未返回')} / ${esc(usage.outputTokens ?? '未返回')}（${esc(usage.outputReports)} 次返回输出用量）</p>
    ${estimate}${stages?`<ul>${stages}</ul>`:''}</details>`;
}

/** 所有页面都看得见的任务条。进度来自后端真实阶段，不靠前端计时猜百分比。 */
function renderJobCenter() {
  const box = document.getElementById("job-center");
  if (!box) return;
  const now = Date.now();
  const customers = state.workspace.customers || [];
  const active = customers.filter((c) => c.job);
  const recent = customers.filter(
    (c) => !c.job && c.lastRun?.finishedAt && (now - Number(c.lastRun.finishedAt) < RECENT_JOB_MS || c.lastRun.recovery?.expiresAt>now),
  );
  const rows = [
    ...active.map((customer) => {
      const job = customer.job;
      const progress = jobPercent(job);
      return `<div class="job-row is-running">
        <div class="job-row-main">
          <div class="job-title"><button type="button" class="job-customer" data-using="${esc(customer.id)}">${esc(customer.name)}</button><span>运行中</span></div>
          <div class="job-meter is-live" role="progressbar" aria-label="${esc(customer.name)}${esc(job.kind)}进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><i style="--job-scale:${progress / 100}"></i></div>
          <p>${esc(jobLabel(job.kind))} · ${progress}% · ${elapsedLabel(job.startedAt, now)}</p>
        </div>
        <button type="button" class="go" data-using="${esc(customer.id)}">查看</button>
      </div>`;
    }),
    ...recent.map((customer) => {
      const run = customer.lastRun;
      const failed = run.status === "failed";
      const recovery=failed && run.recovery?.expiresAt>now ? run.recovery : null;
      return `<div class="job-row ${failed ? "is-failed" : "is-done"}">
        <div class="job-row-main">
          <div class="job-title"><button type="button" class="job-customer" data-using="${esc(customer.id)}">${esc(customer.name)}</button><span>${failed ? "未完成" : "已完成"}</span></div>
          <p>${esc(run.message || (failed ? `${jobLabel(run.kind)}未完成` : `${jobLabel(run.kind)}已完成`))} · 用时 ${elapsedLabel(run.startedAt, run.finishedAt)}</p>
          ${batchUsageDetails(run.usage)}
        </div>
        ${recovery ? `<button type="button" class="go" data-resume-content="${esc(recovery.id)}" data-customer="${esc(customer.id)}">${recovery.uncertain ? '核对后继续' : '继续'+esc(recovery.stage)}</button>` : `<button type="button" class="go" data-using="${esc(customer.id)}">${failed ? "查看并重试" : "打开内容"}</button>`}
      </div>`;
    }),
  ];
  box.classList.toggle("hidden", !rows.length);
  box.innerHTML = rows.length
    ? `<div class="job-center-head"><span>生成任务</span><small>${active.length ? "运行中" : "最近结果"}</small></div>${rows.join("")}`
    : "";
}

/* 每种任务的步骤、真实计数和预期耗时。百分比来自后端按完成份数实报，
 * 前端只负责把「跑到哪一步、还差几份、一般要多久」摆在眼前——
 * 人对「要多久」有数了，等待才不慌；时间预期优先用他自己的上一批，没有才给区间。 */
const JOB_META = {
  出今日: {
    band: "先研究需求、比较创意，再精选成稿；耗时取决于数据源和模型",
    steps: [
      { label: "需求与平台研究", doneAt: 45 },
      { label: "比较并筛选创意", doneAt: 65 },
      { label: "完整成稿", count: "copiesGot", totalKey: "copiesTotal", unit: "篇", doneAt: 90 },
      { label: "资料与交付核对", doneAt: 90 },
    ],
  },
  出判断: {
    band: "一般 1~3 分钟",
    steps: [
      { label: "读资料", doneAt: 48 },
      { label: "生成判断", doneAt: 88 },
      { label: "交付检查", doneAt: 94 },
    ],
  },
  重出: {
    band: "一般 1~3 分钟",
    steps: [
      { label: "读资料", doneAt: 48 },
      { label: "生成判断", doneAt: 88 },
      { label: "交付检查", doneAt: 94 },
    ],
  },
  补分镜: {
    band: "一般 1~2 分钟",
    steps: [{ label: "生成分镜", doneAt: 94 }],
  },
};

/** 客户页里长在眼前的进度：大进度条 + 当前阶段 + 真实耗时 + 还差几份 + 预期耗时。
 * 页顶的任务中心是全组的，这里是正在看的这一家——生成时不切页也能看清跑到哪。 */
function renderPackJob() {
  const box = document.getElementById("pack-job");
  if (!box) return;
  const mine = usingCustomer();
  const job = mine?.job;
  if (!job) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  const meta = JOB_META[job.kind] || { band: "", steps: [] };
  const progress = jobPercent(job);
  const chips = meta.steps.map((step) => {
    const n = step.count ? Number(job[step.count]) || 0 : null;
    const total = step.totalKey ? Number(job[step.totalKey]) || 0 : step.total;
    const label =
      n === null || !total ? step.label : `${step.label} ${n}/${total}${step.unit || ""}`;
    const done = (step.count && total > 0 && n >= total) || progress >= (step.doneAt || 101);
    return `<span class="${done ? "is-done" : ""}">${esc(label)}</span>`;
  });
  const prev =
    mine.lastRun && mine.lastRun.kind === job.kind && mine.lastRun.status === "done"
      ? elapsedLabel(mine.lastRun.startedAt, mine.lastRun.finishedAt)
      : "";
  const expect = prev ? `上一批用了 ${prev}；本批耗时取决于资料与模型` : meta.band;
  box.classList.remove("hidden");
  const detailsOpen = box.querySelector('details')?.open;
  box.innerHTML = `
    <div class="pack-job-head">
      <b>${esc(jobLabel(job.kind))}中</b>
      <span class="pack-job-percent">${progress}%</span>
    </div>
    <div class="job-meter is-live" role="progressbar" aria-label="${esc(mine.name || "")}正在${esc(job.kind)}的进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><i style="--job-scale:${progress / 100}"></i></div>
    <p class="pack-job-stage">已运行 ${elapsedLabel(job.startedAt)}</p>
    <details ${detailsOpen ? 'open' : ''}><summary>生成详情</summary>
      <p>${esc(job.stage || jobLabel(job.kind))}</p>
      ${chips.length ? `<p class="pack-job-steps">${chips.join('<i class="step-arrow">→</i>')}</p>` : ""}
      ${expect ? `<p class="meta">${esc(expect)}</p>` : ''}
    </details>`;
}


function updateCharCount(input) {
  if (!input?.id || !input.maxLength || input.maxLength < 0) return;
  const counter = document.querySelector(`[data-char-count="${CSS.escape(input.id)}"]`);
  if (!counter) return;
  counter.textContent = `${input.value.length.toLocaleString("zh-CN")} / ${input.maxLength.toLocaleString("zh-CN")}`;
  counter.classList.toggle("near-limit", input.value.length >= input.maxLength * 0.9);
}

function refreshCharCounts() {
  document.querySelectorAll("[data-char-count]").forEach((counter) => {
    updateCharCount(document.getElementById(counter.dataset.charCount));
  });
}

document.addEventListener("input", (event) => updateCharCount(event.target));
document.addEventListener("paste", (event) => {
  const input = event.target.closest?.("input[maxlength], textarea[maxlength]");
  if (!input || input.maxLength < 0) return;
  const pasted = event.clipboardData?.getData("text") || "";
  const selected = Math.max(0, (input.selectionEnd ?? 0) - (input.selectionStart ?? 0));
  if (input.value.length - selected + pasted.length > input.maxLength) {
    toast(`超过上限，只会粘贴到 ${input.maxLength.toLocaleString("zh-CN")} 字；其余内容不会保存`);
  }
});

function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme);
  localStorage.setItem("harta-theme", state.theme);
  document.querySelectorAll("[data-theme-toggle]").forEach((b) => {
    b.setAttribute("aria-pressed", state.theme === "dark" ? "true" : "false");
  });
}

function humanBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.ceil(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function invalidateMaterialBatch() {
  state.materials.batch = null;
  state.materials.editing = false;
  document.getElementById("material-analysis")?.classList.add("hidden");
}

function renderMaterialQueue() {
  const consent = document.getElementById("material-external-consent");
  if (consent) consent.checked = false;
  const box = document.getElementById("material-queue");
  const status = document.getElementById("material-state");
  if (!box || !status) return;
  const rows = [
    ...state.materials.files.map((file, index) => ({
      name: file.name,
      meta: humanBytes(file.size),
      kind: "file",
      index,
    })),
    ...state.materials.links.map((url, index) => ({
      name: url,
      meta: "网页",
      kind: "link",
      index,
    })),
  ];
  if (!rows.length) {
    box.innerHTML = "";
    status.textContent = "还没有加入资料";
    return;
  }
  const notes = new Map((state.materials.batch?.sources || []).map((s) => [s.name, s.note]));
  box.innerHTML = rows
    .map(
      (row) => `<div class="material-row">
        <span class="material-mark">${row.kind === "link" ? "链" : "件"}</span>
        <span class="material-name" title="${esc(row.name)}">${esc(linkName(row.name))}<small>${esc(notes.get(row.name) || row.meta)}</small></span>
        <button type="button" class="textish" data-remove-material="${row.kind}" data-index="${row.index}">移除</button>
      </div>`,
    )
    .join("");
  status.textContent = state.materials.batch
    ? `已读 ${state.materials.batch.sources.length} 份资料`
    : `待读取 ${rows.length} 份资料`;
}

function materialAnalysisGroups(analysis) {
  return [
    ["产品 / 服务", analysis.offer],
    ["资料明确的人群", analysis.audience],
    ["可核验依据", analysis.proof],
    ["待核对", analysis.risks],
    ["还缺什么", analysis.missing],
  ].filter(([, rows]) => rows?.length);
}

function materialGroupsHtml(analysis) {
  return materialAnalysisGroups(analysis)
    .map(
      ([title, rows]) => `<section><h4>${esc(title)}</h4><ul>${rows.map((row) => `<li>${esc(row)}</li>`).join("")}</ul></section>`,
    )
    .join("");
}

function materialSourcesHtml(analysis, sources) {
  const notes = new Map((analysis.sourceNotes || []).map((note) => [note.id, note.summary]));
  if (!sources?.length) return "";
  return `<div class="analysis-source-head"><span>逐份资料摘要</span><span>${sources.length} 份</span></div>${sources
    .map(
      (source, index) => `<div class="analysis-source-row">
        <span class="analysis-source-no">${String(index + 1).padStart(2, "0")}</span>
        <span><strong title="${esc(source.name)}">${esc(linkName(source.name))}</strong><small>${esc(notes.get(source.id) || source.note || "已归档")}</small></span>
        <em>${esc(source.kind || "资料")}</em>
      </div>`,
    )
    .join("")}`;
}

function materialEngineText(analysis) {
  // 渠道名和模型号是机房的事，销售不需要看；只留对用资料有用的两条事实。
  const parts = [];
  const available = Number(analysis?.engine?.visualsAvailable || 0);
  const sent = Number(analysis?.engine?.visualsSent || 0);
  if (available) parts.push(available > sent ? `均衡选取 ${sent}/${available} 个画面` : `抽取 ${sent} 个画面`);
  if (analysis?.editedAt) parts.push("人工核对已保存");
  return parts.join(" · ");
}

function materialTranscriptsHtml(sources) {
  return (sources || [])
    .filter((source) => source.transcript)
    .map(
      (source) => `<details>
        <summary title="${esc(source.name)}">${esc(linkName(source.name))} · 语音转写</summary>
        <p>${esc(source.transcript)}</p>
      </details>`,
    )
    .join("");
}

const ANALYSIS_EDIT_FIELDS = [
  ["offer", "产品 / 服务"],
  ["audience", "资料明确的人群"],
  ["proof", "可核验依据"],
  ["risks", "待核对"],
  ["missing", "还缺什么"],
];

function analysisEditTextarea({ id, label, value, max, rows = 4, attrs = "", hint = "" }) {
  return `<label for="${id}">${esc(label)}</label>
    <textarea id="${id}" rows="${rows}" maxlength="${max}" ${attrs}>${esc(value || "")}</textarea>
    <p class="field-meta"><span>${esc(hint || `${max.toLocaleString("zh-CN")} 字以内`)}</span><span data-char-count="${id}">0 / ${max.toLocaleString("zh-CN")}</span></p>`;
}

function materialAnalysisEditorHtml(analysis, sources) {
  const notes = new Map((analysis.sourceNotes || []).map((note) => [note.id, note.summary]));
  const groups = ANALYSIS_EDIT_FIELDS.map(([key, label]) =>
    analysisEditTextarea({
      id: `analysis-edit-${key}`,
      label: `${label}（一行一条）`,
      value: (analysis[key] || []).join("\n"),
      max: 4000,
      rows: 5,
      attrs: `data-analysis-list="${key}"`,
      hint: "最多 12 条，每条 500 字，合计 4,000 字",
    }),
  ).join("");
  const sourceRows = (sources || []).map((source, index) =>
    analysisEditTextarea({
      id: `analysis-edit-source-${index}`,
      label: `${String(index + 1).padStart(2, "0")} · ${linkName(source.name)}`,
      value: notes.get(source.id) || source.note || "",
      max: 1000,
      rows: 3,
      attrs: `data-analysis-source="${esc(source.id)}"`,
    }),
  ).join("");
  return `<p class="meta analysis-edit-note">这里改的是梳理结果；原文件、抽取正文和语音转写保持原样，便于回查证据。</p>
    ${analysisEditTextarea({ id: "analysis-edit-overview", label: "资料摘要", value: analysis.overview, max: 3000, rows: 6 })}
    ${analysisEditTextarea({ id: "analysis-edit-pitch", label: "一句话卖点", value: analysis.suggestedPitch, max: 300, rows: 3 })}
    <div class="analysis-edit-groups">${groups}</div>
    <div class="analysis-edit-sources"><h4>逐份资料摘要</h4>${sourceRows}</div>
    <div class="acts"><button class="btn" id="save-material-analysis" type="button">保存梳理</button><button class="btn ghost" id="cancel-material-analysis" type="button">取消</button></div>`;
}

function renderMaterialAnalysis(batch) {
  const analysis = batch?.analysis || {};
  const panel = document.getElementById("material-analysis");
  if (!panel) return;
  document.getElementById("analysis-overview").textContent = analysis.overview || "尚未生成资料摘要。";
  document.getElementById("analysis-engine").textContent = materialEngineText(analysis);
  const pitch = document.getElementById("analysis-pitch");
  pitch.textContent = analysis.suggestedPitch ? `一句话卖点：${analysis.suggestedPitch}` : "";
  pitch.classList.toggle("hidden", !analysis.suggestedPitch);
  document.getElementById("analysis-columns").innerHTML = materialGroupsHtml(analysis);
  document.getElementById("analysis-sources").innerHTML = materialSourcesHtml(analysis, batch.sources);
  document.getElementById("analysis-transcripts").innerHTML = materialTranscriptsHtml(batch.sources);
  const readonly = document.getElementById("analysis-readonly");
  const editor = document.getElementById("analysis-editor");
  const editing = Boolean(state.materials.editing);
  readonly?.classList.toggle("hidden", editing);
  editor?.classList.toggle("hidden", !editing);
  if (editor) editor.innerHTML = editing ? materialAnalysisEditorHtml(analysis, batch.sources) : "";
  const warning = document.getElementById("analysis-warning");
  warning.textContent = analysis.warning || "";
  warning.classList.toggle("hidden", !analysis.warning);
  const use = document.getElementById("use-material-pitch");
  use.disabled = !analysis.suggestedPitch;
  const edit = document.getElementById("edit-material-analysis");
  edit.disabled = editing;
  edit.textContent = editing ? "正在编辑" : "编辑梳理";
  panel.classList.remove("hidden");
  refreshCharCounts();
}

function renderCustomerMaterialRecord(customer) {
  const panel = document.getElementById("material-record-card");
  if (!panel) return;
  const analysis = customer?.materialAnalysis || {};
  const sources = customer?.materials || [];
  const hasRecord = Boolean(analysis && (analysis.overview || sources.length));
  panel.classList.toggle("hidden", !customer);
  if (!customer) return;
  document.getElementById('material-record-clear').disabled = !hasRecord;
  let business = document.getElementById('customer-business');
  if (!business) {
    business = document.createElement('div'); business.id = 'customer-business';
    business.innerHTML = '<h3>业务信息</h3><label for="business-pitch">业务简介</label><textarea id="business-pitch" maxlength="300" rows="3"></textarea><label for="business-city">服务城市</label><input id="business-city" maxlength="40"><label for="business-notes">客户补充、合作范围与目标</label><textarea id="business-notes" maxlength="12000" rows="5" placeholder="记录客户提供的信息、确认的服务范围及获客目标"></textarea><button class="btn" type="button" id="save-customer-business">保存业务信息</button><p class="meta">用于下次诊断和内容生成。</p>';
    panel.prepend(business);
  }
  if (business.dataset.customer !== customer.id) {
    business.dataset.customer = customer.id;
    const values = state.businessDrafts.get(customer.id) || customer;
    document.getElementById('business-pitch').value = values.pitch || '';
    document.getElementById('business-city').value = values.city || '';
    document.getElementById('business-notes').value = values.salesMaterial || '';
  }
  document.getElementById("material-record-count").textContent = `附件 / ${String(sources.length).padStart(2, "0")}`;
  document.getElementById("material-record-engine").textContent = materialEngineText(analysis);
  document.getElementById("material-record-overview").textContent = analysis.overview || '可上传补充资料。';
  const pitch = document.getElementById("material-record-pitch");
  pitch.textContent = analysis.suggestedPitch ? `一句话卖点：${analysis.suggestedPitch}` : "";
  pitch.classList.toggle("hidden", !analysis.suggestedPitch);
  document.getElementById("material-record-columns").innerHTML = materialGroupsHtml(analysis);
  document.getElementById("material-record-sources").innerHTML = materialSourcesHtml(analysis, sources);
  document.getElementById("material-record-transcripts").innerHTML = materialTranscriptsHtml(sources);
  const warning = document.getElementById("material-record-warning");
  warning.textContent = analysis.warning || "";
  warning.classList.toggle("hidden", !analysis.warning);
}

function addMaterialFiles(files) {
  const current = new Map(state.materials.files.map((f) => [`${f.name}:${f.size}:${f.lastModified}`, f]));
  const rejected = [];
  for (const file of files || []) {
    const ext = String(file.name || "").split(".").pop()?.toLowerCase() || "";
    if (!MATERIAL_EXTS.has(ext)) {
      rejected.push(`${file.name} 格式不支持`);
      continue;
    }
    if (file.size > MATERIAL_MAX_FILE) {
      rejected.push(`${file.name} 超过 60MB`);
      continue;
    }
    current.set(`${file.name}:${file.size}:${file.lastModified}`, file);
  }
  const kept = [];
  let total = 0;
  for (const file of current.values()) {
    if (kept.length >= MATERIAL_MAX_FILES) {
      rejected.push(`文件最多 ${MATERIAL_MAX_FILES} 个`);
      break;
    }
    if (total + file.size > MATERIAL_MAX_TOTAL) {
      rejected.push("文件合计不能超过 120MB");
      continue;
    }
    kept.push(file);
    total += file.size;
  }
  state.materials.files = kept;
  invalidateMaterialBatch();
  renderMaterialQueue();
  if (rejected.length) toast([...new Set(rejected)].join("；"));
}

function nav(view) {
  preserveCommerceDrafts();
  if(view==='account-review'){setContentWorkspaceTab('review');view='content-home';}
  if (view === 'operations') {
    void openOperationsDashboard();
    if (location.pathname !== '/admin') history.replaceState(null, '', '/admin');
  } else if (location.pathname === '/admin' || location.hash === '#operations') {
    history.replaceState(null, '', '/' + location.search);
  }
  if (view === 'crew') void loadCrew();
  if (view === 'settings') { void openPlatformDataSettings(); void openCostSettings(); }
  if (view === 'prospecting') { openAcquisitionPage('discover'); return; }
  if (view !== 'openfind' && new URLSearchParams(location.search).has('acqPage')) history.replaceState(null, '', '/');
  state.view = view;
  const activeView = view === 'content-home' && contentWorkspaceTab()==='review' ? 'account-review' : view === 'today' ? (state.contentOnly || !currentPack() || currentPack()?.tier === '今日' ? 'content-home' : 'pack') : view === 'acquisition' ? (document.querySelector('[data-view=acquisition]').dataset.journey === 'content' ? 'content-home' : 'prospecting') : view === 'leads' ? 'conversations' : view === 'openfind' ? acquisitionActiveSection() : ['prospecting-archive','review'].includes(view) ? 'prospecting' : view;
  updateNavigation(activeView);
  const secondary=document.querySelector(`.rail-more [data-nav="${activeView}"]`);
  document.querySelector('.rail-more').open=false;
  document.querySelector('.rail-more').classList.toggle('has-current',Boolean(secondary));
  renderAcquisitionUI();
  document.querySelectorAll("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === activeView;
    a.classList.toggle("on", on);
    if (a.tagName === "A") {
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  });
  document.querySelectorAll("[data-view]").forEach((p) => {
    p.classList.toggle("hidden", p.dataset.view !== view);
  });
  renderCommerceUI();
  window.scrollTo({top:0,behavior:"instant"});
}

function usingCustomer() {
  const list = state.workspace.customers || [];
  const named = state.workspace.desk?.namedId;
  return (
    list.find((c) => c.id === state.openedId) ||
    list.find((c) => c.id === named) ||
    list.find((c) => c.track) ||
    list[0] ||
    null
  );
}

function packsOf(customer) {
  return artifactsForCustomer(customer);
}

function currentPack() {
  if(state.contentOnly){const c=usingCustomer();return c?.drops?.find(p=>p.id===state.packId)||c?.drops?.[0]||null;}
  return selectedCustomerPack(usingCustomer(), state.packId);
}

function copyCount(pack) {
  return Object.values(pack?.copies || {}).flat().length;
}

function contentRisk(pack, text, hardRows = []) {
  if ((hardRows || []).some((row) => row.scope === "batch")) return true;
  return (hardRows || []).some((row) => String(row.text || "") === String(text || ""));
}

function contentItemMeta(pack, lineKey, { kind, group = "", platform = "", text = "", risky = false } = {}) {
  const key = contentItemKey(pack.id, lineKey);
  const workflow = contentStateOf(state.workspace.contentStates, key);
  return {
    key,
    workflow,
    checked: state.contentSelection.has(key),
    attrs: `data-content-item data-content-key="${esc(key)}" data-kind="${esc(kind)}" data-group="${esc(group)}" data-platform="${esc(platform)}" data-status="${esc(workflow.status)}" data-planned="${esc(workflow.plannedAt || "")}" data-search="${esc(`${group} ${platform} ${text}`.toLocaleLowerCase("zh-CN"))}" data-risk="${risky ? "1" : "0"}"`,
  };
}

function contentPick(meta, label) {
  return `<label class="content-pick" title="勾选这条"><input type="checkbox" data-content-check="${esc(meta.key)}" aria-label="${esc(label)}"${meta.checked ? " checked" : ""}><span aria-hidden="true"></span></label>`;
}

function contentStateMark(workflow) {
  const dates = [workflow.plannedAt ? `计划 ${workflow.plannedAt}` : "", workflow.publishedAt ? `发布 ${String(workflow.publishedAt).slice(0, 10)}` : ""].filter(Boolean);
  return `<span class="content-state is-${esc(workflow.status)}">${esc(CONTENT_STATUS_LABELS[workflow.status] || "待筛选")}${dates.length ? ` · ${esc(dates.join(" · "))}` : ""}</span>`;
}

function replaceOptions(select, values, allLabel, selected) {
  if (!select) return;
  const wanted = selected ?? select.value;
  select.innerHTML = `<option value="all">${esc(allLabel)}</option>${values.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
  select.value = values.includes(wanted) || wanted === "all" ? wanted : "all";
}

function syncContentExportControls() {
  const scope = document.getElementById("content-export-scope");
  const group = document.getElementById("content-export-group");
  const kind = document.getElementById("content-export-kind");
  const isGroup = scope?.value === "group";
  if (group) group.disabled = !isGroup;
  if (kind) {
    if (currentPack()?.origin?.mode==='organic') {kind.value='shells';kind.disabled=true;}
    else {if (isGroup) kind.value = "copies";kind.disabled = isGroup;}
  }
}

function updateContentSelectionUI() {
  const selected = [...state.contentSelection].filter((key) => key.startsWith(`${currentPack()?.id || ""}::`));
  const count = document.getElementById("content-selected-count");
  if (count) count.textContent = `已选 ${selected.length} 条`;
  const apply = document.getElementById("content-apply-status");
  if (apply) apply.disabled = !selected.length;
}

function applyContentFilters() {
  const filter = state.contentFilter;
  const items = [...document.querySelectorAll("[data-content-item]")];
  let visible = 0;
  const day = state.workspace.desk?.date || "";
  for (const item of items) {
    const show =
      (!filter.query || item.dataset.search.includes(filter.query.toLocaleLowerCase("zh-CN"))) &&
      (filter.status === "all" || item.dataset.status === filter.status) &&
      (filter.kind === "all" || item.dataset.kind === filter.kind) &&
      (filter.group === "all" || item.dataset.group === filter.group) &&
      (filter.platform === "all" || item.dataset.platform === filter.platform) &&
      (filter.plan === "all" || (item.dataset.status === "selected" && item.dataset.planned &&
        (filter.plan === "today" ? item.dataset.planned === day : filter.plan === "overdue" ? item.dataset.planned < day : item.dataset.planned <= day)));
    item.classList.toggle("hidden-filter", !show);
    if (show) visible += 1;
  }
  document.querySelectorAll("[data-content-container]").forEach((box) => {
    box.classList.toggle("hidden-filter", !box.querySelector("[data-content-item]:not(.hidden-filter)"));
  });
  document.getElementById("copies-card")?.classList.toggle("filter-empty", !document.querySelector('#copies [data-content-item]:not(.hidden-filter)'));
  document.getElementById("platform-card")?.classList.toggle("filter-empty", !document.querySelector('#plats [data-content-item]:not(.hidden-filter)'));
  const label = document.getElementById("content-visible-count");
  if (label) label.textContent = `当前显示 ${visible} 条`;
  document.getElementById("content-filter-empty")?.classList.toggle("hidden", visible > 0);
  updateContentSelectionUI();
}

function renderContentConsole(pack, customer, hardRows) {
  const consoleBox = document.getElementById("content-console");
  const isContent = pack?.tier === "今日";
  consoleBox?.classList.toggle("hidden", !isContent);
  if (!isContent || !consoleBox) {
    document.getElementById("copies-card")?.classList.remove("filter-empty");
    document.getElementById("platform-card")?.classList.remove("filter-empty");
    return;
  }
  state.contentSelection = new Set([...state.contentSelection].filter((key) => key.startsWith(`${pack.id}::`)));
  const groups = Object.keys(pack.copies || {});
  const platforms = Object.keys(pack.shells || {});
  if (!groups.includes(state.contentFilter.group)) state.contentFilter.group = "all";
  if (!platforms.includes(state.contentFilter.platform)) state.contentFilter.platform = "all";
  const counts = contentStateCounts(pack, state.workspace.contentStates, state.workspace.feedback);
  const organic=pack.origin?.mode==='organic';
  const kindFilter=document.getElementById('content-kind-filter');
  if(organic && state.contentFilter.kind==='copy') state.contentFilter.kind='all';
  if(kindFilter) {kindFilter.querySelector('option[value="copy"]').disabled=organic;kindFilter.querySelector('option[value="all"]').textContent=organic?'完整平台内容':'文案与平台版本';}
  const platformsInBatch = platformOutcomes({ id: customer.id, drops: [pack] }, state.workspace.contentStates, state.workspace.feedback);
  const itemRisks = [...document.querySelectorAll("[data-content-item][data-risk=\"1\"]")].length;
  document.getElementById("content-batch-title").textContent = `${pack.date || pack.deliveredAt || pack.createdAt || "本次"} · ${pack.batch ? `第 ${pack.batch} 批` : "内容批次"}${pack.origin?.requestedPlatform ? ` · ${pack.origin.requestedPlatform}` : ''}${pack.origin?.format === 'image' ? ' · 图文' : pack.origin?.format === 'video' ? ' · 短视频' : ''}`;
  document.getElementById("content-summary").innerHTML = [
    ["基础文案", counts.total],
    ["基础已发", counts.published],
    ["平台已发", platformsInBatch.reduce((sum, row) => sum + row.published, 0)],
    ["平台反馈", platformsInBatch.reduce((sum, row) => sum + row.replied, 0)],
    ["风险", itemRisks],
  ].filter(([label]) => !organic || !['平台反馈','基础已发'].includes(label)).map(([label, value]) => `<span><b>${value}</b>${organic && label==='基础文案'?'完整内容':label}</span>`).join("");
  document.getElementById("content-learning").textContent = pack.origin?.mode === "organic" ? "按本批研究与用户保存的方向生成。需要调整时，在上方保存新的方向即可。" : learningSummary(customer, pack, state.workspace.feedback);
  replaceOptions(document.getElementById("content-group-filter"), groups, "全部方向", state.contentFilter.group);
  replaceOptions(document.getElementById("content-platform-filter"), platforms, "全部平台", state.contentFilter.platform);
  const exportGroup = document.getElementById("content-export-group");
  if (exportGroup) {
    const wanted = state.exportGroup || exportGroup.value;
    exportGroup.innerHTML = `<option value="">选择方向</option>${groups.map((group) => `<option value="${esc(group)}">${esc(group)}</option>`).join("")}`;
    exportGroup.value = groups.includes(wanted) ? wanted : "";
  }
  syncContentExportControls();
  document.getElementById("content-search").value = state.contentFilter.query;
  document.getElementById("content-status-filter").value = state.contentFilter.status;
  document.getElementById("content-kind-filter").value = state.contentFilter.kind;
  document.getElementById("content-plan-filter").value = state.contentFilter.plan;
  applyContentFilters();
}

function chip(text, tone = "") {
  return `<span class="chip${tone ? ` ${tone}` : ""}">${esc(text)}</span>`;
}

function rowCard({ title, meta, chips = "", actions = "" }) {
  return `<div class="row">
      <div class="row-main">
        <div class="row-head"><strong>${esc(title)}</strong>${chips}</div>
        ${meta ? `<div class="meta">${meta}</div>` : ""}
      </div>
      <div class="row-acts">${actions}</div>
    </div>`;
}

function renderDesk() {
  const desk = state.workspace.desk || { send: [], judge: [], unmarked: [] };
  const sendBox = document.getElementById("desk-send");
  const judgeBox = document.getElementById("desk-judge");
  const unmarkedBox = document.getElementById("desk-unmarked");
  const row = (c, action, act, extraChip) =>
    rowCard({
      title: c.name,
      chips: `${c.hunt ? chip(c.hunt) : ""}${extraChip || ""}${c.job ? chip(`生成中 ${jobPercent(c.job)}%`, "chip-running") : ""}`,
      meta: esc(c.job?.stage || c.reason || ""),
      actions: c.busy
        ? `<button type="button" class="go" data-using="${c.id}">查看进度</button>`
        : `<button type="button" class="go" data-using="${c.id}" data-pack="${act === "scheduled" ? esc(c.duePackId) : ""}" data-act="${act || ""}">${action}</button>`,
    });
  if (sendBox) {
    sendBox.innerHTML = desk.send?.length
      ? desk.send.map((c) => row(c, c.dueCount ? "查看待发内容" : c.hasToday ? "打开" : "生成今日内容", c.dueCount ? "scheduled" : c.hasToday ? "" : "today", chip("已有客户", "chip-stock"))).join("")
      : `<p class="empty-line">今天没有需要生成内容的已有客户。</p>`;
  }
  if (judgeBox) {
    judgeBox.innerHTML = desk.judge?.length
      ? desk.judge.map((c) => row(c, c.ready ? "生成报告" : "查看并补资料", c.ready ? "judge" : "", chip("潜在客户", "chip-new"))).join("")
      : `<p class="empty-line">没有需要生成报告的潜在客户。</p>`;
  }
  if (unmarkedBox) {
    unmarkedBox.innerHTML = desk.unmarked?.length
      ? `<p class="empty-line">这几家还没有选择客户类型，请先选择“已有客户”或“潜在客户”。</p>` +
        desk.unmarked
          .map((c) =>
            rowCard({
              title: c.name,
              chips: `${c.hunt ? chip(c.hunt) : ""}${chip("未标明", "chip-warn")}`,
              actions: `<button type="button" class="go" data-track="${c.id}|存量">设为已有客户</button>
          <button type="button" class="go" data-track="${c.id}|拓新">设为潜在客户</button>`,
            }),
          )
          .join("")
      : "";
  }
}

function renderAcquisition(customer) {
  const rows = platformOutcomes(customer, state.workspace.contentStates, state.workspace.feedback, state.workspace.ledger);
  document.getElementById("acquisition-card")?.classList.toggle("hidden", !rows.length);
  document.getElementById("acquisition-body").innerHTML = rows.map((r) => `<tr><td>${esc(r.platform)}</td>${[r.published, r.replied, r.dead, r.interested, r.asked, r.deals].map((n) => `<td class="num">${n}</td>`).join("")}</tr>`).join("");
  const hasResults = rows.some((r) => r.replied || r.asked || r.deals || r.interested);
  document.getElementById("acquisition-next").textContent = hasResults
    ? "这里保留自愿记录的咨询与跟进。下一批按研究与用户保存的方向生成；记录量不代表转化率。"
    : "这里可以自愿记录咨询与跟进；不填写也能继续研究和生成内容。";
}

function renderToday() {
  renderAcquisitionUI();
  renderCommerceUI();
  renderJobCenter();
  document.querySelector('[data-view=today]').classList.toggle('task-content',Boolean(state.contentOnly));
  const sourceCustomer = usingCustomer();
  const mine = state.contentOnly && sourceCustomer ? {...sourceCustomer,track:'存量'} : sourceCustomer;
  document.querySelector(".workspace-primary-actions")?.classList.toggle("hidden", !mine);
  renderCustomerJourney(mine);
  renderAcquisition(mine);
  const empty = document.getElementById("empty-today");
  const owned = document.getElementById("owned-today");
  const deskCard = document.getElementById("desk-card");
  const hasCustomers = (state.workspace.customers || []).length > 0;
  renderDesk();
  deskCard?.classList.toggle("hidden", !hasCustomers);
  if (!mine) {
    empty.classList.remove("hidden");
    owned.classList.add("hidden");
    document.getElementById("hook-line").textContent = '先建立业务，再开始内容获客。';
    document.getElementById("hook-facts").innerHTML = "";
    document.getElementById("hook-gate").textContent = "";
    return;
  }
  empty.classList.add("hidden");
  owned.classList.remove("hidden");

  const packs = state.contentOnly ? mine.drops || [] : packsOf(mine);
  const pack = currentPack();
  arrangeWorkspace(mine, pack);
  if (pack && !state.packId) state.packId = pack.id;
  const isContentPack = pack?.tier === "今日";
  const chapterName = document.getElementById("content-chapter-name");
  const copiesTitle = document.getElementById("copies-title");
  const copiesNote = document.getElementById("copies-note");
  if (chapterName) chapterName.textContent = isContentPack ? "二 · 内容库" : "二 · 样例";
  if (copiesTitle) copiesTitle.textContent = isContentPack ? "基础文案" : "样例文案";
  if (copiesNote) {
    copiesNote.textContent = isContentPack
      ? ""
      : "报告样例仅供参考，不可直接发布。";
  }
  renderPackJob();

  const nCopy = pack ? copyCount(pack) : 0;
  const nGap = pack?.gaps?.length || 0;
  const fields = pack?.battlefields?.join("、") || "尚未确定主平台";
  // 侦察档没有缺口，主体是提问。首行不能替它报「0 个缺口」。
  const nAsk = pack?.questions?.length || 0;
  const headCount = nGap ? `${nGap} 个可利用的机会` : nAsk ? `${nAsk} 个待确认问题` : "";
  const deskHook = state.workspace.desk?.hook;
  document.getElementById("hook-line").textContent = mine.name;
  const facts = [mine.hunt, ...(state.contentOnly?[]:[CUSTOMER_STAGES[customerStage(mine)]])].filter(Boolean);
  if (pack) {
    facts.push(`${pack.deliveredAt || pack.createdAt || pack.date || "历史批次"} 出的`);
    if (headCount) facts.push(headCount);
    facts.push(`${nCopy} 条`);
    if(creationIntentLabel(pack.origin))facts.push(`创作用途：${creationIntentLabel(pack.origin)}`);
    if (fields && fields !== "尚未确定主平台") facts.push(`主平台 ${fields}`);
  }
  // 这行事实是日期/条数目录，不是正文句子
  document.getElementById("hook-facts").innerHTML = facts.map((f) => chip(f)).join("");
  // 模板档和真出的档在界面上长得一样，不说清楚销售会拿赛道模板去谈具体客户
  const fromTemplate = pack?.origin?.engine === "template";
  document.getElementById("hook-gate").textContent = fromTemplate
    ? `这份是${mine.hunt}行业模板，不是给${mine.name}出的（${pack.origin.why}）。${pack.gate || ""}`
    : pack?.gate || "";

  const hist = document.getElementById("history");
  if (packs.length < 2) {
    hist.innerHTML = "";
  } else {
    hist.innerHTML = packs
      .map(
        (p) => `<button type="button" data-pack="${p.id}" class="${p.id === (pack && pack.id) ? "on" : ""}">
        <span class="when">${esc(p.deliveredAt || p.createdAt)}</span>
        <span class="what">${esc(p.tier === "今日" && p.batch ? `内容库 · 第 ${p.batch} 批` : p.title || packLabel(p.tier))}</span>
        <span class="meta">${esc(packLabel(p.tier))} · ${copyCount(p)} 条${p.tier === "今日" ? ` · 基础已发 ${contentStateCounts(p, state.workspace.contentStates, state.workspace.feedback).published}` : ""}</span>
      </button>`,
      )
      .join("");
  }

  const rankedCopies = pack ? rankCopyGroups(pack.copies, pack.origin?.mode === "organic" ? {} : state.workspace.feedback, pack.id) : [];
  const hardRows = [
    ...(pack?.checks?.redline || []),
    ...(pack?.checks?.sensitive || []),
    ...(pack?.checks?.length || []).filter((row) => row.level === "hard"),
    ...(pack?.checks?.quality || []).filter((row) => row.level === "hard"),
  ];
  const blockedTexts = new Set(hardRows.map((row) => String(row.text || "")).filter(Boolean));
  const batchQualityFail = (pack?.checks?.quality || []).some((row) => row.level === "hard" && row.scope === "batch");
  const publishBlocked = hardRows.length > 0;
  const copyButton = (text, label = "复制", contentKey = "") =>
    !text || batchQualityFail || blockedTexts.has(String(text || ""))
      ? `<button type="button" class="do" disabled title="这句存在质量或发布风险，请先修改或重新生成">先改再复制</button>`
      : `<button type="button" class="do" data-copy="${encodeURIComponent(text)}"${contentKey ? ` data-content-copy="${esc(contentKey)}"` : ""}>${icon("copy")}${label}</button>`;
  const landingLine = (key, text, label = "") => {
    const encoded = encodeURIComponent(key);
    return `<div class="line slip" data-line="${encoded}">
      ${label ? `<p class="field-k">${esc(label)}</p>` : ""}
      <p class="line-text">${esc(text || "")}</p>
      <div class="slip-bar"><div class="slip-step">
        ${copyButton(text || "", "复制")}
        <button type="button" class="textish" data-edit="${encoded}">编辑</button>
      </div></div>
    </div>`;
  };
  const win = document.getElementById("win");
  // 跨批次找：刚补的新批自己没反馈，别让他上周点过的回音凭空消失。
  // 只翻当前这位客户的档——别人的回音不挂到这位脸上
  const winLine = lastEffective(mine, state.workspace.feedback, pack?.id || "");
  const stillTodo = Boolean(state.workspace.desk?.send?.length || state.workspace.desk?.judge?.some((c) => c.ready));
  if (winLine && !stillTodo && pack?.origin?.mode !== "organic") {
    win.classList.remove("hidden");
    win.innerHTML = `<b>上次有效</b> · ${esc(winLine)}`;
  } else {
    win.classList.add("hidden");
    win.textContent = "";
  }
  renderCustomerMaterialRecord(mine);
  renderGrowthResearch(mine, pack);
  renderKeywordLibrary(mine);
  renderKeywordOpportunities(mine);

  /* 重出按钮必须画在「没有档」这条早返回之前：没出成的时候正是最需要它的时候。 */
  const busy = Boolean(mine.job);
  const repack = document.getElementById("go-repack");
  if (repack) {
    repack.classList.toggle("hidden", !canRepackCustomer(mine));
    repack.dataset.customer = mine.id || "";
    repack.disabled = busy;
    repack.innerHTML = busy
      ? `${icon("refresh")}正在${jobLabel(mine.job.kind)}…`
      : `${icon("refresh")}${pack ? "更新诊断报告" : "开始诊断"}`;
  }

  const goToday = document.getElementById("go-today");
  if (goToday) {
    goToday.classList.toggle("hidden", mine.track !== "存量");
    goToday.dataset.customer = mine.id || "";
    const quick=document.getElementById('quick-growth-goal');
    document.getElementById('quick-growth-control').hidden=mine.track !== '存量';
    quick.dataset.customer=mine.id;
    if(!quick.dataset.saving) {quick.innerHTML=Object.entries(SIMPLE_GOALS).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');quick.value=growthGoal(mine);}
    quick.disabled=busy || Boolean(quick.dataset.saving);
    goToday.disabled = busy || Boolean(quick.dataset.saving);
    goToday.innerHTML = busy
      ? `${icon("bolt")}正在${jobLabel(mine.job?.kind)}…`
      : `${icon("bolt")}${pack?.tier === "今日" ? "再帮我挑选并写好" : "帮我挑选并写好"}`;
  }

  const noPack = document.getElementById("no-pack");
  const body = document.getElementById("pack-body");
  if (!pack) {
    document.getElementById("content-console")?.classList.add("hidden");
    noPack.classList.remove("hidden");
    const noPackTitle = noPack.querySelector("h2");
    if (noPackTitle) {
      noPackTitle.textContent =
        mine.track === "存量" ? '还没有内容，选好目标后即可生成第一批' : mine.track === "拓新" ? '开始诊断，形成第一份沟通报告' : '可查看历史报告，纳入跟进后继续更新';
    }
    body.classList.add("hidden");
    renderCustomers();
    renderPackIndex();
    return;
  }
  noPack.classList.add("hidden");
  body.classList.remove("hidden");
  document.getElementById("judge-chapter")?.classList.toggle("hidden", pack.tier === "今日");

  // 客户名两行之前刚在大标题里说过，这里不重复：这行只留猎场，档位交给右边的章
  const trackEl = document.getElementById("using-track");
  if (trackEl) trackEl.textContent = CUSTOMER_STAGES[customerStage(mine)];
  document.getElementById("using-hunt").textContent = mine.hunt;
  document.getElementById("using-stamp").textContent =
    pack.tier === "今日"
      ? "今日\n内容"
      : pack.evidence === "D"
        ? "初步\n报告"
        : "客户\n报告";
  document.getElementById("using-meta").textContent =
    [mine.pitch, mine.city, pack.evidenceNote].filter(Boolean).join(" · ");
  document.getElementById("pack-title").textContent = `当时标题：${pack.title || "未命名报告"}`;

  const demandBox = document.getElementById("demand");
  const demandCard = document.getElementById("demand-card");
  const demand = pack.demand;
  if (demandBox && demandCard) {
    if (demand && demand.who && pack.tier !== "今日") {
      demandCard.classList.remove("hidden");
      const lines = (items) =>
        (items || []).map((t) => `<p>${esc(t)}</p>`).join("");
      demandBox.innerHTML = `
        <div class="folio folio-demand">
          <div class="folio-cell is-who demand-who">
            <p class="k">目标人群（要截住）</p>
            <p>${esc(demand.who)}</p>
          </div>
          <div class="folio-cell demand-say">
            <p class="k">目标人群会这样问</p>
            ${lines(demand.say)}
          </div>
          <div class="folio-cell demand-search">
            <p class="k">目标人群会搜索这些</p>
            ${lines(demand.search)}
          </div>
          <div class="folio-cell is-skip demand-skip">
            <p class="k">排除人群（不投）</p>
            ${lines(demand.skip)}
          </div>
        </div>`;
    } else {
      demandCard.classList.add("hidden");
      demandBox.innerHTML = "";
    }
  }

  const open = document.getElementById("pack-open");
  const exportPdf = document.getElementById("pack-export-pdf");
  const exportDocx = document.getElementById("pack-export-docx");
  const handoff = document.getElementById("pack-handoff");
  const exportNote = document.getElementById("pack-export-note");
  const judgment = isJudgmentPack(pack);
  handoff?.classList.toggle("hidden", !judgment);
  if (judgment) {
    const exportBase = `/api/reports/${encodeURIComponent(pack.id)}/export`;
    exportPdf?.classList.remove("hidden");
    exportPdf.dataset.exportUrl = `${exportBase}/pdf`;
    exportPdf.dataset.exportName = `${mine.name}-获客建议报告.pdf`;
    exportPdf.disabled = publishBlocked;
    exportPdf.title = publishBlocked ? "请先处理报告中的发布风险或字数限制" : "选择保存位置并下载 PDF";
    exportDocx?.classList.remove("hidden");
    exportDocx.dataset.exportUrl = `${exportBase}/docx`;
    exportDocx.dataset.exportName = `${mine.name}-获客建议报告.docx`;
    exportDocx.disabled = publishBlocked;
    exportDocx.title = publishBlocked ? "请先处理报告中的发布风险或字数限制" : "选择保存位置并下载 Word";
    const canPreview = !publishBlocked;
    document.getElementById("pack-share-create").disabled = publishBlocked;
    const activeShare = Boolean(pack.sharePath && pack.shareExpiresAt > Date.now());
    document.getElementById("pack-share-revoke").classList.toggle("hidden", !activeShare);
    const shareLink = document.getElementById("pack-share-link");
    shareLink.classList.toggle("hidden", !activeShare);
    if (activeShare) shareLink.href = pack.sharePath; else shareLink.removeAttribute("href");
    open?.classList.toggle("hidden", !canPreview);
    if (canPreview) open?.setAttribute("href", `/api/reports/${encodeURIComponent(pack.id)}/preview`);
    else open?.removeAttribute("href");
    const autoFix = document.getElementById("pack-autofix");
    if (autoFix) {
      autoFix.classList.toggle("hidden", !publishBlocked);
      autoFix.dataset.pack = publishBlocked ? pack.id || "" : "";
      autoFix.disabled = busy;
    }
    if (exportNote) {
      exportNote.classList.toggle("hidden", !publishBlocked);
      if (publishBlocked) {
        const named = hardRows.slice(0, 3).map(hardRowLabel).join("；");
        const more = hardRows.length > 3 ? `等 ${hardRows.length} 处` : "";
        exportNote.textContent = `还有 ${hardBlockCount(pack)} 处需要处理：${named}${more}。能按句改的点「自动修复」；没改掉的，打开下方「发出去之前」，点该条的「改这条」。处理完才能下载报告。`;
      } else {
        exportNote.textContent = "";
      }
    }
  } else {
    open?.classList.add("hidden");
    open?.removeAttribute("href");
    exportPdf?.classList.add("hidden");
    if (exportPdf) {
      exportPdf.disabled = false;
      delete exportPdf.dataset.exportUrl;
      delete exportPdf.dataset.exportName;
    }
    exportDocx?.classList.add("hidden");
    if (exportDocx) {
      exportDocx.disabled = false;
      delete exportDocx.dataset.exportUrl;
      delete exportDocx.dataset.exportName;
    }
    exportNote?.classList.add("hidden");
    if (exportNote) exportNote.textContent = "";
  }

  const landscapeCard = document.getElementById("landscape-card");
  if (landscapeCard) {
    const has = pack.tier !== "今日" && Boolean(pack.landscape);
    landscapeCard.classList.toggle("hidden", !has);
    if (has) document.getElementById("landscape").textContent = pack.landscape;
  }

  const questionsCard = document.getElementById("questions-card");
  const gapsCard = document.getElementById("gaps-card");
  const questions = pack.questions || [];
  if (questionsCard) {
    questionsCard.classList.toggle("hidden", !questions.length);
    document.getElementById("questions").innerHTML = `<div class="sleeves">${questions
      .map(
        (q, i) => `<article class="sleeve">
        <div class="sleeve-tab">问${["一", "二", "三", "四", "五"][i] || i + 1}</div>
        <div class="sleeve-body">
          <h3>${esc(q.ask)}</h3>
          ${q.why ? `<p class="meta">为什么问：${esc(q.why)}</p>` : ""}
        </div>
      </article>`,
      )
      .join("")}</div>`;
  }
  if (gapsCard) gapsCard.classList.toggle("hidden", !(pack.gaps || []).length);

  const boardsCard = document.getElementById("boards-card");
  const boards = pack.boards || [];
  if (boardsCard) {
    boardsCard.classList.toggle("hidden", !boards.length);
    document.getElementById("boards").innerHTML = `<div class="sleeves">${boards
      .map(
        (b, i) => `<article class="sleeve sleeve-across">
        <div class="sleeve-tab"><span><i class="sleeve-num">${["一", "二", "三", "四", "五", "六"][i] || i + 1}</i>${esc(b.title)}</span><span>${esc(b.platform || "")}</span></div>
        <div class="sleeve-body">
          ${b.hook ? `<p class="meta">前 3 秒：${esc(b.hook)}</p>` : ""}
          ${(b.shots || [])
            .map(
              (sh) => `<p><b>${esc(sh.at || "")}</b> ${esc(sh.visual)}${sh.line ? `　口播：${esc(sh.line)}` : ""}</p>`,
            )
            .join("")}
          ${b.close ? `<p class="meta">收口：${esc(b.close)}</p>` : ""}
        </div>
      </article>`,
      )
      .join("")}</div>`;
  }

  const full = document.getElementById("go-full");
  if (full) {
    full.classList.add("hidden");
  }

  const refill = document.getElementById("go-refill");
  if (refill) {
    refill.classList.add("hidden");
  }

  const checksCard = document.getElementById("checks-card");
  if (checksCard) {
    const c = pack.checks || {};
    const rows = [
      ...(c.guardrails || []).map(
        (r) => `<div class="line"><p><b>上线边界 · ${esc(r.label)}</b></p>
          <p class="meta">${esc(r.text)}</p></div>`,
      ),
      ...(c.sensitive || []).map(
        (r) => `<div class="line"><p><b>隐私风险</b> ${esc(r.words.join("、"))} · ${esc(r.where)}</p>
          <p class="meta">普通获客表单不能在第一步收医疗健康敏感信息，转入合规医疗流程再最小化收集</p>
          <p class="meta">${esc(r.text)}</p>${editThisButton(r.text)}</div>`,
      ),
      ...(c.redline || []).map(
        (r) => `<div class="line"><p><b>发布风险</b> ${esc(r.words.join("、"))} · ${esc(r.where)}</p>
          <p class="meta">${esc(r.text)}</p>${editThisButton(r.text)}</div>`,
      ),
      ...(c.watch || []).map(
        (r) => `<div class="line"><p><b>看一眼</b> ${esc(r.words.join("、"))} · ${esc(r.where)}</p>
          <p class="meta">这个词要看语境。是在教客户怎么问就没事，是在打包票就得改</p>
          <p class="meta">${esc(r.text)}</p></div>`,
      ),
      ...(c.hints || []).map(
        (r) => `<div class="line"><p><b>带了镜头提示</b> ${esc(r.where)}</p>
          <p class="meta">这条里的「${esc(r.hint)}」会跟着一起发出去。镜头怎么拍写在分镜里，这一栏只放要发的那句话</p>
          <p class="meta">${esc(r.text)}</p></div>`,
      ),
      ...(c.length || []).map(
        (r) => `<div class="line"><p><b>${r.level === "hard" ? "发不出去" : "会有代价"}</b> ${esc(r.platform)} · ${esc(r.field)} 约 ${r.max} 字，这条 ${r.n} 字</p>
          <p class="meta">${esc(r.why || "")}</p>
          <p class="meta">${esc(r.text)}</p>${r.level === "hard" ? editThisButton(r.text) : ""}</div>`,
      ),
      ...(c.quality || []).map(
        (r) => `<div class="line"><p><b>${r.level === "hard" ? "质量过不了" : "不像这个平台"}</b> ${esc(r.where)}</p>
          <p class="meta">${esc(r.why || "")}</p>
          ${r.text ? `<p class="meta">${esc(r.text)}</p>` : ""}${r.level === "hard" ? editThisButton(r.text) : ""}</div>`,
      ),
    ];
    checksCard.classList.toggle("hidden", !rows.length);
    const checkGroups = [
      ["guardrails", "上线边界"], ["sensitive", "隐私风险"],
      ["redline", "发布风险"], ["watch", "语境核查"],
      ["hints", "镜头提示"], ["length", "平台长度"], ["quality", "内容质量"],
    ];
    let checkOffset = 0;
    document.getElementById("checks").innerHTML = checkGroups.map(([key, title]) => {
      const count = (c[key] || []).length;
      const items = rows.slice(checkOffset, checkOffset + count);
      checkOffset += count;
      return count ? `<section class="check-group" data-check-kind="${key}" aria-labelledby="check-title-${key}">
        <header><h3 id="check-title-${key}">${title}</h3><span class="check-count">${count} 项</span></header>
        <div class="check-items">${items.join("")}</div></section>` : "";
    }).join("") + (rows.length && c.note ? `<p class="check-note meta">${esc(c.note)}</p>` : "");
  }

  document.getElementById("gaps").innerHTML = `<div class="sleeves">${(pack.gaps || [])
    .map(
      (g, i) => `<article class="sleeve">
        <div class="sleeve-tab">机会${["一", "二", "三"][i] || i + 1}</div>
        <div class="sleeve-body">
          <h3>${esc(g.name)}</h3>
          <p class="meta">证据 ${esc(pack.evidence)}</p>
          <div class="sleeve-fields">
            <div><p class="field-k">现状</p><p>${esc(g.fact)}</p></div>
            <div><p class="field-k">代价</p><p>${esc(g.cost)}</p></div>
            <div class="full"><p class="field-k">为什么改不动</p><p>${esc(g.cause)}</p></div>
          </div>
          <p class="meta">你自己可以：${esc(g.verify)}</p>
        </div>
      </article>`,
    )
    .join("")}</div>`;

  document.getElementById("copies").innerHTML = `<div class="sleeves">${rankedCopies
    .map((g, i) => {
      const items = g.rows
        .map((row) => {
          const k = copyKey(g.group, row.i);
          const text = edited(pack, k, row.text);
          const meta = contentItemMeta(pack, k, { kind: "copy", group: g.group, text, risky: contentRisk(pack, text, hardRows) });
          return `<div class="line slip${isContentPack ? " content-line" : ""}" data-line="${encodeURIComponent(k)}" ${isContentPack ? meta.attrs : ""}>
            ${isContentPack ? contentPick(meta, `选择 ${g.group} 第 ${row.i + 1} 条`) + '<div class="content-line-main">' : ""}<p class="line-text">${esc(text)}</p>
            <div class="slip-bar">
              <div class="slip-step">
                ${copyButton(text, "复制这条", isContentPack ? meta.key : "")}
                <button type="button" class="textish" data-edit="${encodeURIComponent(k)}">编辑</button>
                ${isContentPack ? contentStateMark(meta.workflow) : ""}
              </div>
              <div class="slip-step">
                ${pack.origin?.mode !== "organic" ? `<span class="slip-k">用过之后</span>
                <button type="button" class="verdict ${row.fb === "replied" ? "on-yes" : ""}" data-fb="${esc(row.key)}" data-val="replied" aria-pressed="${row.fb === "replied" ? "true" : "false"}">${icon("reply")}${row.fb === "replied" ? "已记有客户反馈" : "有客户反馈"}</button>
                <button type="button" class="verdict ${row.fb === "dead" ? "on-no" : ""}" data-fb="${esc(row.key)}" data-val="dead" aria-pressed="${row.fb === "dead" ? "true" : "false"}">${icon("mute")}${row.fb === "dead" ? "已记没反应" : "没反应"}</button>` : ""}
              </div>
            </div>
            ${isContentPack ? "</div>" : ""}</div>`;
        })
        .join("");
      // 组名常自带字母编号（模型起的，台账里也这么引用），把它提成组号；
      // 没带的组按顺序补中文数字，让每个组头都能被「用组二那条」点名
      const m = g.group.match(/^([A-H])(?:组)?\s+(.+)$/);
      const num = m ? m[1] : ["一", "二", "三", "四", "五", "六", "七", "八", "九"][i] || i + 1;
      const name = m ? m[2] : g.group;
      return `<article class="sleeve sleeve-across${g.replied ? " is-hot" : ""}"${isContentPack ? " data-content-container" : ""}>
        <div class="sleeve-tab"><span><i class="sleeve-num">${esc(num)}</i>${esc(name)}</span>${isContentPack ? `<div class="group-actions"><span>${pack.origin?.mode === "organic" ? "按发布顺序" : g.replied ? `${g.replied} 条有客户反馈` : "还没有客户反馈"}</span><button class="textish" type="button" data-select-group="${esc(g.group)}">勾选本组</button><button class="textish" type="button" data-copy-group="${esc(g.group)}">复制本组</button><button class="textish" type="button" data-export-group="${esc(g.group)}">导出本组</button></div>` : `<span>${pack.origin?.mode === "organic" ? "按发布顺序" : g.replied ? `${g.replied} 条有客户反馈` : "还没有客户反馈"}</span>`}</div>
        <div class="sleeve-body">${items}</div>
      </article>`;
    })
    .join("")}</div>`;

  const breaksCard = document.getElementById("breaks-card");
  breaksCard?.classList.toggle("hidden", !(pack.breakdowns || []).length);
  document.getElementById("breaks").innerHTML = `<div class="notes">${(pack.breakdowns || [])
    .map((b) => `<article class="note"><h3>${esc(b.copy)}</h3><p>${esc(b.why)}</p></article>`)
    .join("")}</div>`;

  const landingCard = document.getElementById("landing-card");
  if (landingCard) {
    const l = pack.landing;
    landingCard.classList.toggle("hidden", !l?.firstScreen);
    if (l?.firstScreen) {
      document.getElementById("landing").innerHTML = `<div class="sleeves">
        <article class="sleeve sleeve-across">
          <div class="sleeve-tab"><span><i class="sleeve-num">一</i>第一屏那句话</span><span>${esc(l.way || "")}</span></div>
          <div class="sleeve-body">
            ${landingLine("landing|firstScreen", l.firstScreen)}
            ${l.leak ? `<div class="sleeve-fields"><div><p class="field-k">最常漏在这</p><p>${esc(l.leak)}</p></div></div>` : ""}
            ${(l.form || []).map((item, i) => landingLine(`landing|form|${i}`, item, `表单第 ${i + 1} 项`)).join("") || `<p class="meta">表单没写</p>`}
            ${l.reward ? landingLine("landing|reward", l.reward, "留资后给") : ""}
          </div>
        </article>
        ${
          l.firstTouch?.open?.length
            ? `<article class="sleeve sleeve-across">
          <div class="sleeve-tab"><span><i class="sleeve-num">二</i>线索来了第一句</span><span>先兑现，不推销</span></div>
          <div class="sleeve-body">
            ${l.firstTouch.open
              .map((o, i) => landingLine(`landing|open|${i}`, o.say, o.from || ""))
              .join("")}
            ${
              l.firstTouch.pushback?.length
                ? `<div class="sleeve-fields" style="margin-top:12px">${l.firstTouch.pushback
                    .map(
                      (p, i) =>
                        `<div class="full"><p class="field-k">他说「${esc(p.said)}」</p>${landingLine(`landing|pushback|${i}`, p.reply)}</div>`,
                    )
                    .join("")}</div>`
                : ""
            }
          </div>
        </article>`
            : ""
        }
        ${
          l.rewardOutline?.length
            ? `<article class="sleeve sleeve-across">
          <div class="sleeve-tab"><span><i class="sleeve-num">三</i>那份东西怎么做</span><span>${l.rewardOutline.length} 栏</span></div>
          <div class="sleeve-body">${l.rewardOutline
            .map((x, i) => landingLine(`landing|rewardOutline|${i}`, x, `第 ${i + 1} 栏`))
            .join("")}</div>
        </article>`
            : ""
        }
      </div>`;
    }
  }

  const shells = rankShells(pack.shells, pack.battlefields);
  const mains = shells.filter((s) => s.main);
  const extras = shells.filter((s) => !s.main);
  // 小红书要分封面大字、标题、正文三样分别复制；朋友圈折叠线前后两样。
  // 一个「复制这条」按钮解决不了，那是把三个字段当成一句话。
  const outcomesByKey = new Map(attributionEntries(pack).map((entry) => [entry.key, entry]));
  const platBlock = (s, kind) => {
    const specific = deliveryFields(s.name,{format:pack.origin?.format});
    const fields = specific.length ? specific : state.platformFields[s.name] || [{ key: "title", label: "文案" }];
    const items = s.lines
      .map((raw, localIndex) => {
        const idx=(s.offset || 0)+localIndex;
        const item = typeof raw === "string" ? { title: raw } : raw || {};
        const present = fields.filter((f) => item[f.key] || editOf(pack,shellKey(s.name,idx,f.key)) || f.required || (pack.origin?.deliveryVersion>=2 && f.completeOnly));
        // 只有一个字段时不用标名字，那是废话
        const rows = present
          .map((f) => {
            const k = shellKey(s.name, idx, f.key);
            const text = edited(pack, k, item[f.key] || '');
            const meta = contentItemMeta(pack, k, { kind: "shell", group:pack.origin?.mode==='organic'?Object.keys(pack.copies||{})[idx]||'':'', platform: s.name, text, risky: !text || contentRisk(pack, text, hardRows) });
            const meter=platformKind(s.name)==='xiaohongshu' && f.key==='title' ? ` · ${titleCount(text)}/20字` : '';
            return `<div class="line-row${isContentPack ? " content-shell-row" : ""}"${present.length > 1 ? ' style="margin-top:8px"' : ""} data-line="${encodeURIComponent(k)}" data-field="${esc(f.key)}" ${isContentPack ? meta.attrs : ""}>
              ${isContentPack ? `<div class="content-shell-main">${contentPick(meta, `选择 ${s.name} 第 ${idx + 1} 条${f.label}`)}<div>` : "<div>"}<p class="field-k">${esc(f.label)}${esc(meter)}</p><p class="line-text asis">${esc(text)}</p>${!text ? '<p class="meta">缺少此字段，请补齐或重新生成。</p>' : ''}</div>
              <div class="acts-inline">
                ${copyButton(text, "复制", isContentPack ? meta.key : "")}
                <button type="button" class="textish" data-edit="${encodeURIComponent(k)}">编辑</button>
                ${isContentPack ? contentStateMark(meta.workflow) : ""}
              </div>
              ${isContentPack ? "</div>" : ""}
            </div>`;
          })
          .join("");
        const outcomeKey = shellFeedbackKey(pack.id, s.name, idx);
        const outcome = state.workspace.feedback?.[outcomeKey];
        const entry = outcomesByKey.get(outcomeKey);
        const published = entry?.contentKeys.every((key) => contentStateOf(state.workspace.contentStates, key).status === "published");
        return `<div class="line slip platform-post"${isContentPack ? " data-content-container" : ""}>${rows}
          ${isContentPack ? `<div class="slip-bar platform-outcome"><div class="slip-step">
            <button type="button" class="textish" data-publish-post="${esc(outcomeKey)}" ${published ? "disabled" : ""}>${published ? "整条已发布" : "标记整条已发布"}</button>
            <button type="button" class="textish" data-register-publication data-post-platform="${esc(s.name)}" data-post-index="${idx}">登记发布链接 / 版本</button>
            ${pack.origin?.mode !== "organic" ? `<button type="button" class="verdict ${outcome === "replied" ? "on-yes" : ""}" data-fb="${esc(outcomeKey)}" data-val="replied" aria-pressed="${outcome === "replied"}">有客户反馈</button>
            <button type="button" class="verdict ${outcome === "dead" ? "on-no" : ""}" data-fb="${esc(outcomeKey)}" data-val="dead" aria-pressed="${outcome === "dead"}">没反应</button>` : ""}
            <button type="button" class="textish" data-record-outcome="${esc(outcomeKey)}">记询价 / 成交</button>
          </div></div>${renderProduction(mine.id,pack,s.name,idx,mine.creatorPackSettings,productionInventory(mine,state.workspace.acquisition),mine.factCards)}${pack.origin?.mode!=='organic'?renderPostGrowth(mine.id,pack,s.name,idx,state.workspace.acquisition?.accounts || [],state.workspace.acquisition?.publications || [],state.workspace.acquisition?.leads || [],true,mine.growthGoal,state.workspace.acquisition?.signals || [],state.workspace.acquisition?.works || []):''}` : ""}</div>`;
      })
      .join("");
    return `<section class="plat ${kind}"${isContentPack ? " data-content-container" : ""}><h3>${esc(s.name)}<span>${kind === "is-main" ? "主平台" : "适配版本"}</span></h3>${items}</section>`;
  };
  const platBox = document.getElementById("plats");
  // 有正文的平台（小红书、朋友圈折叠后）塞进窄栏会挤成一条，
  // 单独占满整行。窄栏只放一句话的平台。
  const hasBody = (s) =>
    (s.lines || []).some((raw) => typeof raw === "object" && raw && raw.body);
  const wide = extras.filter(hasBody);
  const narrow = extras.filter((s) => !hasBody(s));
  if (mains.length && narrow.length) {
    platBox.className = "field-grid";
    platBox.innerHTML = `
      <div class="field-col">${mains.map((s) => platBlock(s, "is-main")).join("")}</div>
      <div class="field-col field-col-quiet">${narrow.map((s) => platBlock(s, "is-shell")).join("")}</div>
      ${wide.length ? `<div class="field-col field-col-quiet field-col-wide">${wide.map((s) => platBlock(s, "is-shell")).join("")}</div>` : ""}`;
  } else if (mains.length && wide.length) {
    platBox.className = "field-grid field-grid-one";
    platBox.innerHTML = `
      <div class="field-col">${mains.map((s) => platBlock(s, "is-main")).join("")}</div>
      <div class="field-col field-col-quiet">${wide.map((s) => platBlock(s, "is-shell")).join("")}</div>`;
  } else {
    platBox.className = "field-grid field-grid-one";
    const only = mains.length ? mains : extras;
    const kind = mains.length ? "is-main" : "is-shell";
    platBox.innerHTML = `<div class="field-col">${only.map((s) => platBlock(s, kind)).join("")}</div>`;
  }

  // A natural-content batch is read as complete posts, with all platform fields together.
  const organic=pack.origin?.mode==='organic';
  document.getElementById('platform-card')?.classList.toggle('hidden',organic);
  if(organic) {
    document.getElementById('copies').innerHTML=`<div class="sleeves">${shells.flatMap(s=>s.lines.map((raw,index)=>{
      const item=typeof raw==='string'?{title:raw}:raw || {};
      const title=edited(pack,shellKey(s.name,index,'title'),item.title || '缺少标题');
      const fullText=[title,edited(pack,shellKey(s.name,index,'body'),item.body || '')].filter(Boolean).join('\n\n');
      const copyPost=publishBlocked ? '<button type="button" class="btn" disabled>修改后可复制</button>' : `<button type="button" class="btn" data-copy="${encodeURIComponent(fullText)}" data-copy-whole-post="${esc(shellFeedbackKey(pack.id,s.name,index))}">复制标题和正文</button>`;

      return `<article class="sleeve sleeve-across" data-content-container><div class="sleeve-tab"><span><i class="sleeve-num">${index+1}</i>${esc(title)}</span><span>${esc(s.name)} · 完整内容</span></div><div class="sleeve-body">${renderRecommendation(pack,s.name,index)}<div class="acts">${copyPost}</div>${platBlock({...s,lines:[raw],offset:index},'is-main')}${renderPostGrowth(mine.id,pack,s.name,index,state.workspace.acquisition?.accounts || [],state.workspace.acquisition?.publications || [],state.workspace.acquisition?.leads || [],false,mine.growthGoal,state.workspace.acquisition?.signals || [],state.workspace.acquisition?.works || [])}</div></article>`;
    })).join('')}</div>${renderMaterialSuggestion(pack)}`;
    platBox.innerHTML='';
  }

  const hasDelivery = Boolean(pack.testPath || pack.supply || pack.honest || (pack.next || []).length);
  document.getElementById("delivery-card")?.classList.toggle("hidden", !hasDelivery);
  document.getElementById("delivery").innerHTML = `
    <div class="folio folio-3">
      <div class="folio-cell is-who">
        <p class="k">主平台</p>
        <p>${esc((pack.battlefields || []).join("、"))}</p>
        ${pack.battlefieldWhy ? `<p class="meta" style="margin-top:6px">为什么是这两个：${esc(pack.battlefieldWhy)}</p>` : ""}
      </div>
      <div class="folio-cell">
        <p class="k">测试路径</p>
        <p>${esc(pack.testPath || "")}</p>
      </div>
      <div class="folio-cell">
        <p class="k">补给节奏</p>
        <p>${esc(pack.supply || "")}</p>
      </div>
    </div>
    <p style="margin-top:14px">${esc(pack.honest || "")}</p>
    <p class="meta">下一步：${esc((pack.next || []).join("；"))}</p>
    <p class="meta">出价和定向让代运营定，我们负责让他们有好素材可投。</p>`;

  renderContentConsole(pack, mine, hardRows);
  arrangeContentReader(pack);

  renderCustomers();
  renderPackIndex();
}

function renderCustomers() {
  const box = document.getElementById("customer-list");
  if (!box) return;
  const desk = state.workspace.desk || {};
  const order = [...(desk.unmarked || []), ...(desk.send || []), ...(desk.judge || []), ...(desk.done || [])];
  const priority = new Map(order.map((row, index) => [row.id, index]));
  const all = state.workspace.customers || [];
  document.getElementById('customer-stage-nav').innerHTML = '<button type="button" data-stage-filter="all">全部业务</button>' + Object.entries(CUSTOMER_STAGES).map(([key, label], index) => `<button type="button" data-stage-filter="${key}" aria-pressed="${state.customerStageFilter === key}"><span class="meta">0${index + 1}</span><strong>${label}<span>${all.filter(c => customerStage(c) === key).length}</span></strong></button>`).join('');
  document.getElementById('customer-stage-title').textContent = state.customerStageFilter === 'all' ? '全部业务' : CUSTOMER_STAGES[state.customerStageFilter];
  document.getElementById('customer-stage-description').textContent = '';
  const add = document.getElementById('customer-stage-add');
  add.dataset.customerEntry = state.customerStageFilter === 'cooperating' ? 'cooperating' : 'new';
  add.textContent = state.customerStageFilter === 'cooperating' ? '录入已合作客户' : '诊断新客户';
  add.classList.toggle('hidden',state.customerStageFilter==='all');
  const list = [...all].filter(c => state.customerStageFilter === 'all' || customerStage(c) === state.customerStageFilter).sort((a, b) => (priority.get(a.id) ?? Infinity) - (priority.get(b.id) ?? Infinity));
  box.innerHTML = list.length
    ? list
        .map((c) => {
          const packs = packsOf(c);
          const latest = packs[0];
          const using = c.id === usingCustomer()?.id;
          const stage = customerStage(c);
          const kindChip = state.customerStageFilter === 'all' ? '' : chip(CUSTOMER_STAGES[stage], stage === 'cooperating' ? 'chip-stock' : 'chip-new');
          const actions = c.job
            ? `<button type="button" class="go" data-using="${c.id}">查看进度</button>`
            : c.track
            ? `<button type="button" class="go" data-using="${c.id}">${stage === 'cooperating' ? '进入内容交付' : stage === 'following' ? '继续跟进' : '查看诊断'}</button>`
            : `<button type="button" class="go" data-using="${c.id}">查看历史诊断</button><button type="button" class="go" data-customer-stage="following" data-customer="${c.id}">纳入跟进</button>`;
          return rowCard({
            title: c.name,
            chips: `${kindChip}${c.hunt ? chip(c.hunt) : ""}${c.job ? chip(`生成中 ${jobPercent(c.job)}%`, "chip-running") : ""}${using && c.track ? chip("当前", "chip-hot") : ""}`,
            meta: c.job
              ? `${esc(c.job.stage || `正在${c.job.kind}`)} · 已运行 ${elapsedLabel(c.job.startedAt)}`
              : `${c.materials?.length ? `资料 ${c.materials.length} 份 · ` : ""}${packs.length ? `已生成 ${packs.length} 份` : c.track === "存量" ? "还没有今日内容" : c.track === "拓新" ? "还没有报告" : "请先选择客户类型"}${latest ? ` · ${esc(latest.deliveredAt || latest.createdAt)}` : ""}`,
            actions,
          });
        })
        .join("")
    : `<p class="meta">暂无${CUSTOMER_STAGES[state.customerStageFilter]||'业务'}。${state.customerStageFilter === 'following' ? '新客户完成初步沟通后，点击“开始跟进”移入这里。' : state.customerStageFilter === 'cooperating' ? '确定合作后转入，或直接录入已合作客户。' : '点击“诊断新客户”，从名称、行业与业务简介开始。'}</p>`;
}

function openCustomerEntry(stage) {
  state.customerStageFilter = stage;
  document.querySelector(`input[name="track"][value="${stage === 'cooperating' ? '存量' : '拓新'}"]`).checked = true;
  document.getElementById('customer-create-title').textContent = stage === 'cooperating' ? '录入已合作客户' : '诊断新客户';
  document.getElementById('create-customer').textContent = stage === 'cooperating' ? '保存并补充业务资料' : '开始诊断';
  renderCustomers(); nav('customers');
  document.getElementById('customer-create').classList.remove('hidden');
  document.getElementById('customer-create-panel').open = true;
  document.getElementById('customer-create').scrollIntoView({block:'start'});
  document.getElementById('cname').focus({preventScroll:true});
}

function renderCustomerJourney(customer) {
  let panel = document.getElementById('customer-journey');
  if (!panel) {
    panel = document.createElement('section'); panel.id = 'customer-journey'; panel.className = 'customer-journey';
    document.getElementById('owned-today').before(panel);
  }
  panel.hidden = !customer;
  if (!customer) return;
  const stage = customerStage(customer), busy = customer.job ? 'disabled' : '';
  const label = {new:'用诊断报告开启第一次沟通', following:'围绕报告继续沟通，补资料并推进合作', cooperating:'资料交给我，内容帮你写'}[stage];
  panel.innerHTML = `<p class="meta">${Object.entries(CUSTOMER_STAGES).map(([key, value]) => key === stage ? `<strong aria-current="step">${value}</strong>` : value).join(' → ')}</p><h2>${label}</h2><div class="acts"><button class="btn ghost" data-workspace-open="materials">${stage === 'cooperating' ? '补充业务资料' : '补充客户资料'}</button>${stage === 'cooperating' ? '<button class="btn ghost" data-workspace-open="research">补充偏好</button>' : `<button class="btn ghost" data-customer-follow="${customer.id}">记录跟进</button><button class="btn" data-customer-stage="${stage === 'new' ? 'following' : 'cooperating'}" data-customer="${customer.id}" ${busy}>${stage === 'new' ? '开始跟进' : '确认合作，进入建档'}</button>`}</div>`;
  const records = (state.workspace.ledger || []).filter(r => r.customerId === customer.id || (!r.customerId && r.client === customer.name)).slice(0,3);
  if (stage !== 'cooperating' && records.length) panel.innerHTML += `<details><summary>最近跟进 · ${records.length} 条</summary>${records.map(r => `<p>${esc(r.date)} · ${esc(r.result)}<br>${esc(r.talk)}</p>`).join('')}</details>`;
}

function renderPackIndex() {
  const box = document.getElementById("pack-list");
  if (!box) return;
  const rows = (state.workspace.customers || []).flatMap((c) =>
    clientPacksForCustomer(c).map((p) => ({ customer: c, pack: p })),
  );
  box.innerHTML = rows.length
    ? rows
        .map(
          ({ customer, pack }) =>
            rowCard({
              title: customer.name,
              chips: `${chip(packLabel(pack.tier))}${pack.deliveredAt || pack.createdAt ? chip(pack.deliveredAt || pack.createdAt) : ""}`,
              meta: canExportJudgment(pack)
                ? esc(pack.title || "")
                : `${esc(pack.title || "")} · 有 ${hardBlockCount(pack)} 处发布风险或字数限制，处理后可下载`,
              actions:
                `<button type="button" class="do" data-export-url="/api/reports/${encodeURIComponent(pack.id)}/export/pdf" data-export-name="${esc(customer.name)}-获客建议报告.pdf"${canExportJudgment(pack) ? "" : ' disabled title="请先处理发布风险或字数限制"'}>${icon("download")}下载 PDF</button>` +
                `<button type="button" class="go" data-export-url="/api/reports/${encodeURIComponent(pack.id)}/export/docx" data-export-name="${esc(customer.name)}-获客建议报告.docx"${canExportJudgment(pack) ? "" : ' disabled title="请先处理发布风险或字数限制"'}>下载 Word</button>` +
                `<button type="button" class="go" data-using="${customer.id}" data-pack="${pack.id}">查看报告</button>` +
                `<button type="button" class="do do-quiet" data-del-pack="${pack.id}" data-customer="${customer.id}" title="删除这份报告">${icon("trash")}删除</button>`,
            }),
        )
        .join("")
    : `<p class="meta">还没有可发送给客户的报告。</p>`;
}

document.getElementById("pack-list")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-del-pack]");
  if (!btn || btn.disabled) return;
  const packId = btn.dataset.delPack;
  const customerId = btn.dataset.customer;
  if (!packId || !customerId) return;
  if (!confirm("删除这份报告？删除后无法恢复，客户查看链接会立刻失效；跟进记录和已记的反馈不受影响。")) return;
  btn.disabled = true;
  try {
    const res = await fetch("/api/pack/delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId, packId }),
    });
    const data = await res.json();
    if (!res.ok) return toast(data.error || "没删掉");
    state.workspace = data;
    if (state.packId === packId) state.packId = "";
    renderToday();
    renderPackIndex();
    renderCustomers();
    toast("报告已删除");
  } catch {
    toast("网络不通，请再试");
    btn.disabled = false;
  }
});

function setLedgerForm(open) {
  document.getElementById("ledger-form-card").classList.toggle("hidden", !open);
  document.getElementById("ledger-new").setAttribute("aria-expanded", String(open));
  if (open) document.getElementById("ledger-talk").focus();
}
function renderLedger() {
  const rows = state.workspace.ledger || [];
  document.getElementById("ledger-count").textContent = `共 ${rows.length} 条记录${rows.some(r=>r.demo) ? "（含演示记录）" : ""}`;
  document.getElementById("ledger-body").innerHTML = rows.length ? rows.map(r => `<article class="ledger-entry">
    <header><div><h2>${esc(r.client)}</h2><span class="ledger-result">${esc(r.result)}</span>${r.demo ? '<span class="tag">演示</span>' : ''}</div><time>${esc(r.date)}</time></header>
    <p class="ledger-quote">${esc(r.talk || "未记录原话")}</p>
    <footer><span>${esc(r.hunt)}</span>${r.platform ? `<span>${esc(r.platform)}</span>` : ""}${r.quote ? `<span>报价：${esc(r.quote)}</span>` : ""}</footer>
    ${r.content ? `<details class="ledger-source"><summary>查看来源内容</summary><p class="asis">${esc(r.content)}</p></details>` : ""}
  </article>`).join("") : '<div class="ledger-empty"><h2>还没有跟进记录</h2><p>从上方新增跟进，记录客户原话与进展。</p></div>';
}

/* 台账没有录入入口就是死胡同：销售真去记的时候，一张永远空着的表只会让他再也不点进来 */
function renderLedgerForm() {
  const card = document.getElementById("ledger-form-card");
  const sel = document.getElementById("ledger-client");
  if (!card || !sel) return;
  const list = state.workspace.customers || [];
  if (!list.length) {
    card.classList.add("hidden");
    document.getElementById("ledger-new").disabled = true;
    document.getElementById("ledger-count").textContent += " · 请先新建客户";
    return;
  }
  document.getElementById("ledger-new").disabled = false;
  const current = sel.value;
  sel.innerHTML = list
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`)
    .join("");
  if (list.some((c) => c.id === current)) sel.value = current;
  renderLedgerLines();
}

function renderLedgerPlatform() {
  const customer = (state.workspace.customers || []).find((c) => c.id === document.getElementById("ledger-client")?.value);
  const entries = customerAttributions(customer);
  const entry = entries.find((entry) => entry.key === document.getElementById("ledger-line")?.value);
  const select = document.getElementById("ledger-platform");
  const previous = select.value;
  select.innerHTML = `<option value="">尚未确定平台</option>${[...new Set(entries.map((entry) => entry.platform).filter(Boolean))].map((platform) => `<option value="${esc(platform)}">${esc(platform)}</option>`).join("")}`;
  select.value = entry?.platform || ([...select.options].some((option) => option.value === previous) ? previous : "");
  select.disabled = Boolean(entry?.platform);
}

function renderLedgerLines() {
  const sel = document.getElementById("ledger-line");
  if (!sel) return;
  const id = document.getElementById("ledger-client")?.value || "";
  const customer = (state.workspace.customers || []).find((c) => c.id === id);
  const packs = [...(customer?.drops || []), ...(customer?.packs || [])];
  sel.innerHTML = `<option value="">这次不挂某一条</option>` + packs.map((pack) => {
    const entries = attributionEntries(pack);
    const label = `${pack.date || pack.deliveredAt || pack.createdAt || "历史"} · ${pack.batch ? `第 ${pack.batch} 批` : pack.tier || "报告"}`;
    return `<optgroup label="${esc(label)}">${entries.map((entry) => `<option value="${esc(entry.key)}">${esc(entry.group)} · ${esc(entry.text.slice(0, 48))}</option>`).join("")}</optgroup>`;
  }).join("");
  renderLedgerPlatform();
}

function bind() {
  document.body.addEventListener("click", async (e) => {
    const record = e.target.closest("[data-record-outcome]");
    if (record) {
      const customer = usingCustomer();
      nav("ledger");
      setLedgerForm(true);
      document.getElementById("ledger-extra").open = true;
      document.getElementById("ledger-client").value = customer?.id || "";
      renderLedgerLines();
      document.getElementById("ledger-line").value = record.dataset.recordOutcome || "";
      renderLedgerPlatform();
      document.getElementById("ledger-talk").focus();
      return;
    }
    const publication = e.target.closest("[data-register-publication]");
    if (publication) {
      openPublication(usingCustomer().id, currentPack().id, publication.dataset.postPlatform, Number(publication.dataset.postIndex));
      return;
    }
    const post = e.target.closest("[data-publish-post]");
    if (post && !post.disabled) {
      const entry = attributionEntries(currentPack()).find((entry) => entry.key === post.dataset.publishPost);
      if (!entry) return;
      post.disabled = true;
      if (await updateContentState(entry.contentKeys, "published")) { toast("已记录整条内容发布"); renderToday(); }
      else post.disabled = false;
      return;
    }
    if (e.target.closest("#content-reset-filters")) {
      state.contentFilter = { query: "", status: "all", kind: "all", group: "all", platform: "all", plan: "all" };
      renderToday(); return;
    }
    const exportButton = e.target.closest("[data-export-url]");
    if (exportButton) {
      e.preventDefault();
      runExport(exportButton);
      return;
    }
    if (e.target.closest("#content-export")) {
      runContentExport();
      return;
    }
    if (e.target.closest("#content-export-history")) {
      runContentExport({ history: true });
      return;
    }
    const selectGroup = e.target.closest("[data-select-group]");
    if (selectGroup) {
      const group = selectGroup.dataset.selectGroup;
      document.querySelectorAll('[data-content-item][data-kind="copy"]').forEach((item) => {
        if (item.dataset.group === group) state.contentSelection.add(item.dataset.contentKey);
      });
      document.querySelectorAll("[data-content-check]").forEach((input) => { input.checked = state.contentSelection.has(input.dataset.contentCheck); });
      updateContentSelectionUI();
      toast(`已勾选「${group}」`);
      return;
    }
    const copyGroupButton = e.target.closest("[data-copy-group]");
    if (copyGroupButton) {
      const group = copyGroupButton.dataset.copyGroup;
      const items = [...document.querySelectorAll('[data-content-item][data-kind="copy"]')].filter((item) => item.dataset.group === group);
      const safe = items.filter((item) => item.dataset.risk !== "1");
      const text = safe.map((item) => item.querySelector(".line-text")?.textContent || "").filter(Boolean).join("\n\n");
      navigator.clipboard.writeText(text).then(async () => {
        const keys = safe.map((item) => item.dataset.contentKey);
        const pending = keys.filter((key) => contentStateOf(state.workspace.contentStates, key).status === "pending");
        if (pending.length) await updateContentState(pending, "selected");
        toast(`已复制本组 ${safe.length} 条${safe.length < items.length ? `，跳过 ${items.length - safe.length} 条风险项` : ""}`);
        renderToday();
      }).catch(() => toast("没复制上，手动选中复制"));
      return;
    }
    const exportGroupButton = e.target.closest("[data-export-group]");
    if (exportGroupButton) {
      state.exportGroup = exportGroupButton.dataset.exportGroup;
      const desk = document.getElementById("content-export-desk");
      if (desk) desk.open = true;
      document.getElementById("content-export-scope").value = "group";
      document.getElementById("content-export-group").value = state.exportGroup;
      syncContentExportControls();
      desk?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (e.target.closest("#content-select-visible")) {
      document.querySelectorAll("[data-content-item]:not(.hidden-filter)").forEach((item) => state.contentSelection.add(item.dataset.contentKey));
      document.querySelectorAll("[data-content-check]").forEach((input) => { input.checked = state.contentSelection.has(input.dataset.contentCheck); });
      updateContentSelectionUI();
      return;
    }
    if (e.target.closest("#content-clear-selection")) {
      state.contentSelection.clear();
      document.querySelectorAll("[data-content-check]").forEach((input) => { input.checked = false; });
      updateContentSelectionUI();
      return;
    }
    if (e.target.closest("#content-apply-status")) {
      const keys = [...state.contentSelection];
      const status = document.getElementById("content-bulk-status")?.value || "selected";
      const plannedAt = document.getElementById("content-plan-date")?.value || "";
      updateContentState(keys, status, plannedAt).then((ok) => {
        if (!ok) return;
        state.contentSelection.clear();
        toast(`已更新 ${keys.length} 条：${CONTENT_STATUS_LABELS[status]}`);
        renderToday();
      });
      return;
    }
    const helpNav = e.target.closest('[data-help-nav]');
    if (helpNav) {
      if (helpNav.dataset.helpNav === 'content-home') setContentWorkspaceTab('library');
      nav(helpNav.dataset.helpNav);
      return;
    }
    const navEl = e.target.closest("[data-nav]");
    if (navEl) {
      e.preventDefault();
      if(navEl.dataset.nav==='acquisition'){openAcquisitionContext(usingCustomer()?.id||'','content');return;}
      if(navEl.dataset.nav==='content-home')setContentWorkspaceTab('library');
      nav(navEl.dataset.nav);
      if (navEl.hasAttribute('data-ops-applications')) {
        const accounts = document.getElementById('whitelist-card');
        accounts.open = true;
        accounts.querySelector('summary')?.focus();
        accounts.scrollIntoView({ block: 'start' });
        void loadUsers();
      }
      if (navEl.tagName === "BUTTON" && navEl.dataset.nav === "customers") {
        document.getElementById("customer-create-panel").open = true;
        document.getElementById("customer-create").scrollIntoView({block: "start"});
        document.getElementById("cname").focus({preventScroll: true});
      }
      return;
    }
    if (e.target.closest("[data-theme-toggle]")) {
      state.theme = state.theme === "light" ? "dark" : "light";
      applyTheme();
      return;
    }
    const checkEdit = e.target.closest("[data-check-edit]");
    if (checkEdit) {
      const want = decodeURIComponent(checkEdit.dataset.checkEdit).trim();
      const lines = [...document.querySelectorAll("[data-line]")].filter((el) => (el.querySelector(".line-text")?.textContent || "").trim() === want);
      if (!lines.length) {
        toast("这条不在下方正文里。承接表单请在承接那一栏改；其余请用页面搜索找到这句话");
        return;
      }
      document.querySelectorAll(".sleeve.reader-hidden").forEach((el) => el.classList.remove("reader-hidden"));
      const line = lines[0];
      line.scrollIntoView({ behavior: "smooth", block: "center" });
      line.querySelector("[data-edit]")?.click();
      if (lines.length > 1) toast(`这句话还有 ${lines.length - 1} 处相同，改完这一处再改下一处`);
      return;
    }
    const edit = e.target.closest("[data-edit]");
    if (edit) {
      const key = decodeURIComponent(edit.dataset.edit);
      const box = edit.closest("[data-line]");
      const p = box?.querySelector(".line-text");
      if (!p || box.querySelector("textarea")) return;
      // 就地改：原文换成输入框，存完整页重画。不做弹窗，改一句话不值得挡住整个屏幕
      const ta = document.createElement("textarea");
      ta.value = p.textContent;
      ta.rows = Math.min(8, Math.ceil(p.textContent.length / 28) + 1);
      ta.className = "edit-box";
      ta.maxLength = LINE_EDIT_MAX;
      ta.title = `最多 ${LINE_EDIT_MAX.toLocaleString("zh-CN")} 字`;
      p.replaceWith(ta);
      const keyParts=key.split('|');
      const xhsTitle=keyParts.length===3 && platformKind(keyParts[0])==='xiaohongshu' && keyParts[2]==='title';
      if(xhsTitle) {
        ta.title='小红书标题最多20字（含英文、数字、标点）';
        const meter=document.createElement('p');meter.className='meta';meter.setAttribute('aria-live','polite');
        const update=()=>{const n=titleCount(ta.value.trim());meter.textContent=`${n}/20字 · 英文、数字、标点均计入${n>20?'，超限无法保存':''}`;ta.setAttribute('aria-invalid',String(n>20));};
        ta.after(meter);ta.addEventListener('input',update);update();
      }
      ta.focus();
      const save = async (text) => {
        const res = await fetch("/api/edit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ packId: currentPack()?.id, key, text }),
        });
        const data = await res.json();
        if (!res.ok) {
          toast(data.error || "没存上");
          // 存失败不能把销售刚敲的字吞了：输回输入框，让他改完再存
          const holder = document.querySelector(`[data-line="${encodeURIComponent(key)}"]`);
          const target = holder?.querySelector(".line-text, p");
          if (target && !holder.querySelector("textarea")) {
            const again = document.createElement("textarea");
            again.value = text;
            again.rows = Math.min(8, Math.ceil(text.length / 28) + 1);
            again.className = "edit-box";
            again.maxLength = LINE_EDIT_MAX;
            again.title = `最多 ${LINE_EDIT_MAX.toLocaleString("zh-CN")} 字`;
            target.replaceWith(again);
            again.focus();
          }
          return;
        }
        state.workspace = data;
        toast("已修改；复制内容和客户查看页都会使用这一版");
        renderToday();
      };
      let cancelled = false;
      let saving = false;
      ta.addEventListener("blur", async () => {
        if(cancelled || saving) return;
        if(xhsTitle && titleCount(ta.value.trim())>20) {toast('小红书标题超过20字，请缩短后保存');ta.focus();return;}
        saving=true;
        try {await save(ta.value.trim());} catch {toast('连接中断，改稿仍保留在输入框中');} finally {saving=false;}
      });
      ta.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") { cancelled = true; renderToday(); }
        if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) ta.blur();
      });
      return;
    }
    const copy = e.target.closest("[data-copy]");
    if (copy) {
      // 承诺「已复制」之前先等剪贴板真的写进去；非安全上下文里这步会失败
      navigator.clipboard
        .writeText(decodeURIComponent(copy.dataset.copy))
        .then(async () => {
          toast("已复制");
          const entry=copy.dataset.copyWholePost && attributionEntries(currentPack()).find(row=>row.key===copy.dataset.copyWholePost);
          if(entry){const pending=entry.contentKeys.filter(key=>contentStateOf(state.workspace.contentStates,key).status==='pending');if(pending.length){await updateContentState(pending,'selected');renderToday();}return;}
          const key = copy.dataset.contentCopy;
          if (key && contentStateOf(state.workspace.contentStates, key).status === "pending") {
            await updateContentState([key], "selected");
            renderToday();
          }
        })
        .catch(() => toast("没复制上，手动选中复制"));
      return;
    }
    const fb = e.target.closest("[data-fb]");
    if (fb) {
      if (fb.disabled) return;
      fb.disabled = true;
      try {
        const res = await fetch("/api/feedback", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ key: fb.dataset.fb, value: fb.dataset.val }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "反馈没保存，请重试");
        state.workspace = data;
        renderToday();
        toast("已记录反馈，下一批会参考");
      } catch (error) { toast(error.message || "连接中断，请重试"); fb.disabled = false; }
      return;
    }
    const open = e.target.closest("[data-open]");
    if (open) nav(open.dataset.open);
    const packBtn = e.target.closest("[data-pack]");
    if (packBtn && !packBtn.dataset.using) {
      state.packId = packBtn.dataset.pack;
      state.contentFilter.group = "all";
      state.contentFilter.platform = "all";
      renderToday();
    }
  });
}

let customerOpenRequest = 0;
async function useCustomer(id, packId, contentOnly = false) {
  const request = ++customerOpenRequest;
  try {
  const res = await fetch("/api/using", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id }),
  });
  const data = await res.json();
  if (request !== customerOpenRequest) return false;
  if (!res.ok) {
    toast(data.error || "切不过去");
    return false;
  }
  state.openedId = id;
  state.contentOnly = contentOnly;
  state.workspace = data;
  state.packId = packId || "";
  renderToday();
  renderLedger();
  renderLedgerForm();
  nav("today");
  return true;
  } catch {
    if (request === customerOpenRequest) toast('打开客户失败，请重试');
    return false;
  }
}

/* ——— 模型接口：一个渠道一张卡。密钥地址一行一事，模型按能力分四栏、一行一个开关 ——— */

const MODEL_CATS = [
  { key: "text", label: "文本" },
  { key: "image", label: "图像 / 视觉" },
  { key: "video", label: "视频" },
  { key: "audio", label: "音频" },
];

/* 只按模型名猜类别，给标签页分组用。出档能不能用，还是看开关和图片能力那套。 */
function modelCategory(m) {
  const n = String(m || "").toLowerCase();
  if (/(?:seedance|cogvideo|video|veo|sora|vidu|kling|hailuo|wan2|(?:^|[-_.])(?:t2v|i2v|v2v|flf2v)(?:[-_.]|$))/.test(n))
    return "video";
  if (/(?:whisper|tts|asr|speech|realtime|voice|audio|podcast)/.test(n)) return "audio";
  if (
    /(?:^|[-_.])(?:vl|vision|omni)(?:[-_.]|$)/.test(n) ||
    /(?:seedream|seededit|t2i|i2i|flux|dall[-_.]?e|image|3d|glm-\d+(?:\.\d+)?v(?:[-_.]|$))/.test(n)
  )
    return "image";
  return "text";
}

/* 名字那行给人看：deepseek-chat → Deepseek Chat。原文在下面一行等宽字体里，一字不改。 */
function modelPretty(id) {
  return String(id || "")
    .split(/[-_.]/)
    .map((seg) => (/^[a-z]{1,3}$/.test(seg) ? seg.toUpperCase() : seg.charAt(0).toUpperCase() + seg.slice(1)))
    .join(" ");
}

const ICON_GRIP =
  '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
const ICON_BOLT =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8Z"/></svg>';
const ICON_PEN =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4.5-1L20 7.5a2.1 2.1 0 0 0-3-3L5.5 16 4 20Z"/></svg>';
const ICON_EYE =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>';

function providerCard(id, p, active) {
  const isActive = active === id;
  const folded = state.llmFolded[id] ?? true;
  const tab = state.llmTabs[id] || "text";
  const enabled = new Set(p.enabled || []);
  const rows = (p.models || []).map((m) => ({ m, cat: modelCategory(m), on: enabled.has(m) }));
  const counts = { text: 0, image: 0, video: 0, audio: 0 };
  rows.forEach((r) => {
    counts[r.cat] += 1;
  });
  const shown = rows.filter((r) => r.cat === tab);
  const catLabel = MODEL_CATS.find((c) => c.key === tab)?.label || "";
  const visionLine = {
    verified: p.visionTestDetail || "已经实测能读取图片",
    failed: p.visionTestDetail || "图片测试失败",
    on: "已指定为视觉模型",
    off: "只用于文本",
    text: "按模型名判断为纯文本模型",
    likely: "按模型名判断支持图片",
    unknown: "模型名看不出能力；火山 endpoint 等请手动指定",
  }[p.visionStatus || "unknown"];

  const keyRow =
    p.hasKey && !state.llmKeyEdit[id]
      ? `<div class="llm-key-view">
          <code>${esc(p.apiKeyMasked)}</code>
          <button type="button" class="llm-key-edit" data-llm-key-edit="${esc(id)}" aria-label="修改密钥">${ICON_PEN}</button>
        </div>`
      : `<div class="pass-wrap">
          <input id="llm-key-${esc(id)}" data-llm-key="${esc(id)}" type="password" autocomplete="off" maxlength="4096" title="API Key 最多 4096 个字符" placeholder="${p.hasKey ? "输入新的 API Key，留空不改" : "粘贴这个渠道的 API Key"}">
          <button type="button" class="eye" data-eye="llm-key-${esc(id)}" aria-label="显示密钥" aria-pressed="false">${ICON_EYE}</button>
        </div>`;

  const baseRow =
    p.baseUrl || state.llmBaseEdit[id]
      ? `<input id="llm-base-${esc(id)}" data-llm-base="${esc(id)}" value="${esc(p.baseUrl || "")}" data-orig="${esc(p.baseUrl || "")}" maxlength="2048" title="接口地址最多 2048 个字符" placeholder="https://… OpenAI 兼容地址" spellcheck="false">`
      : `<button type="button" class="llm-base-add" data-llm-base-edit="${esc(id)}">＋ 配置地址</button>`;

  const addRow = state.llmAddOpen[id]
    ? `<div class="llm-add-row">
        <input data-llm-model-new="${esc(id)}" maxlength="256" title="模型名最多 256 个字符" placeholder="模型名或火山 endpoint，回车加上" spellcheck="false">
        <button class="do" type="button" data-llm-model-new-save="${esc(id)}">加上</button>
      </div>`
    : "";

  const modelRows = shown.length
    ? shown
        .map(
          ({ m, on }) => `<div class="llm-model${on ? "" : " is-off"}${m === p.model ? " is-current" : ""}">
          <button type="button" class="llm-model-pick" data-llm-pick="${esc(id)}" data-model="${esc(m)}" data-active="${isActive}" aria-pressed="${m === p.model}" title="${isActive ? "点击后，生成内容和报告会使用这个模型" : "先为这个渠道选择模型；点卡片顶部闪电后才会实际使用"}">
            <strong>${esc(modelPretty(m))}${m === p.model ? `<span class="llm-now${isActive ? " is-live" : ""}">${isActive ? "正在使用" : "渠道预选"}</span>` : ""}</strong>
            <code>${esc(m)}</code>
          </button>
          <button type="button" class="llm-toggle${on ? " is-on" : ""}" role="switch" aria-checked="${on}" aria-label="启用 ${esc(m)}" data-llm-toggle="${esc(id)}" data-model="${esc(m)}"><span class="llm-knob"></span></button>
        </div>`,
        )
        .join("")
    : `<div class="llm-empty"><p class="meta">${
        (p.models || []).length
          ? `这个渠道没有${catLabel}类模型。同步后按模型名自动分栏，也可以用「＋ 添加」手动补。`
          : "还没有模型。填好密钥点「同步最新模型」拉清单；火山 endpoint 这类不在清单里的，用「＋ 添加」补。"
      }</p></div>`;

  const visionBlock = `<div class="llm-vision">
          <label class="llm-field-k" for="llm-vision-${esc(id)}">所选模型的图片读取</label>
          <select id="llm-vision-${esc(id)}" data-llm-vision="${esc(id)}">
            <option value="auto" ${p.vision === "auto" ? "selected" : ""}>自动判断</option>
            <option value="on" ${p.vision === "on" ? "selected" : ""}>支持图片</option>
            <option value="off" ${p.vision === "off" ? "selected" : ""}>仅文本</option>
          </select>
          <button class="do" type="button" data-llm-vision-test="${esc(id)}" ${p.model ? "" : "disabled"}>图片测试</button>
        </div>
        <p class="meta">${p.model ? esc(visionLine) : "先选一个模型，再确认它能不能读取图片"}</p>`;

  const syncLine = p.lastSyncAt ? ` · 上次同步 ${new Date(p.lastSyncAt).toLocaleDateString("zh-CN")}` : "";

  return `<article class="llm-card${folded ? " is-folded" : ""}${isActive ? " is-active" : ""}" data-provider="${esc(id)}">
    <header class="llm-head">
      <button type="button" class="llm-grip" data-llm-grip="${esc(id)}" title="拖动排序；也可用上下方向键移动" aria-label="调整 ${esc(p.name)} 的顺序">${ICON_GRIP}</button>
      <button type="button" class="llm-fold" data-llm-fold="${esc(id)}" aria-expanded="${folded ? "false" : "true"}" aria-label="${folded ? "展开这张卡" : "收起这张卡"}">
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${folded ? '<path d="M12 5v14M5 12h14"/>' : '<path d="M5 12h14"/>'}</svg>
      </button>
      <h2 class="llm-name">${
        p.builtin
          ? esc(p.name)
          : `<input data-llm-name="${esc(id)}" value="${esc(p.name || "")}" data-orig="${esc(p.name || "")}" maxlength="20" placeholder="起个名字，比如 火山方舟" aria-label="渠道名字，最多 20 字">`
      }${isActive ? '<small class="llm-provider-live">当前生成渠道</small>' : ""}</h2>
      <button type="button" class="llm-live${isActive ? " is-on" : ""}" data-llm-use="${esc(id)}" title="${isActive ? "正在使用这个渠道生成内容和报告" : "切换后，该渠道选择的模型会用于常规生成"}" aria-label="${isActive ? "当前渠道" : "设为当前渠道"}" ${isActive ? "disabled" : ""}>${ICON_BOLT}<span>${isActive ? "当前渠道" : "设为当前"}</span></button>
      <span class="llm-head-acts">
        <button class="do" type="button" data-llm-test="${esc(id)}">测试连接</button>
        ${p.docsUrl ? `<a class="do llm-docs" href="${esc(p.docsUrl)}" target="_blank" rel="noreferrer">开通教程</a>` : ""}
      </span>
    </header>
    <div class="llm-body">
      <div class="llm-fields">
        <label class="llm-field-k" for="llm-key-${esc(id)}">密钥</label>
        ${keyRow}
        <label class="llm-field-k" for="llm-base-${esc(id)}">接口地址</label>
        ${baseRow}
        ${p.hasKey && p.baseUrl ? `<form data-llm-rekey="${esc(id)}" hidden>
          <label class="llm-field-k" for="llm-new-key-${esc(id)}">新地址的 API Key</label>
          <input id="llm-new-key-${esc(id)}" name="apiKey" type="password" autocomplete="new-password" maxlength="4096" required>
          <button class="do" type="submit">保存地址和密钥</button>
        </form>` : ''}
        <p class="meta">${esc(p.lastTestDetail || "还没测过连接")}${syncLine}</p>
      </div>
      <nav class="llm-tabs" aria-label="模型分类">
        ${MODEL_CATS.map(
          (c) => `<button type="button" class="llm-tab${tab === c.key ? " is-on" : ""}" data-llm-tab="${esc(id)}" data-cat="${c.key}">${c.label}<b class="llm-count">${counts[c.key]}</b></button>`,
        ).join("")}
      </nav>
      <div class="llm-model-head">
        <strong class="llm-cat">${catLabel}模型</strong>
        <span class="llm-model-acts">
          <button class="textish" data-llm-sync="${esc(id)}" type="button">同步最新模型</button>
          <button class="textish" data-llm-model-add="${esc(id)}" type="button">＋ 添加</button>
        </span>
      </div>
      ${addRow}
      ${visionBlock}
      <div class="llm-models">${modelRows}</div>
      ${p.builtin ? "" : `<div class="llm-foot"><button class="textish" data-llm-del="${esc(id)}" type="button">删掉这个接口</button></div>`}
    </div>
  </article>`;
}

async function loadLlm() {
  const box = document.getElementById("llm-box");
  if (!box) return;
  const res = await fetch("/api/llm");
  if (res.status === 403 || res.status === 401) {
    box.innerHTML = `<article class="card"><p>只有管理员能看密钥。</p></article>`;
    return;
  }
  const data = await res.json();
  const activeProvider = data.providers[data.active];
  const activeReady = Boolean(activeProvider?.hasKey && activeProvider?.baseUrl && activeProvider?.model);
  const activeVision = {
    verified: "图片能力已实测通过",
    on: "已指定支持图片",
    likely: "按模型名判断可读图片，建议做一次图片测试",
    failed: "图片测试未通过",
    off: "已指定仅文本",
    text: "按模型名判断为仅文本",
    unknown: "图片能力尚未确认",
  }[activeProvider?.visionStatus || "unknown"];
  const activeSummary = activeProvider
    ? `<article class="llm-current ${activeReady ? "is-ready" : "is-missing"}">
        <span class="llm-current-k">当前模型</span>
        <strong>${esc(activeProvider.name)} · ${activeProvider.model ? esc(modelPretty(activeProvider.model)) : "尚未选择模型"}</strong>
        ${activeProvider.model ? `<code>${esc(activeProvider.model)}</code>` : ""}
        <p>${esc(activeVision)}</p>
        <details><summary>模型使用规则</summary><p>展开渠道选择模型，点击闪电切换。内容、报告和文字资料使用当前模型；图片或视频画面按渠道顺序尝试支持图片的模型。</p></details>
      </article>`
    : "";
  // 一个人可能同时挂着火山、硅基流动、一个自建中转，所以自定义接口不止一个
  const cards = Object.entries(data.providers)
    .map(([id, p]) => providerCard(id, p, data.active))
    .join("");
  box.innerHTML = `<h2 class="llm-section-title">模型接口</h2>
    ${activeSummary}
    <div class="llm-grid" id="llm-grid">${cards}
      <details class="llm-card llm-add-card">
        <summary>添加模型接口</summary>
        <p class="meta">支持 OpenAI 兼容接口。</p>
        <input id="llm-new-name" maxlength="20" placeholder="渠道名称（最多 20 字）">
        <div class="acts"><button class="do" id="llm-add" type="button">加上</button></div>
      </details>
    </div>`;
  bindEyes(box);
  // 刚点开的那行输入，重画完把焦点接回去，不然「改密钥」要点两回
  const focus = state.llmFocus;
  state.llmFocus = "";
  if (focus) {
    const [field, fid] = focus.split(":");
    const sel =
      field === "key"
        ? `[data-llm-key="${CSS.escape(fid)}"]`
        : field === "base"
          ? `[data-llm-base="${CSS.escape(fid)}"]`
          : field === "add"
            ? `[data-llm-model-new="${CSS.escape(fid)}"]`
            : field === "grip"
              ? `[data-llm-grip="${CSS.escape(fid)}"]`
              : "";
    const el = sel ? box.querySelector(sel) : null;
    if (el) {
      el.focus();
      el.setSelectionRange?.(el.value.length, el.value.length);
    }
  }
}

async function loadAudit(month = "") {
  const list = document.getElementById("audit-list");
  const select = document.getElementById("audit-month");
  if (!list) return;
  try {
    const res = await fetch(`/api/audit${month ? `?month=${encodeURIComponent(month)}` : ""}`);
    if (!res.ok) return;
    const data = await res.json();
    if (select) {
      const months = data.months?.length ? data.months : [data.month];
      if (select.options.length !== months.length) select.innerHTML = months.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
      select.value = data.month;
    }
    const entries = data.entries || [];
    list.innerHTML = entries.length
      ? entries.map((e) => rowCard({
          title: `${String(e.time || "").replace("T", " ").slice(0, 19)} · ${e.action}`,
          chips: chip(e.actor, "chip-hot"),
          meta: esc([e.target, e.detail].filter(Boolean).join(" · ")),
        })).join("")
      : `<p class="meta">这个月还没有记录。</p>`;
  } catch { list.textContent = "审计记录读取失败，请重试。"; }
}

async function loadUsers() {
  const list = document.getElementById("white-list");
  const res = await fetch("/api/users");
  if (!res.ok) return;
  const data = await res.json();
  // 一份名单就够。开通了没注册、和已经在用，是同一个人的两种状态，
  // 不是两张表。原来并排挂两份，谁看都要愣一下。
  const inbox=document.getElementById('opening-inbox');
  if(inbox)inbox.innerHTML=(data.openingRequests||[]).length?'<h3>待处理开通申请</h3>'+data.openingRequests.map(r=>`<article><strong>${esc(r.email)}</strong><p>${esc(r.planName)} · 每月预算 ¥${esc((r.totalCents/100).toFixed(2))} · ${esc(r.at.slice(0,10))}</p><p class="meta">模型 ¥${r.costs.model/100} · 数据 ¥${r.costs.data/100} · 出图 ¥${r.costs.image/100}</p><button class="btn ghost" type="button" data-opening="${esc(r.id)}" data-email="${esc(r.email)}">核对后开通</button></article>`).join(''):'';
  const registered = new Map((data.users || []).map((u) => [u.email, u]));
  const adminEmail = (data.users || []).find((u) => u.role === "admin")?.email || "";
  if (list) {
    list.innerHTML = (data.whitelist || [])
      .map((email) => {
        const account = registered.get(email);
        const role = account?.role;
        const state = role
          ? role === "admin"
            ? "管理员 · 在用"
            : account.hasPassword ? "已注册 · 在用" : "等待重新激活"
          : "已开通，还没注册";
        const locked = email === adminEmail;
        return rowCard({
          title: email,
          chips: chip(state, role ? "chip-hot" : ""),
          actions: `${role && !locked ? `<button type="button" class="go" data-white-reset="${esc(email)}">重设密码</button>` : ""}
          ${!locked && !account?.hasPassword ? `<button type="button" class="go" data-white-activation="${esc(email)}">重新生成激活码</button>` : ""}
          ${locked ? "" : `<button type="button" class="go" data-white-del="${esc(email)}">移出</button>`}`,
        });
      })
      .join("");
  }
}

async function loadCrew() {
  const box = document.getElementById("crew-rows");
  if (!box) return;
  const res = await fetch("/api/overview");
  if (res.status === 403 || res.status === 401) return;
  if (!res.ok) return;
  const { hunts = [], talks = [], members = [] } = await res.json();
  const line = document.getElementById("crew-line");
  const top = hunts.find((h) => h.replied > 0 || h.deals > 0);
  if (line) {
    line.textContent = top
      ? `已登记反馈最多：${top.hunt} · ${top.replied} 条${top.deals ? ` · ${top.deals} 笔成交` : ""}。`
      : "暂无已登记的客户反馈。";
  }
  box.innerHTML = hunts.length
    ? hunts
        .map(
          (h) => `<div class="row hunt-stat">
      <div class="row-main">
        <div class="row-head"><strong>${esc(h.hunt)}</strong></div>
        <div class="meta">${h.sales} 位成员 · ${h.customers} 个客户 · ${h.packs} 份内容与报告</div>
      </div>
      <div class="stat-pills">
        <span><b>${h.replied}</b> 客户反馈</span>
        <span><b>${h.asked}</b> 问价</span>
        <span><b>${h.deals}</b> 成交</span>
      </div>
    </div>`,
        )
        .join("")
    : `<p class="meta">还没有客户。</p>`;
  const mbox = document.getElementById("crew-members");
  if (mbox) mbox.innerHTML = members.length ? members.map(m => `<article class="row hunt-stat"><div class="row-main"><div class="row-head"><strong>${esc(m.email)}</strong></div><p class="meta">最近发布：${esc(m.lastPublished ? new Date(m.lastPublished).toLocaleDateString('zh-CN') : '无记录')} · 最近记录：${esc(m.lastRecorded ? new Date(m.lastRecorded).toLocaleDateString('zh-CN') : '无记录')}</p>${m.lastReview ? `<p>最新采用的复盘假设 · ${esc(m.lastReview.customer)}：${esc(m.lastReview.text)}</p>` : '<p class="meta">暂无可用的复盘假设</p>'}</div><div class="stat-pills"><span><b>${m.customers}</b> 业务</span><span><b>${m.published}</b> 已登记发布</span><span><b>${m.waiting}</b> 待回复联系人</span><span><b>${m.reviewDue}</b> 待回看作品</span></div></article>`).join('') : '<p class="meta">暂无成员记录。</p>';
  const tbox = document.getElementById("crew-talks");
  if (tbox) {
    tbox.innerHTML = talks.length
      ? talks
          .map(
            (t) =>
              `<article class="note"><h3>${esc(t.client)} · ${esc(t.hunt)} · ${esc(t.result)} · ${esc(t.date)}</h3><p>${esc(t.talk)}</p></article>`,
          )
          .join("")
      : `<p class="meta">还没有记过原话。</p>`;
  }
}

async function boot() {
  applyTheme();
  document.getElementById("mast-date").textContent =
    new Date().toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).replace(/\//g, "-");
  const loginPage = location.pathname === '/admin' ? '/login.html?next=admin#login' : '/login.html';
  const me = await fetch("/api/me");
  if (me.status === 401) {
    location.href = loginPage;
    return;
  }
  if (!me.ok) throw new Error(me.status===429?'请求过于频繁，请稍候再试。':'无法验证登录状态，请检查连接后重试。');
  const user = await me.json();
  const who = document.getElementById("who");
  who.textContent = user.email;
  // 设置人人都有。销售那页只有密码，超管多出名单和模型两块。
  document.getElementById("settings-line").textContent = user.isAdmin
    ? "工作台设置"
    : "账号设置";
  if (user.isAdmin) {
    document.getElementById("whitelist-card").classList.remove("hidden");
    document.getElementById("audit-card")?.classList.remove("hidden");
    document.getElementById("research-settings").classList.remove("hidden");
    try {
      const response = await fetch("/api/research-config");
      if (response.ok) showResearchConfig(await response.json());
    } catch { document.getElementById("research-config-status").textContent = "数据源状态读取失败，请重试。"; }
  }
  const huntSel = document.getElementById("hunt");
  if (huntSel) {
    const got = await fetch("/api/hunts");
    const { hunts = [] } = got.ok ? await got.json() : {};
    // 行业不止这些。选「其他行业」就现场长一份包，存下来，下次它就在列表里了。
    huntSel.innerHTML =
      '<option value="">请选择客户行业</option>' + hunts.map((h) => `<option>${esc(h)}</option>`).join("") +
      `<option value="__new__">其他行业…</option>`;
    const newLabel = document.getElementById("new-hunt-label");
    const newInput = document.getElementById("new-hunt");
    huntSel.addEventListener("change", () => {
      const isNew = huntSel.value === "__new__";
      newLabel?.classList.toggle("hidden", !isNew);
      newInput?.classList.toggle("hidden", !isNew);
      if (isNew) newInput?.focus();
    });
  }

  const pf = await fetch("/api/platform-fields");
  if (pf.ok) state.platformFields = (await pf.json()).fields || {};

  const space = await fetch("/api/workspace");
  if (space.status === 401) { location.href = loginPage; return; }
  if (!space.ok) throw new Error(space.status===429?"请求过于频繁，请稍候再试。":"无法读取工作台，请检查服务连接后重试。");
  state.workspace = await space.json();
  initPlatformDataSettings({getWorkspace:()=>state.workspace,getBusiness:()=>usingCustomer()?.id||''});
  await refreshAcquisition();
  bindEyes();
  renderToday();
  renderLedger();
  renderLedgerForm();
  document.getElementById("ledger-client")?.addEventListener("change", () => { document.getElementById("ledger-platform").value = ""; renderLedgerLines(); });
  document.getElementById("ledger-line")?.addEventListener("change", renderLedgerPlatform);
  bind();
  refreshCharCounts();
  const connectionReturn = new URLSearchParams(location.search).get('platform_connection') === 'return';
  const openingAdmin = user.canViewOperations && (location.pathname === '/admin' || location.hash === '#operations');
  nav(connectionReturn ? 'connections' : openingAdmin ? 'operations' : 'workbench');
  if (connectionReturn) history.replaceState(null, '', '/');
  await resumeOpenFindHandoff();
  resumeAcquisitionRoute();
  // 刷新前正在出的档，刷新后也得有人等它：轮询丢了页面就会永远说「正在出档」。
  // 可能不止一个在跑，全都盯上。
  for (const c of state.workspace.customers || []) {
    if (c.job) watchJob(c.id);
  }
  if (user.isAdmin) {
    loadLlm();
    document.getElementById('image-model-settings')?.classList.remove('hidden');
    loadImageModel();
    loadUsers();
    loadAudit();
    if (user.canViewOperations) document.getElementById("nav-operations").classList.remove("hidden");
    document.getElementById("nav-crew")?.classList.remove("hidden");
    loadCrew();
  }
  // 管理员首次完成预设密码验证。
  if (new URLSearchParams(location.search).get("first") === "1") {
    toast("首次登录完成。可以开始开通账号和配置工作台。");
    history.replaceState(null, "", location.pathname);
  }
}

async function loadImageModel() {
  try {
    const response=await fetch('/api/image-model');if(!response.ok)throw new Error('无法读取出图设置');
    const config=await response.json();document.getElementById('image-model-url').value=config.baseUrl || '';document.getElementById('image-model-name').value=config.model || '';
    document.getElementById('image-model-request-mode').value=config.requestMode || 'auto';
    document.getElementById('image-model-status').textContent=config.hasKey?'已保存密钥；留空可保留。':'尚未配置出图密钥。';
  } catch(error) { document.getElementById('image-model-status').textContent=error.message; }
}
document.getElementById('image-model-save')?.addEventListener('click',async event=>{
  const button=event.currentTarget,status=document.getElementById('image-model-status');button.disabled=true;
  try {const response=await fetch('/api/image-model',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({baseUrl:document.getElementById('image-model-url').value,model:document.getElementById('image-model-name').value,requestMode:document.getElementById('image-model-request-mode').value,apiKey:document.getElementById('image-model-key').value,clearKey:document.getElementById('image-model-clear').checked})});const result=await response.json();if(!response.ok)throw new Error(result.error || '保存失败');document.getElementById('image-model-key').value='';document.getElementById('image-model-clear').checked=false;status.textContent=result.hasKey?'已保存出图设置和密钥。':'设置已保存，尚无密钥。';}
  catch(error){status.textContent=error.message;}finally{button.disabled=false;}
});

document.getElementById("nav-logout")?.addEventListener("click", async (e) => {
  e.preventDefault();
  await fetch("/api/logout", { method: "POST" });
  location.href = "/login.html";
});

function showActivation(email, data) {
  const result = document.getElementById("activation-result");
  result.classList.remove("hidden");
  result.replaceChildren();
  const message = document.createElement("p");
  message.textContent = `请将 ${email} 的激活码私下发送给本人。24 小时内有效，只能使用一次。`;
  const code = document.createElement("input");
  code.readOnly = true;
  code.setAttribute("aria-label", "本次激活码");
  code.value = data.activationCode || "";
  const copy = document.createElement("button");
  copy.type = "button"; copy.className = "btn ghost"; copy.textContent = "复制激活码";
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(code.value); toast("已复制，请私下发给本人"); }
    catch { code.focus(); code.select(); toast("请复制已选中的激活码"); }
  });
  result.append(message, code, copy);
}
async function issueActivation(url, email, button, openingId) {
  button.disabled = true;
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, openingId }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "开通失败，请重试");
    if (data.activationCode) showActivation(email, data);
    else { document.getElementById("activation-result").replaceChildren(); document.getElementById("activation-result").classList.add("hidden"); }
    await loadUsers();
    toast(data.activationCode ? "激活码已生成，请发给本人" : "访问已恢复，对方可使用原密码登录");
  } catch (error) { toast(error.message || "网络不通，请重试"); }
  finally { button.disabled = false; }
}
document.getElementById("add-white")?.addEventListener("click", event => {
  const input = document.getElementById("white-email");
  if (!input.value.trim() || !input.reportValidity()) { input.focus(); return; }
  issueActivation("/api/whitelist", input.value.trim(), event.currentTarget);
});

document.getElementById("audit-refresh")?.addEventListener("click", () => loadAudit(document.getElementById("audit-month")?.value || ""));
document.getElementById("audit-month")?.addEventListener("change", (event) => loadAudit(event.target.value));

document.getElementById("go-full")?.addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const packId = btn.dataset.pack;
  const customerId = btn.dataset.customer;
  if (!packId || !customerId) return;
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("film")}正在补分镜…`;
  try {
    const res = await fetch("/api/full", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ packId }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "出分镜失败");
      return;
    }
    // 分镜也是后台跑：请求回来只说明排上了，出好靠轮询刷新
    state.workspace = data;
    renderToday();
    toast("正在补分镜，出好了这里会自己刷新");
    watchJob(customerId);
  } catch {
    toast("网络不通，请再试");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
});

/* 出档要一两分钟，而且几个客户可以同时各出各的。
 * 每个在跑的客户都进 watching，一条轮询看所有：谁的 job 清了就报谁，
 * 全部出完才停。切去别的客户出内容不会掐掉这里——并行是本来就支持的。
 * 不用 WebSocket：轮询足够，也不怕断线。 */
const watching = new Map();
let watchingTimer = 0;
function watchJob(customerId) {
  watching.set(customerId, true);
  if (watchingTimer) return;
  let polling = false;
  watchingTimer = setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const res = await fetch("/api/jobs");
      if (!res.ok) return;
      const data = await res.json();
      const settled = [...watching.keys()].filter(id => !data.customers?.find(c=>c.id===id)?.job);
      if (settled.length) {
        // 先取得完成内容再移除监视；网络失败时下一轮重试，不丢完成结果。
        const full = await fetch("/api/workspace");
        if (!full.ok) return;
        state.workspace = await full.json();
        for (const id of settled) {
          const c = state.workspace.customers.find(c=>c.id===id);
          if (c?.job) continue;
          watching.delete(id);
          toast(c?.lastFail ? `${c.name || "客户"}没出成：${c.lastFail}` : `${c?.name || "客户"}出好了`);
        }
        state.packId = "";
        renderToday();
      } else {
        for (const c of state.workspace.customers) {
          const next = data.customers.find(x=>x.id===c.id);
          if (next) { c.job = next.job; c.lastFail = next.lastFail; c.lastRun = next.lastRun; }
        }
      }
      renderJobCenter(); renderPackJob(); renderDesk(); renderCustomers();
      if (!watching.size) { clearInterval(watchingTimer); watchingTimer = 0; }
    } catch {
      /* 网络抖一下不算数，下一轮再问 */
    } finally { polling = false; }

  }, 4000);
}

document.getElementById("go-repack")?.addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const customerId = btn.dataset.customer;
  if (!customerId) return;
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("refresh")}正在重新生成…`;
  try {
    const res = await fetch("/api/repack", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "重新生成失败");
      return;
    }
    state.workspace = data;
    renderToday();
    toast("正在重新生成，完成后这里会自动刷新");
    watchJob(customerId);
  } catch {
    toast("网络不通，请再试");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
});

document.getElementById("pack-autofix")?.addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const packId = btn.dataset.pack;
  if (!packId) return;
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("refresh")}正在自动修复…`;
  try {
    const res = await fetch("/api/pack/fix", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ packId }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "自动修复失败");
      return;
    }
    state.workspace = data.workspace;
    renderToday();
    const left = Number(data.repairable);
    if (data.fixed && !left) toast(`已自动修复 ${data.fixed} 处，可以下载了`);
    else if (data.fixed) toast(`已自动修复 ${data.fixed} 处，还剩 ${left} 处。请打开「发出去之前」，点「改这条」`);
    else if (left > 0) toast("自动改写没通过。请打开「发出去之前」，点「改这条」");
    else toast("剩下的没有可以按句自动改的内容。请打开「发出去之前」看每一条的原因");
    if (!data.fixed || left > 0) {
      const checks = document.getElementById("workspace-checks");
      if (checks) checks.open = true;
      document.getElementById("checks-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } catch {
    toast("网络不通，请再试");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
});

document.getElementById("go-today")?.addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const customerId = btn.dataset.customer;
  if (!customerId) return;
  if(document.getElementById('quick-growth-goal')?.dataset.saving){toast('正在保存你的选择，请稍候');return;}
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("bolt")}正在出一批…`;
  try {
    const res = await fetch("/api/today", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "出这一批失败");
      return;
    }
    state.workspace = data;
    state.packId = "";
    renderToday();
    toast("正在挑选创意并写成内容，出好了这里会自己刷新");
    watchJob(customerId);
  } catch {
    toast("网络不通，请再试");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
});

document.getElementById("go-refill")?.addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const customerId = btn.dataset.customer;
  if (!customerId) return;
  if(document.getElementById('quick-growth-goal')?.dataset.saving){toast('正在保存你的选择，请稍候');return;}
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("bolt")}正在补货…`;
  try {
    const res = await fetch("/api/refill", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "补货失败");
      return;
    }
    state.workspace = data;
    renderToday();
    toast("正在补货，出好了这里会自己刷新");
    watchJob(customerId);
  } catch {
    toast("网络不通，请再试");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
});

const materialFiles = document.getElementById("material-files");
const materialDrop = document.getElementById("material-drop");

materialDrop?.addEventListener("click", () => materialFiles?.click());
materialDrop?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    materialFiles?.click();
  }
});
materialFiles?.addEventListener("change", () => {
  addMaterialFiles(materialFiles.files);
  materialFiles.value = "";
});
for (const type of ["dragenter", "dragover"]) {
  materialDrop?.addEventListener(type, (event) => {
    event.preventDefault();
    materialDrop.classList.add("dragging");
  });
}
for (const type of ["dragleave", "drop"]) {
  materialDrop?.addEventListener(type, (event) => {
    event.preventDefault();
    materialDrop.classList.remove("dragging");
  });
}
materialDrop?.addEventListener("drop", (event) => addMaterialFiles(event.dataTransfer?.files));

document.getElementById("add-material-link")?.addEventListener("click", () => {
  const input = document.getElementById("material-link");
  const raw = input?.value.trim();
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    const normalized = url.toString();
    if (state.materials.links.includes(normalized)) {
      toast("这个链接已经加入");
      return;
    }
    if (state.materials.links.length >= MATERIAL_MAX_LINKS) {
      toast(`网页链接最多 ${MATERIAL_MAX_LINKS} 条`);
      return;
    }
    state.materials.links.push(normalized);
    input.value = "";
    invalidateMaterialBatch();
    renderMaterialQueue();
  } catch {
    toast("请填完整的 http 或 https 网页链接");
  }
});

document.getElementById("material-link")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    document.getElementById("add-material-link")?.click();
  }
});

document.getElementById("material-queue")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-remove-material]");
  if (!btn) return;
  const index = Number(btn.dataset.index);
  if (btn.dataset.removeMaterial === "file") state.materials.files.splice(index, 1);
  else state.materials.links.splice(index, 1);
  invalidateMaterialBatch();
  renderMaterialQueue();
});

/* 资料底稿卡：删掉整批资料，或换一批新的。历史出档不动。 */
document.getElementById("material-record-clear")?.addEventListener("click", async () => {
  const customerId = usingCustomer()?.id;
  if (!customerId) return;
  if (!confirm("删除这批资料？原文件、读取的正文、语音转写和资料摘要都会清除；之后生成内容和报告时不会再使用这些资料。历史报告不受影响。")) return;
  const btn = document.getElementById("material-record-clear");
  btn.disabled = true;
  try {
    const res = await fetch("/api/materials/clear", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId }),
    });
    const data = await res.json();
    if (!res.ok) return toast(data.error || "没删掉");
    state.workspace = data;
    renderToday();
    toast("资料已删除，可以重新上传");
  } catch {
    toast("网络不通，请再试");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("material-re-upload")?.addEventListener("click", () => {
  document.getElementById("material-replace-files")?.click();
});

document.getElementById("material-replace-files")?.addEventListener("change", async (e) => {
  const files = [...(e.target.files || [])];
  e.target.value = "";
  const customerId = usingCustomer()?.id;
  if (!files.length || !customerId) return;
  if (!confirm("补充资料的正文、图片和语音会发送给已配置的模型服务。请确认你有权外发，且未包含未经授权的个人或患者资料。")) return;
  const btn = document.getElementById("material-re-upload");
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("upload")}正在读取资料…`;
  try {
    const form = new FormData();
    files.forEach((file) => form.append("files", file, file.name));
    form.append("links", "[]");
    const up = await fetch("/api/materials/analyze", { method: "POST", headers: {"x-harta-material-consent":"external-v1"}, body: form });
    const batch = await up.json();
    if (!up.ok) return toast(batch.error || "新资料没读取成功");
    const res = await fetch("/api/materials/replace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId, batchId: batch.id, append: true }),
    });
    const data = await res.json();
    if (!res.ok) return toast(data.error || "新资料没换上");
    state.workspace = data;
    renderToday();
    toast("补充资料已保存，之后生成内容和报告会结合全部资料");
  } catch {
    toast("网络不通，请再试");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
});

document.getElementById("analyze-materials")?.addEventListener("click", async () => {
  if (!state.materials.files.length && !state.materials.links.length) {
    toast("请先选择文件或加入网页链接");
    return;
  }
  if (!document.getElementById("material-external-consent").checked) return toast("请先确认资料可以发送给模型服务");
  const btn = document.getElementById("analyze-materials");
  const status = document.getElementById("material-state");
  btn.disabled = true;
  state.materials.busy = true;
  btn.innerHTML = `${icon("search")}正在读取…`;
  status.textContent = "正在读取正文、图片和视频语音，随后会生成资料摘要";
  try {
    const form = new FormData();
    state.materials.files.forEach((file) => form.append("files", file, file.name));
    form.append("links", JSON.stringify(state.materials.links));
    const res = await fetch("/api/materials/analyze", { method: "POST", headers: {"x-harta-material-consent":"external-v1"}, body: form });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "资料读取失败");
      status.textContent = "读取没有完成，请检查资料后再试";
      return;
    }
    state.materials.batch = data;
    state.materials.editing = false;
    renderMaterialQueue();
    renderMaterialAnalysis(data);
    toast(data.analysis?.warning ? "资料已保存，但有内容未读取到，请核对下方提示" : "资料已保存并生成摘要，核对后即可创建客户");
  } catch {
    toast("网络不通，请再试");
    status.textContent = "读取没有完成，请再试";
  } finally {
    state.materials.busy = false;
    btn.disabled = false;
    btn.textContent = "重新读取并梳理";
  }
});

document.getElementById("edit-material-analysis")?.addEventListener("click", () => {
  if (!state.materials.batch || state.materials.busy) return;
  state.materials.editing = true;
  renderMaterialAnalysis(state.materials.batch);
  document.getElementById("analysis-edit-overview")?.focus();
});

document.getElementById("analysis-editor")?.addEventListener("click", async (event) => {
  if (event.target.closest("#cancel-material-analysis")) {
    state.materials.editing = false;
    renderMaterialAnalysis(state.materials.batch);
    toast("已取消，梳理内容没有改动");
    return;
  }
  const save = event.target.closest("#save-material-analysis");
  if (!save || !state.materials.batch || state.materials.busy) return;
  const editor = document.getElementById("analysis-editor");
  const list = (key) => (editor.querySelector(`[data-analysis-list="${key}"]`)?.value || "")
    .split(/\n+/)
    .map((row) => row.trim())
    .filter(Boolean);
  const analysis = {
    overview: editor.querySelector("#analysis-edit-overview")?.value || "",
    suggestedPitch: editor.querySelector("#analysis-edit-pitch")?.value || "",
    offer: list("offer"),
    audience: list("audience"),
    proof: list("proof"),
    risks: list("risks"),
    missing: list("missing"),
    sourceNotes: [...editor.querySelectorAll("[data-analysis-source]")].map((input) => ({
      id: input.dataset.analysisSource,
      summary: input.value,
    })),
  };
  state.materials.busy = true;
  save.disabled = true;
  save.textContent = "正在保存…";
  try {
    const res = await fetch("/api/materials/analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batchId: state.materials.batch.id, analysis }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "资料摘要没有保存");
      save.disabled = false;
      save.textContent = "保存梳理";
      return;
    }
    state.materials.batch = data;
    state.materials.editing = false;
    renderMaterialAnalysis(data);
    toast("资料摘要已保存，创建客户和后续重新生成都会使用这一版");
  } catch {
    toast("网络不通，梳理还没有保存");
    save.disabled = false;
    save.textContent = "保存梳理";
  } finally {
    state.materials.busy = false;
  }
});

document.getElementById("use-material-pitch")?.addEventListener("click", () => {
  const pitch = state.materials.batch?.analysis?.suggestedPitch;
  const input = document.getElementById("pitch");
  if (!pitch || !input) return;
  input.value = pitch.slice(0, input.maxLength || pitch.length);
  updateCharCount(input);
  input.focus();
  toast(pitch.length > input.maxLength ? `建议超过 ${input.maxLength} 字，已保留前 ${input.maxLength} 字` : "已填入一句话卖点，你可以继续修改");
});

document.getElementById("create-customer")?.addEventListener("click", async () => {
  const btn = document.getElementById("create-customer");
  if (state.materials.busy) {
    toast("资料还在读取，请完成后再创建客户");
    return;
  }
  if (state.materials.editing) {
    toast("请先保存或取消资料摘要的修改，再创建客户");
    return;
  }
  if ((state.materials.files.length || state.materials.links.length) && !state.materials.batch) {
    toast("资料还没读取，请先点“读取并梳理资料”");
    return;
  }
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = "正在创建客户…";
  try {
    const track = document.querySelector('input[name="track"]:checked')?.value || "";
    if (!track) {
      toast("请先选择：这是已有客户还是潜在客户");
      btn.disabled = false;
      btn.innerHTML = old;
      return;
    }
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        hunt:
          document.getElementById("hunt").value === "__new__"
            ? document.getElementById("new-hunt")?.value || ""
            : document.getElementById("hunt").value,
        name: document.getElementById("cname").value,
        city: document.getElementById("city")?.value || "",
        pitch: document.getElementById("pitch").value,
        link: state.materials.links[0] || "",
        material: document.getElementById("cmaterial")?.value || "",
        materialBatchId: state.materials.batch?.id || "",
        track,
        startContent: false,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "创建客户失败");
      btn.disabled = false;
      btn.innerHTML = old;
      return;
    }
    state.workspace = data;
    state.packId = "";
    state.openedId = data.usingId || "";
    toast(track === "存量" ? "已保存合作客户，请完善业务资料和获客方向" : "正在生成初步诊断，客户记录已自动保存");
    if (track !== '存量') watchJob(data.usingId);
    const sel = document.getElementById("hunt");
    if (sel && sel.value === "__new__") {
      const got = await fetch("/api/hunts");
      if (got.ok) {
        const { hunts = [] } = await got.json();
        sel.innerHTML =
          hunts.map((h) => `<option>${h}</option>`).join("") +
          `<option value="__new__">其他行业…</option>`;
      }
      document.getElementById("new-hunt-label")?.classList.add("hidden");
      document.getElementById("new-hunt")?.classList.add("hidden");
    }
    ["cmaterial", "cname", "pitch", "new-hunt"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    refreshCharCounts();
    state.materials = { files: [], links: [], batch: null, busy: false, editing: false };
    document.getElementById("material-analysis")?.classList.add("hidden");
    renderMaterialQueue();
    document.getElementById('customer-create').classList.add('hidden');
    renderToday();
    renderLedger();
    renderLedgerForm();
    nav("today");
  } catch {
    toast("网络不通，请再试");
  }
  btn.disabled = false;
  btn.innerHTML = old;
});

document.getElementById("ledger-new")?.addEventListener("click", () => setLedgerForm(true));
document.getElementById("ledger-close")?.addEventListener("click", () => { setLedgerForm(false); document.getElementById("ledger-new").focus(); });

document.getElementById("add-ledger")?.addEventListener("click", async () => {
  const customerId = document.getElementById("ledger-client")?.value || "";
  const customer = (state.workspace.customers || []).find((c) => c.id === customerId);
  const talk = document.getElementById("ledger-talk")?.value.trim() || "";
  if (!customer) return toast("先选一个客户");
  if (!talk) return toast("原话没填，这条记了也没用");
  const submit = document.getElementById("add-ledger");
  if (submit.disabled) return;
  submit.disabled = true;
  try {
  const res = await fetch("/api/ledger", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      customerId: customer.id,
      platform: document.getElementById("ledger-platform")?.value || "",
      client: customer.name,
      hunt: customer.hunt,
      result: document.getElementById("ledger-result")?.value || "",
      quote: document.getElementById("ledger-quote")?.value.trim() || "",
      talk,
      line: document.getElementById("ledger-line")?.value || "",
    }),
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || "没记上，再试一次");
  state.workspace = data.workspace;
  const talkBox = document.getElementById("ledger-talk");
  const quoteBox = document.getElementById("ledger-quote");
  if (talkBox) talkBox.value = "";
  if (quoteBox) quoteBox.value = "";
  refreshCharCounts();
  renderLedger();
  renderLedgerLines();
  // 刚记的这笔可能让「上次有效」冒出来，今天那一页要跟着变
  renderToday();
  setLedgerForm(false);
  document.getElementById("ledger-new").focus();
  toast(data.marked ? "已记录，这条已标为有客户反馈" : "已记录");
  } catch { toast("连接中断，记录未确认保存，原话已保留"); }
  finally { submit.disabled = false; }
});

document.getElementById("change-pass")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (button.disabled) return;
  const oldInput = document.getElementById("old-pass"), newInput = document.getElementById("new-pass");
  const oldPassword = oldInput.value, newPassword = newInput.value;
  button.disabled = true;
  button.textContent = "正在保存…";
  try {
    const res = await fetch("/api/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ oldPassword, newPassword }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "改密失败");
    if (oldInput.value === oldPassword) oldInput.value = "";
    if (newInput.value === newPassword) newInput.value = "";
    toast("密码已改，其他设备需重新登录");
  } catch (error) { toast(error.message || "网络不通，请重试"); }
  finally { button.disabled = false; button.textContent = "更改密码"; }
});

document.body.addEventListener('input', event => {
  if (!event.target.closest('#customer-business')) return;
  const id = document.getElementById('customer-business').dataset.customer;
  state.businessDrafts.set(id, {pitch:document.getElementById('business-pitch').value, city:document.getElementById('business-city').value, salesMaterial:document.getElementById('business-notes').value});
});

document.body.addEventListener("click", async (e) => {
  const businessSave = e.target.closest('#save-customer-business');
  if (businessSave) {
    businessSave.disabled = true;
    const customerId = document.getElementById('customer-business').dataset.customer;
    const values = {pitch:document.getElementById('business-pitch').value, city:document.getElementById('business-city').value, salesMaterial:document.getElementById('business-notes').value};
    try {
      const response = await fetch('/api/customer-business', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({customerId, ...values})});
      const data = await response.json(); if (!response.ok) throw Error(data.error || '保存失败');
      if (JSON.stringify(state.businessDrafts.get(customerId)) === JSON.stringify(values)) state.businessDrafts.delete(customerId);
      state.workspace = data; renderToday(); toast('业务信息已保存');
    } catch (error) { toast(error.message); } finally { businessSave.disabled = false; }
    return;
  }
  const entry = e.target.closest('[data-customer-entry]');
  if (entry) { e.preventDefault(); openCustomerEntry(entry.dataset.customerEntry); return; }
  const filter = e.target.closest('[data-stage-filter]');
  if (filter) {
    state.customerStageFilter = filter.dataset.stageFilter;
    document.getElementById('customer-create-panel').open = false;
    document.getElementById('customer-create').classList.add('hidden');
    renderCustomers(); return;
  }
  const pane = e.target.closest('[data-workspace-open]');
  if (pane) { document.querySelector(`[data-workspace-view="${pane.dataset.workspaceOpen}"]`)?.click(); return; }
  const follow = e.target.closest('[data-customer-follow]');
  if (follow) {
    renderLedger(); renderLedgerForm(); nav('ledger');
    document.getElementById('ledger-client').value = follow.dataset.customerFollow;
    renderLedgerLines(); renderLedgerPlatform(); setLedgerForm(true); return;
  }
  const stageButton = e.target.closest('[data-customer-stage]');
  if (stageButton && !stageButton.disabled) {
    stageButton.disabled = true;
    try {
      const response = await fetch('/api/customer-stage', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({customerId:stageButton.dataset.customer, stage:stageButton.dataset.customerStage})});
      const data = await response.json();
      if (!response.ok) throw Error(data.error || '阶段更新失败');
      const isCurrent = usingCustomer()?.id === stageButton.dataset.customer;
      state.workspace = data; if (isCurrent) state.packId = ''; state.customerStageFilter = stageButton.dataset.customerStage;
      renderToday(); renderCustomers();
      if (isCurrent && stageButton.dataset.customerStage === 'cooperating') document.querySelector('[data-workspace-view="materials"]')?.click();
      toast(`已转为${CUSTOMER_STAGES[stageButton.dataset.customerStage]}，资料与历史报告已保留`);
    } catch (error) { toast(error.message); stageButton.disabled = false; }
    return;
  }
  const trackBtn = e.target.closest("[data-track]");
  if (trackBtn) {
    e.preventDefault();
    const [id, track] = String(trackBtn.dataset.track || "").split("|");
    const res = await fetch("/api/track", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, track }),
    });
    const data = await res.json();
    if (!res.ok) return toast(data.error || "没标上");
    state.workspace = data;
    renderToday();
    renderCustomers();
    toast(track === "存量" ? '已转为合作客户，可完善资料并生成内容' : '已进入诊断，可补充资料并生成报告');
    return;
  }
  const resume=e.target.closest('[data-resume-content]');
  if(resume){
    const customerId=resume.dataset.customer;
    const recovery=state.workspace.customers.find(c=>c.id===customerId)?.lastRun?.recovery;
    if(!recovery || recovery.id!==resume.dataset.resumeContent)return;
    if(recovery.uncertain && !window.confirm('供应商可能已收到上一次请求并计费。重新请求本步骤可能产生额外费用，是否继续？'))return;
    resume.disabled=true;
    try{
      const response=await fetch('/api/today',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId,resumeJobId:recovery.id,confirmUnknown:recovery.uncertain})});
      const data=await response.json();
      if(!response.ok){
        if(response.status===409){
          const latest=await fetch('/api/workspace');
          if(latest.ok){state.workspace=await latest.json();renderJobCenter();}
        }
        return toast(data.error || '无法继续任务');
      }
      state.workspace=data;renderJobCenter();watchJob(customerId);
    }catch{toast('网络不通，请再试');}
    finally{resume.disabled=false;}
    return;
  }
  const using = e.target.closest("[data-using]");
  if (using) {
    e.preventDefault();
    if (using.dataset.act === "scheduled") {
      state.contentFilter = { query: "", status: "selected", kind: "all", group: "all", platform: "all", plan: "due" };
    } else if (state.openedId !== using.dataset.using || state.packId !== (using.dataset.pack || "")) {
      state.contentFilter = { query: "", status: "all", kind: "all", group: "all", platform: "all", plan: "all" };
    }
    if (!await useCustomer(using.dataset.using, using.dataset.pack || "")) return;
    if (using.dataset.act === "scheduled") document.getElementById("content-console")?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (using.dataset.act === "today") {
      document.getElementById("go-today")?.click();
    } else if (using.dataset.act === "judge") {
      document.getElementById("go-repack")?.click();
    }
    return;
  }
  const del = e.target.closest("[data-white-del]");
  if (!del || del.disabled) return;
  const res = await fetch("/api/whitelist", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: del.dataset.whiteDel }),
  });
  const data = await res.json();
  toast(res.ok ? "已移出" : data.error || "移出失败");
  if (res.ok) loadUsers();
});

document.body.addEventListener("click", async (e) => {
  const application=e.target.closest('[data-opening]');
  if(application){await issueActivation('/api/whitelist',application.dataset.email,application,application.dataset.opening);return;}
  const activation = e.target.closest("[data-white-activation]");
  if (activation && !activation.disabled) {
    await issueActivation("/api/users/activation", activation.dataset.whiteActivation, activation);
    return;
  }
  const reset = e.target.closest("[data-white-reset]");
  if (reset && !reset.disabled) {
    const email = reset.dataset.whiteReset;
    if (!confirm(`重设 ${email} 的密码并退出其所有设备？请把新激活码私下发给本人。客户和历史报告会保留。`)) return;
    await issueActivation("/api/users/reset", email, reset);
    return;
  }
  // —— 模型接口那页：一张卡一个渠道，动作都落在卡上 ——
  const fold = e.target.closest("[data-llm-fold]");
  if (fold) {
    const fid = fold.dataset.llmFold;
    state.llmFolded[fid] = !(state.llmFolded[fid] ?? true);
    loadLlm();
    return;
  }
  const tabBtn = e.target.closest("[data-llm-tab]");
  if (tabBtn) {
    state.llmTabs[tabBtn.dataset.llmTab] = tabBtn.dataset.cat;
    loadLlm();
    return;
  }
  const keyEdit = e.target.closest("[data-llm-key-edit]");
  if (keyEdit) {
    state.llmKeyEdit[keyEdit.dataset.llmKeyEdit] = true;
    state.llmFocus = `key:${keyEdit.dataset.llmKeyEdit}`;
    loadLlm();
    return;
  }
  const baseEdit = e.target.closest("[data-llm-base-edit]");
  if (baseEdit) {
    state.llmBaseEdit[baseEdit.dataset.llmBaseEdit] = true;
    state.llmFocus = `base:${baseEdit.dataset.llmBaseEdit}`;
    loadLlm();
    return;
  }
  const addOpen = e.target.closest("[data-llm-model-add]");
  if (addOpen) {
    state.llmAddOpen[addOpen.dataset.llmModelAdd] = true;
    state.llmFocus = `add:${addOpen.dataset.llmModelAdd}`;
    loadLlm();
    return;
  }
  // 开关在模型行里面，要先于行本身的「点选」判断
  const toggle = e.target.closest("[data-llm-toggle]");
  if (toggle) {
    const wasOn = toggle.getAttribute("aria-checked") === "true";
    const res = await fetch("/api/llm/model", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: toggle.dataset.llmToggle, model: toggle.dataset.model, action: "toggle", on: !wasOn }),
    });
    const data = await res.json();
    toast(res.ok ? (wasOn ? "已关掉" : "已打开") : data.error || "没改上");
    if (res.ok) loadLlm();
    return;
  }
  const pick = e.target.closest("[data-llm-pick]");
  if (pick) {
    const wasOn = pick.closest(".llm-model")?.querySelector(".llm-toggle")?.getAttribute("aria-checked") === "true";
    const res = await fetch("/api/llm/model", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: pick.dataset.llmPick, model: pick.dataset.model, action: "use" }),
    });
    const data = await res.json();
    const live = pick.dataset.active === "true";
    const picked = live ? "已设为正在使用的模型" : "已设为该渠道预选模型";
    toast(res.ok ? (wasOn ? picked : `已打开，${picked}`) : data.error || "没选上");
    if (res.ok) loadLlm();
    return;
  }
  const addSave = e.target.closest("[data-llm-model-new-save]");
  if (addSave) {
    await addLlmModel(addSave.dataset.llmModelNewSave);
    return;
  }
  const sync = e.target.closest("[data-llm-sync]");
  const test = e.target.closest("[data-llm-test]");
  const visionTest = e.target.closest("[data-llm-vision-test]");
  const use = e.target.closest("[data-llm-use]");
  const del = e.target.closest("[data-llm-del]");
  if (e.target.id === "llm-add") {
    const name = document.getElementById("llm-new-name")?.value || "";
    const res = await fetch("/api/llm/add", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    toast(res.ok ? `已加上「${name}」，现在填密钥` : data.error || "加不上");
    if (res.ok) loadLlm();
    return;
  }
  const hit = sync || test || visionTest || use || del;
  const id = hit?.dataset.llmSync || hit?.dataset.llmTest
    || hit?.dataset.llmVisionTest || hit?.dataset.llmUse || hit?.dataset.llmDel;
  if (!id) return;
  if (del) {
    const card = del.closest(".llm-card");
    const name = card?.querySelector("[data-llm-name]")?.value || card?.querySelector(".llm-name")?.childNodes?.[0]?.textContent?.trim() || "这个接口";
    if (!confirm(`删掉「${name}」？密钥、地址和模型选择都会一起删除，不能撤销。`)) return;
    const res = await fetch("/api/llm/remove", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    toast(res.ok ? "已删掉" : data.error || "删不掉");
    if (res.ok) loadLlm();
    return;
  }
  // 密钥、地址、名字都是失焦即存，这里只管按下去就跑的动作
  if (sync) {
    toast("正在同步最新模型…");
    const res = await fetch("/api/llm/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    toast(res.ok ? "模型列表已更新" : data.error || "同步失败");
    if (res.ok) loadLlm();
    return;
  }
  if (visionTest) {
    toast("正在让模型读取测试图片…");
    const res = await fetch("/api/llm/test-vision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    toast(res.ok && data.ok ? "图片读取正常" : data.detail || data.error || "图片测试失败");
    if (res.ok) loadLlm();
    return;
  }
  if (test) {
    toast("正在测连接…");
    const res = await fetch("/api/llm/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    toast(data.detail || data.error || (res.ok ? "已测完" : "测试失败"));
    if (res.ok) loadLlm();
    return;
  }
  if (use) {
    const res = await fetch("/api/llm/active", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    toast(res.ok ? "已切换当前模型渠道" : data.error || "切换失败");
    if (res.ok) loadLlm();
  }
});

async function addLlmModel(id) {
  const input = document.querySelector(`[data-llm-model-new="${CSS.escape(id)}"]`);
  const model = input?.value.trim() || "";
  if (!model) {
    toast("填一个模型名");
    input?.focus();
    return;
  }
  const res = await fetch("/api/llm/model", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, model, action: "add" }),
  });
  const data = await res.json();
  if (!res.ok) {
    toast(data.error || "加不上");
    return;
  }
  delete state.llmAddOpen[id];
  // 切到新模型落进去的那一栏，让他看见真的加上了
  state.llmTabs[id] = modelCategory(model);
  toast(`已加上 ${model}`);
  await loadLlm();
}

async function saveLlmField(id, patch, after) {
  const res = await fetch("/api/llm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, ...patch }),
  });
  const data = await res.json();
  if (!res.ok) {
    toast(data.error || "没存上");
    return false;
  }
  if (after) after();
  toast("已保存");
  await loadLlm();
  return true;
}

function showEndpointKeyForm(base) {
  const form = base.closest('.llm-fields').querySelector('[data-llm-rekey]');
  if (!form) return false;
  const address = base.value.trim().replace(/\/+$/, '');
  form.hidden = !address || address === (base.dataset.orig || '').replace(/\/+$/, '');
  if (form.hidden) form.reset();
  return !form.hidden;
}

document.body.addEventListener('submit', async event => {
  const form = event.target.closest('[data-llm-rekey]');
  if (!form) return;
  event.preventDefault();
  const base = form.closest('.llm-fields').querySelector('[data-llm-base]');
  const apiKey = form.elements.apiKey.value.trim();
  if (!apiKey || !showEndpointKeyForm(base)) return;
  const button = form.querySelector('button');
  button.disabled = true;
  try { await saveLlmField(form.dataset.llmRekey, {baseUrl:base.value.trim(), apiKey}); }
  finally { button.disabled = false; }
});

document.body.addEventListener("focusout", (e) => {
  const key = e.target.closest?.("[data-llm-key]");
  if (key) {
    const v = key.value.trim();
    if (!v || key.dataset.cancel) return;
    saveLlmField(key.dataset.llmKey, { apiKey: v }, () => delete state.llmKeyEdit[key.dataset.llmKey]);
    return;
  }
  const base = e.target.closest?.("[data-llm-base]");
  if (base && !base.dataset.cancel) {
    const v = base.value.trim().replace(/\/+$/, "");
    if (v === (base.dataset.orig || "") || showEndpointKeyForm(base)) return;
    saveLlmField(base.dataset.llmBase, { baseUrl: v }, () => delete state.llmBaseEdit[base.dataset.llmBase]);
    return;
  }
  const name = e.target.closest?.("[data-llm-name]");
  if (name && !name.dataset.cancel) {
    const v = name.value.trim();
    if (!v || v === (name.dataset.orig || "")) return;
    saveLlmField(name.dataset.llmName, { name: v });
  }
});

document.body.addEventListener("change", (e) => {
  const contentCheck = e.target.closest?.("[data-content-check]");
  if (contentCheck) {
    if (contentCheck.checked) state.contentSelection.add(contentCheck.dataset.contentCheck);
    else state.contentSelection.delete(contentCheck.dataset.contentCheck);
    updateContentSelectionUI();
    return;
  }
  const filterMap = {
    "content-plan-filter": "plan",
    "content-status-filter": "status",
    "content-kind-filter": "kind",
    "content-group-filter": "group",
    "content-platform-filter": "platform",
  };
  const filterKey = filterMap[e.target.id];
  if (filterKey) {
    state.contentFilter[filterKey] = e.target.value;
    applyContentFilters();
    return;
  }
  if (e.target.id === "content-export-scope") syncContentExportControls();
  if (e.target.id === "content-export-group") state.exportGroup = e.target.value;
  const vis = e.target.closest?.("[data-llm-vision]");
  if (vis) saveLlmField(vis.dataset.llmVision, { vision: vis.value });
});

document.body.addEventListener("input", (e) => {
  if (e.target.matches('[data-llm-base]')) showEndpointKeyForm(e.target);
  if (e.target.id !== "content-search") return;
  state.contentFilter.query = e.target.value.trim();
  applyContentFilters();
});

document.body.addEventListener("keydown", (e) => {
  const t = e.target.closest?.("[data-llm-key],[data-llm-base],[data-llm-name],[data-llm-model-new]");
  if (!t) return;
  if (e.key === "Escape") {
    t.dataset.cancel = "1";
    if (t.dataset.llmModelNew) delete state.llmAddOpen[t.dataset.llmModelNew];
    loadLlm();
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    if (t.dataset.llmModelNew) addLlmModel(t.dataset.llmModelNew);
    else t.blur();
  }
});

/* 拖动排序：只在捏住左上角手柄时整卡可拖，免得名字输入框没法选字 */
let llmDragCard = null;
async function saveLlmOrder() {
  const ids = [...document.querySelectorAll("#llm-box .llm-card[data-provider]")].map((el) => el.dataset.provider);
  const res = await fetch("/api/llm/reorder", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    toast(data.error || "顺序没存上");
  }
  await loadLlm();
}

document.body.addEventListener("keydown", async (e) => {
  const grip = e.target.closest?.("[data-llm-grip]");
  if (!grip || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
  const card = grip.closest(".llm-card[data-provider]");
  const cards = [...document.querySelectorAll("#llm-box .llm-card[data-provider]")];
  const index = cards.indexOf(card);
  const nextIndex = e.key === "ArrowUp" ? index - 1 : index + 1;
  const target = cards[nextIndex];
  if (!card || !target) return;
  e.preventDefault();
  if (e.key === "ArrowUp") card.parentNode.insertBefore(card, target);
  else card.parentNode.insertBefore(card, target.nextSibling);
  state.llmFocus = `grip:${card.dataset.provider}`;
  await saveLlmOrder();
});

document.body.addEventListener("mousedown", (e) => {
  const grip = e.target.closest?.("[data-llm-grip]");
  if (!grip) return;
  const card = grip.closest(".llm-card");
  if (card) card.draggable = true;
});
document.body.addEventListener("dragstart", (e) => {
  const card = e.target.closest?.(".llm-card");
  if (!card || !card.draggable) return;
  llmDragCard = card;
  card.classList.add("is-dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", card.dataset.provider || "");
});
document.body.addEventListener("dragover", (e) => {
  if (!llmDragCard) return;
  const over = e.target.closest?.(".llm-card");
  if (!over || over === llmDragCard || over.classList.contains("llm-add-card")) return;
  e.preventDefault();
  const rect = over.getBoundingClientRect();
  const after = e.clientY > rect.top + rect.height / 2;
  over.parentNode.insertBefore(llmDragCard, after ? over.nextSibling : over);
});
document.body.addEventListener("drop", (e) => {
  if (llmDragCard) e.preventDefault();
});
document.body.addEventListener("dragend", async () => {
  if (!llmDragCard) return;
  const card = llmDragCard;
  llmDragCard = null;
  card.draggable = false;
  card.classList.remove("is-dragging");
  await saveLlmOrder();
});

installGrowthUI({ getWorkspace: () => state.workspace, setWorkspace: value => { state.workspace = value; }, render: renderToday, toast });
installAcquisitionUI({ getBusiness:()=>state.openedId || state.workspace.usingId, setBusiness:id=>{state.openedId=id;state.packId='';}, getWorkspace: () => state.workspace, setWorkspace: value => { state.workspace = value; }, render: renderToday, toast, nav, openKnowledge: customerId => {
  state.openedId = customerId;
  state.packId = '';
  nav('today');
  renderToday();
  document.querySelector('[data-workspace-view="materials"]')?.click();
}, openContent: customerId => {
  state.contentOnly = true;
  state.openedId = customerId;
  state.packId = '';
  nav('today');
  renderToday();
  document.querySelector('[data-workspace-view="content"]')?.click();
  document.getElementById('go-today')?.scrollIntoView({ block: 'center' });
} });
installCommerceUI({getWorkspace:()=>state.workspace,setWorkspace:value=>{state.workspace=value;},render:renderToday,toast,nav,watchJob,
  getContentCustomer:usingCustomer,
  getBusiness:()=>state.openedId || state.workspace.usingId,
  setBusiness:id=>{state.openedId=id;state.packId='';},
  openContent:async(id,packId='')=>{const opened=await useCustomer(id,packId,!state.workspace.customers.find(c=>c.id===id)?.packs?.some(p=>p.id===packId));if(opened)document.querySelector('[data-workspace-view=content]')?.click();return opened;},
  openLegacy:(id,mode,source)=>openAcquisitionContext(id,mode==='legacy'?'content':mode,source),
  openLegacyLead:(id,leadId)=>openAcquisitionContext(id,'leads',leadId)
});
boot().catch(error=>{
  const overlay=document.createElement('section');overlay.className='startup-error';overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','startup-error-title');
  const card=document.createElement('div'),title=document.createElement('h1'),message=document.createElement('p'),retry=document.createElement('button');title.id='startup-error-title';title.textContent='工作台暂时无法打开';message.textContent=error?.message==='请求过于频繁，请稍候再试。'?error.message:'无法读取工作台，请检查服务连接后重试。';retry.type='button';retry.className='btn';retry.textContent='重新加载';retry.addEventListener('click',()=>location.reload());card.append(title,message,retry);overlay.append(card);document.body.append(overlay);document.getElementById('work')?.setAttribute('inert','');document.getElementById('harta-navigation')?.setAttribute('inert','');retry.focus();
});

function showResearchConfig(config) {
  document.getElementById("research-rsshub-url").value = config.rsshubUrl || "";
  document.getElementById("research-searxng-url").value = config.searxngUrl || "";
  document.getElementById("research-config-status").textContent = `5118：${config.keywordReady ? "已配置" : "未配置"}；外部搜索：${config.searxngReady && config.searchReady ? "SearXNG 与 Brave 已配置（备用搜索可能收费）" : config.searxngReady ? "SearXNG 已配置" : config.searchReady ? "Brave 已配置" : "未配置"}；行业资讯：${config.rsshubReady ? "RSSHub 已配置" : "未配置"}；正文读取：${config.crawlerReady ? "Crawl4AI 已安装" : "基础读取器"}。`;
}
function renderGrowthResearch(customer, pack) {
  renderGrowthSettings(customer);
  const input = document.getElementById("growth-direction");
  if (!input) return;
  if (input.dataset.customer !== customer.id) { input.value = customer.growthDirection || ""; input.dataset.customer = customer.id; }
  const research = pack?.research;
  const editPanel = document.getElementById("growth-edit-panel");
  if (editPanel.dataset.customer !== customer.id) { editPanel.open = !research; editPanel.dataset.customer = customer.id; }
  const output = document.getElementById("growth-research");
  if (!research) { output.innerHTML = '<p class="meta">下一次生成将研究客户需求、平台机制与内容偏好，并给出获客打法。</p>'; return; }
  const strategy = research.strategy || {};
  const labels = { audience: "优先客户", platform: "研究建议平台", rationale: "选择依据", profile: "账号与主页", platformMechanism: "平台流量机制", preferences: "目标用户偏好", trust: "信任依据", consultation: "咨询承接", execution: "执行节奏" };
  const safeLink = (value) => { try { const u = new URL(value); return ["http:", "https:"].includes(u.protocol) ? u.href : ""; } catch { return ""; } };
  output.innerHTML = `<p class="meta">本批目标：${esc(GROWTH_GOALS[pack.origin?.goal || 'leads']?.label)} · 研究时间：${esc(research.checkedAt || "")} · ${research.reused ? "复用24小时内研究" : "本批研究"} · ${research.sources?.length || 0} 个网页来源 / ${research.keywords?.length || 0} 条需求词 / ${research.importedKeywords?.length || 0} 条导入参考词</p>
    ${research.direction !== (customer.growthDirection || "") ? '<p class="meta">方向已更新，这份历史研究仍保留当时的依据；下一批采用新方向。</p>' : ""}
    ${(research.warnings || []).map((w) => `<p class="meta">${esc(w)}</p>`).join("")}
    <div class="research-strategy">${Object.entries(labels).filter(([key]) => strategy[key]).map(([key, label]) => `<div><h3>${label}</h3><p>${esc(strategy[key])}</p></div>`).join("")}</div>
    ${(strategy.opportunities || []).length ? `<details><summary>需求与选题机会</summary>${strategy.opportunities.map((o) => `<p><b>${esc(o.need)}</b> · ${esc(o.intent)}<br>${esc(o.angle)}<br><span class="meta">${esc(o.reason)} ${esc((o.sourceIds || []).join("、"))}</span></p>`).join("")}</details>` : ""}
    ${(strategy.assumptions || []).length ? `<details><summary>待核实假设</summary>${strategy.assumptions.map((a) => `<p>${esc(a)}</p>`).join("")}</details>` : ""}
    ${renderCreationPlan(pack)}
    ${batchUsageDetails(pack.modelUsage)}
    ${(pack.execution || []).length ? `<details open><summary>${pack.execution.length}篇内容的发布顺序与制作建议</summary>${pack.execution.map((item) => `<p><b>${item.order}. ${esc(item.purpose)}</b><br>${esc(item.visual)}<br><span class="meta">${esc(item.reason)}</span></p>`).join("")}<p class="meta">完整文案与平台版本在下方内容库，可编辑、复制、排期和导出。</p></details>` : ""}
    <details><summary>研究来源与需求词</summary>${(research.sources || []).map((source) => `<p>${esc(source.id)} · <a href="${esc(safeLink(source.url))}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a><br><span class="meta">${esc(source.kind)} · ${esc(source.publishedAt || "页面日期未知")}</span></p>`).join("")}<p>${esc((research.keywords || []).map((k) => k.keyword).join("、"))}</p></details>`;
}
document.getElementById("save-growth-direction")?.addEventListener("click", async (event) => {
  const input = document.getElementById("growth-direction");
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const response = await fetch("/api/growth-direction", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ customerId: input.dataset.customer, direction: input.value }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "保存失败");
    state.workspace = data; renderToday(); toast("方向已保存，下一批会采用新方向");
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
});
document.getElementById("save-research-config")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const keyword = document.getElementById("research-keyword-key");
    const search = document.getElementById("research-search-key");
    const response = await fetch("/api/research-config", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keywordKey: keyword.value, searchKey: search.value, searxngUrl: document.getElementById("research-searxng-url").value, rsshubUrl: document.getElementById("research-rsshub-url").value }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "保存失败");
    keyword.value = ""; search.value = ""; showResearchConfig(data); toast("数据源已保存");
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
});
document.getElementById("test-research-config")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  document.getElementById("research-config-status").textContent = "正在测试已保存的数据源…";
  try {
    const response = await fetch("/api/research-test", { method: "POST" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "测试失败");
    document.getElementById("research-config-status").textContent = data.results.join("；");
  } catch (error) { document.getElementById("research-config-status").textContent = error.message; } finally { button.disabled = false; }
});

let keywordImportBusy = false;
let keywordPreview=null;
function showKeywordPreview(){
  const box=document.getElementById('keyword-preview'),draft=keywordPreview;
  if(!box)return;
  if(!draft||draft.customerId!==keywordCustomer()?.id){box.replaceChildren();return;}
  const {batch,ids,page}=draft,rows=batch.items.slice(page*40,(page+1)*40),pages=Math.ceil(batch.items.length/40);
  const choices=rows.map(row=>{
    const source=row.evidence[0],fields=source?.fields||[],excerpt=fields.find(f=>f.name==='原文摘录')?.value;
    const metric=fields.find(f=>/指数|搜索量|检索量|点击|展示|impressions|clicks/i.test(f.name)&&f.value!=='');
    const location=[source?.file,source?.sheet,source?.row&&'行'+source.row].filter(Boolean).join(' · ');
    return `<label class="keyword-choice"><input type="checkbox" data-kw-id="${esc(row.id)}" ${ids.has(row.id)?'checked':''}><span><strong>${esc(row.keyword)}</strong> · ${esc(row.intent)}<small>${esc([location,metric&&metric.name+' '+metric.value].filter(Boolean).join(' · '))}</small>${excerpt?`<small>${esc(excerpt)}</small>`:''}</span></label>`;
  }).join('');
  const pager=pages>1?`<div class="acts"><button type="button" data-kw-pick="prev" ${page===0?'disabled':''}>上一页</button><span>${page+1} / ${pages}</span><button type="button" data-kw-pick="next" ${page+1>=pages?'disabled':''}>下一页</button></div>`:'';
  box.innerHTML=`<fieldset><legend>${esc(batch.scope.name)} · 保留哪些词</legend><div class="acts"><button type="button" data-kw-pick="all">全选</button><button type="button" data-kw-pick="none">全不选</button><output>已选 ${ids.size} 个</output></div>${choices}${pager}<div class="acts"><button class="btn" type="button" data-kw-pick="save">保存选中的词</button><button class="btn ghost" type="button" data-kw-pick="discard">放弃本次导入</button></div></fieldset>`;
}
document.getElementById('keyword-preview')?.addEventListener('change',e=>{
  const id=e.target.dataset.kwId;
  if(!id||!keywordPreview)return;
  if(e.target.checked)keywordPreview.ids.add(id);else keywordPreview.ids.delete(id);
  e.currentTarget.querySelector('output').textContent='已选 '+keywordPreview.ids.size+' 个';
});
document.getElementById('keyword-preview')?.addEventListener('click',async e=>{
  const act=e.target.closest('[data-kw-pick]')?.dataset.kwPick,d=keywordPreview;if(!act||!d||d.customerId!==keywordCustomer()?.id)return;
  if(act==='all'||act==='none'){d.ids=new Set(act==='all'?d.batch.items.map(r=>r.id):[]);showKeywordPreview();return;}
  if(act==='prev'||act==='next'){d.page+=act==='next'?1:-1;showKeywordPreview();return;}
  if(act==='save'&&!d.ids.size){toast('请至少保留一个词，或放弃本次导入');return;}
  const controls=e.target.closest('fieldset');controls.disabled=true;
  try{const r=await fetch('/api/keywords/select',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customerId:d.customerId,batchId:d.batch.id,ids:[...d.ids],discard:act==='discard'})}),result=await r.json();if(!r.ok)throw new Error(result.error);state.workspace=result;keywordPreview=null;showKeywordPreview();renderToday();const message=act==='discard'?'已放弃此次导入':'已保存 '+d.ids.size+' 个关键词';if(keywordCustomer()?.id===d.customerId)document.getElementById('keyword-import-status').textContent=message;toast(message);}catch(err){toast(err.message);}finally{controls.disabled=false;}
});
let keywordHunts = [], keywordHuntsLoading = false, keywordHuntsLoaded = false;
function renderKeywordScope(customer, reset = false) {
  const type = document.getElementById('keyword-scope-type').value;
  const select = document.getElementById('keyword-scope-name');
  const groups = new Map();
  const seen = new Set();
  const add = (group, raw) => {
    const name = String(raw || '').trim();
    const key = name.normalize('NFKC').toLocaleLowerCase();
    if (!name || seen.has(key)) return;
    seen.add(key); if (!groups.has(group)) groups.set(group, []); groups.get(group).push(name);
  };
  if (type === '领域') {
    keywordHunts.forEach(name => add('行业包', name));
    (state.workspace?.customers || []).forEach(c => add('已有客户行业', c.hunt));
  }
  if(type==='产品品类')for(const p of state.workspace?.acquisition?.products||[])if(p.customerId===customer.id&&p.status==='active')add('本业务产品',p.name);
  if(type==='品牌')add('当前业务',customer.name);
  for (const batch of customer.keywordLibraries || []) {
    if (batch.scope?.type === type) add('已有归属', batch.scope.name);
  }
  const previous = reset ? '' : select.value;
  select.innerHTML = '<option value="">请选择归属名称</option>' + [...groups].map(([group, names]) => `<optgroup label="${esc(group)}">${names.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}</optgroup>`).join('') + '<option value="__new__">＋ 新增归属名称</option>';
  const preferred = previous || (type === '领域' ? customer.hunt : (customer.keywordLibraries || []).find(b => b.scope?.type === type)?.scope.name) || '';
  if ([...select.options].some(o => o.value === preferred)) select.value = preferred;
  document.getElementById('keyword-scope-new-wrap').hidden = select.value !== '__new__';
  document.getElementById('keyword-scope-hint').textContent = type === '领域' ? '复用行业包和已有行业，保持归属标签一致。' : '复用已有归属；新增名称将在导入成功后保留。';
  if (!keywordHuntsLoaded && !keywordHuntsLoading) {
    keywordHuntsLoading = true;
    fetch('/api/hunts').then(async response => {
      if (!response.ok) throw Error('行业列表加载失败');
      keywordHunts = (await response.json()).hunts || []; keywordHuntsLoaded = true;
      const current = keywordCustomer(); if (current) renderKeywordScope(current);
    }).catch(() => { document.getElementById('keyword-scope-hint').textContent = '行业包暂未加载，当前显示已有归属；重新打开页面可重试。'; }).finally(() => { keywordHuntsLoading = false; });
  }
}
document.getElementById('keyword-scope-type')?.addEventListener('change', () => {
  document.getElementById('keyword-scope-new').value = '';
  const customer = keywordCustomer(); if (customer) renderKeywordScope(customer, true);
});
document.getElementById('keyword-scope-name')?.addEventListener('change', event => {
  document.getElementById('keyword-scope-new-wrap').hidden = event.target.value !== '__new__';
});
installKeywordComparison({getWorkspace:()=>state.workspace, currentCustomer:()=>keywordCustomer()?.id, toast,
  open:async(customerId,result)=>{
    state.workspace=result.workspace;
    openProductionEditor(customerId,result.packId,result.platform,0,'script');
    if(await useCustomer(customerId,result.packId,true)){
      document.querySelector('[data-workspace-view=content]')?.click();
      document.querySelector('[data-production-editor][open]')?.scrollIntoView({block:'start'});
    }
  }});
function keywordCustomer() { return state.workspace?.customers?.find(c => c.id === document.getElementById('keyword-card')?.dataset.customer); }
function renderKeywordLibrary(customer) {
  const importPanel = document.getElementById("keyword-import-panel");
  if (importPanel.dataset.customer !== customer.id) { importPanel.open = !(customer.keywordLibraries || []).length; importPanel.dataset.customer = customer.id; }
  const card = document.getElementById('keyword-card');
  if (card.dataset.customer !== customer.id) {
    clearTimeout(keywordSearchTimer);
    card.dataset.customer = customer.id;
    document.getElementById('keyword-scope-type').value = '领域';
    document.getElementById('keyword-scope-name').value = '';
    document.getElementById('keyword-scope-new').value = '';
    document.getElementById('keyword-filter').value = '';
    document.getElementById('keyword-files').value = '';
    showKeywordPreview();
    if (!keywordImportBusy) document.getElementById('keyword-import-status').textContent = '';
  }
  renderKeywordScope(customer);
  const libraries = customer.keywordLibraries || [];
  const signature = JSON.stringify([customer.id,libraries]);
  if (signature !== keywordViewSignature) {
    keywordViewSignature = signature;
    keywordViewFilter = keywordLibraryView(document.getElementById('keyword-library-list'), document.getElementById('keyword-search-status'), libraries, customer.id);
  }
  keywordViewFilter(document.getElementById('keyword-filter').value);
}
let keywordViewSignature = '', keywordViewFilter = () => {}, keywordSearchTimer;
document.getElementById('keyword-filter')?.addEventListener('input', event => {
  clearTimeout(keywordSearchTimer);
  const value = event.target.value;
  keywordSearchTimer = setTimeout(() => keywordViewFilter(value), 120);
});
document.getElementById('import-keywords')?.addEventListener('click', async event => {
  const customer = keywordCustomer(); if (!customer || keywordImportBusy) return;
  const files = [...document.getElementById('keyword-files').files];
  const scopeSelect = document.getElementById('keyword-scope-name');
  let scopeName = (scopeSelect.value === '__new__' ? document.getElementById('keyword-scope-new').value : scopeSelect.value).trim();
  const nameKey = name => name.normalize('NFKC').toLocaleLowerCase();
  const existing = [...scopeSelect.options].find(o => o.value && o.value !== '__new__' && nameKey(o.value) === nameKey(scopeName));
  if (existing) scopeName = existing.value;
  if (!scopeName || !files.length) { toast('请选择归属名称并选择文件；新增归属需要填写名称'); return; }
  if (files.length > 5 || files.some(f => f.size > 10 * 1024 * 1024) || files.reduce((n,f) => n + f.size, 0) > 20 * 1024 * 1024) { toast('最多5个文件，单个10MB，合计20MB'); return; }
  const form = new FormData(); form.append('customerId', customer.id); form.append('scopeType', document.getElementById('keyword-scope-type').value); form.append('scopeName', scopeName);form.append('preview','1');form.append('extraction',document.getElementById('keyword-method').value); files.forEach(f => form.append('files', f));
  const button = event.currentTarget; button.disabled = true; keywordImportBusy = true;
  const status = document.getElementById('keyword-import-status'); status.textContent = '正在读取、去重并梳理需求主题，文档较多时可能需要几分钟…';
  try {
    const response = await fetch('/api/keywords/import', { method: 'POST', body: form }); const data = await response.json();
    if (!response.ok) throw new Error(data.error || '导入失败');
    keywordPreview={customerId:customer.id,batch:data.preview,page:0,ids:new Set(data.recommendedIds)};
    showKeywordPreview();if(keywordCustomer()?.id===customer.id){document.getElementById('keyword-files').value='';status.textContent='已整理 '+data.preview.items.length+' 个候选词，按本业务用词预选 '+data.recommendedIds.length+' 个。';}
  } catch (error) { status.textContent = error.message; toast(error.message); }
  finally { button.disabled = false; keywordImportBusy = false; }
});
document.getElementById('expand-keywords')?.addEventListener('click', async event => {
  const customer = keywordCustomer(); if (!customer) return;
  const status = document.getElementById('keyword-expand-status');
  const seeds = document.getElementById('keyword-seeds').value.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean);
  if (!seeds.length) { status.textContent = '先填一个种子词，比如你的产品名或客户会搜的说法。'; return; }
  if (seeds.length > 5) { status.textContent = '一次最多 5 个种子词。'; return; }
  const scopeSelect = document.getElementById('keyword-scope-name');
  const scopeName = (scopeSelect.value === '__new__' ? document.getElementById('keyword-scope-new').value : scopeSelect.value).trim();
  const button = event.currentTarget; button.disabled = true;
  const provider=document.getElementById('keyword-provider').value;
  status.textContent=provider==='5118'?'正在按种子词查询 5118…':'正在查询下拉建议并比对当前业务资料…';
  try {
    const response = await fetch('/api/keywords/expand', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customerId: customer.id, seeds, provider, scopeType: document.getElementById('keyword-scope-type').value, scopeName: scopeName || customer.hunt }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '扩展失败');
    state.workspace = data.workspace; renderToday();
    const batch = data.batch;
    const hit = (batch.items || []).filter(row => row.corpusHit > 0).length;
    status.textContent = `已扩展 ${batch.items.length} 个词并入词库${hit ? `，其中 ${hit} 个在当时业务资料、真实评论或对标作品里出现过` : '，未命中当时的业务资料、真实评论或对标作品'}。${(batch.warnings || []).join(' ')}`;
    if(provider==='5118')status.textContent='已从 5118 取得 '+batch.items.length+' 个长尾词。'+(batch.warnings||[]).join(' ');
    toast('扩展词已归入词库');
  } catch (error) { status.textContent = error.message; toast(error.message); }
  finally { button.disabled = false; }
});
document.getElementById('keyword-library-list')?.addEventListener('click', async event => {
  const button = event.target.closest('button'); const customer = keywordCustomer(); if (!button || !customer) return;
  const batch = (customer.keywordLibraries || []).find(b => b.id === button.dataset.removeKeywords); if (!batch) return;
  button.disabled = true;
  try { const response = await fetch('/api/keywords/remove', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({customerId:customer.id,batchId:batch.id}) }); const data = await response.json(); if (!response.ok) throw new Error(data.error); state.workspace = data; renderToday(); toast('已移除，历史内容中的研究快照仍保留'); }
  catch (error) { toast(error.message); button.disabled = false; }
});

function renderKeywordOpportunities(customer) {
  const board = customer.keywordOpportunities;
  const target = document.getElementById('keyword-opportunities');
  if (!board?.total) { target.innerHTML = ''; return; }
  target.innerHTML = `<h3>产品与平台的内容依据</h3><p class="meta">${esc(board.note)}</p>
    ${(board.platformBriefs || []).map(p => `<details><summary>${esc(p.platform)} · ${p.items.length}项内容依据</summary><p class="meta">${esc(p.basis)}</p>${p.items.map(i => `<p><b>${esc(i.product)} · ${esc(i.keyword)}</b><br>${esc(i.angle)} · ${esc(i.priority)}（${i.score}分）<br><span class="meta">${esc(i.metrics.map(m => `${m.name} ${m.raw}（${m.date || '日期未知'}）`).join('；') || '没有该平台的指标，仅作需求素材')}</span><br>${esc(i.consultation)}<br><span class="meta">${esc(i.reasons.join("；"))} ${esc(i.gaps.join("；"))}</span></p>`).join('')}</details>`).join('')}
    <details><summary>优先选题与待补依据 · 展示${board.items.length}/${board.total}项</summary><p class="meta">导入词与指数仅作选题参考，发布需结合本业务可核验资料。先回答具体问题，再邀请用户补充条件。</p>${board.items.map(item => `<div class="keyword-opportunity-row"><b>${esc(item.keyword)}</b> · ${esc(item.priority)} · ${item.score}分<p>${esc(item.scope.name)} / ${esc(item.platform)} · ${esc(item.types.join('、'))}</p><p>${esc(item.angle)}</p><p class="meta">${esc(item.reasons.join('；'))}</p><p class="meta">${esc(item.gaps.join('；'))}</p><button type="button" class="btn ghost" data-compare-keyword="${esc(item.keywordId)}" data-batch="${esc(item.batchId)}" data-customer="${esc(customer.id)}">做选型对照</button>${item.trends.map(t => `<p class="meta">${esc(t.platform)} ${esc(t.metric)}：${t.previous} → ${t.current}（${esc(t.from)} 至 ${esc(t.to)}${t.change === null ? '，零基数不算涨幅' : `，变化${Math.round(t.change*100)}%`}）</p>`).join('')}</div>`).join('')}</details>`;
}

for (const [id, enabled] of [['pack-share-create',true],['pack-share-revoke',false]]) {
  document.getElementById(id)?.addEventListener('click', async () => {
    const pack = currentPack(); if (!pack) return;
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(pack.id)}/share`, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({enabled})});
      const result = await res.json(); if (!res.ok) return toast(result.error);
      pack.sharePath = result.sharePath; pack.shareExpiresAt = result.expiresAt;
      renderToday(); toast(enabled ? '分享链接已生成，7天后过期；旧链接已失效' : '分享已撤销');
    } catch { toast('操作失败，请重试'); }
  });
}
