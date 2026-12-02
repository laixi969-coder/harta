import { checkpointRequest } from './content-checkpoints.mjs';
import { modelFetch, readModelJson } from './model-spend.mjs';
import { providerKeyForEndpoint, readSecretConfig, writeSecretConfig } from './secret-config.mjs';
import { reserveModelRequest, RequestBudgetError } from './model-budget.mjs';
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { maskKey } from "./auth.mjs";
import { modelCreatedAt, sortModelsNewestFirst } from "./model-order.mjs";
import {
  MODEL_SELECTION_VERSION,
  normalizeProviderModelSelection,
  providerReadiness,
  selectedModelsAfterSync,
} from "./model-selection.mjs";
import { selectVisualEvidence } from "./visual-evidence.mjs";
import { INPUT_LIMITS, textField } from "./input-limits.mjs";

const llmPath = () => path.join(process.cwd(), "data", "llm.json");

const EMPTY_PROVIDER = () => ({
  apiKey: "",
  baseUrl: "",
  model: "",
  vision: "auto",
  visionTestAt: "",
  visionTestOk: null,
  visionTestDetail: "",
  models: [],
  /* 同步只负责列出模型，不替用户做选择。 */
  enabled: [],
  modelSelectionVersion: MODEL_SELECTION_VERSION,
  modelCreatedAt: {},
  lastSyncAt: "",
  lastTestAt: "",
  lastTestOk: null,
  lastTestDetail: "",
});

/* 「开通教程」指到各家的密钥页。自定义渠道没有固定去处，不给这个按钮。 */
const DOCS = {
  dashscope: "https://bailian.console.aliyun.com/?apiKey=1",
  volces: "https://console.volcengine.com/ark",
  deepseek: "https://platform.deepseek.com/api_keys",
  xai: "https://console.x.ai/docs/api",
  openai: "https://platform.openai.com/docs/quickstart",
  anthropic: "https://console.anthropic.com/settings/keys",
};

function modelLooksVisual(model) {
  const name = String(model || "").toLowerCase();
  return Boolean(
    /(?:^|[-_.])(vl|vision|omni)(?:[-_.]|$)/.test(name) ||
      /glm-(?:5\.3-flash|\d+(?:\.\d+)?v(?:-|$))/.test(name) ||
      /qwen3\.[5-9]-(?:max|plus|flash)/.test(name) ||
      /doubao.*vision/.test(name),
  );
}

function modelLooksTextOnly(model) {
  const name = String(model || "").toLowerCase();
  return Boolean(
    /^(?:qwen-(?:turbo|plus|max)|qwen\d*-coder)/.test(name) ||
      /^glm-(?:4\.7(?:-flashx?)?|5(?:\.1|\.2)?|5-turbo)$/.test(name),
  );
}

function visionStatus(provider) {
  if (provider.visionTestOk === true) return "verified";
  if (provider.visionTestOk === false) return "failed";
  if (provider.vision === "on") return "on";
  if (provider.vision === "off") return "off";
  if (modelLooksVisual(provider.model)) return "likely";
  if (modelLooksTextOnly(provider.model)) return "text";
  return "unknown";
}

/* 没写过 enabled 的老配置是旧版自动选择留下的，也按全关迁移。 */
function enabledList(p) {
  if (Array.isArray(p.enabled)) return p.enabled.filter((m) => (p.models || []).includes(m));
  return [];
}

function resetVisionTest(p) {
  p.visionTestAt = "";
  p.visionTestOk = null;
  p.visionTestDetail = "";
}

/* 内置渠道的种子。国内三家（百炼、方舟、DeepSeek）排在最前：用的人多，
 * 不该让他们翻到最后一屏才找到自己那家。 */
const FRONT_BUILTINS = ["dashscope", "volces", "deepseek"];
const BUILTIN_SEEDS = {
  dashscope: { name: "阿里云百炼", kind: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  volces: { name: "火山引擎方舟", kind: "openai", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
  deepseek: { name: "DeepSeek", kind: "openai", baseUrl: "https://api.deepseek.com/v1" },
  xai: { name: "xAI", kind: "openai", baseUrl: "https://api.x.ai/v1" },
  openai: { name: "OpenAI", kind: "openai", baseUrl: "https://api.openai.com/v1" },
  anthropic: { name: "Anthropic", kind: "anthropic", baseUrl: "https://api.anthropic.com/v1" },
  custom: { name: "自定义兼容接口", kind: "openai", baseUrl: "" },
};

function seedProvider(id) {
  return { id, ...EMPTY_PROVIDER(), ...BUILTIN_SEEDS[id] };
}

function defaults() {
  return {
    active: "xai",
    providers: Object.fromEntries(Object.keys(BUILTIN_SEEDS).map((id) => [id, seedProvider(id)])),
  };
}

/* 老配置落盘时还没有国内三家。读到缺的就地补上并顶到最前；不主动写盘，
 * 之后任何一次改动落盘，新顺序自然就存住了。 */
function ensureFrontBuiltins(data) {
  if (!data.providers) data.providers = {};
  const missing = FRONT_BUILTINS.filter((id) => !data.providers[id]);
  if (missing.length) {
    for (const id of missing) data.providers[id] = seedProvider(id);
    const rest = Object.keys(data.providers).filter((id) => !FRONT_BUILTINS.includes(id));
    data.providers = Object.fromEntries(
      [...FRONT_BUILTINS, ...rest].map((id) => [id, data.providers[id]]),
    );
  }
  Object.setPrototypeOf(data.providers, null);
  for (const p of Object.values(data.providers)) {
    normalizeProviderModelSelection(p);
  }
  return data;
}

export function readLlm() {
  return ensureFrontBuiltins(readSecretConfig(llmPath(), defaults));
}
function writeLlm(data) { writeSecretConfig(llmPath(), data); }

// An upstream request may finish after another administrator has rotated a key.
function saveProviderResult(id, initialState, updated) {
  const latest = readLlm();
  if (JSON.stringify(latest.providers[id]) !== initialState) {
    throw new Error('渠道配置已变化，请按最新配置重试');
  }
  latest.providers[id] = updated;
  writeLlm(latest);
}

export function publicLlm() {
  const data = readLlm();
  const providers = {};
  for (const [id, p] of Object.entries(data.providers)) {
    providers[id] = {
      id,
      name: p.name,
      kind: p.kind,
      builtin: BUILTIN.includes(id),
      baseUrl: p.baseUrl,
      model: p.model,
      vision: p.vision || "auto",
      visionStatus: visionStatus(p),
      visionTestAt: p.visionTestAt || "",
      visionTestOk: p.visionTestOk ?? null,
      visionTestDetail: p.visionTestDetail || "",
      models: sortModelsNewestFirst(p.models || [], p.modelCreatedAt || {}),
      enabled: enabledList(p),
      docsUrl: DOCS[id] || "",
      hasKey: Boolean(p.apiKey),
      apiKeyMasked: maskKey(p.apiKey || ""),
      lastSyncAt: p.lastSyncAt || "",
      lastTestAt: p.lastTestAt || "",
      lastTestOk: p.lastTestOk,
      lastTestDetail: p.lastTestDetail || "",
    };
  }
  return { active: data.active, providers };
}

/* 自定义接口不止一个。同一个人可能同时挂着火山、硅基流动、一个自建的中转，
 * 换渠道比改一个渠道的地址方便，也不会把已经调通的那份配置覆盖掉。
 * 内置那几个是固定的，删不掉；自己加的随时能删。 */
const BUILTIN = [...FRONT_BUILTINS, "xai", "openai", "anthropic", "custom"];

export function addCustomProvider(name) {
  const field = textField(name, "渠道名字", INPUT_LIMITS.providerName, { required: true });
  if (field.error) throw new Error(field.error === "渠道名字不能为空" ? "给这个接口起个名字，好认" : field.error);
  const clean = field.text;
  const data = readLlm();
  let n = 2;
  while (data.providers[`custom-${n}`]) n += 1;
  const id = `custom-${n}`;
  data.providers[id] = { id, name: clean, kind: "openai", ...EMPTY_PROVIDER() };
  writeLlm(data);
  return publicLlm();
}

export function removeProvider(id) {
  const data = readLlm();
  if (BUILTIN.includes(id)) throw new Error("内置渠道删不掉，不用的留着空着就行");
  if (!data.providers[id]) throw new Error("没有这个模型渠道");
  delete data.providers[id];
  // 删掉的正好是在用的那个，就退回一个填了密钥的；一个都没有就退回第一个
  if (data.active === id) {
    const ids = Object.keys(data.providers);
    data.active = ids.find((x) => providerReadiness(data.providers[x]).ready) || ids[0] || "xai";
  }
  writeLlm(data);
  return publicLlm();
}

export function saveProvider(id, patch) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const wasReady = providerReadiness(p).ready;
  const keyField = textField(patch.apiKey, "API Key", INPUT_LIMITS.apiKey);
  const baseField = textField(patch.baseUrl, "接口地址", INPUT_LIMITS.baseUrl);
  const nameField = textField(patch.name, "渠道名字", INPUT_LIMITS.providerName);
  const modelField = textField(patch.model, "模型名", INPUT_LIMITS.modelName);
  if (patch.apiKey !== undefined && keyField.error) throw new Error(keyField.error);
  if (patch.baseUrl !== undefined && baseField.error) throw new Error(baseField.error);
  if (patch.name !== undefined && nameField.error) throw new Error(nameField.error);
  if (patch.model !== undefined && modelField.error) throw new Error(modelField.error);
  const nextBase = (patch.baseUrl !== undefined ? baseField.text : p.baseUrl || '').replace(/\/+$/, '');
  if (data.active === id && wasReady && !nextBase) throw new Error('正在使用的渠道不能清空接口地址，请先切换到其他渠道');
  const nextKey = providerKeyForEndpoint(p, nextBase, keyField.text);
  const nextModel = patch.model !== undefined ? modelField.text : p.model;
  if (nextKey !== p.apiKey || nextBase !== p.baseUrl || nextModel !== p.model) {
    resetVisionTest(p);
  }
  p.baseUrl = nextBase;
  if (patch.model !== undefined && nextModel) selectProviderModel(p, nextModel);
  else p.model = nextModel;
  if (["auto", "on", "off"].includes(patch.vision)) p.vision = patch.vision;
  p.apiKey = nextKey;
  if (patch.name !== undefined && !BUILTIN.includes(id)) {
    p.name = nameField.text || p.name;
  }
  const nextReadiness = providerReadiness(p);
  if (data.active === id && wasReady && !nextReadiness.ready) {
    throw new Error(`正在使用的渠道不能清空${nextReadiness.missing.join("、")}；请先切换到其他渠道`);
  }
  if (patch.active === true) {
    if (!nextReadiness.ready) throw new Error(`这个渠道还不能使用，请先补齐${nextReadiness.missing.join("、")}`);
    data.active = id;
  }
  writeLlm(data);
  return publicLlm();
}

export function setActive(id) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const readiness = providerReadiness(p);
  if (!readiness.ready) throw new Error(`这个渠道还不能使用，请先补齐${readiness.missing.join("、")}`);
  data.active = id;
  writeLlm(data);
  return publicLlm();
}

/* 模型开关。关掉正用在用的那个，就退到第一个开着的；一个不剩就空着，出档时会拦。 */
export function setModelEnabled(id, model, on) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const name = String(model || "").trim();
  if (!name) throw new Error("没说哪个模型");
  if (name.length > INPUT_LIMITS.modelName) throw new Error(`模型名最多 ${INPUT_LIMITS.modelName} 个字符`);
  const enabledSet = new Set(enabledList(p));
  if (!on && data.active === id && p.model === name && enabledSet.size === 1) {
    throw new Error("正在使用的模型不能直接关到一个不剩；请先选择另一个模型或切换渠道");
  }
  if (on) {
    if (!(p.models || []).includes(name)) p.models.unshift(name);
    enabledSet.add(name);
  } else {
    enabledSet.delete(name);
  }
  p.enabled = (p.models || []).filter((m) => enabledSet.has(m));
  if (p.model && !p.enabled.includes(p.model)) {
    const next = p.enabled[0] || "";
    if (next !== p.model) resetVisionTest(p);
    p.model = next;
  }
  if (!p.model && p.enabled[0]) p.model = p.enabled[0];
  writeLlm(data);
  return publicLlm();
}

/* 点一个模型名 = 用它。没开的顺手打开；跟出档用的可能是另一个模型，所以换模型要清视觉测试记录。 */
export function useModel(id, model) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const name = String(model || "").trim();
  if (!name) throw new Error("没说哪个模型");
  if (name.length > INPUT_LIMITS.modelName) throw new Error(`模型名最多 ${INPUT_LIMITS.modelName} 个字符`);
  selectProviderModel(p, name);
  writeLlm(data);
  return publicLlm();
}

function selectProviderModel(p, name) {
  if (!(p.models || []).includes(name)) {
    p.models.unshift(name);
    (p.manualModels ||= []).push(name);
  }
  const enabled = [...enabledList(p)];
  if (!enabled.includes(name)) enabled.push(name);
  p.enabled = enabled;
  if (p.model !== name) {
    resetVisionTest(p);
    p.model = name;
  }
}

/* 同步列表里没有的模型（火山 endpoint 这类）手动补进清单 */
export function addModel(id, model) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const name = String(model || "").trim();
  if (!name) throw new Error("填一个模型名");
  if (name.length > INPUT_LIMITS.modelName) throw new Error(`模型名最多 ${INPUT_LIMITS.modelName} 个字符`);
  if ((p.models || []).includes(name)) throw new Error("清单里已经有这个模型");
  p.models = sortModelsNewestFirst([...(p.models || []), name], p.modelCreatedAt || {});
  (p.manualModels ||= []).push(name);
  p.enabled = enabledList(p);
  writeLlm(data);
  return publicLlm();
}

/* 卡片拖动排序：providers 的键序就是显示序，照新顺序重摆一遍 */
export function reorderProviders(ids) {
  const data = readLlm();
  const keys = Object.keys(data.providers);
  const wanted = Array.isArray(ids) ? ids.map(String) : [];
  if (!wanted.length || wanted.length !== keys.length || new Set(wanted).size !== keys.length || !wanted.every((x) => keys.includes(x))) {
    throw new Error("渠道顺序对不上");
  }
  const next = {};
  for (const id of wanted) next[id] = data.providers[id];
  data.providers = next;
  writeLlm(data);
  return publicLlm();
}

async function fetchJson(url, headers, body) {
  const res = await modelFetch(url, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  return { ok: res.ok, status: res.status, json };
}

export async function syncModels(id) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const initialState = JSON.stringify(p);
  if (!p.apiKey) throw new Error("先保存密钥，才能同步模型");
  const base = (p.baseUrl || "").replace(/\/$/, "");
  if (!base) throw new Error("先填接口地址");

  let records = [];
  if (p.kind === "anthropic") {
    const got = await fetchJson(`${base}/models`, {
      "x-api-key": p.apiKey,
      "anthropic-version": "2023-06-01",
    });
    if (!got.ok) throw new Error(`同步失败 ${got.status}`);
    records = (got.json.data || []).filter((m) => m?.id);
  } else {
    const got = await fetchJson(`${base}/models`, {
      authorization: `Bearer ${p.apiKey}`,
    });
    if (!got.ok) throw new Error(`同步失败 ${got.status}`);
    records = (got.json.data || []).filter((m) => m?.id);
  }
  const names = records.map((m) => m.id);
  p.modelCreatedAt ||= {};
  for (const record of records) {
    const createdAt = modelCreatedAt(record);
    if (createdAt) p.modelCreatedAt[record.id] = createdAt;
  }
  /* 手动加过的（同步列表里不出现的火山 endpoint 这类）留在清单里，不能一次同步就冲掉 */
  const all = sortModelsNewestFirst([...names, ...(p.manualModels || [])], p.modelCreatedAt);
  const prevEnabled = new Set(enabledList(p));
  const prevList = new Set(p.models || []);
  p.models = all;
  /* 老名字保持用户自己的选择；新同步到的模型一律不替用户打开。 */
  p.enabled = selectedModelsAfterSync(all, prevList, prevEnabled);
  p.lastSyncAt = new Date().toISOString();
  if (p.model && !p.enabled.includes(p.model)) p.model = p.enabled[0] || "";
  saveProviderResult(id, initialState, p);
  return publicLlm();
}

export async function testConnection(id) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const initialState = JSON.stringify(p);
  if (!p.apiKey) throw new Error("先保存密钥，才能测连接");
  const base = (p.baseUrl || "").replace(/\/$/, "");
  const model = p.model;
  if (!base || !model) throw new Error("先填接口地址和模型");

  const started = Date.now();
  let got;
  if (p.kind === "anthropic") {
    got = await fetchJson(
      `${base}/messages`,
      {
        "x-api-key": p.apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      { model, max_tokens: 8, messages: [{ role: "user", content: "只回ok" }] },
    );
  } else {
    got = await fetchJson(
      `${base}/chat/completions`,
      {
        authorization: `Bearer ${p.apiKey}`,
        "content-type": "application/json",
      },
      {
        model,
        max_tokens: 8,
        messages: [{ role: "user", content: "只回ok" }],
      },
    );
  }
  const ms = Date.now() - started;
  p.lastTestAt = new Date().toISOString();
  p.lastTestOk = got.ok;
  p.lastTestDetail = got.ok ? `连通，${ms}ms` : `失败 ${got.status}`;
  saveProviderResult(id, initialState, p);
  return {
    ok: got.ok,
    ms,
    detail: p.lastTestDetail,
    config: publicLlm(),
  };
}

/* 出一份档要写十几条文案、几十条外壳，本来就慢。
 * 原来卡 3 分钟，实测一份最小的侦察档就要 232 秒——等于常态性地超时退回模板，
 * 而销售看不出手里这份是模板还是真出的。宁可等，不可给假的。 */
const CHAT_TIMEOUT_MS = 20 * 60 * 1000;

/* 结构化内容生成使用非思考模式；只给文档确认支持的渠道和模型发送扩展参数。
 * 百炼：https://help.aliyun.com/zh/model-studio/deep-thinking */
export function thinkingOff(base, model = "") {
  let host;
  try { host = new URL(base).hostname; } catch { return {}; }
  if (host === "volces.com" || host.endsWith(".volces.com")) return { thinking: { type: "disabled" } };
  if (["dashscope.aliyuncs.com", "dashscope-intl.aliyuncs.com", "dashscope-us.aliyuncs.com"].includes(host) && /^qwen3\.[5-8]-(?:plus|flash|max)(?:-|$)/.test(model) && !model.includes("thinking")) return { enable_thinking: false };
  return {};
}

/** 出档用的通用对话调用。默认返回纯文本；资料审计可要求同时返回模型信息。 */
export async function chat(args) {
  return checkpointRequest(args, () => sendChat(args));
}
async function sendChat({ system, user, maxTokens = 8000, returnMeta = false, signal, timeoutMs = CHAT_TIMEOUT_MS, jsonOutput = false }) {
  const data = readLlm();
  const p = data.providers[data.active];
  if (!p) throw new Error("没有可用的模型渠道");
  /* 这句话绝大多数时候落在销售屏幕上，而模型设置只有管理员能进。
   * 指路要指到人身上，不能指到一个他打不开的页面。 */
  if (!p.apiKey)
    throw new Error("模型密钥还没配好，出不了档。这一项只有管理员能配（设置 → 模型）；你不是管理员的话，把这句话转给他");
  const base = (p.baseUrl || "").replace(/\/$/, "");
  if (!base || !p.model) throw new Error("模型渠道没填完接口地址和模型");

  const ctl = AbortController ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), timeoutMs);
  const requestSignal = signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal;
  try {
    reserveModelRequest(requestSignal);
    let res;
    if (p.kind === "anthropic") {
      res = await modelFetch(`${base}/messages`, {
        method: "POST",
        signal: requestSignal,
        redirect: "error",
        headers: {
          "x-api-key": p.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: p.model,
          max_tokens: maxTokens,
          system,
          messages: [{ role: "user", content: user }],
        }),
      });
      const json = await readModelJson(res);
      const text = (json.content || []).map((c) => c.text || "").join("");
      return returnMeta ? { text, providerId: p.id || data.active, providerName: p.name, model: p.model } : text;
    }
    res = await modelFetch(`${base}/chat/completions`, {
      method: "POST",
      signal: requestSignal,
      redirect: "error",
      headers: {
        authorization: `Bearer ${p.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: p.model,
        max_tokens: maxTokens,
        ...thinkingOff(base, p.model),
        ...(jsonOutput ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    const json = await readModelJson(res);
    const text = json.choices?.[0]?.message?.content || "";
    return returnMeta ? { text, providerId: p.id || data.active, providerName: p.name, model: p.model } : text;
  } catch (err) {
    if (requestSignal.aborted) {
      if (signal?.aborted) signal.throwIfAborted();
      throw new Error(`模型超过 ${timeoutMs / 1000} 秒没回`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 资料建档用的视觉调用。图片由资料层压缩后交进来。这个口只负责兼容
 * OpenAI / Anthropic 两套图片协议；模型不支持视觉时，由上层降级并提示。
 */
async function chatWithProviderImages(p, { system, user, images = [], maxTokens = 3000 }) {
  const base = (p.baseUrl || "").replace(/\/$/, "");
  const kept = selectVisualEvidence(images, 8);
  const ctl = AbortController ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), CHAT_TIMEOUT_MS);
  try {
    reserveModelRequest(ctl?.signal);
    let res;
    if (p.kind === "anthropic") {
      const content = [{ type: "text", text: user }];
      for (const image of kept) {
        if (image.label) content.push({ type: "text", text: `下面这张图属于：${image.label}` });
        content.push({
          type: "image",
          source: { type: "base64", media_type: image.mime, data: image.data },
        });
      }
      res = await modelFetch(`${base}/messages`, {
        method: "POST",
        signal: ctl?.signal,
        headers: {
          "x-api-key": p.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: p.model,
          max_tokens: maxTokens,
          system,
          messages: [{ role: "user", content }],
        }),
      });
      const json = await readModelJson(res);
      return (json.content || []).map((c) => c.text || "").join("");
    }

    const content = [{ type: "text", text: user }];
    for (const image of kept) {
      if (image.label) content.push({ type: "text", text: `下面这张图属于：${image.label}` });
      content.push({
        type: "image_url",
        image_url: { url: `data:${image.mime};base64,${image.data}` },
      });
    }
    res = await modelFetch(`${base}/chat/completions`, {
      method: "POST",
      signal: ctl?.signal,
      headers: {
        authorization: `Bearer ${p.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: p.model,
        max_tokens: maxTokens,
        ...thinkingOff(base, p.model),
        messages: [
          { role: "system", content: system },
          { role: "user", content },
        ],
      }),
    });
    const json = await readModelJson(res);
    return json.choices?.[0]?.message?.content || "";
  } catch (err) {
    if (err.name === "AbortError") throw new Error(`模型超过 ${CHAT_TIMEOUT_MS / 60000} 分钟没回`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function testVisionConnection(id) {
  const data = readLlm();
  const p = data.providers[id];
  if (!p) throw new Error("没有这个模型渠道");
  const initialState = JSON.stringify(p);
  if (!p.apiKey || !p.baseUrl || !p.model) throw new Error("先保存密钥、接口地址和模型");
  const sample = await sharp({
    create: { width: 320, height: 320, channels: 3, background: { r: 145, g: 116, b: 72 } },
  })
    .png()
    .toBuffer();
  const started = Date.now();
  try {
    const answer = await chatWithProviderImages(p, {
      system: "简短回答。",
      user: "图中央是什么颜色？只回颜色名。",
      images: [{ mime: "image/png", data: sample.toString("base64"), label: "视觉能力测试图" }],
      maxTokens: 24,
    });
    if (!String(answer || "").trim()) throw new Error("模型没有返回图片识别结果");
    p.visionTestAt = new Date().toISOString();
    p.visionTestOk = true;
    p.visionTestDetail = `图片可读，${Date.now() - started}ms`;
  } catch (err) {
    p.visionTestAt = new Date().toISOString();
    p.visionTestOk = false;
    p.visionTestDetail = `图片不可读：${err.message || "没有说明原因"}`;
  }
  saveProviderResult(id, initialState, p);
  return { ok: p.visionTestOk, detail: p.visionTestDetail, config: publicLlm() };
}

export async function chatWithImages(args) {
  const data = readLlm();
  const providerIds = new Map(Object.entries(data.providers || {}).map(([id, p]) => [p, id]));
  const selectedImages = selectVisualEvidence(args.images, 8);
  const request = { ...args, images: selectedImages };
  const configured = Object.values(data.providers || {}).filter(
    (p) => p.apiKey && p.baseUrl && p.model,
  );
  const active = data.providers?.[data.active];
  const candidates = [];
  // 当前渠道优先；明确标成“仅文本”的不试。失败后自动换到其他已知视觉渠道。
  if (
    active &&
    active.vision !== "off" &&
    (active.vision === "on" || active.visionTestOk === true || !modelLooksTextOnly(active.model)) &&
    configured.includes(active)
  )
    candidates.push(active);
  for (const p of configured) {
    if (candidates.includes(p)) continue;
    if (p.visionTestOk === true || p.vision === "on" || modelLooksVisual(p.model)) candidates.push(p);
  }
  if (!candidates.length) {
    throw new Error("没有可用的视觉模型；请在设置里把支持图片的渠道标成“支持图片”");
  }

  const errors = [];
  for (const p of candidates) {
    try {
      const text = await chatWithProviderImages(p, request);
      // 视觉请求成功不代表结果真的可用。例如资料梳理要求 JSON，有些模型会只回
      // 一段说明。让上层带一个轻量校验器进来；校验不过也继续试下一个视觉模型。
      if (typeof args.validate === "function") args.validate(text);
      return args.returnMeta
        ? {
            text,
            providerId: p.id || providerIds.get(p) || "",
            providerName: p.name,
            model: p.model,
            visualsAvailable: Array.isArray(args.images) ? args.images.length : 0,
            visualsSent: selectedImages.length,
          }
        : text;
    } catch (err) {
      if (err instanceof RequestBudgetError) throw err;
      errors.push(`${p.name || p.id} / ${p.model || "未选模型"}：${err.message || "视觉调用失败"}`);
    }
  }
  throw new Error(errors.join("；"));
}

/** 出档链路要知道现在能不能真的调模型。 */
export function llmReady() {
  const data = readLlm();
  const p = data.providers[data.active];
  return Boolean(p && p.apiKey && p.baseUrl && p.model);
}
