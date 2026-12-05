import { randomUUID } from "node:crypto";
import { Hono, type Context, type Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, setCookie } from "hono/cookie";
import { ZodError } from "zod";
import { isProfileType, minimalAdvicePayload, parseProfilePayload, PROFILE_TYPES, type ProfileItem, type ProfileType } from "@contracts/profileLibrary";
import { resolveChatCompletionsUrl } from "@contracts/modelSettings";
import { getSessionCookieOptions } from "../lib/cookies";
import { resolveProfileAccount } from "../lib/profileAccount";
import {
  assertProfileDataKey,
  createProfileUnlockToken,
  hashProfilePassword,
  PROFILE_UNLOCK_COOKIE,
  PROFILE_UNLOCK_SECONDS,
  unlockExpiresAt,
  verifyProfilePassword,
} from "../lib/profileSecurity";
import { DrizzleProfileRepository, type ProfileRepository } from "../lib/profileStore";
import { storage } from "../lib/storage";
import { getFeatureConfig, loadModelSettings } from "../lib/modelSettingsStore";

interface ProfileObjectStore {
  uploadFile(input: { fileName: string; fileContent: Uint8Array; contentType: string }): Promise<{ key: string }>;
  getPresignedUrl(input: { key: string; download?: boolean }): Promise<{ url: string; expireTime?: string }>;
  deleteFile(input: { fileKey: string }): Promise<boolean>;
}

interface ProfileDependencies {
  repository: ProfileRepository;
  objectStore: ProfileObjectStore;
  accountResolver?: (c: Context) => Promise<string | null>;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

type AccessResult = string | Response;

function failure(error: unknown): { message: string; status: number; code?: string } {
  if (error instanceof ZodError) return { message: error.issues[0]?.message || "字段校验失败", status: 400, code: "INVALID_PROFILE_FIELD" };
  const value = error as { status?: unknown; code?: unknown; message?: unknown };
  const explicitStatus = typeof value.status === "number";
  return {
    message: explicitStatus && typeof value.message === "string" ? value.message : value.code === "STORAGE_NOT_PROVISIONED" ? "私有对象存储尚未配置" : "个人资料服务暂时不可用",
    status: explicitStatus ? value.status as number : value.code === "STORAGE_NOT_PROVISIONED" ? 503 : 502,
    code: typeof value.code === "string" ? value.code : undefined,
  };
}

async function handle(c: Context, fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    const result = failure(error);
    return c.json({ error: result.message, code: result.code }, result.status as 400);
  }
}

function requestId(value: unknown): string {
  const id = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(id)) throw Object.assign(new Error("请求 ID 格式无效"), { status: 400 });
  return id;
}

async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Object.assign(new Error("请求格式无效"), { status: 400 });
  return body as Record<string, unknown>;
}

function assertType(value: string): ProfileType {
  if (!isProfileType(value)) throw Object.assign(new Error("资料类型无效"), { status: 400 });
  return value;
}

function validatePassword(value: unknown): string {
  const password = typeof value === "string" ? value : "";
  if (password.length < 12 || password.length > 128) throw Object.assign(new Error("访问密码需为 12～128 个字符"), { status: 400 });
  return password;
}

function validateAttachmentMagic(bytes: Uint8Array, contentType: string): boolean {
  if (contentType === "application/pdf") return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (contentType === "image/png") return [0x89, 0x50, 0x4e, 0x47].every((value, index) => bytes[index] === value);
  if (contentType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return false;
}

const allowedAttachments = new Set(["application/pdf", "image/png", "image/jpeg"]);
const aiBuckets = new Map<string, number[]>();

function allowAi(accountId: string, now: number): boolean {
  const recent = (aiBuckets.get(accountId) || []).filter(timestamp => now - timestamp < 60_000);
  if (recent.length >= 6) return false;
  recent.push(now);
  aiBuckets.set(accountId, recent);
  return true;
}

export function createProfileLibraryRoutes(dependencies: ProfileDependencies): Hono {
  const repository = dependencies.repository;
  const objectStore = dependencies.objectStore;
  const resolveAccount = dependencies.accountResolver || resolveProfileAccount;
  const now = dependencies.now || Date.now;
  const fetchImpl = dependencies.fetchImpl || fetch;
  const app = new Hono();

  async function access(c: Context, unlocked = true): Promise<AccessResult> {
    const account = await resolveAccount(c);
    if (!account) return c.json({ error: "需要有效主账号会话", code: "ACCOUNT_REQUIRED" }, 401);
    if (unlocked && !unlockExpiresAt(c, account, now())) return c.json({ error: "个人资料库已锁定", code: "PROFILE_LOCKED" }, 403);
    return account;
  }

  async function withAttachments(accountId: string, item: ProfileItem): Promise<ProfileItem> {
    const attachments = await repository.listAttachments(accountId, item.id);
    return { ...item, attachments: attachments.map(attachment => ({ id: attachment.id, itemId: attachment.itemId, name: attachment.name, contentType: attachment.contentType, size: attachment.size, createdAt: attachment.createdAt })) };
  }

  function issueUnlock(c: Context, accountId: string): { expiresAt: number } {
    const issued = createProfileUnlockToken(accountId, now());
    setCookie(c, PROFILE_UNLOCK_COOKIE, issued.token, { ...getSessionCookieOptions(c.req.raw.headers), maxAge: PROFILE_UNLOCK_SECONDS });
    return { expiresAt: issued.expiresAt };
  }

  app.get("/status", async c => handle(c, async () => {
    const account = await access(c, false);
    if (account instanceof Response) return account;
    const security = await repository.getSecurity(account);
    const expiresAt = unlockExpiresAt(c, account, now());
    const lockedUntil = security?.lockedUntil && security.lockedUntil > now() ? security.lockedUntil : null;
    return c.json({ initialized: Boolean(security), unlocked: Boolean(expiresAt), expiresAt: expiresAt ? expiresAt * 1000 : null, lockedUntil });
  }));

  app.post("/setup", async c => handle(c, async () => {
    const account = await access(c, false);
    if (account instanceof Response) return account;
    if (await repository.getSecurity(account)) return c.json({ error: "访问密码已设置，请直接解锁", code: "ALREADY_INITIALIZED" }, 409);
    const body = await jsonBody(c);
    const passwordHash = await hashProfilePassword(validatePassword(body.password));
    await repository.saveSecurity(account, { passwordHash, failedAttempts: 0, lockedUntil: null });
    const issued = issueUnlock(c, account);
    return c.json({ ok: true, unlocked: true, expiresAt: issued.expiresAt * 1000 });
  }));

  app.post("/unlock", async c => handle(c, async () => {
    const account = await access(c, false);
    if (account instanceof Response) return account;
    const security = await repository.getSecurity(account);
    if (!security) return c.json({ error: "请先设置访问密码", code: "NOT_INITIALIZED" }, 409);
    if (security.lockedUntil && security.lockedUntil > now()) return c.json({ error: "错误次数过多，请稍后再试", code: "UNLOCK_RATE_LIMITED", lockedUntil: security.lockedUntil }, 429);
    const body = await jsonBody(c);
    const password = validatePassword(body.password);
    if (!await verifyProfilePassword(password, security.passwordHash)) {
      const failedAttempts = security.failedAttempts + 1;
      const lockedUntil = failedAttempts >= 5 ? now() + 5 * 60_000 : null;
      await repository.saveSecurity(account, { ...security, failedAttempts, lockedUntil });
      if (lockedUntil) return c.json({ error: "错误次数过多，已临时锁定 5 分钟", code: "UNLOCK_RATE_LIMITED", lockedUntil }, 429);
      return c.json({ error: "访问密码不正确", code: "INVALID_PASSWORD", remainingAttempts: 5 - failedAttempts }, 401);
    }
    await repository.saveSecurity(account, { ...security, failedAttempts: 0, lockedUntil: null });
    const issued = issueUnlock(c, account);
    return c.json({ ok: true, unlocked: true, expiresAt: issued.expiresAt * 1000 });
  }));

  app.post("/lock", async c => handle(c, async () => {
    const account = await access(c, false);
    if (account instanceof Response) return account;
    deleteCookie(c, PROFILE_UNLOCK_COOKIE, { path: "/" });
    return c.json({ ok: true, unlocked: false });
  }));

  app.get("/items/:type", async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    const type = assertType(c.req.param("type"));
    const items = await repository.listItems(account, type);
    return c.json({ items: await Promise.all(items.map(item => withAttachments(account, item))) });
  }));

  app.post("/items/:type", async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    const type = assertType(c.req.param("type"));
    const body = await jsonBody(c);
    const id = requestId(body.requestId);
    const duplicate = await repository.findByRequest(account, id);
    if (duplicate) return c.json({ item: await withAttachments(account, duplicate), deduplicated: true });
    const payload = parseProfilePayload(type, body.payload);
    const item = await repository.createItem(account, type, payload, id);
    return c.json({ item: await withAttachments(account, item), deduplicated: false }, 201);
  }));

  app.patch("/items/:type/:id", async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    const type = assertType(c.req.param("type"));
    const id = c.req.param("id");
    const existing = await repository.getItem(account, id);
    if (!existing || existing.type !== type) return c.json({ error: "资料不存在或无权访问" }, 404);
    const body = await jsonBody(c);
    const payload = parseProfilePayload(type, body.payload);
    const item = await repository.updateItem(account, id, payload);
    return c.json({ item: item ? await withAttachments(account, item) : null });
  }));

  app.delete("/items/:type/:id", async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    const type = assertType(c.req.param("type"));
    const id = c.req.param("id");
    const existing = await repository.getItem(account, id);
    if (!existing || existing.type !== type) return c.json({ error: "资料不存在或无权访问" }, 404);
    const attachments = await repository.listAttachments(account, id);
    for (const attachment of attachments) {
      const full = await repository.getAttachment(account, attachment.id);
      if (full && !await objectStore.deleteFile({ fileKey: full.storageKey })) throw new Error("附件删除失败，资料未删除");
      if (full) await repository.deleteAttachment(account, full.id);
    }
    await repository.deleteItem(account, id);
    return c.json({ ok: true });
  }));

  app.post("/items/:type/:id/attachments", bodyLimit({ maxSize: 6 * 1024 * 1024, onError: c => c.json({ error: "附件不能超过 5MB" }, 413) }), async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    assertType(c.req.param("type"));
    const item = await repository.getItem(account, c.req.param("id"));
    if (!item) return c.json({ error: "资料不存在或无权访问" }, 404);
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return c.json({ error: "请选择附件" }, 400);
    if (!allowedAttachments.has(file.type)) return c.json({ error: "仅支持 PDF、PNG 或 JPG 附件" }, 400);
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) return c.json({ error: "附件不能为空且不能超过 5MB" }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!validateAttachmentMagic(bytes, file.type)) return c.json({ error: "附件内容与声明格式不一致" }, 400);
    const extension = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : "jpg";
    const key = `profile-library/${randomUUID()}.${extension}`;
    await objectStore.uploadFile({ fileName: key, fileContent: bytes, contentType: file.type });
    try {
      const attachment = await repository.addAttachment(account, item.id, { name: file.name.slice(0, 180) || `attachment.${extension}`, storageKey: key, contentType: file.type, size: file.size });
      return c.json({ attachment: { id: attachment.id, itemId: attachment.itemId, name: attachment.name, contentType: attachment.contentType, size: attachment.size, createdAt: attachment.createdAt } }, 201);
    } catch (error) {
      await objectStore.deleteFile({ fileKey: key }).catch(() => false);
      throw error;
    }
  }));

  app.get("/attachments/:id/url", async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    const attachment = await repository.getAttachment(account, c.req.param("id"));
    if (!attachment) return c.json({ error: "附件不存在或无权访问" }, 404);
    const result = await objectStore.getPresignedUrl({ key: attachment.storageKey, download: true });
    return c.json({ url: result.url, expireTime: result.expireTime });
  }));

  app.delete("/attachments/:id", async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    const attachment = await repository.getAttachment(account, c.req.param("id"));
    if (!attachment) return c.json({ error: "附件不存在或无权访问" }, 404);
    if (!await objectStore.deleteFile({ fileKey: attachment.storageKey })) throw new Error("附件删除失败");
    await repository.deleteAttachment(account, attachment.id);
    return c.json({ ok: true });
  }));

  app.post("/ai/advice", async c => handle(c, async () => {
    const account = await access(c);
    if (account instanceof Response) return account;
    assertProfileDataKey();
    if (!allowAi(account, now())) return c.json({ error: "AI 请求过于频繁，请稍后再试" }, 429);
    const body = await jsonBody(c);
    const type = assertType(String(body.type || ""));
    const ids = Array.isArray(body.itemIds) ? [...new Set(body.itemIds.map(String))].slice(0, 20) : [];
    if (!ids.length || (type !== "body" && ids.length !== 1)) return c.json({ error: "请选择一份资料或一组身体历史记录" }, 400);
    const items = await Promise.all(ids.map(id => repository.getItem(account, id)));
    if (items.some(item => !item || item.type !== type)) return c.json({ error: "所选资料不存在或无权访问" }, 404);
    const selected = items as ProfileItem[];
    const minimal = selected.map(item => minimalAdvicePayload(type, item.payload));
    await loadModelSettings();
    const feature = getFeatureConfig("resume-tailor");
    const apiKey = feature?.apiKey || process.env.SILICONFLOW_API_KEY || process.env.AI_API_KEY || "";
    const baseUrl = feature?.baseUrl || process.env.AI_BASE_URL || "https://api.siliconflow.cn/v1";
    const model = feature?.model || process.env.AI_MODEL || "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B";
    if (!apiKey) return c.json({ error: "AI 模型尚未配置", code: "AI_NOT_CONFIGURED" }, 503);
    const response = await fetchImpl(resolveChatCompletionsUrl(baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        stream: false,
        messages: [
          { role: "system", content: "你是个人资料整理助手。只依据用户本次选择的字段提供简短信息整理和一般建议，不推断未提供的个人情况。输出 JSON：{\"summary\":\"120字以内\",\"advice\":[\"最多三条建议\"]}。涉及体检指标时只提示关注项并建议咨询专业医生，不作确定性诊断。" },
          { role: "user", content: JSON.stringify({ type, records: type === "body" ? minimal : minimal[0] }) },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return c.json({ error: `AI 服务返回 ${response.status}，资料未受影响` }, 502);
    const payload = await response.json().catch(() => null) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string") return c.json({ error: "AI 返回格式无效，资料未受影响" }, 502);
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return c.json({ error: "AI 未返回有效建议，资料未受影响" }, 502);
    const advice = JSON.parse(match[0]) as { summary?: unknown; advice?: unknown };
    const summary = String(advice.summary || "").trim().slice(0, 500);
    const suggestions = Array.isArray(advice.advice) ? advice.advice.slice(0, 3).map(value => String(value || "").trim().slice(0, 200)).filter(Boolean) : [];
    if (!summary || !suggestions.length) return c.json({ error: "AI 返回内容不完整，资料未受影响" }, 502);
    return c.json({ summary, advice: suggestions, generatedAt: new Date(now()).toISOString(), model });
  }));

  return app;
}

const defaultDependencies: ProfileDependencies = { repository: new DrizzleProfileRepository(), objectStore: storage };
export const profileRoutes = createProfileLibraryRoutes(defaultDependencies);

export async function profileResumeGuard(c: Context, next: Next): Promise<Response | void> {
  const account = await resolveProfileAccount(c);
  if (!account) return c.json({ error: "需要有效主账号会话", code: "ACCOUNT_REQUIRED" }, 401);
  if (!unlockExpiresAt(c, account)) return c.json({ error: "简历库已由个人资料库锁定", code: "PROFILE_LOCKED" }, 403);
  await next();
}

export { PROFILE_TYPES };
