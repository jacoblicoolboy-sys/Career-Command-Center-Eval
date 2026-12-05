import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createPlatformSession, platformAuthRoutes } from "./platformAuth";
import { profileResumeGuard } from "./profileLibrary";
import { createProfileUnlockToken, PROFILE_UNLOCK_COOKIE } from "../lib/profileSecurity";
import { env } from "../lib/env";

const originalPassword = env.platformPassword;
const originalPlatformSecret = env.platformSessionSecret;
const originalSecret = process.env.PLATFORM_SESSION_SECRET;

describe("profile resume guard and main-account logout", () => {
  beforeEach(() => {
    env.platformPassword = "platform-test-password";
    env.platformSessionSecret = "platform-test-session-secret";
    process.env.PLATFORM_SESSION_SECRET = "platform-test-session-secret";
  });

  afterEach(() => {
    env.platformPassword = originalPassword;
    env.platformSessionSecret = originalPlatformSecret;
    if (originalSecret === undefined) delete process.env.PLATFORM_SESSION_SECRET; else process.env.PLATFORM_SESSION_SECRET = originalSecret;
  });

  function app() {
    const instance = new Hono();
    instance.use("/resumes/*", profileResumeGuard);
    instance.get("/resumes/fixture.pdf", c => c.text("ok"));
    return instance;
  }

  it("requires both the main account and profile unlock for static resume files", async () => {
    expect((await app().request("/resumes/fixture.pdf")).status).toBe(401);
    const mainCookie = `career_platform_sid=${createPlatformSession()}`;
    expect((await app().request("/resumes/fixture.pdf", { headers: { cookie: mainCookie } })).status).toBe(403);
    const unlock = createProfileUnlockToken("platform-owner");
    const response = await app().request("/resumes/fixture.pdf", { headers: { cookie: `${mainCookie}; ${PROFILE_UNLOCK_COOKIE}=${unlock.token}` } });
    expect(response.status).toBe(200);
  });

  it("clears the main and profile sessions on logout", async () => {
    const response = await platformAuthRoutes.request("/logout", { method: "POST" });
    expect(response.status).toBe(303);
    const cookie = response.headers.get("set-cookie") || "";
    expect(cookie).toContain("career_platform_sid=");
    expect(cookie).toContain("career_profile_unlock=");
  });

  it("does not accept an expired unlock token", async () => {
    const now = Date.now();
    const mainCookie = `career_platform_sid=${createPlatformSession(now)}`;
    const expired = createProfileUnlockToken("platform-owner", now - 16 * 60_000);
    const response = await app().request("/resumes/fixture.pdf", { headers: { cookie: `${mainCookie}; ${PROFILE_UNLOCK_COOKIE}=${expired.token}` } });
    expect(response.status).toBe(403);
  });
});
