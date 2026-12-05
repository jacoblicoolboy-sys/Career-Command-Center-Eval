import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * 个人资料结构化内容的应用层加密。
 *
 * 只用服务端环境变量中的 32 字节密钥；密钥缺失/格式错误/解密失败都抛错，
 * 调用方必须返回安全失败，不能回退明文。
 */
export class ProfileCryptoError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ProfileCryptoError";
    this.code = code;
  }
}

function keyFromEnvironment(): Buffer {
  const raw = String(process.env.PROFILE_LIBRARY_ENCRYPTION_KEY || "").trim();
  if (!raw) throw new ProfileCryptoError("PROFILE_KEY_MISSING", "个人资料库加密密钥未配置。");
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) key = Buffer.from(raw, "hex");
  else {
    try { key = Buffer.from(raw, "base64"); } catch { key = Buffer.alloc(0); }
  }
  if (key.length !== 32) key = Buffer.from(raw, "utf8");
  if (key.length !== 32) {
    throw new ProfileCryptoError("PROFILE_KEY_INVALID", "个人资料库加密密钥必须是 32 字节（hex/base64 或原文）。");
  }
  return key;
}

export function encryptProfileJson(value: unknown, key?: Buffer): string {
  const useKey = key || keyFromEnvironment();
  if (useKey.length !== 32) throw new ProfileCryptoError("PROFILE_KEY_INVALID", "个人资料库加密密钥长度不正确。");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", useKey, iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptProfileJson<T = unknown>(payload: string, key?: Buffer): T {
  const useKey = key || keyFromEnvironment();
  if (useKey.length !== 32) throw new ProfileCryptoError("PROFILE_KEY_INVALID", "个人资料库加密密钥长度不正确。");
  const parts = String(payload || "").split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new ProfileCryptoError("PROFILE_CIPHERTEXT_INVALID", "个人资料密文格式不正确。");
  }
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const encrypted = Buffer.from(parts[3], "base64url");
    const decipher = createDecipheriv("aes-256-gcm", useKey, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(plaintext.toString("utf8")) as T;
  } catch {
    throw new ProfileCryptoError("PROFILE_DECRYPT_FAILED", "个人资料解密失败，已安全停止读取。");
  }
}

/** AI 输入最小化：按字段白名单外再隐藏常见手机号、身份证、邮箱和地址线索。 */
export function redactSensitiveText(value: unknown, max = 1200): string {
  return String(value ?? "")
    .replace(/\b1[3-9]\d{9}\b/g, "[手机号已隐藏]")
    .replace(/\b\d{17}[\dXx]\b/g, "[身份证号已隐藏]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[邮箱已隐藏]")
    .replace(/(?:地址|住址|家庭住址)[:：]\s*[^\n，。；;]+/g, "地址已隐藏")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
