import { createHash, randomUUID } from "node:crypto";
import { Hono, type Context, type Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { aiConfig } from "./ai";
import { resolveChatCompletionsUrl } from "@contracts/modelSettings";
import {
  PROFILE_ALLOWED_ATTACHMENT_TYPES,
  PROFILE_FIELD_KEYS,
  PROFILE_MAX_ATTACHMENT_BYTES,
  PROFILE_SESSION_COOKIE,
  PROFILE_TYPE_LABELS,
  PROFILE_SESSION_MINUTES,
  isProfileItemType,
  validateProfileItemInput,
  type ProfileAiAdvice,
  type ProfileAttachment,
  type ProfileItem,
  type ProfileItemType,
  type ProfileLibraryStatus,
} from "@contracts/profileLibrary";
import { decryptProfileJson, encryptProfileJson, ProfileCryptoError, redactSensitiveText } from "../lib/profileCrypto";
import {
  clearProfileSessionCookie,
  checkProfilePasswordAttempt,
  hashProfilePassword,
  issueProfileSession,
  ProfileAccessError,
  profileTokenHash,
  requireUnlockedProfile,
  resolveProfileOwner,
  revokeCurrentProfileSession,
} from "../lib/profileLibraryAccess";
import {
  findProfileSession,
  getProfileAccess,
  getProfileAttachment,
  getProfileItem,
  insertProfileAttachment,
  insertProfileItem,
  listProfileAttachments,
  listProfileItems,
  deleteProfileAttachmentRow,
  deleteProfileItem,
  saveProfilePassword,
  updateProfileItem,
} from "../queries/profileLibrary";
import { storage, StorageError } from "../lib/storage";

export const profileLibraryRoutes = new Hono();

const uploadLimit = bodyLimit({
  maxSize: PROFILE_MAX_ATTACHMENT_BYTES + 4 * 1024 * 1024,
  onError: c => c.json({ error: "附件不能超过 20MB。" }, 413),
});

function errorResponse(c: Context, error: unknown) {
  if (error instanceof ProfileAccessError) {
    return c.json({ error: error.message, code: error.code }, error.status as 401);
  }
  if (error instanceof ProfileCryptoError) {
    return c.json({ error: "资料加密配置不可用，已安全停止读取。", code: error.code }, 503);
  }
  if (error instanceof StorageError) {
    const status = error.code === "STORAGE_NOT_PROVISIONED" ? 503 : 502;
    return c.json({
      error: error.code === "STORAGE_NOT_PROVISIONED"
        ? "附件存储尚未在当前部署环境供给，未假装上传成功。"
        : "附件存储操作失败，请稍后重试。",
      code: error.code,
    }, status);
  }
  return c.json({ error: "资料库操作失败，请稍后重试。" }, 500);
}

async function readBody(c: Context): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ProfileAccessError("INVALID_INPUT", "请求体不是合法的 JSON 对象。", 400);
  return body as Record<string, unknown>;
}

async function statusFor(c: Context): Promise<ProfileLibraryStatus> {
  const owner = await resolveProfileOwner(c);
  const access = await getProfileAccess(owner.ownerId);
  const token = getCookie(c, PROFILE_SESSION_COOKIE);
  const session = token ? await findProfileSession(owner.ownerId, profileTokenHash(token)) : null;
  return {
    hasPassword: Boolean(access?.passwordHash),
    unlocked: Boolean(session),
    expiresAt: session?.expiresAt || null,
    lockedUntil: access?.lockedUntil || null,
    sessionMinutes: PROFILE_SESSION_MINUTES,
  };
}

function payloadForStore(item: { title: string; data: Record<string, string> }): string {
  return encryptProfileJson({ title: item.title, data: item.data });
}

function itemFromRow(row: Awaited<ReturnType<typeof getProfileItem>>, attachments: ProfileAttachment[]): ProfileItem {
  if (!row) throw new ProfileAccessError("ITEM_NOT_FOUND", "资料不存在。", 404);
  const payload = decryptProfileJson<{ title?: unknown; data?: unknown }>(row.dataEncrypted);
  if (!isProfileItemType(row.type)) throw new ProfileCryptoError("PROFILE_TYPE_INVALID", "资料类型无法识别。");
  const checked = validateProfileItemInput({ type: row.type, data: payload.data && typeof payload.data === "object" ? payload.data as Record<string, unknown> : {} });
  if (!checked.item) throw new ProfileCryptoError("PROFILE_DATA_INVALID", "资料字段无法读取。");
  return {
    id: row.id,
    type: checked.item.type,
    title: typeof payload.title === "string" && payload.title.trim() ? payload.title.trim().slice(0, 160) : checked.item.title,
    data: checked.item.data,
    attachments,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function attachmentFromRow(row: Awaited<ReturnType<typeof getProfileAttachment>>): ProfileAttachment | null {
  if (!row) return null;
  return {
    id: row.id, itemId: row.itemId, fileName: row.fileName, contentType: row.contentType,
    size: row.size, kind: row.kind === "image" ? "image" : "pdf", createdAt: row.createdAt,
  };
}

async function loadItem(ownerId: string, id: string): Promise<ProfileItem> {
  const row = await getProfileItem(ownerId, id);
  if (!row) throw new ProfileAccessError("ITEM_NOT_FOUND", "资料不存在或无权访问。", 404);
  const attachments = (await listProfileAttachments(ownerId, id))
    .map(attachmentFromRow)
    .filter((item): item is ProfileAttachment => Boolean(item));
  return itemFromRow(row, attachments);
}

function attachmentKind(contentType: string): "pdf" | "image" | null {
  if (contentType === "application/pdf") return "pdf";
  if (contentType.startsWith("image/")) return "image";
  return null;
}

function safeFileName(name: string): string {
  const base = String(name || "attachment").split(/[\\/]/).pop() || "attachment";
  return Array.from(base)
    .filter((char) => char.charCodeAt(0) >= 32)
    .join("")
    .replace(/[<>:"/\\|?*]/g, "_")
    .slice(0, 160);
}

function ownerStoragePrefix(ownerId: string): string {
  return `profile-library/${createHash("sha256").update(ownerId).digest("hex").slice(0, 16)}`;
}

const adviceBuckets = new Map<string, { count: number; reset: number }>();
function allowAdvice(key: string): boolean {
  const now = Date.now();
  const bucket = adviceBuckets.get(key);
  if (!bucket || bucket.reset <= now) { adviceBuckets.set(key, { count: 1, reset: now + 60_000 }); return true; }
  bucket.count += 1;
  return bucket.count <= 6;
}

function minimalAiPayload(items: ProfileItem[]) {
  return items.map((item) => {
    const fields: Record<string, string> = {};
    for (const key of PROFILE_FIELD_KEYS[item.type]) {
      const value = item.data[key];
      if (value) fields[key] = redactSensitiveText(value, key === "notes" || key === "body" ? 900 : 300);
    }
    return { type: item.type, label: PROFILE_TYPE_LABELS[item.type], fields };
  });
}

function parseAiJson(text: string): Record<string, unknown> {
  const cleaned = String(text || "").replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型没有返回 JSON");
  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("模型返回结构不正确");
  return parsed as Record<string, unknown>;
}

async function askProfileAi(items: ProfileItem[]): Promise<{ advice: ProfileAiAdvice }> {
  const config = aiConfig();
  if (!config.apiKey) throw new ProfileAccessError("AI_NOT_CONFIGURED", "AI 服务尚未配置，资料仍可正常查看和编辑。", 503);
  const system = [
    "你是个人资料整理助手。只根据用户本次主动选择的资料字段做一般性信息整理。",
    "不能做确定性医疗诊断，不能编造检查结果、数值、日期或疾病。",
    "体检内容只能帮助整理指标、提示关注项，并建议咨询专业医生。",
    "不要输出姓名、身份证、手机号、地址等无关身份信息。",
    "只输出 JSON：{\"summary\":\"一句话总结\",\"keyPoints\":[\"关注点\"],\"suggestions\":[\"一般性建议\"],\"disclaimer\":\"信息整理建议，不构成医疗诊断\"}",
  ].join("\n");
  let response: Response;
  try {
    response = await fetch(resolveChatCompletionsUrl(config.baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        stream: false,
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify(minimalAiPayload(items)) },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    throw new ProfileAccessError("AI_UNAVAILABLE", `AI 服务连接失败：${error instanceof Error ? error.message : "未知错误"}`, 502);
  }
  if (!response.ok) throw new ProfileAccessError("AI_UNAVAILABLE", `AI 服务返回 ${response.status}，资料未受影响。`, 502);
  const payload = await response.json().catch(() => null) as { choices?: Array<{ message?: { content?: string } }> } | null;
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new ProfileAccessError("AI_FORMAT_ERROR", "AI 返回格式不正确，资料未受影响。", 502);
  const parsed = parseAiJson(content);
  const keyPoints = Array.isArray(parsed.keyPoints) ? parsed.keyPoints.map(value => redactSensitiveText(value, 300)).filter(Boolean).slice(0, 5) : [];
  const suggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions.map(value => redactSensitiveText(value, 300)).filter(Boolean).slice(0, 5) : [];
  return {
    advice: {
      summary: redactSensitiveText(parsed.summary, 800) || "本次资料不足以形成确定结论。",
      keyPoints,
      suggestions,
      disclaimer: redactSensitiveText(parsed.disclaimer, 300) || "信息整理建议，不构成医疗诊断；如有不适请咨询专业医生。",
      model: config.model,
      generatedAt: new Date().toISOString(),
    },
  };
}

profileLibraryRoutes.get("/status", async c => {
  try { return c.json(await statusFor(c)); }
  catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.post("/password", async c => {
  try {
    const owner = await resolveProfileOwner(c);
    const body = await readBody(c);
    const password = String(body.password || "");
    if (password.length < 8 || password.length > 128) throw new ProfileAccessError("INVALID_PASSWORD", "访问密码需为 8～128 个字符。", 400);
    const existing = await getProfileAccess(owner.ownerId);
    if (existing?.passwordHash) throw new ProfileAccessError("PASSWORD_EXISTS", "访问密码已经设置，请直接解锁。", 409);
    await saveProfilePassword(owner.ownerId, await hashProfilePassword(password));
    const session = await issueProfileSession(c, owner.ownerId);
    return c.json({ ok: true, ...session, hasPassword: true, unlocked: true });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.post("/unlock", async c => {
  try {
    const owner = await resolveProfileOwner(c);
    const body = await readBody(c);
    const password = String(body.password || "");
    if (!password) throw new ProfileAccessError("INVALID_PASSWORD", "请输入访问密码。", 400);
    const access = await getProfileAccess(owner.ownerId);
    if (!access?.passwordHash) throw new ProfileAccessError("PASSWORD_NOT_SET", "尚未设置个人资料库访问密码。", 409);
    await checkProfilePasswordAttempt(owner.ownerId, password);
    const session = await issueProfileSession(c, owner.ownerId);
    return c.json({ ok: true, ...session, hasPassword: true, unlocked: true });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.post("/lock", async c => {
  try {
    const owner = await resolveProfileOwner(c);
    await revokeCurrentProfileSession(c, owner.ownerId);
    clearProfileSessionCookie(c);
    return c.json({ ok: true, unlocked: false });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.get("/items", async c => {
  try {
    const owner = await requireUnlockedProfile(c);
    const type = c.req.query("type");
    if (type && !isProfileItemType(type)) throw new ProfileAccessError("INVALID_TYPE", "未知资料类型。", 400);
    const rows = await listProfileItems(owner.ownerId, type);
    const items: ProfileItem[] = [];
    for (const row of rows) {
      const attachments = (await listProfileAttachments(owner.ownerId, row.id))
        .map(attachmentFromRow)
        .filter((item): item is ProfileAttachment => Boolean(item));
      items.push(itemFromRow(row, attachments));
    }
    return c.json({ items });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.post("/items", async c => {
  try {
    const owner = await requireUnlockedProfile(c);
    const body = await readBody(c);
    const checked = validateProfileItemInput({
      type: body.type as ProfileItemType,
      data: body.data && typeof body.data === "object" ? body.data as Record<string, unknown> : {},
    });
    if (!checked.item) return c.json({ error: "资料字段不完整。", errors: checked.errors }, 400);
    const id = randomUUID().replace(/-/g, "");
    await insertProfileItem(owner.ownerId, { id, type: checked.item.type, encrypted: payloadForStore(checked.item) });
    return c.json({ item: await loadItem(owner.ownerId, id) }, 201);
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.patch("/items/:id", async c => {
  try {
    const owner = await requireUnlockedProfile(c);
    const id = c.req.param("id");
    const row = await getProfileItem(owner.ownerId, id);
    if (!row) throw new ProfileAccessError("ITEM_NOT_FOUND", "资料不存在或无权访问。", 404);
    const body = await readBody(c);
    const checked = validateProfileItemInput({
      type: body.type as ProfileItemType,
      data: body.data && typeof body.data === "object" ? body.data as Record<string, unknown> : {},
    });
    if (!checked.item) return c.json({ error: "资料字段不完整。", errors: checked.errors }, 400);
    const ok = await updateProfileItem(owner.ownerId, id, checked.item.type, payloadForStore(checked.item));
    if (!ok) throw new ProfileAccessError("ITEM_NOT_FOUND", "资料不存在或无权访问。", 404);
    return c.json({ item: await loadItem(owner.ownerId, id) });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.delete("/items/:id", async c => {
  try {
    const owner = await requireUnlockedProfile(c);
    const id = c.req.param("id");
    const row = await getProfileItem(owner.ownerId, id);
    if (!row) throw new ProfileAccessError("ITEM_NOT_FOUND", "资料不存在或无权访问。", 404);
    const attachments = await listProfileAttachments(owner.ownerId, id);
    for (const attachment of attachments) {
      try { await storage.deleteFile({ fileKey: attachment.storageKey }); }
      catch (error) {
        if (!(error instanceof StorageError && error.code === "STORAGE_OBJECT_NOT_FOUND")) throw error;
      }
    }
    for (const attachment of attachments) await deleteProfileAttachmentRow(owner.ownerId, attachment.id);
    await deleteProfileItem(owner.ownerId, id);
    return c.json({ ok: true });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.post("/items/:id/attachments", uploadLimit, async c => {
  let uploadedKey = "";
  try {
    const owner = await requireUnlockedProfile(c);
    const id = c.req.param("id");
    const row = await getProfileItem(owner.ownerId, id);
    if (!row) throw new ProfileAccessError("ITEM_NOT_FOUND", "资料不存在或无权访问。", 404);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new ProfileAccessError("INVALID_ATTACHMENT", "请选择附件文件。", 400);
    if (file.size <= 0 || file.size > PROFILE_MAX_ATTACHMENT_BYTES) throw new ProfileAccessError("INVALID_ATTACHMENT", "附件需小于 20MB。", 413);
    const contentType = String(file.type || "").split(";")[0].toLowerCase();
    if (!(PROFILE_ALLOWED_ATTACHMENT_TYPES as readonly string[]).includes(contentType)) {
      throw new ProfileAccessError("INVALID_ATTACHMENT", "附件只支持 PDF、JPEG、PNG 或 WebP。", 415);
    }
    const kind = attachmentKind(contentType);
    if (!kind) throw new ProfileAccessError("INVALID_ATTACHMENT", "附件类型无法识别。", 415);
    const safeName = safeFileName(file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength !== file.size) throw new ProfileAccessError("INVALID_ATTACHMENT", "附件大小校验失败。", 400);
    const uploaded = await storage.uploadFile({
      fileContent: bytes,
      fileName: `${ownerStoragePrefix(owner.ownerId)}/${id}/${randomUUID()}-${safeName}`,
      contentType,
    });
    uploadedKey = uploaded.key;
    const attachmentId = randomUUID().replace(/-/g, "");
    try {
      await insertProfileAttachment(owner.ownerId, {
        id: attachmentId, itemId: id, storageKey: uploaded.key, fileName: safeName,
        contentType, size: bytes.byteLength, kind,
      });
    } catch (error) {
      await storage.deleteFile({ fileKey: uploaded.key }).catch(() => undefined);
      uploadedKey = "";
      throw error;
    }
    return c.json({
      attachment: {
        id: attachmentId, itemId: id, fileName: safeName, contentType,
        size: bytes.byteLength, kind, createdAt: new Date().toISOString(),
      } satisfies ProfileAttachment,
    }, 201);
  } catch (error) {
    if (uploadedKey) await storage.deleteFile({ fileKey: uploadedKey }).catch(() => undefined);
    return errorResponse(c, error);
  }
});

profileLibraryRoutes.get("/attachments/:id/url", async c => {
  try {
    const owner = await requireUnlockedProfile(c);
    const attachment = await getProfileAttachment(owner.ownerId, c.req.param("id"));
    if (!attachment) throw new ProfileAccessError("ATTACHMENT_NOT_FOUND", "附件不存在或无权访问。", 404);
    const signed = await storage.getPresignedUrl({ key: attachment.storageKey });
    return c.json({ url: signed.url, expireTime: signed.expireTime || null, contentType: attachment.contentType, fileName: attachment.fileName });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.get("/attachments/:id/download", async c => {
  try {
    const owner = await requireUnlockedProfile(c);
    const attachment = await getProfileAttachment(owner.ownerId, c.req.param("id"));
    if (!attachment) throw new ProfileAccessError("ATTACHMENT_NOT_FOUND", "附件不存在或无权访问。", 404);
    const bytes = Uint8Array.from(await storage.readFile({ fileKey: attachment.storageKey }));
    return c.body(bytes.buffer as ArrayBuffer, 200, {
      "Content-Type": attachment.contentType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
  } catch (error) { return errorResponse(c, error); }
});

profileLibraryRoutes.post("/ai/advice", async c => {
  const key = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowAdvice(key)) return c.json({ error: "AI 建议请求太频繁，请稍后再试。" }, 429);
  try {
    const owner = await requireUnlockedProfile(c);
    const body = await readBody(c);
    const ids = Array.isArray(body.itemIds) ? body.itemIds.map(String).filter(Boolean).slice(0, 20) : [];
    if (ids.length === 0) throw new ProfileAccessError("INVALID_INPUT", "请先选择一份资料或一组身体历史记录。", 400);
    const items: ProfileItem[] = [];
    for (const id of ids) items.push(await loadItem(owner.ownerId, id));
    if (items.some(item => item.type !== items[0].type)) throw new ProfileAccessError("INVALID_INPUT", "一次只能分析同一类资料。", 400);
    if (items[0].type === "body" && items.length > 1 && items.length > 20) throw new ProfileAccessError("INVALID_INPUT", "身体历史一次最多选择 20 条。", 400);
    return c.json(await askProfileAi(items));
  } catch (error) { return errorResponse(c, error); }
});

/** 保护原有 /resumes/* 静态种子原件，不能通过公开永久地址绕过解锁。 */
export async function requireProfileLibraryUnlock(c: Context, next: Next) {
  try {
    await requireUnlockedProfile(c);
    await next();
  } catch (error) {
    const status = error instanceof ProfileAccessError ? error.status : 401;
    const code = error instanceof ProfileAccessError ? error.code : "PROFILE_LOCKED";
    c.header("Cache-Control", "no-store");
    return c.json({ error: "请先解锁个人资料库后再访问附件。", code }, status as 401);
  }
}
