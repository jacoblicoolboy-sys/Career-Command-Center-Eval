import bcrypt from "bcryptjs";
import { createCipheriv, createDecipheriv, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "../queries/connection";

export const LIBRARY_KINDS = ["education", "body", "medical", "vehicle", "other"] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

export type LibraryAttachment = {
  id: string;
  recordId: string;
  userId: string;
  originalName: string;
  storageKey: string;
  mimeType: string;
  size: number;
  createdAt: string;
};

export type LibraryRecord = {
  id: string;
  userId: string;
  kind: LibraryKind;
  title: string;
  recordDate: string;
  payload: Record<string, unknown>;
  attachments: LibraryAttachment[];
  createdAt: string;
  updatedAt: string;
};

export type LibraryAuth = {
  userId: string;
  passwordHash: string;
  failedCount: number;
  lockedUntil: number | null;
  createdAt: string;
  updatedAt: string;
};

export interface LibraryRepository {
  getAuth(userId: string): Promise<LibraryAuth | null>;
  upsertAuth(auth: LibraryAuth): Promise<void>;
  listRecords(userId: string, kind?: LibraryKind): Promise<LibraryRecord[]>;
  getRecord(id: string, userId: string): Promise<LibraryRecord | null>;
  createRecord(record: LibraryRecord): Promise<LibraryRecord>;
  updateRecord(record: LibraryRecord): Promise<LibraryRecord>;
  deleteRecord(id: string, userId: string): Promise<LibraryRecord | null>;
  addAttachment(attachment: LibraryAttachment): Promise<LibraryAttachment>;
  getAttachment(id: string, userId: string): Promise<LibraryAttachment | null>;
  deleteAttachment(id: string, userId: string): Promise<LibraryAttachment | null>;
}

const FIELD_KEYS: Record<LibraryKind, string[]> = {
  education: ["school", "major", "degree", "educationLevel", "startDate", "endDate", "note"],
  body: ["heightCm", "weightKg", "measuredAt", "note"],
  medical: ["reportName", "examDate", "organization", "note"],
  vehicle: ["model", "purchaseDate", "insuranceDate", "inspectionDate", "note"],
  other: ["title", "category", "body", "note"],
};

export function isLibraryKind(value: unknown): value is LibraryKind {
  return typeof value === "string" && (LIBRARY_KINDS as readonly string[]).includes(value);
}

function clean(value: unknown, max = 4000): string {
  // eslint-disable-next-line no-control-regex
  return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
}

export function validateLibraryPayload(kind: LibraryKind, input: unknown) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const fields: Record<string, string> = {};
  for (const key of FIELD_KEYS[kind]) fields[key] = clean(source[key], key === "note" || key === "body" ? 8000 : 300);

  let title = "";
  let recordDate = "";
  if (kind === "education") {
    title = [fields.school || "教育信息", fields.major || fields.degree || fields.educationLevel].filter(Boolean).join(" · ");
    recordDate = fields.endDate || fields.startDate;
  } else if (kind === "body") {
    recordDate = fields.measuredAt;
    title = `身体信息 · ${recordDate || "未填日期"}`;
  } else if (kind === "medical") {
    title = fields.reportName || "体检报告";
    recordDate = fields.examDate;
  } else if (kind === "vehicle") {
    title = fields.model || "车辆信息";
    recordDate = fields.inspectionDate || fields.purchaseDate;
  } else {
    title = fields.title || fields.category || "其他资料";
    recordDate = "";
  }
  if (!title.trim()) throw new Error("资料标题或必要字段不能为空");
  return { title: title.slice(0, 160), recordDate: clean(recordDate, 40), fields };
}

export function minimizeForAi(records: LibraryRecord[], kind: LibraryKind) {
  const allowed = new Set(FIELD_KEYS[kind]);
  return records.map(record => ({
    kind: record.kind,
    title: record.title,
    recordDate: record.recordDate,
    fields: Object.fromEntries(Object.entries(record.payload).filter(([key, value]) => allowed.has(key) && value)),
  }));
}

export class AesGcmCipher {
  private readonly key: Buffer;
  constructor(rawKey?: string) {
    const configured = rawKey || process.env.PERSONAL_LIBRARY_ENCRYPTION_KEY || "";
    if (!configured) {
      if (process.env.NODE_ENV === "production") throw new Error("PERSONAL_LIBRARY_ENCRYPTION_KEY 缺失，资料加密安全失败");
      const fallback = process.env.PERSONAL_LIBRARY_DEV_KEY || process.env.APP_SECRET || process.env.PLATFORM_SESSION_SECRET || "eval-local-dev-only-key-change-me";
      this.key = createHmac("sha256", fallback).digest();
    } else {
      const base64 = /^[A-Za-z0-9+/]+={0,2}$/.test(configured) ? Buffer.from(configured, "base64") : Buffer.from(configured, "utf8");
      this.key = base64.length === 32 ? base64 : createHmac("sha256", configured).digest();
    }
  }

  encryptJson(value: unknown): string {
    const iv = randomUUID().replace(/-/g, "").slice(0, 12);
    const ivBuffer = Buffer.from(iv, "utf8").slice(0, 12);
    const cipher = createCipheriv("aes-256-gcm", this.key, ivBuffer);
    const plain = Buffer.from(JSON.stringify(value), "utf8");
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${ivBuffer.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
  }

  decryptJson<T = Record<string, unknown>>(token: string): T {
    const [version, iv, tag, data] = String(token).split(":");
    if (version !== "v1" || !iv || !tag || !data) throw new Error("密文格式不正确");
    const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  }
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

const SESSION_COOKIE = "personal_library_sid";
const SESSION_TTL_SECONDS = 15 * 60;

function sessionSecret(override?: string) {
  return override || process.env.PERSONAL_LIBRARY_SESSION_SECRET || process.env.PLATFORM_SESSION_SECRET || process.env.APP_SECRET || "eval-personal-library-session-secret";
}

export function createLibrarySessionToken(userId: string, secret?: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS, nonce: randomUUID() })).toString("base64url");
  const sig = createHmac("sha256", sessionSecret(secret)).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyLibrarySessionToken(token: string | undefined, userId: string, secret?: string, now = Date.now()): boolean {
  if (!token) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return false;
  const expected = createHmac("sha256", sessionSecret(secret)).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: string; exp?: number };
    return data.sub === userId && typeof data.exp === "number" && data.exp > Math.floor(now / 1000);
  } catch {
    return false;
  }
}

export const libraryCookie = { name: SESSION_COOKIE, ttlSeconds: SESSION_TTL_SECONDS };

export class MemoryLibraryRepository implements LibraryRepository {
  auth = new Map<string, LibraryAuth>();
  records = new Map<string, LibraryRecord>();
  attachments = new Map<string, LibraryAttachment>();

  async getAuth(userId: string) { return this.auth.get(userId) ?? null; }
  async upsertAuth(auth: LibraryAuth) { this.auth.set(auth.userId, { ...auth }); }
  async listRecords(userId: string, kind?: LibraryKind) {
    return [...this.records.values()].filter(r => r.userId === userId && (!kind || r.kind === kind)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async getRecord(id: string, userId: string) { const r = this.records.get(id); return r?.userId === userId ? r : null; }
  async createRecord(record: LibraryRecord) { this.records.set(record.id, { ...record, attachments: [...record.attachments] }); return record; }
  async updateRecord(record: LibraryRecord) { this.records.set(record.id, { ...record, attachments: [...record.attachments] }); return record; }
  async deleteRecord(id: string, userId: string) {
    const r = await this.getRecord(id, userId); if (!r) return null;
    this.records.delete(id); for (const a of r.attachments) this.attachments.delete(a.id); return r;
  }
  async addAttachment(attachment: LibraryAttachment) {
    this.attachments.set(attachment.id, attachment);
    const record = this.records.get(attachment.recordId);
    if (record && record.userId === attachment.userId) record.attachments.push(attachment);
    return attachment;
  }
  async getAttachment(id: string, userId: string) { const a = this.attachments.get(id); return a?.userId === userId ? a : null; }
  async deleteAttachment(id: string, userId: string) {
    const a = this.attachments.get(id); if (!a || a.userId !== userId) return null;
    this.attachments.delete(id);
    const record = this.records.get(a.recordId);
    if (record) record.attachments = record.attachments.filter(item => item.id !== id);
    return a;
  }
}

export class MemoryBlobStore {
  blobs = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(input: { key: string; bytes: Uint8Array; contentType: string }) { this.blobs.set(input.key, { bytes: input.bytes, contentType: input.contentType }); return { key: input.key }; }
  async get(key: string) { return this.blobs.get(key)?.bytes ?? null; }
  async delete(key: string) { this.blobs.delete(key); }
}

export class MysqlLibraryRepository implements LibraryRepository {
  private ready: Promise<void> | null = null;
  constructor(private cipher: AesGcmCipher) {}

  private ensure() {
    if (!this.ready) {
      this.ready = getDb().execute(sql`
        CREATE TABLE IF NOT EXISTS personal_library_auth (
          user_id VARCHAR(128) PRIMARY KEY,
          password_hash VARCHAR(255) NOT NULL,
          failed_count INT NOT NULL DEFAULT 0,
          locked_until BIGINT NULL,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        )`).then(() => getDb().execute(sql`
        CREATE TABLE IF NOT EXISTS personal_library_records (
          id VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(128) NOT NULL,
          kind VARCHAR(32) NOT NULL,
          record_date VARCHAR(40) NOT NULL DEFAULT '',
          encrypted_payload MEDIUMTEXT NOT NULL,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          INDEX idx_library_user_kind (user_id, kind, updated_at)
        )`)).then(() => getDb().execute(sql`
        CREATE TABLE IF NOT EXISTS personal_library_attachments (
          id VARCHAR(64) PRIMARY KEY,
          record_id VARCHAR(64) NOT NULL,
          user_id VARCHAR(128) NOT NULL,
          storage_key VARCHAR(512) NOT NULL,
          encrypted_meta TEXT NOT NULL,
          mime_type VARCHAR(160) NOT NULL,
          size INT NOT NULL DEFAULT 0,
          created_at BIGINT NOT NULL,
          INDEX idx_library_attachment_user (user_id, record_id)
        )`)).then(() => undefined).catch(error => { this.ready = null; throw error; });
    }
    return this.ready;
  }

  private rows(result: unknown): Record<string, unknown>[] {
    const first = Array.isArray(result) ? result[0] : result;
    return Array.isArray(first) ? first as Record<string, unknown>[] : [];
  }

  async getAuth(userId: string) {
    await this.ensure();
    const rows = this.rows(await getDb().execute(sql`SELECT * FROM personal_library_auth WHERE user_id=${userId} LIMIT 1`));
    const row = rows[0]; if (!row) return null;
    return { userId: String(row.user_id), passwordHash: String(row.password_hash), failedCount: Number(row.failed_count || 0), lockedUntil: row.locked_until ? Number(row.locked_until) : null, createdAt: new Date(Number(row.created_at)).toISOString(), updatedAt: new Date(Number(row.updated_at)).toISOString() };
  }

  async upsertAuth(auth: LibraryAuth) {
    await this.ensure();
    await getDb().execute(sql`INSERT INTO personal_library_auth (user_id,password_hash,failed_count,locked_until,created_at,updated_at) VALUES (${auth.userId},${auth.passwordHash},${auth.failedCount},${auth.lockedUntil},${Date.parse(auth.createdAt)},${Date.parse(auth.updatedAt)}) ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash),failed_count=VALUES(failed_count),locked_until=VALUES(locked_until),updated_at=VALUES(updated_at)`);
  }

  async listRecords(userId: string, kind?: LibraryKind) {
    await this.ensure();
    const rows = this.rows(await getDb().execute(kind
      ? sql`SELECT * FROM personal_library_records WHERE user_id=${userId} AND kind=${kind} ORDER BY updated_at DESC`
      : sql`SELECT * FROM personal_library_records WHERE user_id=${userId} ORDER BY updated_at DESC`));
    const attachments = await this.listAttachments(userId);
    return rows.map(row => this.hydrateRecord(row, attachments.filter(a => a.recordId === String(row.id))));
  }

  private async listAttachments(userId: string): Promise<LibraryAttachment[]> {
    const rows = this.rows(await getDb().execute(sql`SELECT * FROM personal_library_attachments WHERE user_id=${userId}`));
    return rows.map(row => ({ id: String(row.id), recordId: String(row.record_id), userId, originalName: this.cipher.decryptJson<{name:string}>(String(row.encrypted_meta)).name, storageKey: String(row.storage_key), mimeType: String(row.mime_type), size: Number(row.size), createdAt: new Date(Number(row.created_at)).toISOString() }));
  }

  private hydrateRecord(row: Record<string, unknown>, attachments: LibraryAttachment[]): LibraryRecord {
    const payload = this.cipher.decryptJson<Omit<LibraryRecord, "id"|"userId"|"kind"|"attachments"|"createdAt"|"updatedAt"> & {title?:string;recordDate?:string}>(String(row.encrypted_payload));
    return { id: String(row.id), userId: String(row.user_id), kind: String(row.kind) as LibraryKind, title: payload.title || "资料", recordDate: payload.recordDate || String(row.record_date || ""), payload: payload.payload || {}, attachments, createdAt: new Date(Number(row.created_at)).toISOString(), updatedAt: new Date(Number(row.updated_at)).toISOString() };
  }

  async getRecord(id: string, userId: string) {
    const all = await this.listRecords(userId);
    return all.find(r => r.id === id) ?? null;
  }

  async createRecord(record: LibraryRecord) {
    await this.ensure();
    await getDb().execute(sql`INSERT INTO personal_library_records (id,user_id,kind,record_date,encrypted_payload,created_at,updated_at) VALUES (${record.id},${record.userId},${record.kind},${record.recordDate},${this.cipher.encryptJson({title:record.title,recordDate:record.recordDate,payload:record.payload})},${Date.parse(record.createdAt)},${Date.parse(record.updatedAt)})`);
    for (const a of record.attachments) await this.addAttachment(a);
    return record;
  }

  async updateRecord(record: LibraryRecord) {
    await this.ensure();
    await getDb().execute(sql`UPDATE personal_library_records SET kind=${record.kind},record_date=${record.recordDate},encrypted_payload=${this.cipher.encryptJson({title:record.title,recordDate:record.recordDate,payload:record.payload})},updated_at=${Date.parse(record.updatedAt)} WHERE id=${record.id} AND user_id=${record.userId}`);
    return record;
  }

  async deleteRecord(id: string, userId: string) {
    const record = await this.getRecord(id, userId); if (!record) return null;
    await getDb().execute(sql`DELETE FROM personal_library_attachments WHERE record_id=${id} AND user_id=${userId}`);
    await getDb().execute(sql`DELETE FROM personal_library_records WHERE id=${id} AND user_id=${userId}`);
    return record;
  }

  async addAttachment(attachment: LibraryAttachment) {
    await this.ensure();
    await getDb().execute(sql`INSERT INTO personal_library_attachments (id,record_id,user_id,storage_key,encrypted_meta,mime_type,size,created_at) VALUES (${attachment.id},${attachment.recordId},${attachment.userId},${attachment.storageKey},${this.cipher.encryptJson({name:attachment.originalName})},${attachment.mimeType},${attachment.size},${Date.parse(attachment.createdAt)})`);
    return attachment;
  }

  async getAttachment(id: string, userId: string) {
    const all = await this.listAttachments(userId);
    return all.find(a => a.id === id) ?? null;
  }

  async deleteAttachment(id: string, userId: string) {
    const attachment = await this.getAttachment(id, userId); if (!attachment) return null;
    await getDb().execute(sql`DELETE FROM personal_library_attachments WHERE id=${id} AND user_id=${userId}`);
    return attachment;
  }
}
