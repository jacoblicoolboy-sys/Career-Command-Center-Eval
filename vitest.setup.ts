import { beforeAll, expect } from "vitest";

/**
 * voice /status 会在请求内首次动态加载数据库连接。
 * 把这次仅由模块转换产生的耗时移到测试计时之外；不连接数据库、不改变断言。
 */
beforeAll(async () => {
  const testPath = expect.getState().testPath?.replace(/\\/g, "/") || "";
  if (!testPath.endsWith("api/routes/voice.test.ts")) return;
  await import("./api/queries/connection");
}, 30_000);
