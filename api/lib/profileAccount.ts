import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { Session } from "@contracts/constants";
import { verifyPlatformSession } from "../routes/platformAuth";
import { env } from "./env";

export async function resolveProfileAccount(c: Context): Promise<string | null> {
  if (getCookie(c, Session.cookieName)) {
    try {
      const { authenticateRequest } = await import("../kimi/auth");
      const user = await authenticateRequest(c.req.raw.headers);
      return `kimi:${user.id}`;
    } catch {
      return null;
    }
  }
  if (env.platformPassword && verifyPlatformSession(getCookie(c, "career_platform_sid"))) return "platform-owner";
  return null;
}
