import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProfileUnlockToken,
  decryptProfileJson,
  encryptProfileJson,
  hashProfilePassword,
  verifyProfilePassword,
  verifyProfileUnlockToken,
} from "./profileSecurity";

const originalKey = process.env.PROFILE_DATA_KEY;
const originalSecret = process.env.PROFILE_SESSION_SECRET;

describe("profile security primitives", () => {
  beforeEach(() => {
    process.env.PROFILE_DATA_KEY = Buffer.alloc(32, 11).toString("base64");
    process.env.PROFILE_SESSION_SECRET = "profile-test-session-secret";
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.PROFILE_DATA_KEY; else process.env.PROFILE_DATA_KEY = originalKey;
    if (originalSecret === undefined) delete process.env.PROFILE_SESSION_SECRET; else process.env.PROFILE_SESSION_SECRET = originalSecret;
  });

  it("encrypts sensitive payloads with authenticated encryption", () => {
    const source = { heightCm: 172, note: "仿真敏感备注" };
    const encrypted = encryptProfileJson(source);
    expect(encrypted.ciphertext).not.toContain("仿真敏感备注");
    expect(decryptProfileJson(encrypted)).toEqual(source);
    expect(() => decryptProfileJson({ ...encrypted, tag: Buffer.alloc(16, 1).toString("base64") })).toThrow("解密失败");
  });

  it("fails closed when the data key is missing or invalid", () => {
    process.env.PROFILE_DATA_KEY = "invalid";
    expect(() => encryptProfileJson({ secret: true })).toThrow("PROFILE_DATA_KEY");
  });

  it("expires unlock sessions and binds them to the account", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    const issued = createProfileUnlockToken("user-a", now);
    expect(verifyProfileUnlockToken(issued.token, "user-a", now + 14 * 60_000)?.expiresAt).toBe(issued.expiresAt);
    expect(verifyProfileUnlockToken(issued.token, "user-a", now + 16 * 60_000)).toBeNull();
    expect(verifyProfileUnlockToken(issued.token, "user-b", now)).toBeNull();
  });

  it("stores only a bcrypt password hash", async () => {
    const hash = await hashProfilePassword("profile-password-123");
    expect(hash).not.toContain("profile-password-123");
    expect(hash.startsWith("$2")).toBe(true);
    expect(await verifyProfilePassword("profile-password-123", hash)).toBe(true);
    expect(await verifyProfilePassword("wrong-password-123", hash)).toBe(false);
  });
});
