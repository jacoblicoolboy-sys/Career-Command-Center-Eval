import { afterEach, describe, expect, it } from "vitest";
import { decryptProfileJson, encryptProfileJson, ProfileCryptoError, redactSensitiveText } from "./profileCrypto";

const originalKey = process.env.PROFILE_LIBRARY_ENCRYPTION_KEY;
const key = Buffer.from("0123456789abcdef0123456789abcdef").toString("hex");

afterEach(() => {
  if (originalKey === undefined) delete process.env.PROFILE_LIBRARY_ENCRYPTION_KEY;
  else process.env.PROFILE_LIBRARY_ENCRYPTION_KEY = originalKey;
});

describe("profile library encryption", () => {
  it("round-trips structured data and does not include plaintext in the ciphertext envelope", () => {
    process.env.PROFILE_LIBRARY_ENCRYPTION_KEY = key;
    const value = { heightCm: "175", weightKg: "68.5", notes: "体检备注" };
    const encrypted = encryptProfileJson(value);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(encrypted).not.toContain("175");
    expect(decryptProfileJson(encrypted)).toEqual(value);
  });

  it("fails safely for missing, invalid and tampered ciphertext", () => {
    delete process.env.PROFILE_LIBRARY_ENCRYPTION_KEY;
    expect(() => encryptProfileJson({ x: 1 })).toThrow(ProfileCryptoError);
    process.env.PROFILE_LIBRARY_ENCRYPTION_KEY = key;
    const encrypted = encryptProfileJson({ x: 1 });
    const parts = encrypted.split(".");
    parts[3] = `${parts[3].slice(0, -2)}AA`;
    expect(() => decryptProfileJson(parts.join("."))).toThrow(ProfileCryptoError);
    expect(() => decryptProfileJson("not-a-ciphertext")).toThrow(ProfileCryptoError);
  });

  it("redacts common identity fields before model input", () => {
    const value = redactSensitiveText("手机号 13812345678，身份证 110101199001011234，邮箱 a@b.com，地址：朝阳区某路");
    expect(value).not.toContain("13812345678");
    expect(value).not.toContain("110101199001011234");
    expect(value).not.toContain("a@b.com");
    expect(value).toContain("手机号已隐藏");
  });
});
