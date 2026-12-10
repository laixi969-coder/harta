import { bindEyes } from './eyes.js';
import { esc, toast, chip, rowCard } from './ui-elements.js';
import { openOperationsDashboard } from './operations-dashboard.js';

const state = {
  llmTabs: {},
  llmFolded: {},
  llmKeyEdit: {},
  llmBaseEdit: {},
  llmAddOpen: {},
  llmFocus: "",
};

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
  const res = await fetch("/api/admin/llm");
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
      if (el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length);
    }
  }
}

async function loadAudit(month = "") {
  const list = document.getElementById("audit-list");
  const select = document.getElementById("audit-month");
  if (!list) return;
  try {
    const res = await fetch(`/api/admin/audit${month ? `?month=${encodeURIComponent(month)}` : ""}`);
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
  const res = await fetch("/api/admin/users");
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
  const res = await fetch("/api/admin/overview");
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

async function loadImageModel() {
  try {
    const response=await fetch('/api/admin/image-model');if(!response.ok)throw new Error('无法读取出图设置');
    const config=await response.json();document.getElementById('image-model-url').value=config.baseUrl || '';document.getElementById('image-model-name').value=config.model || '';
    document.getElementById('image-model-request-mode').value=config.requestMode || 'auto';
    document.getElementById('image-model-status').textContent=config.hasKey?'已保存密钥；留空可保留。':'尚未配置出图密钥。';
  } catch(error) { document.getElementById('image-model-status').textContent=error.message; }
}
document.getElementById('image-model-save')?.addEventListener('click',async event=>{
  const button=event.currentTarget,status=document.getElementById('image-model-status');button.disabled=true;
  try {const response=await fetch('/api/admin/image-model',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({baseUrl:document.getElementById('image-model-url').value,model:document.getElementById('image-model-name').value,requestMode:document.getElementById('image-model-request-mode').value,apiKey:document.getElementById('image-model-key').value,clearKey:document.getElementById('image-model-clear').checked})});const result=await response.json();if(!response.ok)throw new Error(result.error || '保存失败');document.getElementById('image-model-key').value='';document.getElementById('image-model-clear').checked=false;status.textContent=result.hasKey?'已保存出图设置和密钥。':'设置已保存，尚无密钥。';}
  catch(error){status.textContent=error.message;}finally{button.disabled=false;}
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
  issueActivation("/api/admin/whitelist", input.value.trim(), event.currentTarget);
});

document.getElementById("audit-refresh")?.addEventListener("click", () => loadAudit(document.getElementById("audit-month")?.value || ""));
document.getElementById("audit-month")?.addEventListener("change", (event) => loadAudit(event.target.value));

document.body.addEventListener("click", async (e) => {
  const del = e.target.closest("[data-white-del]");
  if (!del || del.disabled || !confirm(`移出 ${del.dataset.whiteDel} 并立即撤销该账号的登录权限？`)) return;
  const res = await fetch("/api/admin/whitelist", {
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
  if(application){await issueActivation('/api/admin/whitelist',application.dataset.email,application,application.dataset.opening);return;}
  const activation = e.target.closest("[data-white-activation]");
  if (activation && !activation.disabled) {
    await issueActivation("/api/admin/users/activation", activation.dataset.whiteActivation, activation);
    return;
  }
  const reset = e.target.closest("[data-white-reset]");
  if (reset && !reset.disabled) {
    const email = reset.dataset.whiteReset;
    if (!confirm(`重设 ${email} 的密码并退出其所有设备？请把新激活码私下发给本人。客户和历史报告会保留。`)) return;
    await issueActivation("/api/admin/users/reset", email, reset);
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
    const res = await fetch("/api/admin/llm/model", {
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
    const res = await fetch("/api/admin/llm/model", {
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
    const res = await fetch("/api/admin/llm/add", {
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
    const res = await fetch("/api/admin/llm/remove", {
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
    const res = await fetch("/api/admin/llm/sync", {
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
    const res = await fetch("/api/admin/llm/test-vision", {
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
    const res = await fetch("/api/admin/llm/test", {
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
    const res = await fetch("/api/admin/llm/active", {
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
  const res = await fetch("/api/admin/llm/model", {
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
  const res = await fetch("/api/admin/llm", {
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
  const vis = e.target.closest?.("[data-llm-vision]");
  if (vis) saveLlmField(vis.dataset.llmVision, { vision: vis.value });
});

document.body.addEventListener("input", (e) => {
  if (e.target.matches('[data-llm-base]')) showEndpointKeyForm(e.target);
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
  const res = await fetch("/api/admin/llm/reorder", {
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

function showResearchConfig(config) {
  document.getElementById("research-rsshub-url").value = config.rsshubUrl || "";
  document.getElementById("research-searxng-url").value = config.searxngUrl || "";
  document.getElementById("research-config-status").textContent = `5118：${config.keywordReady ? "已配置" : "未配置"}；外部搜索：${config.searxngReady && config.searchReady ? "SearXNG 与 Brave 已配置（备用搜索可能收费）" : config.searxngReady ? "SearXNG 已配置" : config.searchReady ? "Brave 已配置" : "未配置"}；行业资讯：${config.rsshubReady ? "RSSHub 已配置" : "未配置"}；正文读取：${config.crawlerReady ? "Crawl4AI 已安装" : "基础读取器"}。`;
}
document.getElementById("save-research-config")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const keyword = document.getElementById("research-keyword-key");
    const search = document.getElementById("research-search-key");
    const response = await fetch("/api/admin/research-config", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keywordKey: keyword.value, searchKey: search.value, searxngUrl: document.getElementById("research-searxng-url").value, rsshubUrl: document.getElementById("research-rsshub-url").value }) });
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
    const response = await fetch("/api/admin/research-test", { method: "POST" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "测试失败");
    document.getElementById("research-config-status").textContent = data.results.join("；");
  } catch (error) { document.getElementById("research-config-status").textContent = error.message; } finally { button.disabled = false; }
});

async function loadModelSettings() {
  const response = await fetch('/api/admin/research-config');
  if (!response.ok) throw new Error('数据源状态读取失败，请刷新重试。');
  showResearchConfig(await response.json());
}

const sections = {
  operations: openOperationsDashboard,
  accounts: () => Promise.all([loadUsers(), loadAudit()]),
  crew: loadCrew,
  models: () => Promise.all([loadLlm(), loadImageModel(), loadModelSettings()]),
};

async function navigate() {
  const hash = location.hash.slice(1);
  const name = Object.hasOwn(sections, hash) ? hash : 'operations';
  document.querySelectorAll('[data-view]').forEach(panel => {
    panel.classList.toggle('hidden', panel.dataset.view !== name);
  });
  document.querySelectorAll('.admin-bar nav a').forEach(link => {
    if (link.hash === '#' + name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  try { await sections[name](); }
  catch (error) { toast(error.message || '读取失败，请刷新重试。'); }
}

document.body.addEventListener('click', event => {
  if (event.target.closest('[data-ops-applications]')) {
    document.getElementById('whitelist-card').open = true;
  }
});
document.getElementById('logout').addEventListener('click', async () => {
  try {
    if (!(await fetch('/api/logout', { method: 'POST' })).ok) throw Error();
    location.replace('/admin/login');
  } catch { toast('退出失败，请重试。'); }
});
window.addEventListener('hashchange', navigate);
void navigate();
