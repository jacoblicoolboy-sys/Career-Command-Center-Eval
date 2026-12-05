import { createHmac, timingSafeEqual } from "node:crypto";
import { Hono, type Context, type Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import bcrypt from "bcryptjs";
import {
  LIBRARY_CATEGORIES,
  MemoryLibraryRepository,
  decodeLibraryPayload,
  newLibraryId,
  type LibraryAttachment,
  type LibraryCategory,
  type LibraryRecord,
  type LibraryRepository,
} from "../lib/personalLibraryStore";

const COOKIE_NAME = "personal_library_sid";
const SESSION_SECONDS = 15 * 60;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;

export interface LibraryAttachmentStorage {
  uploadFile(input: { fileContent: Uint8Array; fileName: string; contentType: string }): Promise<{ key: string }>;
  getPresignedUrl(input: { key: string; download?: boolean }): Promise<{ url: string }>;
  deleteFile(input: { fileKey: string }): Promise<boolean | void>;
}

export interface LibraryAiResult {
  advice: string;
}

export interface CreateLibraryRoutesOptions {
  repository?: LibraryRepository;
  attachmentStorage?: LibraryAttachmentStorage;
  storage?: LibraryAttachmentStorage;
  sessionSecret?: string;
  userId?: string;
  now?: () => number;
  aiComplete?: (input: { category: LibraryCategory; records: Array<Record<string, unknown>>; signal?: AbortSignal }) => Promise<string>;
}

type LoginBucket = { failures: number; lockedUntil: number; resetAt: number };

function jsonError(message: string, status = 400, code?: string) {
  return { error: message, code, status };
}

function sanitizeFileName(name: string): string {
  return String(name || "attachment").replace(/[^\w.\-\u4e00-\u9fa5]+/g, "_").slice(0, 120);
}

function sessionSecret(options: CreateLibraryRoutesOptions): string {
  const secret = options.sessionSecret || process.env.PERSONAL_LIBRARY_SESSION_SECRET || process.env.APP_SECRET || process.env.PLATFORM_SESSION_SECRET || "";
  if (!secret) throw new Error("PERSONAL_LIBRARY_SESSION_SECRET 或 APP_SECRET 未配置");
  return secret;
}

function signSession(userId: string, secret: string, now: number): string {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(now / 1000) + SESSION_SECONDS, nonce: newLibraryId("s") })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifySession(token: string | undefined, secret: string, now: number): { sub: string } | null {
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const actual = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actual.length !== expectedBuffer.length || !timingSafeEqual(actual, expectedBuffer)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: string; exp?: number };
    if (!data.sub || typeof data.exp !== "number" || data.exp <= Math.floor(now / 1000)) return null;
    return { sub: data.sub };
  } catch {
    return null;
  }
}

function clientIp(c: Context): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function isCategory(value: unknown): value is LibraryCategory {
  return typeof value === "string" && (LIBRARY_CATEGORIES as string[]).includes(value);
}

function normalizeFields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null && !(typeof v === "string" && !v.trim()))
    .slice(0, 80);
  return Object.fromEntries(entries.map(([k, v]) => [k.slice(0, 80), typeof v === "string" ? v.slice(0, 5000) : v]));
}

function publicRecord(record: LibraryRecord): LibraryRecord {
  return { ...record, userId: undefined as unknown as string };
}

const SENSITIVE_KEY_PATTERN = /(name|姓名|身份证|idcard|phone|mobile|手机|电话|address|地址|email|邮箱|birth|生日)/i;

export function minimizeLibraryRecords(records: LibraryRecord[]): Array<Record<string, unknown>> {
  return records.map((record) => {
    const fields = Object.fromEntries(Object.entries(record.fields).filter(([key]) => !SENSITIVE_KEY_PATTERN.test(key)));
    return { category: record.category, title: record.title, fields, measuredAt: record.fields.measuredAt ?? record.fields.checkDate ?? record.fields.purchaseDate ?? null };
  });
}

async function defaultAiComplete(input: { category: LibraryCategory; records: Array<Record<string, unknown>> }): Promise<string> {
  const apiKey = process.env.SILICONFLOW_API_KEY || process.env.AI_API_KEY || "";
  const baseUrl = (process.env.AI_BASE_URL || "https://api.siliconflow.cn/v1").replace(/\/+$/, "");
  const model = process.env.NOTEPAD_AI_MODEL || process.env.AI_MODEL || "Qwen/Qwen2.5-7B-Instruct";
  if (!apiKey) throw new Error("AI 模型未配置 API Key");
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: "你是个人资料库整理助手。只基于用户选择的资料给出简短整理、关注项和一般建议；体检内容不得作确定性诊断，并提示必要时咨询专业医生。" },
        { role: "user", content: JSON.stringify({ category: input.category, selected: input.records }) },
      ],
    }),
  });
  if (!response.ok) throw new Error(`AI 服务返回 ${response.status}`);
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI 返回为空");
  return content;
}

export function createPersonalLibraryRoutes(options: CreateLibraryRoutesOptions = {}) {
  const app = new Hono();
  const repository = options.repository ?? new MemoryLibraryRepository();
  const storage = options.attachmentStorage ?? options.storage;
  const userId = options.userId ?? "owner";
  const now = options.now ?? Date.now;
  const loginBuckets = new Map<string, LoginBucket>();

  function cookieSecret() { return sessionSecret(options); }
  function setUnlockCookie(c: Context) {
    const secure = process.env.PERSONAL_LIBRARY_COOKIE_SECURE
      ? process.env.PERSONAL_LIBRARY_COOKIE_SECURE === "true"
      : process.env.NODE_ENV === "production";
    setCookie(c, COOKIE_NAME, signSession(userId, cookieSecret(), now()), {
      httpOnly: true,
      sameSite: "Lax",
      secure,
      path: "/",
      maxAge: SESSION_SECONDS,
    });
  }
  function unlocked(c: Context): boolean {
    const token = getCookie(c, COOKIE_NAME);
    const session = verifySession(token, cookieSecret(), now());
    return Boolean(session && session.sub === userId);
  }
  async function requireUnlock(c: Context, next: Next) {
    if (!unlocked(c)) return c.json(jsonError("资料库已锁定，请先输入访问密码", 401, "LIBRARY_LOCKED"), 401);
    await next();
  }
  function rateLimit(ip: string): { allowed: boolean; retryAfter?: number } {
    const t = now();
    const bucket = loginBuckets.get(ip);
    if (!bucket || bucket.resetAt <= t) {
      loginBuckets.set(ip, { failures: 0, lockedUntil: 0, resetAt: t + LOGIN_WINDOW_MS });
      return { allowed: true };
    }
    if (bucket.lockedUntil > t) return { allowed: false, retryAfter: Math.ceil((bucket.lockedUntil - t) / 1000) };
    return { allowed: true };
  }
  function recordFailure(ip: string) {
    const t = now();
    const bucket = loginBuckets.get(ip) ?? { failures: 0, lockedUntil: 0, resetAt: t + LOGIN_WINDOW_MS };
    bucket.failures += 1;
    if (bucket.failures >= LOGIN_MAX_FAILURES) bucket.lockedUntil = t + LOGIN_WINDOW_MS;
    loginBuckets.set(ip, bucket);
  }
  function clearFailures(ip: string) { loginBuckets.delete(ip); }

  async function loadRecords(): Promise<LibraryRecord[]> {
    const row = await repository.getUser(userId);
    if (!row) return [];
    return decodeLibraryPayload(row).records.filter((record) => record.userId === userId);
  }
  async function saveRecords(records: LibraryRecord[]) {
    await repository.savePayload(userId, { records });
  }

  function findAttachment(records: LibraryRecord[], attachmentId: string): { record: LibraryRecord; attachment: LibraryAttachment } | null {
    for (const record of records) {
      const attachment = record.attachments.find((item) => item.id === attachmentId);
      if (attachment) return { record, attachment };
    }
    return null;
  }
  app.get("/auth/session", async (c) => {
    const row = await repository.getUser(userId).catch(() => null);
    return c.json({ configured: Boolean(row?.passwordHash), unlocked: unlocked(c), maxAgeSeconds: SESSION_SECONDS });
  });

  app.post("/auth/setup", async (c) => {
    const row = await repository.getUser(userId);
    if (row?.passwordHash) return c.json(jsonError("访问密码已设置，请直接解锁", 409, "ALREADY_CONFIGURED"), 409);
    const body = await c.req.json().catch(() => ({})) as { password?: unknown };
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 8) return c.json(jsonError("访问密码至少需要 8 位", 400, "WEAK_PASSWORD"), 400);
    const hash = await bcrypt.hash(password, 12);
    await repository.upsertAuth(userId, hash);
    setUnlockCookie(c);
    return c.json({ ok: true, unlocked: true });
  });

  app.post("/auth/unlock", async (c) => {
    const ip = clientIp(c);
    const limit = rateLimit(ip);
    if (!limit.allowed) return c.json(jsonError(`尝试次数过多，请 ${limit.retryAfter} 秒后重试`, 429, "RATE_LIMITED"), 429);
    const body = await c.req.json().catch(() => ({})) as { password?: unknown };
    const password = typeof body.password === "string" ? body.password : "";
    const row = await repository.getUser(userId);
    if (!row?.passwordHash) return c.json(jsonError("请先设置访问密码", 404, "NOT_CONFIGURED"), 404);
    const ok = await bcrypt.compare(password, row.passwordHash);
    if (!ok) {
      recordFailure(ip);
      return c.json(jsonError("访问密码不正确", 401, "BAD_PASSWORD"), 401);
    }
    clearFailures(ip);
    setUnlockCookie(c);
    return c.json({ ok: true, unlocked: true });
  });

  app.post("/auth/lock", (c) => {
    deleteCookie(c, COOKIE_NAME, { path: "/" });
    return c.json({ ok: true, unlocked: false });
  });

  app.use("/records", requireUnlock);
  app.use("/records/*", requireUnlock);
  app.use("/attachments/*", requireUnlock);
  app.use("/ai-advice", requireUnlock);

  app.get("/records", async (c) => {
    const category = c.req.query("category");
    if (category && !isCategory(category)) return c.json(jsonError("资料分类不合法"), 400);
    const records = await loadRecords();
    const filtered = category ? records.filter((record) => record.category === category) : records;
    return c.json({ records: filtered.map(publicRecord) });
  });

  app.post("/records", async (c) => {
    const body = await c.req.json().catch(() => null) as Partial<LibraryRecord> | null;
    if (!body || !isCategory(body.category)) return c.json(jsonError("请选择有效资料分类"), 400);
    const title = String(body.title || "").trim().slice(0, 120);
    if (!title) return c.json(jsonError("标题不能为空"), 400);
    const nowIso = new Date(now()).toISOString();
    const record: LibraryRecord = {
      id: newLibraryId("rec"),
      userId,
      category: body.category,
      title,
      fields: normalizeFields(body.fields),
      attachments: Array.isArray(body.attachments) ? body.attachments.slice(0, 20) as LibraryAttachment[] : [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const records = await loadRecords();
    records.unshift(record);
    await saveRecords(records);
    return c.json({ record: publicRecord(record) }, 201);
  });

  app.patch("/records/:id", async (c) => {
    const body = await c.req.json().catch(() => null) as Partial<LibraryRecord> | null;
    const records = await loadRecords();
    const record = records.find((item) => item.id === c.req.param("id"));
    if (!record) return c.json(jsonError("资料不存在", 404, "NOT_FOUND"), 404);
    if (body?.category !== undefined) {
      if (!isCategory(body.category)) return c.json(jsonError("资料分类不合法"), 400);
      record.category = body.category;
    }
    if (body?.title !== undefined) {
      const title = String(body.title).trim().slice(0, 120);
      if (!title) return c.json(jsonError("标题不能为空"), 400);
      record.title = title;
    }
    if (body?.fields !== undefined) record.fields = normalizeFields(body.fields);
    if (Array.isArray(body?.attachments)) record.attachments = body.attachments.slice(0, 20) as LibraryAttachment[];
    record.updatedAt = new Date(now()).toISOString();
    await saveRecords(records);
    return c.json({ record: publicRecord(record) });
  });

  app.delete("/records/:id", async (c) => {
    const records = await loadRecords();
    const index = records.findIndex((item) => item.id === c.req.param("id"));
    if (index < 0) return c.json(jsonError("资料不存在", 404, "NOT_FOUND"), 404);
    const [removed] = records.splice(index, 1);
    if (storage) {
      await Promise.allSettled(removed.attachments.map((attachment) => storage.deleteFile({ fileKey: attachment.storageKey })));
    }
    await saveRecords(records);
    return c.json({ ok: true });
  });

  app.post("/attachments", async (c) => {
    if (!storage) return c.json(jsonError("对象存储未配置；未假装上传成功", 503, "STORAGE_NOT_CONFIGURED"), 503);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return c.json(jsonError("请选择 file 附件"), 400);
    if (file.size > MAX_ATTACHMENT_BYTES) return c.json(jsonError("附件不能超过 10MB"), 413);
    if (!ALLOWED_ATTACHMENT_TYPES.has(file.type)) return c.json(jsonError("仅支持 PDF、PNG、JPEG、WebP 附件"), 415);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const safeName = sanitizeFileName(file.name);
    const storageKey = `personal-library/${userId}/${newLibraryId("file")}-${safeName}`;
    const uploaded = await storage.uploadFile({ fileContent: bytes, fileName: storageKey, contentType: file.type });
    const attachment: LibraryAttachment = { id: newLibraryId("att"), name: safeName, contentType: file.type, size: file.size, storageKey: uploaded.key, uploadedAt: new Date(now()).toISOString() };
    if (!form) return c.json(jsonError("附件表单解析失败"), 400);
    const recordId = String(form.get("recordId") || "");
    if (recordId) {
      const records = await loadRecords();
      const record = records.find((item) => item.id === recordId);
      if (record) {
        record.attachments.push(attachment);
        record.updatedAt = new Date(now()).toISOString();
        await saveRecords(records);
      }
    }
    return c.json({ attachment }, 201);
  });

  app.get("/attachments/:id/url", async (c) => {
    if (!storage) return c.json(jsonError("对象存储未配置", 503), 503);
    const records = await loadRecords();
    const found = findAttachment(records, c.req.param("id"));
    if (!found) return c.json(jsonError("附件不存在或无权访问", 404), 404);
    const result = await storage.getPresignedUrl({ key: found.attachment.storageKey, download: true });
    return c.json({ url: result.url, expiresIn: 300 });
  });

  app.get("/attachments/:id/download", async (c) => {
    if (!storage) return c.json(jsonError("对象存储未配置", 503), 503);
    const records = await loadRecords();
    const found = findAttachment(records, c.req.param("id"));
    if (!found) return c.json(jsonError("附件不存在或无权访问", 404), 404);
    const result = await storage.getPresignedUrl({ key: found.attachment.storageKey, download: true });
    return c.redirect(result.url, 302);
  });

  app.post("/ai-advice", async (c) => {
    const body = await c.req.json().catch(() => null) as { category?: unknown; recordIds?: unknown } | null;
    if (!body || !isCategory(body.category)) return c.json(jsonError("请选择资料分类"), 400);
    const ids = Array.isArray(body.recordIds) ? body.recordIds.map(String).slice(0, 10) : [];
    if (!ids.length) return c.json(jsonError("请至少选择一份资料"), 400);
    const records = (await loadRecords()).filter((record) => record.category === body.category && ids.includes(record.id));
    if (!records.length) return c.json(jsonError("未找到已选择且属于当前资料库的资料", 404), 404);
    const aiComplete = options.aiComplete ?? defaultAiComplete;
    const minimizedRecords = minimizeLibraryRecords(records);
    try {
      const advice = await aiComplete({ category: body.category, records: minimizedRecords });
      return c.json({ advice, selectedCount: records.length, minimizedFields: true });
    } catch (error) {
      return c.json(jsonError(error instanceof Error ? error.message : "AI 建议生成失败", 502, "AI_FAILED"), 502);
    }
  });

  return app;
}

export const personalLibraryRoutes = createPersonalLibraryRoutes();
