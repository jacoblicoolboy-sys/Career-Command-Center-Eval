import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { env } from "./env";
import { getSessionCookieOptions } from "./cookies";
import { authenticateRequest } from "../kimi/auth";
import { verifyPlatformSession } from "../routes/platformAuth";
import {
  PROFILE_LOCK_MINUTES,
  PROFILE_MAX_FAILED_ATTEMPTS,
  PROFILE_SESSION_COOKIE,
  PROFILE_SESSION_MINUTES,
} from "@contracts/profileLibrary";
import {
  createProfileSession,
  findProfileSession,
  getProfileAccess,
  recordProfileFailure,
  resetProfileFailures,
  revokeProfileSession,
} from "../queries/profileLibrary";

export class ProfileAccessError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(code: string, message: string, status = 401) {
    super(message);
    this.name = "ProfileAccessError";
    this.code = code;
    this.status = status;
  }
}

export type ProfileOwner = { ownerId: string; userId: number | null };

export async function hashProfilePassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyProfilePassword(password: string, hash: string): Promise<boolean> {
  try { return await bcrypt.compare(password, hash); } catch { return false; }
}

export function profileSessionToken(): { token: string; hash: string; expiresAt: Date } {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  return { token, hash, expiresAt: new Date(Date.now() + PROFILE_SESSION_MINUTES * 60_000) };
}

export function profileTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** 主账号：优先 Kimi 用户；否则使用已配置的平台密码会话；单用户评测回退到固定 owner。 */
export async function resolveProfileOwner(c: Context): Promise<ProfileOwner> {
  const user = await authenticateRequest(c.req.raw.headers).catch(() => null);
  if (user) return { ownerId: `user:${user.id}`, userId: user.id };
  if (env.platformPassword) {
    const platformToken = getCookie(c, "career_platform_sid");
    if (!verifyPlatformSession(platformToken)) {
      throw new ProfileAccessError("MAIN_AUTH_REQUIRED", "主账号登录已失效，请重新登录。", 401);
    }
  }
  return { ownerId: "platform:single", userId: null };
}

export function setProfileSessionCookie(c: Context, token: string): void {
  setCookie(c, PROFILE_SESSION_COOKIE, token, {
    ...getSessionCookieOptions(c.req.raw.headers),
    maxAge: PROFILE_SESSION_MINUTES * 60,
  });
}

export function clearProfileSessionCookie(c: Context): void {
  deleteCookie(c, PROFILE_SESSION_COOKIE, { path: "/" });
}

export async function requireUnlockedProfile(c: Context): Promise<ProfileOwner & { sessionHash: string }> {
  const owner = await resolveProfileOwner(c);
  const token = getCookie(c, PROFILE_SESSION_COOKIE);
  if (!token) throw new ProfileAccessError("PROFILE_LOCKED", "个人资料库未解锁。", 401);
  const sessionHash = profileTokenHash(token);
  const session = await findProfileSession(owner.ownerId, sessionHash);
  if (!session) throw new ProfileAccessError("PROFILE_LOCKED", "个人资料库解锁已过期，请重新输入访问密码。", 401);
  return { ...owner, sessionHash };
}

export async function issueProfileSession(c: Context, ownerId: string): Promise<{ expiresAt: string }> {
  const session = profileSessionToken();
  await createProfileSession(ownerId, session.hash, session.expiresAt);
  setProfileSessionCookie(c, session.token);
  return { expiresAt: session.expiresAt.toISOString() };
}

export async function revokeCurrentProfileSession(c: Context, ownerId: string): Promise<void> {
  const token = getCookie(c, PROFILE_SESSION_COOKIE);
  if (token) await revokeProfileSession(ownerId, profileTokenHash(token)).catch(() => undefined);
  clearProfileSessionCookie(c);
}

export async function checkProfilePasswordAttempt(ownerId: string, password: string): Promise<{ access: Awaited<ReturnType<typeof getProfileAccess>>; ok: boolean }> {
  const access = await getProfileAccess(ownerId);
  if (!access) return { access, ok: false };
  if (access.lockedUntil && Date.parse(access.lockedUntil) > Date.now()) {
    throw new ProfileAccessError("PROFILE_RATE_LIMITED", `尝试次数过多，请 ${PROFILE_LOCK_MINUTES} 分钟后再试。`, 429);
  }
  const ok = await verifyProfilePassword(password, access.passwordHash);
  if (!ok) {
    await recordProfileFailure(ownerId, PROFILE_MAX_FAILED_ATTEMPTS, PROFILE_LOCK_MINUTES);
    throw new ProfileAccessError("PROFILE_PASSWORD_WRONG", "访问密码不正确。", 401);
  }
  await resetProfileFailures(ownerId);
  return { access, ok: true };
}
