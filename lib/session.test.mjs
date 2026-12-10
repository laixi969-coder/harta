import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSession, destroySession, loadSessions, readSession } from "./session.mjs";

describe("会话活在盘上，不在进程里", () => {
  // session.mjs 认 process.cwd()/data。不换目录就会写进真的会话文件里。
  const realCwd = process.cwd();
  let sandbox;
  beforeAll(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "harta-session-"));
    process.chdir(sandbox);
  });
  afterAll(() => {
    process.chdir(realCwd);
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it("登录建的会话，重启（loadSessions）之后照样认", () => {
    const sid = createSession({ email: "ahua@company.com", role: "sales" });
    loadSessions(); // 模拟部署重启：内存清空，从盘上接回
    expect(readSession(sid)).toEqual({ email: "ahua@company.com", role: "sales" });
  });

  it("登出就是真的没了，重启也不复活", () => {
    const sid = createSession({ email: "ali@company.com", role: "sales" });
    destroySession(sid);
    loadSessions();
    expect(readSession(sid)).toBeNull();
  });

  it("双域登录各自签发会话，读取和登出只作用于对应的站点", () => {
    const user = { email: 'operator@example.test', role: 'admin' };
    const client = createSession(user, 'client');
    const admin = createSession(user, 'admin');
    loadSessions();
    expect(readSession(client, 'admin')).toBeNull();
    expect(readSession(admin, 'client')).toBeNull();
    destroySession(admin, 'client');
    expect(readSession(admin, 'admin')).toEqual(user);
    destroySession(admin, 'admin');
    expect(readSession(admin, 'admin')).toBeNull();
    expect(readSession(client, 'client')).toEqual(user);
  });

  it("升级前的会话继续用于原站点，独立后台需要重新登录", () => {
    const user = { email: 'legacy@example.test', role: 'admin' };
    const sid = createSession(user);
    const file = path.join(sandbox, 'data/sessions.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete data[sid].audience;
    fs.writeFileSync(file, JSON.stringify(data));
    loadSessions();
    expect(readSession(sid)).toEqual(user);
    expect(readSession(sid, 'admin')).toBeNull();
  });

  it("过期的会话启动时被清掉，也不再认", () => {
    const sid = createSession({ email: "old@company.com", role: "sales" });
    const file = path.join(sandbox, "data", "sessions.json");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    data[sid].exp = Date.now() - 1000;
    fs.writeFileSync(file, JSON.stringify(data));
    loadSessions();
    expect(readSession(sid)).toBeNull();
    expect(JSON.parse(fs.readFileSync(file, "utf8"))[sid]).toBeUndefined();
  });

  it("文件写坏或不存在时不炸，退回重新登录", () => {
    fs.mkdirSync(path.join(sandbox, "data"), { recursive: true });
    fs.writeFileSync(path.join(sandbox, "data", "sessions.json"), "{半截");
    expect(loadSessions()).toEqual({});
    expect(readSession("whatever")).toBeNull();
  });

  it("同账号最多保留十个设备会话，不影响其他账号", () => {
    const other = createSession({ email: 'another@example.test', role: 'sales' });
    const sessions = Array.from({ length: 12 }, () => createSession({ email: 'many@example.test', role: 'sales' }));
    expect(sessions.filter(sid => readSession(sid))).toHaveLength(10);
    expect(readSession(sessions[0])).toBeNull();
    expect(readSession(sessions[11])).toBeTruthy();
    expect(readSession(other)).toBeTruthy();
  });

  it("sid 是随机的，两个会话互不干扰", () => {
    const a = createSession({ email: "a@x.com", role: "sales" });
    const b = createSession({ email: "b@x.com", role: "sales" });
    expect(a).not.toBe(b);
    expect(readSession(a).email).toBe("a@x.com");
    expect(readSession(b).email).toBe("b@x.com");
  });
});
