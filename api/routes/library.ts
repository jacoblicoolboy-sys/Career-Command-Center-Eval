import { createCipheriv, createDecipheriv, createHmac, randomUUID, timingSafeEqual, scryptSync } from "node:crypto";
import bcrypt from "bcryptjs";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { getSessionCookieOptions } from "../lib/cookies";
import { storage as platformStorage } from "../lib/storage";

export const LIBRARY_TYPES = ["education", "body", "medical", "vehicle", "other"] as const;
export type LibraryType = (typeof LIBRARY_TYPES)[number];

const COOKIE_NAME = "career_library_sid";
const SESSION_TTL_SECONDS = 15 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT = /\.(pdf|png|jpe?g|webp|doc|docx)$/i;

type Json = Record<string, unknown>;
type LibraryRecord = {
  id: string;
  userId: string;
  type: LibraryType;
  data: Json;
  createdAt: string;
  updatedAt: string;
};
type LibraryAttachment = {
  id: string;
  userId: string;
  recordId: string;
  name: string;
  storageKey: string;
  mimeType: string;
  size: number;
  createdAt: string;
};
type AuthRow = { userId: string; passwordHash: string };

export interface LibraryStore {
  getAuth(userId: string): Promise<AuthRow | null>;
  setAuth(userId: string, passwordHash: string): Promise<void>;
  listRecords(userId: string, type?: LibraryType): Promise<LibraryRecord[]>;
  getRecord(userId: string, id: string): Promise<LibraryRecord | null>;
  upsertRecord(record: LibraryRecord): Promise<void>;
  deleteRecord(userId: string, id: string): Promise<boolean>;
  listAttachments(userId: string, recordId?: string): Promise<LibraryAttachment[]>;
  getAttachment(userId: string, id: string): Promise<LibraryAttachment | null>;
  addAttachment(attachment: LibraryAttachment): Promise<void>;
  deleteAttachment(userId: string, id: string): Promise<LibraryAttachment | null>;
}

type ObjectStorage = {
  put(name: string, bytes: Uint8Array, mimeType: string): Promise<string>;
  sign(key: string, download?: boolean): Promise<string>;
  remove(key: string): Promise<void>;
};

class LibrarySecurityError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 503) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function sessionSecret(): string {
  const secret = process.env.LIBRARY_SESSION_SECRET || process.env.PLATFORM_SESSION_SECRET || process.env.APP_SECRET || "";
  if (!secret || secret.length < 8) throw new LibrarySecurityError("SESSION_SECRET_MISSING", "资料库会话密钥未配置", 503);
  return secret;
}

function encryptionKey(): Buffer {
  const raw = process.env.LIBRARY_ENCRYPTION_KEY || "";
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  try {
    const base64 = Buffer.from(raw, "base64");
    if (raw && base64.length === 32) return base64;
  } catch { /* fall through */ }
  // scrypt fallback is only for local/test convenience; production must provide LIBRARY_ENCRYPTION_KEY.
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return scryptSync("library-test-only-key", "personal-library-v1", 32);
  throw new LibrarySecurityError("LIBRARY_ENCRYPTION_KEY_MISSING", "资料库加密密钥未配置或格式不正确", 503);
}

export function encryptLibraryJson(value: unknown): string {
  const key = encryptionKey();
  const iv = randomUUID().replace(/-/g, "").slice(0, 12);
  const ivBuffer = Buffer.from(iv, "utf8").subarray(0, 12);
  const cipher = createCipheriv("aes-256-gcm", key, ivBuffer);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${ivBuffer.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptLibraryJson<T = Json>(payload: string): T {
  const [version, iv, tag, data] = String(payload || "").split(":");
  if (version !== "v1" || !iv || !tag || !data) throw new LibrarySecurityError("DECRYPT_FAILED", "资料库字段解密失败", 500);
  const key = encryptionKey();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8")) as T;
}

function sign(value: string): string {
  return createHmac("sha256", sessionSecret()).update(value).digest("base64url");
}

export function createLibrarySessionToken(userId: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS, nonce: randomUUID() })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyLibrarySessionToken(token: string | undefined | null, now = Date.now()): { sub: string } | null {
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown; exp?: number };
    if (typeof data.sub !== "string" || typeof data.exp !== "number" || data.exp <= Math.floor(now / 1000)) return null;
    return { sub: data.sub };
  } catch {
    return null;
  }
}

const loginBuckets = new Map<string, { count: number; reset: number; lockedUntil?: number }>();
const revokedLibrarySessions = new Set<string>();
function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
function checkLoginRate(key: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const bucket = loginBuckets.get(key);
  if (bucket?.lockedUntil && bucket.lockedUntil > now) return { allowed: false, retryAfter: Math.ceil((bucket.lockedUntil - now) / 1000) };
  if (!bucket || bucket.reset <= now) {
    loginBuckets.set(key, { count: 0, reset: now + LOGIN_WINDOW_MS });
    return { allowed: true };
  }
  return { allowed: true };
}
function recordFailedLogin(key: string) {
  const now = Date.now();
  const bucket = loginBuckets.get(key) || { count: 0, reset: now + LOGIN_WINDOW_MS };
  bucket.count += 1;
  if (bucket.count >= MAX_LOGIN_ATTEMPTS) bucket.lockedUntil = now + LOGIN_WINDOW_MS;
  loginBuckets.set(key, bucket);
}
function clearLoginFailures(key: string) { loginBuckets.delete(key); }

export class InMemoryLibraryStore implements LibraryStore {
  auth = new Map<string, AuthRow>();
  records = new Map<string, LibraryRecord>();
  attachments = new Map<string, LibraryAttachment>();
  async getAuth(userId: string) { return this.auth.get(userId) || null; }
  async setAuth(userId: string, passwordHash: string) { this.auth.set(userId, { userId, passwordHash }); }
  async listRecords(userId: string, type?: LibraryType) {
    return [...this.records.values()].filter(r => r.userId === userId && (!type || r.type === type)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async getRecord(userId: string, id: string) { const r = this.records.get(id); return r?.userId === userId ? r : null; }
  async upsertRecord(record: LibraryRecord) { this.records.set(record.id, record); }
  async deleteRecord(userId: string, id: string) { const r = await this.getRecord(userId, id); if (!r) return false; this.records.delete(id); return true; }
  async listAttachments(userId: string, recordId?: string) {
    return [...this.attachments.values()].filter(a => a.userId === userId && (!recordId || a.recordId === recordId));
  }
  async getAttachment(userId: string, id: string) { const a = this.attachments.get(id); return a?.userId === userId ? a : null; }
  async addAttachment(attachment: LibraryAttachment) { this.attachments.set(attachment.id, attachment); }
  async deleteAttachment(userId: string, id: string) { const a = await this.getAttachment(userId, id); if (!a) return null; this.attachments.delete(id); return a; }
}

class MysqlLibraryStore implements LibraryStore {
  private ready: Promise<void> | null = null;
  private async db() {
    const { getDb } = await import("../queries/connection");
    const { sql } = await import("drizzle-orm");
    const db = getDb();
    if (!this.ready) {
      this.ready = db.execute(sql`
        CREATE TABLE IF NOT EXISTS library_auth (
          user_id VARCHAR(128) PRIMARY KEY,
          password_hash VARCHAR(255) NOT NULL,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS library_records (
          id VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(128) NOT NULL,
          type VARCHAR(32) NOT NULL,
          payload MEDIUMTEXT NOT NULL,
          created_at VARCHAR(32) NOT NULL,
          updated_at VARCHAR(32) NOT NULL,
          INDEX idx_library_user_type (user_id, type)
        );
        CREATE TABLE IF NOT EXISTS library_attachments (
          id VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(128) NOT NULL,
          record_id VARCHAR(64) NOT NULL,
          name_encrypted TEXT NOT NULL,
          storage_key TEXT NOT NULL,
          mime_type VARCHAR(128) NOT NULL,
          size INT NOT NULL,
          created_at VARCHAR(32) NOT NULL,
          INDEX idx_library_attachment_record (user_id, record_id)
        );
      `).then(() => undefined).catch(err => { this.ready = null; throw err; });
    }
    await this.ready;
    return { db, sql };
  }
  async getAuth(userId: string) {
    const { db, sql } = await this.db();
    const rows = await db.execute(sql`SELECT user_id AS userId, password_hash AS passwordHash FROM library_auth WHERE user_id=${userId}`) as unknown as [AuthRow[]];
    return rows[0]?.[0] || null;
  }
  async setAuth(userId: string, passwordHash: string) {
    const { db, sql } = await this.db();
    await db.execute(sql`INSERT INTO library_auth (user_id,password_hash) VALUES (${userId},${passwordHash}) ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash)`);
  }
  async listRecords(userId: string, type?: LibraryType) {
    const { db, sql } = await this.db();
    const rows = await db.execute(type
      ? sql`SELECT id,user_id AS userId,type,payload,created_at AS createdAt,updated_at AS updatedAt FROM library_records WHERE user_id=${userId} AND type=${type} ORDER BY updated_at DESC`
      : sql`SELECT id,user_id AS userId,type,payload,created_at AS createdAt,updated_at AS updatedAt FROM library_records WHERE user_id=${userId} ORDER BY updated_at DESC`) as unknown as [Array<Omit<LibraryRecord, "data"> & { payload: string }>];
    return (rows[0] || []).map(row => ({ ...row, type: row.type as LibraryType, data: decryptLibraryJson(row.payload) }));
  }
  async getRecord(userId: string, id: string) {
    const all = await this.listRecords(userId);
    return all.find(r => r.id === id) || null;
  }
  async upsertRecord(record: LibraryRecord) {
    const { db, sql } = await this.db();
    const payload = encryptLibraryJson(record.data);
    await db.execute(sql`INSERT INTO library_records (id,user_id,type,payload,created_at,updated_at) VALUES (${record.id},${record.userId},${record.type},${payload},${record.createdAt},${record.updatedAt}) ON DUPLICATE KEY UPDATE type=VALUES(type),payload=VALUES(payload),updated_at=VALUES(updated_at)`);
  }
  async deleteRecord(userId: string, id: string) {
    const existing = await this.getRecord(userId, id);
    if (!existing) return false;
    const { db, sql } = await this.db();
    await db.execute(sql`DELETE FROM library_records WHERE id=${id} AND user_id=${userId}`);
    return true;
  }
  async listAttachments(userId: string, recordId?: string) {
    const { db, sql } = await this.db();
    const rows = await db.execute(recordId
      ? sql`SELECT id,user_id AS userId,record_id AS recordId,name_encrypted AS nameEncrypted,storage_key AS storageKey,mime_type AS mimeType,size,created_at AS createdAt FROM library_attachments WHERE user_id=${userId} AND record_id=${recordId}`
      : sql`SELECT id,user_id AS userId,record_id AS recordId,name_encrypted AS nameEncrypted,storage_key AS storageKey,mime_type AS mimeType,size,created_at AS createdAt FROM library_attachments WHERE user_id=${userId}`) as unknown as [Array<Omit<LibraryAttachment, "name"> & { nameEncrypted: string }>];
    return (rows[0] || []).map(a => ({ ...a, name: decryptLibraryJson<{ name: string }>(a.nameEncrypted).name }));
  }
  async getAttachment(userId: string, id: string) {
    const all = await this.listAttachments(userId);
    return all.find(a => a.id === id) || null;
  }
  async addAttachment(attachment: LibraryAttachment) {
    const { db, sql } = await this.db();
    const nameEncrypted = encryptLibraryJson({ name: attachment.name });
    await db.execute(sql`INSERT INTO library_attachments (id,user_id,record_id,name_encrypted,storage_key,mime_type,size,created_at) VALUES (${attachment.id},${attachment.userId},${attachment.recordId},${nameEncrypted},${attachment.storageKey},${attachment.mimeType},${attachment.size},${attachment.createdAt})`);
  }
  async deleteAttachment(userId: string, id: string) {
    const attachment = await this.getAttachment(userId, id);
    if (!attachment) return null;
    const { db, sql } = await this.db();
    await db.execute(sql`DELETE FROM library_attachments WHERE id=${id} AND user_id=${userId}`);
    return attachment;
  }
}

let store: LibraryStore = new MysqlLibraryStore();
let objectStorage: ObjectStorage = {
  async put(name, bytes, mimeType) {
    const result = await platformStorage.uploadFile({ fileName: `personal-library/${randomUUID()}-${name}`, fileContent: bytes, contentType: mimeType });
    return result.key;
  },
  async sign(key, download) {
    const result = await platformStorage.getPresignedUrl({ key, download });
    return result.url;
  },
  async remove(key) { await platformStorage.deleteFile({ fileKey: key }); },
};

export function __setLibraryStoreForTest(next: LibraryStore | null) { store = next || new InMemoryLibraryStore(); }
export function __setLibraryObjectStorageForTest(next: ObjectStorage | null) {
  objectStorage = next || {
    async put() { throw new Error("storage unavailable"); },
    async sign() { throw new Error("storage unavailable"); },
    async remove() {},
  };
}

export async function requireLibraryUnlock(c: Context, next: () => Promise<void>) {
  const rawToken = getCookie(c, COOKIE_NAME);
  if (rawToken && revokedLibrarySessions.has(rawToken)) {
    return c.json({ error: "资料库已主动锁定，请重新验证", code: "LIBRARY_LOCKED" }, 401);
  }
  const session = verifyLibrarySessionToken(rawToken);
  if (!session) return c.json({ error: "资料库已锁定，请先完成独立访问验证", code: "LIBRARY_LOCKED" }, 401);
  (c as unknown as { set(key: string, value: string): void }).set("libraryUserId", session.sub);
  await next();
}

function libraryUserId(c: Context): string {
  return (c as unknown as { get(key: string): unknown }).get("libraryUserId") as string;
}

export const libraryRoutes = new Hono();
const OWNER_ID = process.env.LIBRARY_OWNER_ID || "owner-local";
const PUBLIC_PATHS = new Set(["/status", "/setup", "/login", "/lock", "/logout"]);

libraryRoutes.use("*", async (c, next) => {
  const path = new URL(c.req.url).pathname.replace(/^\/api\/library/, "") || "/";
  if (PUBLIC_PATHS.has(path)) return next();
  return requireLibraryUnlock(c as never, next);
});

libraryRoutes.get("/status", async c => {
  const auth = await store.getAuth(OWNER_ID).catch(() => null);
  const session = verifyLibrarySessionToken(getCookie(c, COOKIE_NAME));
  c.header("Cache-Control", "no-store");
  return c.json({ configured: Boolean(auth), encryptionConfigured: Boolean(process.env.LIBRARY_ENCRYPTION_KEY || process.env.VITEST), unlocked: Boolean(session), expiresIn: SESSION_TTL_SECONDS });
});

libraryRoutes.post("/setup", async c => {
  const existing = await store.getAuth(OWNER_ID);
  if (existing) return c.json({ error: "访问密码已设置；忘记密码需通过主账号安全重置流程" }, 409);
  const body = await c.req.json().catch(() => ({}));
  const password = String(body.password || "");
  if (password.length < 8 || password.length > 128) return c.json({ error: "密码长度需为 8-128 位" }, 400);
  const hash = await bcrypt.hash(password, 12);
  await store.setAuth(OWNER_ID, hash);
  const token = createLibrarySessionToken(OWNER_ID);
  setCookie(c, COOKIE_NAME, token, { ...getSessionCookieOptions(c.req.raw.headers), maxAge: SESSION_TTL_SECONDS, httpOnly: true, sameSite: "Lax" });
  return c.json({ ok: true, unlocked: true });
});

libraryRoutes.post("/login", async c => {
  const body = await c.req.json().catch(() => ({}));
  const password = String(body.password || "");
  const ip = clientIp(c);
  const rate = checkLoginRate(`library:${ip}:${OWNER_ID}`);
  if (!rate.allowed) return c.json({ error: "尝试次数过多，请稍后再试", retryAfter: rate.retryAfter }, 429);
  const auth = await store.getAuth(OWNER_ID);
  if (!auth) return c.json({ error: "请先设置资料库访问密码", code: "SETUP_REQUIRED" }, 409);
  const ok = await bcrypt.compare(password, auth.passwordHash);
  if (!ok) {
    recordFailedLogin(`library:${ip}:${OWNER_ID}`);
    return c.json({ error: "密码不正确" }, 401);
  }
  clearLoginFailures(`library:${ip}:${OWNER_ID}`);
  const token = createLibrarySessionToken(OWNER_ID);
  setCookie(c, COOKIE_NAME, token, { ...getSessionCookieOptions(c.req.raw.headers), maxAge: SESSION_TTL_SECONDS, httpOnly: true, sameSite: "Lax" });
  return c.json({ ok: true, unlocked: true, expiresIn: SESSION_TTL_SECONDS });
});

function lockResponse(c: Context) {
  const token = getCookie(c, COOKIE_NAME);
  if (token) revokedLibrarySessions.add(token);
  deleteCookie(c, COOKIE_NAME, { path: "/" });
  return c.json({ ok: true, unlocked: false });
}

export function expireLibrarySession(c: Context): void {
  const token = getCookie(c, COOKIE_NAME);
  if (token) revokedLibrarySessions.add(token);
  deleteCookie(c, COOKIE_NAME, { path: "/" });
}

libraryRoutes.post("/lock", c => lockResponse(c));
libraryRoutes.post("/logout", c => lockResponse(c));

function validateType(value: unknown): LibraryType | null {
  return (LIBRARY_TYPES as readonly string[]).includes(String(value)) ? value as LibraryType : null;
}
function validateData(type: LibraryType, data: unknown): Json | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = data as Json;
  const required: Record<LibraryType, string> = { education: "school", body: "measuredAt", medical: "name", vehicle: "name", other: "title" };
  if (!String(value[required[type]] || "").trim()) return null;
  return value;
}

libraryRoutes.get("/records", async c => {
  const userId = libraryUserId(c);
  const type = c.req.query("type") ? validateType(c.req.query("type")) : undefined;
  if (c.req.query("type") && !type) return c.json({ error: "未知资料类型" }, 400);
  const records = await store.listRecords(userId, type || undefined);
  const attachments = await store.listAttachments(userId);
  return c.json({ records: records.map(r => ({ ...r, attachments: attachments.filter(a => a.recordId === r.id) })) });
});

libraryRoutes.post("/records", async c => {
  const userId = libraryUserId(c);
  const body = await c.req.json().catch(() => null) as { type?: unknown; data?: unknown } | null;
  const type = validateType(body?.type);
  const data = validateData(type as LibraryType, body?.data);
  if (!type || !data) return c.json({ error: "资料类型或必填字段不完整" }, 400);
  const now = new Date().toISOString();
  const record: LibraryRecord = { id: `lib_${randomUUID().replace(/-/g, "")}`, userId, type, data, createdAt: now, updatedAt: now };
  await store.upsertRecord(record);
  return c.json({ record });
});

libraryRoutes.put("/records/:id", async c => {
  const userId = libraryUserId(c);
  const existing = await store.getRecord(userId, c.req.param("id"));
  if (!existing) return c.json({ error: "资料不存在或无权访问" }, 404);
  const body = await c.req.json().catch(() => null) as { data?: unknown } | null;
  const data = validateData(existing.type, body?.data);
  if (!data) return c.json({ error: "必填字段不完整" }, 400);
  const updated = { ...existing, data, updatedAt: new Date().toISOString() };
  await store.upsertRecord(updated);
  return c.json({ record: updated });
});

libraryRoutes.delete("/records/:id", async c => {
  const userId = libraryUserId(c);
  const existing = await store.getRecord(userId, c.req.param("id"));
  if (!existing) return c.json({ error: "资料不存在或无权访问" }, 404);
  const attachments = await store.listAttachments(userId, existing.id);
  for (const attachment of attachments) {
    await objectStorage.remove(attachment.storageKey).catch(() => undefined);
    await store.deleteAttachment(userId, attachment.id);
  }
  await store.deleteRecord(userId, existing.id);
  return c.json({ ok: true });
});

libraryRoutes.post("/attachments", async c => {
  const userId = libraryUserId(c);
  const form = await c.req.parseBody();
  const recordId = String(form.recordId || "");
  const record = await store.getRecord(userId, recordId);
  if (!record) return c.json({ error: "请先保存资料记录再上传附件，或记录不存在" }, 404);
  const file = form.file;
  if (!(file instanceof File)) return c.json({ error: "缺少上传文件" }, 400);
  if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ error: "附件不能超过 10MB" }, 413);
  if (!ALLOWED_ATTACHMENT.test(file.name)) return c.json({ error: "仅支持 PDF、图片、Word 文档" }, 415);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const storageKey = await objectStorage.put(file.name, bytes, file.type || "application/octet-stream");
  const attachment: LibraryAttachment = {
    id: `att_${randomUUID().replace(/-/g, "")}`, userId, recordId, name: file.name.slice(0, 180), storageKey,
    mimeType: file.type || "application/octet-stream", size: file.size, createdAt: new Date().toISOString(),
  };
  await store.addAttachment(attachment);
  return c.json({ attachment });
});

libraryRoutes.get("/attachments/:id/download", async c => {
  const userId = libraryUserId(c);
  const attachment = await store.getAttachment(userId, c.req.param("id"));
  if (!attachment) return c.json({ error: "附件不存在或无权访问" }, 404);
  const url = await objectStorage.sign(attachment.storageKey, true);
  return c.redirect(url, 302);
});

libraryRoutes.delete("/attachments/:id", async c => {
  const userId = libraryUserId(c);
  const attachment = await store.deleteAttachment(userId, c.req.param("id"));
  if (!attachment) return c.json({ error: "附件不存在或无权访问" }, 404);
  await objectStorage.remove(attachment.storageKey).catch(() => undefined);
  return c.json({ ok: true });
});

function minimizeForAi(type: LibraryType, data: Json): Json {
  const pick = (keys: string[]) => Object.fromEntries(keys.filter(k => data[k] !== undefined && data[k] !== "").map(k => [k, data[k]]));
  const fields: Record<LibraryType, string[]> = {
    education: ["school", "major", "degree", "startDate", "endDate", "note"],
    body: ["heightCm", "weightKg", "measuredAt", "note"],
    medical: ["name", "examDate", "institution", "note", "indicators"],
    vehicle: ["name", "purchaseDate", "insuranceDate", "inspectionDate", "note"],
    other: ["title", "category", "note"],
  };
  return { type, ...pick(fields[type]) };
}

libraryRoutes.post("/ai/suggest", async c => {
  const userId = libraryUserId(c);
  const body = await c.req.json().catch(() => null) as { type?: unknown; recordIds?: unknown } | null;
  const type = validateType(body?.type);
  if (!type) return c.json({ error: "请选择有效的资料分类" }, 400);
  const ids = Array.isArray(body?.recordIds) ? body!.recordIds!.map(String).slice(0, 5) : [];
  if (!ids.length) return c.json({ error: "请主动选择一份资料或一组身体历史记录" }, 400);
  const all = await store.listRecords(userId, type);
  const selected = all.filter(r => ids.includes(r.id));
  if (!selected.length) return c.json({ error: "所选资料不存在或无权访问" }, 404);
  const minimized = selected.map(r => minimizeForAi(type, r.data));
  const apiKey = process.env.SILICONFLOW_API_KEY || process.env.AI_API_KEY || "";
  const baseUrl = (process.env.AI_BASE_URL || "https://api.siliconflow.cn/v1").replace(/\/+$/, "");
  const model = process.env.NOTEPAD_AI_MODEL || "Qwen/Qwen2.5-7B-Instruct";
  if (!apiKey) return c.json({ error: "AI 模型未配置；资料查看和编辑不受影响" }, 503);
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model, temperature: 0.2, stream: false,
      messages: [
        { role: "system", content: "你是个人资料库整理助手。只处理用户明确选择的最小化字段，输出简短整理、关注项和不超过三条建议。体检内容只能提示关注项并建议咨询专业医生，不作确定性诊断；不要索要或输出身份证、手机号、详细地址。" },
        { role: "user", content: JSON.stringify({ type, records: minimized }) },
      ],
    }),
  });
  if (!response.ok) return c.json({ error: `AI 服务返回 ${response.status}` }, 502);
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const suggestion = String(payload.choices?.[0]?.message?.content || "").trim();
  if (!suggestion) return c.json({ error: "AI 未返回有效建议" }, 502);
  return c.json({ suggestion, disclaimer: "AI 输出仅为信息整理和一般性建议，不构成诊断。", sentFields: minimized });
});
