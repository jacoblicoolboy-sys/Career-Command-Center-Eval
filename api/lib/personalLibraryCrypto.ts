import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "pl-v1";

export class PersonalLibraryCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersonalLibraryCryptoError";
  }
}

function deriveKey(secret: string): Buffer {
  const trimmed = secret.trim();
  if (!trimmed) throw new PersonalLibraryCryptoError("PERSONAL_LIBRARY_ENCRYPTION_KEY 未配置");
  if (/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) {
    const decoded = Buffer.from(trimmed, "base64");
    if (decoded.length === 32) return decoded;
  }
  return createHash("sha256").update(`personal-library:${trimmed}`).digest();
}

export function encryptLibraryJson(value: unknown, secret = process.env.PERSONAL_LIBRARY_ENCRYPTION_KEY ?? ""): string {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptLibraryJson<T>(ciphertext: string, secret = process.env.PERSONAL_LIBRARY_ENCRYPTION_KEY ?? ""): T {
  const parts = String(ciphertext || "").split(".");
  if (parts.length !== 4 || parts[0] !== PREFIX) throw new PersonalLibraryCryptoError("资料库密文格式无效");
  try {
    const key = deriveKey(secret);
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const data = Buffer.from(parts[3], "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch (error) {
    if (error instanceof PersonalLibraryCryptoError) throw error;
    throw new PersonalLibraryCryptoError("资料库解密失败：密钥缺失、密钥不匹配或数据已损坏");
  }
}
