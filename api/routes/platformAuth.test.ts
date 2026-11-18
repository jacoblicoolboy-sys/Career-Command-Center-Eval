import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";

let auth: typeof import("./platformAuth");
let previousSecret: string | undefined;
let previousPassword: string | undefined;

beforeAll(async () => {
  previousSecret = process.env.APP_SECRET;
  previousPassword = process.env.PLATFORM_PASSWORD;
  process.env.APP_SECRET = "test-session-secret-with-enough-entropy";
  process.env.PLATFORM_PASSWORD = "correct horse battery staple";
  auth = await import("./platformAuth");
});

afterAll(() => {
  if (previousSecret === undefined) delete process.env.APP_SECRET;
  else process.env.APP_SECRET = previousSecret;
  if (previousPassword === undefined) delete process.env.PLATFORM_PASSWORD;
  else process.env.PLATFORM_PASSWORD = previousPassword;
});

describe("platform password sessions", () => {
  it("accepts a valid session and rejects tampering or expiry", () => {
    const token = auth.createPlatformSession(0);
    expect(auth.verifyPlatformSession(token, 0)).toBe(true);
    expect(auth.verifyPlatformSession(`${token}x`, 0)).toBe(false);
    expect(auth.verifyPlatformSession(token, 8 * 24 * 60 * 60 * 1000)).toBe(false);
  });

  it("only allows local post-login destinations", () => {
    expect(auth.safeNextPath("/#notepad")).toBe("/#notepad");
    expect(auth.safeNextPath("https://example.com")).toBe("/");
    expect(auth.safeNextPath("//example.com")).toBe("/");
    expect(auth.safeNextPath("/login")).toBe("/");
  });

  it("protects pages and APIs and accepts the configured password", async () => {
    const app = new Hono();
    app.route("/", auth.platformAuthRoutes);
    app.use("*", auth.requirePlatformAuth);
    app.get("/private", (c) => c.text("private"));

    const anonymousPage = await app.request("/private");
    expect(anonymousPage.status).toBe(302);
    expect(anonymousPage.headers.get("location")).toBe("/login?next=%2Fprivate");

    const anonymousApi = await app.request("/api/state");
    expect(anonymousApi.status).toBe(401);

    const wrong = await app.request("/login", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "password=wrong&next=%2Fprivate",
    });
    expect(wrong.status).toBe(401);

    const login = await app.request("/login", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `password=${encodeURIComponent("correct horse battery staple")}&next=%2Fprivate`,
    });
    expect(login.status).toBe(303);
    expect(login.headers.get("location")).toBe("/private");
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toContain("career_platform_sid=");

    const privatePage = await app.request("/private", { headers: { Cookie: cookie || "" } });
    expect(privatePage.status).toBe(200);
    expect(await privatePage.text()).toBe("private");
  });
});
