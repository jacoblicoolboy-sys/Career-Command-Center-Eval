import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { HttpBindings } from "@hono/node-server";
import { Hono, type Context, type Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { env } from "../lib/env";
import { getSessionCookieOptions } from "../lib/cookies";
import { PROFILE_UNLOCK_COOKIE } from "../lib/profileSecurity";

const COOKIE_NAME = "career_platform_sid";
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

type LoginBucket = { count: number; reset: number };
const loginBuckets = new Map<string, LoginBucket>();

function sessionSecret(): string {
  return env.platformSessionSecret || env.appSecret;
}

function sign(value: string): string {
  return createHmac("sha256", sessionSecret()).update(value).digest("base64url");
}

function equalSecret(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export function createPlatformSession(nowMs = Date.now()): string {
  if (!sessionSecret()) throw new Error("PLATFORM_SESSION_SECRET 或 APP_SECRET 未配置");
  const payload = Buffer.from(JSON.stringify({
    exp: Math.floor(nowMs / 1000) + SESSION_MAX_AGE_SECONDS,
    nonce: randomUUID(),
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyPlatformSession(token: string | undefined, nowMs = Date.now()): boolean {
  if (!token || !sessionSecret()) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return false;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof data.exp === "number" && data.exp > Math.floor(nowMs / 1000);
  } catch {
    return false;
  }
}

export function safeNextPath(value: unknown): string {
  const path = typeof value === "string" ? value : "";
  if (!path || path.length > 2000 || !path.startsWith("/") || path.startsWith("//")) return "/";
  if (path.includes("\\") || /[\r\n]/.test(path) || path === "/login" || path.startsWith("/login?")) return "/";
  return path;
}

function clientIp(c: Context): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function allowLogin(key: string): boolean {
  const now = Date.now();
  const bucket = loginBuckets.get(key);
  if (!bucket || bucket.reset <= now) {
    loginBuckets.set(key, { count: 1, reset: now + LOGIN_WINDOW_MS });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= LOGIN_MAX_ATTEMPTS;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char] || char);
}

function loginHtml(next: string, error = ""): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>密码登录 · 职业作战指挥台</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#101419;color:#e8edf2;font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif}.card{width:100%;max-width:400px;border:1px solid #2b3540;background:#171d24;padding:32px;border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.28)}.mark{width:42px;height:42px;display:grid;place-items:center;border:1px solid #2f7f73;border-radius:11px;color:#72c7b7;font-size:20px;font-weight:700;margin-bottom:22px}h1{font-size:23px;margin:0 0 8px}p{color:#96a3af;line-height:1.7;font-size:14px;margin:0 0 24px}label{display:block;color:#b9c4cd;font-size:13px;margin-bottom:8px}input{width:100%;height:46px;border:1px solid #34414d;border-radius:9px;background:#10161c;color:#f3f6f8;padding:0 13px;font-size:16px;outline:none}input:focus{border-color:#58a896;box-shadow:0 0 0 3px rgba(88,168,150,.14)}button{width:100%;height:46px;margin-top:16px;border:0;border-radius:9px;background:#66b7a5;color:#0d1a17;font-weight:700;font-size:15px;cursor:pointer}button:hover{background:#79c6b5}.error{padding:10px 12px;margin-bottom:16px;border:1px solid #75483f;background:#2b1d1b;color:#efad9d;border-radius:8px;font-size:13px;line-height:1.6}.foot{text-align:center;color:#65737f;font-size:12px;margin:20px 0 0}
</style>
</head>
<body>
<main class="card">
<div class="mark" aria-hidden="true">C</div>
<h1>职业作战指挥台</h1>
<p>这是私人工作台，请输入访问密码后继续。</p>
${error ? `<div class="error" role="alert">${escapeHtml(error)}</div>` : ""}
<form method="post" action="/login">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<label for="password">访问密码</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
<button type="submit">进入工作台</button>
</form>
<p class="foot">登录状态在当前浏览器内保持 7 天</p>
</main>
</body>
</html>`;
}

function loginResponse(c: Context, next: string, error = "", status: 200 | 401 | 429 | 503 = 200) {
  return c.html(loginHtml(next, error), status, { "Cache-Control": "no-store" });
}

export const platformAuthRoutes = new Hono();

platformAuthRoutes.get("/login", (c) => {
  const next = safeNextPath(c.req.query("next"));
  if (!env.platformPassword) return c.redirect(next, 302);
  if (verifyPlatformSession(getCookie(c, COOKIE_NAME))) return c.redirect(next, 302);
  return loginResponse(c, next);
});

platformAuthRoutes.post("/login", async (c) => {
  const body = await c.req.parseBody();
  const next = safeNextPath(body.next);
  if (!env.platformPassword) return loginResponse(c, next, "服务端还未配置 PLATFORM_PASSWORD，请先在环境变量中设置访问密码。", 503);
  if (!sessionSecret()) return loginResponse(c, next, "服务端还未配置 PLATFORM_SESSION_SECRET 或 APP_SECRET。", 503);
  const ip = clientIp(c);
  if (!allowLogin(ip)) return loginResponse(c, next, "尝试次数过多，请 5 分钟后再试。", 429);
  const password = typeof body.password === "string" ? body.password : "";
  if (!equalSecret(password, env.platformPassword)) {
    return loginResponse(c, next, "密码不正确，请重试。", 401);
  }
  loginBuckets.delete(ip);
  // 与 Kimi 登录会话保持一致：非 localhost 环境必须 SameSite=None + Secure，
  // 否则在 Kimi 预览 iframe 等跨站场景下 Cookie 会被浏览器拦截，导致登录后反复跳回密码页。
  setCookie(c, COOKIE_NAME, createPlatformSession(), {
    ...getSessionCookieOptions(c.req.raw.headers),
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  c.header("Cache-Control", "no-store");
  return c.redirect(next, 303);
});

platformAuthRoutes.post("/logout", (c) => {
  deleteCookie(c, COOKIE_NAME, { path: "/" });
  deleteCookie(c, PROFILE_UNLOCK_COOKIE, { path: "/" });
  c.header("Cache-Control", "no-store");
  return c.redirect(env.platformPassword ? "/login" : "/", 303);
});

// JSON 登录接口：供前端 Login 页使用。预览环境可能由静态服务器托管所有非 /api 路径，
// 此时服务端渲染的 GET /login 不可达，必须提供 /api 通道，否则前端会陷入跳转死循环。
platformAuthRoutes.post("/api/platform-auth/login", async (c) => {
  c.header("Cache-Control", "no-store");
  if (!env.platformPassword) return c.json({ ok: true, enabled: false });
  if (!sessionSecret()) return c.json({ ok: false, error: "服务端未配置会话密钥" }, 503);
  const ip = clientIp(c);
  if (!allowLogin(ip)) return c.json({ ok: false, error: "尝试次数过多，请 5 分钟后再试" }, 429);
  let password = "";
  try {
    const body = await c.req.json() as { password?: unknown };
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return c.json({ ok: false, error: "请求格式不正确" }, 400);
  }
  if (!equalSecret(password, env.platformPassword)) {
    return c.json({ ok: false, error: "密码不正确，请重试" }, 401);
  }
  loginBuckets.delete(ip);
  setCookie(c, COOKIE_NAME, createPlatformSession(), {
    ...getSessionCookieOptions(c.req.raw.headers),
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return c.json({ ok: true });
});

platformAuthRoutes.get("/api/platform-auth/session", (c) => {
  c.header("Cache-Control", "no-store");
  const enabled = Boolean(env.platformPassword);
  return c.json({
    enabled,
    authenticated: !enabled || verifyPlatformSession(getCookie(c, COOKIE_NAME)),
  });
});

export async function requirePlatformAuth(c: Context<{ Bindings: HttpBindings }>, next: Next) {
  // 未配置密码时不改变既有网站的访问方式，避免升级后立即锁死。
  if (!env.platformPassword) {
    await next();
    return;
  }
  if (verifyPlatformSession(getCookie(c, COOKIE_NAME))) {
    await next();
    return;
  }
  c.header("Cache-Control", "no-store");
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "请先输入平台访问密码", loginUrl: "/login" }, 401);
  }
  const url = new URL(c.req.url);
  const nextPath = safeNextPath(`${url.pathname}${url.search}`);
  return c.redirect(`/login?next=${encodeURIComponent(nextPath)}`, 302);
}
