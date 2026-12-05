import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { randomUUID } from "node:crypto";
import { storage } from "../lib/storage";
import {
  AesGcmCipher,
  MemoryBlobStore,
  MemoryLibraryRepository,
  libraryCookie,
  createLibrarySessionToken,
  verifyLibrarySessionToken,
  hashPassword,
  verifyPassword,
  isLibraryKind,
  validateLibraryPayload,
  minimizeForAi,
  type LibraryKind,
  type LibraryRepository,
  type LibraryAttachment,
  type LibraryRecord,
  MysqlLibraryRepository,
  type MemoryBlobStore as BlobStoreType,
} from "../lib/personalLibrary";

type AiClient = (input: { messages: Array<{ role: "system" | "user"; content: string }> }) => Promise<string>;

export type PersonalLibraryDeps = {
  userId?: string;
  repository?: LibraryRepository;
  blobStore?: BlobStoreType | { put: MemoryBlobStore["put"]; get: MemoryBlobStore["get"]; delete: MemoryBlobStore["delete"] };
  sessionSecret?: string;
  aiClient?: AiClient;
  now?: () => number;
};

const MAX_PASSWORD_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
const ALLOWED_ATTACHMENT = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
class PlatformBlobStore {
  async put(input: { key: string; bytes: Uint8Array; contentType: string }) {
    await storage.uploadFile({ fileContent: input.bytes, fileName: input.key, contentType: input.contentType });
    return { key: input.key };
  }
  async get(key: string) {
    return storage.readFile({ fileKey: key });
  }
  async delete(key: string) {
    await storage.deleteFile({ fileKey: key });
  }
  async signedUrl(key: string) {
    const result = await storage.getPresignedUrl({ key, download: true });
    return result.url;
  }
}


function jsonError(c: Context, status: number, error: string, code?: string, extra?: Record<string, unknown>) {
  return c.json({ error, code, ...extra }, status as never);
}

function safeFileName(name: string) {
  return name.normalize("NFKD").replace(/[^\w.\-\u4e00-\u9fff]+/g, "_").slice(-120) || "attachment";
}

async function defaultAiClient({ messages }: { messages: Array<{ role: "system" | "user"; content: string }> }) {
  const apiKey = process.env.PERSONAL_LIBRARY_AI_API_KEY || process.env.SILICONFLOW_API_KEY || process.env.AI_API_KEY || "";
  const baseUrl = (process.env.PERSONAL_LIBRARY_AI_BASE_URL || process.env.AI_BASE_URL || "https://api.siliconflow.cn/v1").replace(/\/$/, "");
  const model = process.env.PERSONAL_LIBRARY_AI_MODEL || process.env.NOTEPAD_AI_MODEL || "Qwen/Qwen2.5-7B-Instruct";
  if (!apiKey) throw new Error("AI 模型未配置 API Key");
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages, temperature: 0.2, stream: false }),
  });
  if (!response.ok) throw new Error(`AI 服务返回 ${response.status}`);
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI 服务未返回有效内容");
  return content;
}

export function createPersonalLibraryRoutes(deps: PersonalLibraryDeps = {}) {
  const app = new Hono();
  const userId = deps.userId || process.env.OWNER_UNION_ID || process.env.PERSONAL_LIBRARY_USER_ID || "owner";
  const repository = deps.repository || new MemoryLibraryRepository();
  const blobStore = deps.blobStore || new MemoryBlobStore();
  const now = deps.now || Date.now;
  const aiClient = deps.aiClient || defaultAiClient;

  function sessionValid(c: Context) {
    return verifyLibrarySessionToken(getCookie(c, libraryCookie.name), userId, deps.sessionSecret, now());
  }

  async function requireUnlock(c: Context, next: () => Promise<void> | Response) {
    const auth = await repository.getAuth(userId);
    if (!auth) return jsonError(c, 403, "请先设置个人资料库访问密码", "SETUP_REQUIRED");
    if (auth.lockedUntil && auth.lockedUntil > now()) return jsonError(c, 423, "密码错误次数过多，请稍后再试", "LOCKED", { retryAfterMs: auth.lockedUntil - now() });
    if (!sessionValid(c)) return jsonError(c, 401, "资料库已锁定或解锁会话已过期", "LOCKED");
    await next();
  }

  app.get("/access/status", async c => {
    const auth = await repository.getAuth(userId);
    const unlocked = Boolean(auth && sessionValid(c));
    return c.json({
      initialized: Boolean(auth),
      unlocked,
      locked: Boolean(auth?.lockedUntil && auth.lockedUntil > now()),
      lockedUntil: auth?.lockedUntil && auth.lockedUntil > now() ? new Date(auth.lockedUntil).toISOString() : null,
      sessionTtlSeconds: libraryCookie.ttlSeconds,
      storage: repository instanceof MemoryLibraryRepository ? "memory-contract-double" : "mysql",
      attachmentStorage: blobStore instanceof MemoryBlobStore ? "memory-private-contract-double" : "object-storage",
    });
  });

  app.post("/access/setup", async c => {
    const existing = await repository.getAuth(userId);
    if (existing) return jsonError(c, 409, "访问密码已设置；忘记密码需通过主账号安全重置流程", "ALREADY_INITIALIZED");
    const body = await c.req.json().catch(() => null) as { password?: string; confirm?: string } | null;
    const password = String(body?.password || "");
    if (password.length < 8 || password.length > 128) return jsonError(c, 400, "密码长度需为 8–128 位", "INVALID_PASSWORD");
    if (body?.confirm !== password) return jsonError(c, 400, "两次输入的密码不一致", "CONFIRM_MISMATCH");
    const ts = new Date(now()).toISOString();
    const auth = { userId, passwordHash: await hashPassword(password), failedCount: 0, lockedUntil: null, createdAt: ts, updatedAt: ts };
    await repository.upsertAuth(auth);
    setCookie(c, libraryCookie.name, createLibrarySessionToken(userId, deps.sessionSecret, now()), {
      httpOnly: true, sameSite: "Strict", path: "/", maxAge: libraryCookie.ttlSeconds, secure: process.env.NODE_ENV === "production",
    });
    return c.json({ ok: true, unlocked: true });
  });

  app.post("/access/unlock", async c => {
    const auth = await repository.getAuth(userId);
    if (!auth) return jsonError(c, 403, "请先设置访问密码", "SETUP_REQUIRED");
    if (auth.lockedUntil && auth.lockedUntil > now()) {
      return jsonError(c, 423, "尝试次数过多，资料库已临时锁定", "LOCKED", { retryAfterMs: auth.lockedUntil - now() });
    }
    const body = await c.req.json().catch(() => null) as { password?: string } | null;
    const password = String(body?.password || "");
    const ok = password ? await verifyPassword(password, auth.passwordHash) : false;
    if (!ok) {
      auth.failedCount += 1;
      if (auth.failedCount >= MAX_PASSWORD_ATTEMPTS) {
        auth.lockedUntil = now() + LOCK_MS;
        auth.failedCount = 0;
      }
      auth.updatedAt = new Date(now()).toISOString();
      await repository.upsertAuth(auth);
      return jsonError(c, auth.lockedUntil ? 423 : 401, auth.lockedUntil ? "错误次数过多，已临时锁定 15 分钟" : "访问密码不正确", "INVALID_PASSWORD", {
        attemptsRemaining: auth.lockedUntil ? 0 : Math.max(0, MAX_PASSWORD_ATTEMPTS - auth.failedCount),
        lockedUntil: auth.lockedUntil ? new Date(auth.lockedUntil).toISOString() : null,
      });
    }
    auth.failedCount = 0;
    auth.lockedUntil = null;
    auth.updatedAt = new Date(now()).toISOString();
    await repository.upsertAuth(auth);
    setCookie(c, libraryCookie.name, createLibrarySessionToken(userId, deps.sessionSecret, now()), {
      httpOnly: true, sameSite: "Strict", path: "/", maxAge: libraryCookie.ttlSeconds, secure: process.env.NODE_ENV === "production",
    });
    return c.json({ ok: true, unlocked: true });
  });

  app.post("/access/lock", async c => {
    deleteCookie(c, libraryCookie.name, { path: "/" });
    return c.json({ ok: true, unlocked: false });
  });

  app.get("/records", requireUnlock, async c => {
    const kindRaw = c.req.query("kind");
    if (kindRaw && !isLibraryKind(kindRaw)) return jsonError(c, 400, "资料类型不合法", "INVALID_KIND");
    const records = await repository.listRecords(userId, kindRaw as LibraryKind | undefined);
    return c.json({ records, storage: repository instanceof MemoryLibraryRepository ? "memory-contract-double" : "mysql" });
  });

  app.post("/records", requireUnlock, async c => {
    const body = await c.req.json().catch(() => null) as { kind?: unknown; fields?: unknown } | null;
    if (!body || !isLibraryKind(body.kind)) return jsonError(c, 400, "请选择正确的资料分类", "INVALID_KIND");
    try {
      const validated = validateLibraryPayload(body.kind, body.fields);
      const ts = new Date(now()).toISOString();
      const record: LibraryRecord = {
        id: `plr_${randomUUID()}`, userId, kind: body.kind, title: validated.title, recordDate: validated.recordDate,
        payload: validated.fields, attachments: [], createdAt: ts, updatedAt: ts,
      };
      await repository.createRecord(record);
      return c.json({ record }, 201);
    } catch (error) {
      return jsonError(c, 400, error instanceof Error ? error.message : "资料字段不合法", "VALIDATION_ERROR");
    }
  });

  app.get("/records/:id", requireUnlock, async c => {
    const record = await repository.getRecord((c.req.param("id") ?? ""), userId);
    if (!record) return jsonError(c, 404, "资料不存在或无权访问", "NOT_FOUND");
    return c.json({ record });
  });

  app.put("/records/:id", requireUnlock, async c => {
    const existing = await repository.getRecord((c.req.param("id") ?? ""), userId);
    if (!existing) return jsonError(c, 404, "资料不存在或无权访问", "NOT_FOUND");
    const body = await c.req.json().catch(() => null) as { kind?: unknown; fields?: unknown } | null;
    const kind = isLibraryKind(body?.kind) ? body.kind : existing.kind;
    try {
      const validated = validateLibraryPayload(kind, body?.fields ?? existing.payload);
      const updated: LibraryRecord = { ...existing, kind, title: validated.title, recordDate: validated.recordDate, payload: validated.fields, updatedAt: new Date(now()).toISOString() };
      await repository.updateRecord(updated);
      return c.json({ record: updated });
    } catch (error) {
      return jsonError(c, 400, error instanceof Error ? error.message : "资料字段不合法", "VALIDATION_ERROR");
    }
  });

  app.delete("/records/:id", requireUnlock, async c => {
    const deleted = await repository.deleteRecord((c.req.param("id") ?? ""), userId);
    if (!deleted) return jsonError(c, 404, "资料不存在或无权访问", "NOT_FOUND");
    for (const attachment of deleted.attachments) await blobStore.delete(attachment.storageKey).catch(() => undefined);
    return c.json({ ok: true, id: deleted.id });
  });

  app.post("/attachments", requireUnlock, async c => {
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    const recordId = String(form?.get("recordId") || "");
    if (!(file instanceof File)) return jsonError(c, 400, "请选择 PDF 或图片附件", "NO_FILE");
    if (!ALLOWED_ATTACHMENT.includes(file.type)) return jsonError(c, 415, "仅支持 PDF、PNG、JPG、WebP", "INVALID_TYPE");
    if (file.size <= 0 || file.size > MAX_ATTACHMENT_SIZE) return jsonError(c, 413, "附件需小于 10MB 且不能为空", "INVALID_SIZE");
    const record = await repository.getRecord(recordId, userId);
    if (!record) return jsonError(c, 404, "请先保存资料，再上传到对应记录", "RECORD_NOT_FOUND");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const id = `pla_${randomUUID()}`;
    const storageKey = `personal-library/${userId}/${recordId}/${id}-${safeFileName(file.name)}`;
    await blobStore.put({ key: storageKey, bytes, contentType: file.type });
    const attachment: LibraryAttachment = {
      id, recordId, userId, originalName: file.name.slice(0, 180), storageKey, mimeType: file.type, size: file.size, createdAt: new Date(now()).toISOString(),
    };
    await repository.addAttachment(attachment);
    return c.json({ attachment }, 201);
  });

  app.get("/attachments/:id/download", requireUnlock, async c => {
    const attachment = await repository.getAttachment((c.req.param("id") ?? ""), userId);
    if (!attachment) return jsonError(c, 404, "附件不存在或无权访问", "NOT_FOUND");
    const bytes = await blobStore.get(attachment.storageKey);
    if (!bytes) return jsonError(c, 404, "私有对象存储中未找到文件", "BLOB_MISSING");
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`,
        "Cache-Control": "private, no-store",
      },
    });
  });

  app.delete("/attachments/:id", requireUnlock, async c => {
    const attachment = await repository.deleteAttachment((c.req.param("id") ?? ""), userId);
    if (!attachment) return jsonError(c, 404, "附件不存在或无权访问", "NOT_FOUND");
    await blobStore.delete(attachment.storageKey).catch(() => undefined);
    return c.json({ ok: true, id: attachment.id });
  });

  app.post("/ai-suggest", requireUnlock, async c => {
    const body = await c.req.json().catch(() => null) as { kind?: unknown; recordIds?: unknown; includeHistory?: boolean } | null;
    if (!body || !isLibraryKind(body.kind)) return jsonError(c, 400, "请选择资料分类", "INVALID_KIND");
    const all = await repository.listRecords(userId, body.kind);
    const ids = Array.isArray(body.recordIds) ? body.recordIds.map(String) : [];
    let selected = ids.length ? all.filter(r => ids.includes(r.id)) : [];
    if (!selected.length && body.kind === "body" && body.includeHistory === true) selected = all;
    if (!selected.length) return jsonError(c, 400, "请主动选择一份资料，或明确选择身体历史记录组", "SELECTION_REQUIRED");
    if (selected.some(r => r.userId !== userId || r.kind !== body.kind)) return jsonError(c, 403, "包含无权访问或类型不匹配的资料", "FORBIDDEN");
    const minimized = minimizeForAi(selected, body.kind);
    try {
      const content = await aiClient({ messages: [
        { role: "system", content: "你是个人资料整理助手。只基于用户本次选择的资料输出简短总结、关注项和最多三条可执行建议；体检内容只能整理指标并建议咨询专业医生，不作确定性诊断；不要索要或输出身份证、手机号、详细地址等无关标识。返回 JSON：{\"summary\":\"\",\"focus\":[],\"suggestions\":[],\"disclaimer\":\"\"}。" },
        { role: "user", content: JSON.stringify({ kind: body.kind, selected: minimized }) },
      ] });
      let result: unknown = { summary: content, focus: [], suggestions: [], disclaimer: "AI 输出仅供整理参考，不构成医疗诊断。" };
      try { result = JSON.parse(content.replace(/^```json?|```$/g, "").trim()); } catch { /* 保留纯文本安全兜底 */ }
      return c.json({ result, selectedIds: selected.map(r => r.id), minimized });
    } catch (error) {
      return jsonError(c, 502, `AI 建议生成失败：${error instanceof Error ? error.message : "未知错误"}；资料查看和编辑不受影响`, "AI_FAILED");
    }
  });

  return app;
}

const useMysqlRepository = process.env.PERSONAL_LIBRARY_REPOSITORY === "mysql"
  || (process.env.NODE_ENV === "production" && process.env.PERSONAL_LIBRARY_REPOSITORY !== "memory");
const useObjectBlobStore = process.env.PERSONAL_LIBRARY_BLOB_STORE === "object"
  || (process.env.NODE_ENV === "production" && process.env.PERSONAL_LIBRARY_BLOB_STORE !== "memory");

export const personalLibraryRoutes = createPersonalLibraryRoutes({
  repository: useMysqlRepository ? new MysqlLibraryRepository(new AesGcmCipher()) : new MemoryLibraryRepository(),
  blobStore: useObjectBlobStore ? new PlatformBlobStore() : new MemoryBlobStore(),
});
