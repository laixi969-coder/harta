import { destroyUserSessions } from './session.mjs';
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { INPUT_LIMITS } from "./input-limits.mjs";

export const ADMIN_EMAIL = "66445039@qq.com";

const dataDir = () => path.join(process.cwd(), "data");
const authPath = () => path.join(dataDir(), "auth.json");

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function ensure() {
  fs.mkdirSync(dataDir(), { recursive: true });
  if (!fs.existsSync(authPath())) {
    fs.writeFileSync(
      authPath(),
      JSON.stringify(
        {
          whitelist: [ADMIN_EMAIL],
          users: [
            {
              email: ADMIN_EMAIL,
              role: "admin",
              passwordHash: "",
              salt: "",
            },
          ],
        },
        null,
        2,
      ) + "\n",
      { mode: 0o600 },
    );
  }
  const data = JSON.parse(fs.readFileSync(authPath(), "utf8"));
  let changed = false;
  if (!Array.isArray(data.whitelist)) { data.whitelist = [ADMIN_EMAIL]; changed = true; }
  if (!data.whitelist.includes(ADMIN_EMAIL)) { data.whitelist.unshift(ADMIN_EMAIL); changed = true; }
  if (changed) fs.writeFileSync(authPath(), JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  // 老版本曾以默认权限写回；每次读取顺手纠正，防止密码哈希文件保持 0644。
  fs.chmodSync(authPath(), 0o600);
  return data;
}

export function readAuth() {
  return ensure();
}

function writeAuth(data) {
  ensure();
  if (!data.whitelist.includes(ADMIN_EMAIL)) data.whitelist.unshift(ADMIN_EMAIL);
  const temp = `${authPath()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, authPath());
  fs.chmodSync(authPath(), 0o600);
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString("hex");
}

export function findUser(email) {
  const needle = normalizeEmail(email);
  return readAuth().users.find((u) => u.email.toLowerCase() === needle) || null;
}

export function findActiveUser(email) {
  const needle = normalizeEmail(email);
  const data = readAuth();
  if (!data.whitelist.some(entry => normalizeEmail(entry) === needle)) return null;
  return data.users.find(u => normalizeEmail(u.email) === needle && u.passwordHash) || null;
}

export function isAdmin(user) {
  return Boolean(user && user.role === "admin" && normalizeEmail(user.email) === ADMIN_EMAIL);
}

export function isWhitelisted(email) {
  const needle = normalizeEmail(email);
  if (needle === ADMIN_EMAIL) return true;
  return (readAuth().whitelist || []).map(normalizeEmail).includes(needle);
}

export function listWhitelist() {
  const list = (readAuth().whitelist || []).map(normalizeEmail);
  if (!list.includes(ADMIN_EMAIL)) list.unshift(ADMIN_EMAIL);
  return [...new Set(list)];
}

function newActivation(data, email) {
  const activationCode = crypto.randomBytes(18).toString('base64url');
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  data.activations ||= {};
  data.activations[email] = { hash: crypto.createHash('sha256').update(activationCode).digest('hex'), expiresAt };
  return { activationCode, activationExpiresAt: expiresAt };
}

export function addToWhitelist(email) {
  const clean = normalizeEmail(email);
  if (clean.length > INPUT_LIMITS.email) return { error: `邮箱最多 ${INPUT_LIMITS.email} 个字符` };
  if (!clean || !clean.includes("@")) return { error: "邮箱格式不对" };
  const data = readAuth();
  data.whitelist = listWhitelist();
  if (data.users.some(u => normalizeEmail(u.email) === clean && u.passwordHash)) {
    if (data.whitelist.includes(clean)) return { error: "这个邮箱已经注册，请使用重设密码" };
    data.whitelist.push(clean);
    writeAuth(data);
    return { whitelist: data.whitelist };
  }
  if (!data.whitelist.includes(clean)) data.whitelist.push(clean);
  const activation = newActivation(data, clean);
  writeAuth(data);
  return { whitelist: data.whitelist, ...activation };
}

export function removeFromWhitelist(email) {
  const clean = normalizeEmail(email);
  if (clean === ADMIN_EMAIL) return { error: "管理员不能移出" };
  const data = readAuth();
  data.whitelist = listWhitelist().filter((e) => e !== clean);
  const account = data.users.find(u => normalizeEmail(u.email) === clean);
  if (account) account.shareEpoch = (account.shareEpoch || 0) + 1;
  if (data.activations) delete data.activations[clean];
  writeAuth(data);
  destroyUserSessions(clean);
  return { whitelist: data.whitelist };
}

export function loginOrBootstrap(email, password) {
  const pwd = String(password || "");
  if (normalizeEmail(email).length > INPUT_LIMITS.email) return { error: `邮箱最多 ${INPUT_LIMITS.email} 个字符` };
  if (!pwd) return { error: "请输入密码" };
  if (pwd.length > INPUT_LIMITS.password) return { error: `密码最多 ${INPUT_LIMITS.password} 位` };
  const user = findUser(email);
  if (!user) return { error: "账号不存在，请先注册" };
  if (!isWhitelisted(user.email)) return { error: "账号访问已停用，请联系管理员" };
  if (!user.passwordHash) {
    if (user.role !== "admin") return { error: "这个账号的密码被重设了，去注册页重新设一个" };
    const setup = process.env.HARTA_SETUP_PASSWORD || '';
    if (setup.length < 12 || setup.length > INPUT_LIMITS.password) return { error: "管理员尚未完成安全初始化，请在服务器配置初始化密码" };
    const submitted = crypto.createHash('sha256').update(pwd).digest();
    const expected = crypto.createHash('sha256').update(setup).digest();
    if (!crypto.timingSafeEqual(submitted, expected)) return { error: "初始化密码不正确" };
    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(pwd, salt);
    const data = readAuth();
    const row = data.users.find((u) => u.email.toLowerCase() === user.email.toLowerCase());
    row.salt = salt;
    row.passwordHash = passwordHash;
    writeAuth(data);
    return { user: { email: user.email, role: user.role }, bootstrapped: true };
  }
  const ok = hashPassword(pwd, user.salt) === user.passwordHash;
  if (!ok) return { error: "密码不对" };
  return { user: { email: user.email, role: user.role }, bootstrapped: false };
}

export function register(email, password, activationCode) {
  const clean = normalizeEmail(email);
  const pwd = String(password || "");
  if (clean.length > INPUT_LIMITS.email) return { error: `邮箱最多 ${INPUT_LIMITS.email} 个字符` };
  if (!clean || !clean.includes("@")) return { error: "邮箱格式不对" };
  if (pwd.length < 6) return { error: "密码至少 6 位" };
  if (pwd.length > INPUT_LIMITS.password) return { error: `密码最多 ${INPUT_LIMITS.password} 位` };
  if (clean === ADMIN_EMAIL) return { error: "这个账号直接登录" };
  if (!isWhitelisted(clean)) return { error: "这个邮箱还没开通，找管理员开" };
  const exist = findUser(clean);
  if (exist?.passwordHash) return { error: "已经注册过，请登录" };
  const data = readAuth();
  const activation = data.activations?.[clean];
  const code = String(activationCode || '').trim();
  const submitted = crypto.createHash('sha256').update(code).digest('hex');
  if (!activation || activation.expiresAt <= Date.now() || code.length > 128 || submitted !== activation.hash) return { error: "激活码不正确或已过期，请向管理员领取新的激活码" };
  delete data.activations[clean];
  const salt = crypto.randomBytes(16).toString("hex");
  // 被超管重设过密码的，账号还在，只是没了哈希——在这里重新设上，角色不动
  const row = data.users.find((u) => u.email.toLowerCase() === clean);
  if (row) {
    row.salt = salt;
    row.passwordHash = hashPassword(pwd, salt);
  } else {
    data.users.push({ email: clean, role: "sales", salt, passwordHash: hashPassword(pwd, salt) });
  }
  writeAuth(data);
  return { user: { email: clean, role: row?.role || "sales" } };
}

export function changePassword(email, oldPassword, newPassword) {
  const user = findUser(email);
  if (!user) return { error: "账号不存在" };
  const next = String(newPassword || "");
  if (String(oldPassword || "").length > INPUT_LIMITS.password) return { error: `旧密码最多 ${INPUT_LIMITS.password} 位` };
  if (next.length < 6) return { error: "新密码至少 6 位" };
  if (next.length > INPUT_LIMITS.password) return { error: `新密码最多 ${INPUT_LIMITS.password} 位` };
  if (!user.passwordHash) return { error: "请先完成首次登录" };
  if (hashPassword(String(oldPassword || ""), user.salt) !== user.passwordHash) {
    return { error: "旧密码不对" };
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const data = readAuth();
  const row = data.users.find((u) => u.email.toLowerCase() === user.email.toLowerCase());
  row.salt = salt;
  row.passwordHash = hashPassword(next, salt);
  writeAuth(data);
  destroyUserSessions(email);
  return { ok: true };
}

/* 销售忘了密码，原来是死路：移出名单只删名单不删账号，
 * 再加回来注册那步还是说「已经注册过」，这个号就废了，只能换邮箱。
 * 重设同时撤销全部会话，并签发一次性激活码，由管理员私下交给本人。
 * 工作区是按邮箱存的，客户和历史出档一条都不会丢。 */
export function resetPassword(email) {
  const clean = normalizeEmail(email);
  if (clean === ADMIN_EMAIL) return { error: "管理员的密码得自己改，不走重设" };
  const data = readAuth();
  const row = data.users.find((u) => u.email.toLowerCase() === clean);
  if (!row) return { error: "这个账号还没注册过，不用重设" };
  row.shareEpoch = (row.shareEpoch || 0) + 1;
  delete row.passwordHash;
  delete row.salt;
  const activation = newActivation(data, clean);
  writeAuth(data);
  destroyUserSessions(clean);
  return { ok: true, email: clean, ...activation };
}

export function listUsersPublic() {
  return readAuth().users.map((u) => ({
    email: u.email,
    role: u.role,
    hasPassword: Boolean(u.passwordHash),
  }));
}

export function maskKey(apiKey) {
  if (!apiKey) return "";
  if (apiKey.length <= 8) return "••••";
  return `${apiKey.slice(0, 3)}••••${apiKey.slice(-4)}`;
}

export function workspaceId(email) {
  return crypto.createHash("sha256").update(normalizeEmail(email)).digest("hex").slice(0, 16);
}
