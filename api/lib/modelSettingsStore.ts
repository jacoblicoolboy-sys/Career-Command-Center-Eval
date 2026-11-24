import { sql } from "drizzle-orm";
import { MODEL_TARGET_IDS, type FeatureApiConfig, type ModelTarget } from "@contracts/modelSettings";

async function database() {
  const { getDb } = await import("../queries/connection");
  return getDb();
}

/** 每个功能一份完整配置，密钥仅在服务端读取，绝不经状态接口返回。 */
const overrides = new Map<ModelTarget, FeatureApiConfig>();
let ready: Promise<void> | null = null;
let lastLoadedAt = 0;
const CACHE_MS = 5_000;

async function init(): Promise<void> {
  const db = await database();
  await db.execute(sql`CREATE TABLE IF NOT EXISTS model_settings (
    target VARCHAR(64) PRIMARY KEY,
    model VARCHAR(191) NOT NULL,
    base_url TEXT NOT NULL,
    api_key TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`);
  // 兼容 PR 初审阶段只含 target/model 的表；重复列错误表示已经迁移完成。
  for (const column of ["base_url", "api_key"]) {
    try {
      await db.execute(sql.raw(`ALTER TABLE model_settings ADD COLUMN ${column} TEXT NOT NULL`));
    } catch (error) {
      const code = (error as { cause?: { code?: string }; code?: string }).cause?.code || (error as { code?: string }).code;
      if (code !== "ER_DUP_FIELDNAME") throw error;
    }
  }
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

type RawRow = { target?: unknown; model?: unknown; base_url?: unknown; api_key?: unknown };

export async function loadModelSettings(force = false): Promise<void> {
  await ensureReady();
  if (!force && Date.now() - lastLoadedAt < CACHE_MS) return;
  const result = await (await database()).execute(sql`SELECT target, model, base_url, api_key FROM model_settings`);
  const rows = Array.isArray(result) ? result[0] : result;
  overrides.clear();
  if (Array.isArray(rows)) {
    for (const row of rows as RawRow[]) {
      const target = String(row.target || "") as ModelTarget;
      const model = String(row.model || "").trim();
      const baseUrl = String(row.base_url || "").trim().replace(/\/+$/, "");
      if (MODEL_TARGET_IDS.includes(target) && model && baseUrl) {
        overrides.set(target, { model, baseUrl, apiKey: String(row.api_key || "") });
      }
    }
  }
  lastLoadedAt = Date.now();
}

export function getFeatureConfig(target: ModelTarget): FeatureApiConfig | null {
  return overrides.get(target) || null;
}

export async function saveFeatureConfig(target: ModelTarget, config: FeatureApiConfig): Promise<void> {
  if (!MODEL_TARGET_IDS.includes(target)) throw new Error("未知功能配置");
  await ensureReady();
  await (await database()).execute(
    sql`INSERT INTO model_settings (target, model, base_url, api_key)
      VALUES (${target}, ${config.model}, ${config.baseUrl}, ${config.apiKey})
      ON DUPLICATE KEY UPDATE model = VALUES(model), base_url = VALUES(base_url), api_key = VALUES(api_key)`,
  );
  overrides.set(target, config);
  lastLoadedAt = Date.now();
}
