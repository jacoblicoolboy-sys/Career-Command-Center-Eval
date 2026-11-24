import { sql } from "drizzle-orm";
import type { ModelTarget } from "@contracts/modelSettings";

async function database() {
  const { getDb } = await import("../queries/connection");
  return getDb();
}

/**
 * 简历与语音模型原来只能从环境变量读取。这里只保存“目标入口 → 模型 ID”，
 * 密钥和 Base URL 仍留在原环境变量/记事本配置中。表按需创建，无需额外迁移。
 */
const overrides = new Map<ModelTarget, string>();
let ready: Promise<void> | null = null;
let lastLoadedAt = 0;
const CACHE_MS = 5_000;

async function init(): Promise<void> {
  await (await database()).execute(sql`CREATE TABLE IF NOT EXISTS model_settings (
    target VARCHAR(40) PRIMARY KEY,
    model VARCHAR(191) NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`);
}

function ensureReady(): Promise<void> {
  if (!ready) {
    ready = init().catch(error => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

type RawRow = { target?: unknown; model?: unknown };

export async function loadModelSettings(force = false): Promise<void> {
  await ensureReady();
  if (!force && Date.now() - lastLoadedAt < CACHE_MS) return;
  const result = await (await database()).execute(sql`SELECT target, model FROM model_settings`);
  const rows = Array.isArray(result) ? result[0] : result;
  overrides.clear();
  if (Array.isArray(rows)) {
    for (const row of rows as RawRow[]) {
      const target = String(row.target || "") as ModelTarget;
      const model = String(row.model || "").trim();
      if (["resume", "voice-company", "voice-fallback"].includes(target) && model) {
        overrides.set(target, model);
      }
    }
  }
  lastLoadedAt = Date.now();
}

export function getModelOverride(target: ModelTarget): string {
  return overrides.get(target) || "";
}

export async function saveModelSetting(target: ModelTarget, model: string): Promise<void> {
  if (!["resume", "voice-company", "voice-fallback"].includes(target)) {
    throw new Error("该入口使用自己的配置存储");
  }
  await ensureReady();
  await (await database()).execute(
    sql`INSERT INTO model_settings (target, model) VALUES (${target}, ${model})
      ON DUPLICATE KEY UPDATE model = VALUES(model)`,
  );
  overrides.set(target, model);
  lastLoadedAt = Date.now();
}
