import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { HttpBindings } from "@hono/node-server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { createContext } from "./context";
import { env } from "./lib/env";
import { createOAuthCallbackHandler } from "./kimi/auth";
import { Paths } from "@contracts/constants";
import { log } from "./lib/logger";
import { handleClientLog } from "./lib/clientlog";
import { REQUEST_ID_HEADER, runWithRequestId } from "./lib/requestcontext";
import { jobsRoutes } from "./routes/jobs";
import { githubRoutes } from "./routes/github";
import { resumeRoutes } from "./routes/resumes";
import { createPersonalLibraryRoutes } from "./routes/personalLibrary";
import { MySqlLibraryRepository } from "./lib/personalLibraryMysqlStore";
import { MemoryLibraryRepository } from "./lib/personalLibraryStore";
import { storage } from "./lib/storage";
import { aiRoutes } from "./routes/ai";
import { voiceRoutes } from "./routes/voice";
import { loanStatisticsRoutes } from "./loanStatisticsRouter";
import { notepadLegacyRoutes } from "./routes/notepadLegacy";
import { platformAuthRoutes, requirePlatformAuth } from "./routes/platformAuth";
import { modelSettingsRoutes } from "./routes/modelSettings";

const app = new Hono<{ Bindings: HttpBindings }>();

// One middleware for both halves of request observability, because they need the
// same scope and the same id:
//   - G3 correlation: mint a request id, echo it on the response header (what the
//     browser logger reads), and run the rest of the request inside it so every
//     server log line carries it.
//   - G4 access log: one line per request with method/path/status/duration, so
//     "who called what and how long did it take" is answerable. Until now only
//     failures were logged at all, and success left no trace.
// /api/log is skipped: it is the browser's log sink, and an access line per
// POSTed batch would be self-amplifying noise in the very file it writes.
app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  if (c.req.path === "/api/log") {
    await next();
    return;
  }
  const start = Date.now();
  await runWithRequestId(requestId, async () => {
    await next();
    // Set the header AFTER next(): the tRPC route hands Hono a raw Response
    // built by fetchRequestHandler, which carries its own headers, so a
    // c.header() called before dispatch is dropped on that path. Setting it on
    // the resolved c.res covers every route, including the tRPC one.
    c.res.headers.set(REQUEST_ID_HEADER, requestId);
    // Only /api/* is logged. In production serveStaticFiles() registers a
    // catch-all AFTER this middleware, so a page load pulls in every asset as
    // its own request — logging those would bury the API calls the agent reads
    // this file for, and inflate the log for no diagnostic gain.
    if (!c.req.path.startsWith("/api/")) return;
    log.info("request", {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - start,
    });
  });
});

// 平台密码门：密码页、退出和会话查询保持公开，其余页面、静态项目与 API 全部需要会话。
app.route("/", platformAuthRoutes);
app.use("*", requirePlatformAuth);

// Scoped to the tRPC route, NOT global: on the dev server (@hono/vite-dev-server)
// a global bodyLimit breaks bodyless requests. Hono's bodyLimit reads any truthy
// request stream to the end and then rebuilds the Request with `new Request(raw,
// { body, duplex: "half" })`; the dev server's Response/Request class makes that
// rebuild throw `TypeError: Cannot read private member #state ...`, so every
// bodyless request (DELETE/PATCH on the app's own REST routes) 500s at dispatch.
// /api/log keeps its own 64KB caps in lib/clientlog.ts, so it needs no middleware.
app.use("/api/trpc/*", bodyLimit({ maxSize: 50 * 1024 * 1024 }));
app.get(Paths.oauthCallback, createOAuthCallbackHandler());
app.use("/api/trpc/*", async (c) => {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext,
  });
});
// Browser-side log sink (see lib/clientlog.ts). Must be registered before the
// /api/* 404 catch-all below. bodyLimit guards it too: lib/clientlog.ts caps the
// body itself, but only AFTER Hono has read it into memory, and this route sits
// on the public preview URL — the cap has to bite before the read.
app.post(
  "/api/log",
  bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.body(null, 413) }),
  handleClientLog,
);
// 原版记事本兼容 API（/api/state、/api/items、/api/ai、/api/config、/api/stt）。
// 必须先于 aiRoutes 注册：它占用了 POST /api/ai 这个精确路径，而简历路由挂在
// /api/ai/* 之下，先注册精确路径后两者才能共存。
app.route("/api", notepadLegacyRoutes);
// 企业官网岗位检索与 GitHub 只读连接，必须早于 /api/* 404。
app.route("/api/jobs", jobsRoutes);
app.route("/api/github", githubRoutes);
app.route("/api/resumes", resumeRoutes);
const libraryRepository = process.env.PERSONAL_LIBRARY_STORE === "memory"
  ? new MemoryLibraryRepository()
  : new MySqlLibraryRepository();
app.route("/api/library", createPersonalLibraryRoutes({ repository: libraryRepository, attachmentStorage: storage }));
app.route("/api/ai", aiRoutes);
app.route("/api/voice", voiceRoutes);
app.route("/api/model-settings", modelSettingsRoutes);
// 贷款统计静态模块的单行 JSON 云状态（偏好/方案设置），与 progress_board_state 同模式。
app.route("/api/loan-statistics", loanStatisticsRoutes);
app.all("/api/*", (c) => c.json({ error: "Not Found" }, 404));

// Unhandled request errors must reach /tmp/kimi-logs/app.log, not just stdout:
// that file is what the building agent reads when a preview 500s, and without
// this the log looks clean while the request actually failed. Response stays a
// generic 500 (no stack leaked to the caller); the detail goes to the log only.
app.onError((err, c) => {
  log.error("unhandled request error", {
    method: c.req.method,
    path: c.req.path,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  return c.json({ error: "Internal Server Error" }, 500);
});

export default app;

if (env.isProduction) {
  const { serve } = await import("@hono/node-server");
  const { serveStaticFiles } = await import("./lib/vite");
  serveStaticFiles(app);

  const port = parseInt(process.env.PORT || "3000");
  serve({ fetch: app.fetch, port }, () => {
    log.info(`Server running on http://localhost:${port}/`);
  });
}
