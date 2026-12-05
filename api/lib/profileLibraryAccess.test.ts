import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../kimi/auth", () => ({ authenticateRequest: vi.fn(async () => null) }));
vi.mock("../routes/platformAuth", () => ({ verifyPlatformSession: vi.fn(() => true) }));

const mocks = vi.hoisted(() => ({
  getProfileAccess: vi.fn(),
  recordProfileFailure: vi.fn(async () => undefined),
  resetProfileFailures: vi.fn(async () => undefined),
}));
vi.mock("../queries/profileLibrary", () => ({
  createProfileSession: vi.fn(async () => undefined),
  findProfileSession: vi.fn(async () => null),
  getProfileAccess: mocks.getProfileAccess,
  recordProfileFailure: mocks.recordProfileFailure,
  resetProfileFailures: mocks.resetProfileFailures,
  revokeProfileSession: vi.fn(async () => undefined),
}));

import { checkProfilePasswordAttempt, hashProfilePassword, profileSessionToken, ProfileAccessError, verifyProfilePassword } from "./profileLibraryAccess";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("profile library access password", () => {
  it("uses bcrypt hashes and never compares plaintext directly", async () => {
    const hash = await hashProfilePassword("long-password");
    expect(hash).not.toContain("long-password");
    expect(await verifyProfilePassword("long-password", hash)).toBe(true);
    expect(await verifyProfilePassword("wrong-password", hash)).toBe(false);
  });

  it("records a failure on wrong password and resets on success", async () => {
    const hash = await hashProfilePassword("long-password");
    mocks.getProfileAccess.mockResolvedValue({ ownerId: "user:A", passwordHash: hash, failedAttempts: 0, lockedUntil: null });
    await expect(checkProfilePasswordAttempt("user:A", "wrong")).rejects.toMatchObject({ code: "PROFILE_PASSWORD_WRONG" });
    expect(mocks.recordProfileFailure).toHaveBeenCalledWith("user:A", 5, 5);

    await expect(checkProfilePasswordAttempt("user:A", "long-password")).resolves.toMatchObject({ ok: true });
    expect(mocks.resetProfileFailures).toHaveBeenCalledWith("user:A");
  });

  it("rejects locked accounts before verifying and creates short random session hashes", async () => {
    mocks.getProfileAccess.mockResolvedValue({
      ownerId: "user:A", passwordHash: "unused", failedAttempts: 5,
      lockedUntil: new Date(Date.now() + 60_000).toISOString(),
    });
    await expect(checkProfilePasswordAttempt("user:A", "long-password")).rejects.toMatchObject({ status: 429 });
    expect(mocks.recordProfileFailure).not.toHaveBeenCalled();

    const session = profileSessionToken();
    expect(session.token.length).toBeGreaterThan(20);
    expect(session.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(session.hash).not.toBe(session.token);
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("exposes a typed safe error without the supplied password", () => {
    const error = new ProfileAccessError("PROFILE_LOCKED", "未解锁", 401);
    expect(error.status).toBe(401);
    expect(error.message).not.toContain("password");
  });
});
