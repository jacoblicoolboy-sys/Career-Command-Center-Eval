import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  findLoanStatisticsState,
  saveLoanStatisticsState,
} from "./queries/loanStatistics";

const bodyCap = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) => c.json({ error: "贷款统计状态内容过大。" }, 413),
});

const storageSchema = z
  .record(z.string().min(1).max(128), z.string().max(20_000))
  .refine(
    (storage) => {
      const keys = Object.keys(storage);
      return keys.length <= 30 && keys.every((key) => key.startsWith("loan-"));
    },
    { message: "只允许保存贷款模块的 loan-* 本地状态。" },
  );

const saveSchema = z.object({
  storage: storageSchema,
});

export const loanStatisticsRoutes = new Hono();

loanStatisticsRoutes.get("/state", async (c) => {
  try {
    const row = await findLoanStatisticsState();
    return c.json({
      state: row?.state ?? null,
      updatedAt: row?.updatedAt ?? null,
      storage: row?.state.storage ?? {},
    });
  } catch (error) {
    console.error("[loan-statistics] read state failed", error);
    return c.json(
      { error: "贷款统计云同步读取失败，可先使用本机缓存。", state: null, storage: {} },
      503,
    );
  }
});

loanStatisticsRoutes.put("/state", bodyCap, async (c) => {
  const parsed = saveSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "贷款统计状态格式不正确。" }, 400);
  }

  try {
    const row = await saveLoanStatisticsState(parsed.data.storage);
    return c.json({ ok: true, state: row.state, storage: row.state.storage, updatedAt: row.updatedAt });
  } catch (error) {
    console.error("[loan-statistics] save state failed", error);
    return c.json({ error: "贷款统计云同步保存失败，本机偏好仍保留在浏览器。" }, 503);
  }
});
