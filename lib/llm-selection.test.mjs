import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addCustomProvider, addModel, readLlm, reorderProviders, saveProvider, setActive, setModelEnabled, syncModels, useModel } from "./llm.mjs";

const realCwd = process.cwd();
let sandbox;

function provider(overrides = {}) {
  return {
    id: "ready",
    name: "可用渠道",
    kind: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "m1",
    models: ["m1", "m2"],
    enabled: ["m1"],
    modelSelectionVersion: 2,
    ...overrides,
  };
}

function seed() {
  fs.mkdirSync(path.join(sandbox, "data"), { recursive: true });
  fs.writeFileSync(
    path.join(sandbox, "data", "llm.json"),
    JSON.stringify({
      active: "ready",
      providers: {
        ready: provider(),
        empty: provider({ id: "empty", name: "空渠道", apiKey: "", model: "", enabled: [] }),
      },
    }),
  );
}

describe("当前模型不能被误配成不可用状态", () => {
  beforeAll(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "harta-llm-"));
    process.chdir(sandbox);
  });
  afterAll(() => {
    process.chdir(realCwd);
    fs.rmSync(sandbox, { recursive: true, force: true });
  });
  beforeEach(seed);

  it('只有显式提交新地址的密钥才能更换已配置的服务', () => {
    const baseUrl = 'https://replacement.example.test/v1';
    expect(() => saveProvider('ready', {baseUrl,apiKey:' '})).toThrow('API Key');
    expect(readLlm().providers.ready.baseUrl).toBe('https://api.example.test/v1');
    saveProvider('ready', {baseUrl, apiKey:'replacement-key'});
    saveProvider('ready', {baseUrl:baseUrl + '/', model:'m2'});
    expect(readLlm().providers.ready).toMatchObject({baseUrl, apiKey:'replacement-key', model:'m2'});
  });

  it('同步返回时保留其他渠道的改动，密钥已轮换时丢弃旧结果', async () => {
    let reply;
    vi.stubGlobal('fetch', () => new Promise(resolve => { reply = resolve; }));
    const models = () => new Response(JSON.stringify({data:[{id:'m1'},{id:'m2'}]}));
    try {
      const first = syncModels('ready');
      saveProvider('empty', {apiKey:'other-key'});
      reply(models());
      await first;
      expect(readLlm().providers.empty.apiKey).toBe('other-key');
      const second = syncModels('ready');
      saveProvider('ready', {apiKey:'rotated-key'});
      reply(models());
      await expect(second).rejects.toThrow('配置已变化');
      expect(readLlm().providers.ready.apiKey).toBe('rotated-key');
    } finally { vi.unstubAllGlobals(); }
  });

  it('渠道操作只接受已保存的渠道，排序须包含每个渠道一次', () => {
    expect(() => saveProvider('toString', {name:'fixture'})).toThrow('没有这个模型渠道');
    const ids = Object.keys(readLlm().providers);
    expect(() => reorderProviders(ids.map(() => ids[0]))).toThrow('顺序');
    expect(Object.keys(readLlm().providers)).toEqual(ids);
  });

  it("缺密钥或模型的渠道不能切成当前", () => {
    expect(() => setActive("empty")).toThrow(/补齐密钥、模型/);
  });

  it("正在使用的最后一个模型不能直接关掉", () => {
    expect(() => setModelEnabled("ready", "m1", false)).toThrow(/不能直接关到一个不剩/);
  });

  it("正在使用的渠道不能把接口地址清空", () => {
    expect(() => saveProvider("ready", { baseUrl: "" })).toThrow(/不能清空接口地址/);
  });

  it("先选择另一个模型后可以关掉旧模型", () => {
    useModel("ready", "m2");
    expect(() => setModelEnabled("ready", "m1", false)).not.toThrow();
  });

  it("粘贴的渠道名和模型名超过上限时明确拒绝", () => {
    expect(() => addCustomProvider("渠".repeat(21))).toThrow(/20/);
    expect(() => addModel("ready", "m".repeat(257))).toThrow(/256/);
  });
});
