import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { getCookie } from "hono/cookie";
import type { Context } from "hono";

export const PROFILE_UNLOCK_COOKIE = "career_profile_unlock";
export const PROFILE_UNLOCK_SECONDS = 15 * 60;

type EncryptedValue = { ciphertext: string; iv: string; tag: string };

function dataKey(): Buffer {
  const value = process.env.PROFILE_DATA_KEY?.trim() || "";
  const key = /^[0-9a-fA-F]{64}$/.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
  if (key.length !== 32) throw Object.assign(new Error("PROFILE_DATA_KEY 未配置或格式无效，无法安全处理个人资料"), { status: 503, code: "PROFILE_KEY_UNAVAILABLE" });
  return key;
}

export function assertProfileDataKey(): void {
  dataKey();
}

export function encryptProfileJson(value: unknown): EncryptedValue {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

export function decryptProfileJson<T>(value: EncryptedValue): T {
  try {
    const decipher = createDecipheriv("aes-256-gcm", dataKey(), Buffer.from(value.iv, "base64"));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    const plaintext = Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]).toString("utf8");
    return JSON.parse(plaintext) as T;
  } catch {
    throw Object.assign(new Error("个人资料解密失败，已停止返回数据"), { status: 503, code: "PROFILE_DECRYPT_FAILED" });
  }
}

export function encryptProfileText(value: string): EncryptedValue {
  return encryptProfileJson(value);
}

export function decryptProfileText(value: EncryptedValue): string {
  return decryptProfileJson<string>(value);
}

function sessionSecret(): string {
  return process.env.PROFILE_SESSION_SECRET || process.env.PLATFORM_SESSION_SECRET || process.env.APP_SECRET || "";
}

function sign(payload: string): string {
  if (!sessionSecret()) throw Object.assign(new Error("资料库会话密钥未配置"), { status: 503, code: "PROFILE_SESSION_UNAVAILABLE" });
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

function equalSignature(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export function createProfileUnlockToken(accountId: string, now = Date.now()): { token: string; expiresAt: number } {
  const expiresAt = Math.floor(now / 1000) + PROFILE_UNLOCK_SECONDS;
  const payload = Buffer.from(JSON.stringify({ sub: accountId, exp: expiresAt, nonce: randomUUID() })).toString("base64url");
  return { token: `${payload}.${sign(payload)}`, expiresAt };
}

export function verifyProfileUnlockToken(token: string | undefined, accountId: string, now = Date.now()): { expiresAt: number } | null {
  if (!token || !sessionSecret()) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined || !equalSignature(sign(payload), signature)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown; exp?: unknown };
    if (data.sub !== accountId || typeof data.exp !== "number" || data.exp <= Math.floor(now / 1000)) return null;
    return { expiresAt: data.exp };
  } catch {
    return null;
  }
}

export function unlockExpiresAt(c: Context, accountId: string, now = Date.now()): number | null {
  return verifyProfileUnlockToken(getCookie(c, PROFILE_UNLOCK_COOKIE), accountId, now)?.expiresAt ?? null;
}

export async function hashProfilePassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyProfilePassword(password: string, hash: string): Promise<boolean> {
  if (!hash) return false;
  return bcrypt.compare(password, hash);
}
