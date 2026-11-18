import type { Hono } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import fs from "fs";
import path from "path";

type App = Hono<{ Bindings: HttpBindings }>;

export function serveStaticFiles(app: App) {
  const distPath = path.resolve(import.meta.dirname, "../dist/public");

  // HTML 不缓存：主页面更新后，记事本等 iframe 静态页也必须立即取新版本。
  // 带内容哈希的 JS/CSS 资源仍沿用默认缓存策略。
  app.use("*", async (c, next) => {
    await next();
    if (c.req.path === "/" || c.req.path.endsWith(".html")) {
      c.header("Cache-Control", "no-store, max-age=0");
    }
  });

  app.use("*", serveStatic({ root: "./dist/public" }));

  app.notFound((c) => {
    const accept = c.req.header("accept") ?? "";
    if (!accept.includes("text/html")) {
      return c.json({ error: "Not Found" }, 404);
    }
    const indexPath = path.resolve(distPath, "index.html");
    const content = fs.readFileSync(indexPath, "utf-8");
    return c.html(content);
  });
}
