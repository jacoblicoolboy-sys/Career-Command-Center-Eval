/**
 * 记事本（原版）状态存储。
 *
 * 原版 Python 应用把事项存 data.json、配置存 config.json；搬入工作台后改为
 * MySQL 单行 JSON（notepad_state，id = 1）。在原版字段基础上新增可选 tags 数组，
 * 旧数据无需迁移；public/projects/notepad/index.html 继续沿用原接口协议。
 *
 * 实现注意（都是踩过的坑，勿回退）：
 * - 全部使用原生 SQL（db.execute）。此数据库实例与 drizzle 查询构建器
 *   （select().from(schema).where().limit()）不兼容，会直接抛 Failed query。
 * - 首次访问自动 CREATE TABLE IF NOT EXISTS，新环境无需手动迁移。
 * - 状态行被外部清空时，loadState 当场重新播种；saveState 用 upsert。
 *   否则"行不在 + update"会静默写 0 行，表现为记了但刷新就没。
 * - 不做内存回退：数据库不可用时直接报错，让前端立刻提示保存失败，
 *   而不是假装保存成功、重启后丢数据。
 * - 所有写操作经过进程内队列串行化，等价于原版的文件锁。
 */
import { sql } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { filterPresetRecommendationItems } from "./notepadPresets";

export type LegacyItem = {
  id: string;
  title: string;
  brief: string;
  detail: string;
  due: string;
  done: boolean;
  done_at: string;
  created: string;
  source: string;
  kind: "todo" | "note";
  /** 旧数据可能没有此字段；新事项目前支持“健康”标签。 */
  tags?: string[];
  /** 待办分组：now=马上做，waiting=等待；老数据缺省时按马上做处理。已完成事项不依赖该字段。 */
  bucket?: "now" | "waiting";
  /** R5 幂等键：重复提交同一批 AI 结构化请求时返回已有事项，避免重复创建。 */
  client_key?: string;
};

export type LegacyConfig = {
  base_url: string;
  model: string;
  api_key: string;
  timeout: number;
  stt_provider: "siliconflow" | "funasr-local";
  stt_model: string;
  stt_base_url: string;
  stt_api_key: string;
  stt_local_token: string;
  lan_token: string;
  ai_enabled: boolean;
  stt_auto_send: boolean;
};

function envValue(...keys: string[]): string {
  for (const key of keys) {
    const value = process.env[key];
    if (value && value.trim()) return value.trim();
  }
  return "";
}

/** 首次播种：直接接上工作台已有的硅基流动配置，用户打开就能用，无需再填 Key。 */
export function defaultConfig(): LegacyConfig {
  const baseUrl = envValue("AI_BASE_URL") || "https://api.siliconflow.cn/v1";
  const apiKey = envValue("SILICONFLOW_API_KEY", "AI_API_KEY");
  const sttProvider = envValue("NOTEPAD_STT_PROVIDER").toLowerCase() === "funasr-local"
    ? "funasr-local"
    : "siliconflow";
  const sttBaseUrl = envValue("NOTEPAD_STT_BASE_URL")
    || (sttProvider === "funasr-local" ? "http://127.0.0.1:8000/v1" : baseUrl);
  const sttModel = envValue("NOTEPAD_STT_MODEL")
    || (sttProvider === "funasr-local" ? "sensevoice" : "FunAudioLLM/SenseVoiceSmall");
  return {
    base_url: baseUrl,
    // 待办解析是轻量结构化任务，推理型模型动辄 60s+ 且会在 JSON 里夹注释；
    // 默认用指令模型，秒回且 JSON 稳定。可用 NOTEPAD_AI_MODEL 覆盖。
    model: envValue("NOTEPAD_AI_MODEL") || "Qwen/Qwen2.5-7B-Instruct",
    api_key: apiKey,
    timeout: 90,
    stt_provider: sttProvider,
    stt_model: sttModel,
    stt_base_url: sttBaseUrl,
    stt_api_key: envValue("NOTEPAD_STT_API_KEY") || (sttProvider === "siliconflow" ? apiKey : ""),
    stt_local_token: envValue("NOTEPAD_STT_LOCAL_TOKEN"),
    lan_token: "",
    ai_enabled: true,
    stt_auto_send: false,
  };
}

type State = { items: LegacyItem[]; config: LegacyConfig };

function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

type RawRow = { items?: unknown; config?: unknown };

async function rawSelect(): Promise<RawRow[]> {
  const result = await getDb().execute(sql`SELECT items, config FROM notepad_state WHERE id = 1`);
  // mysql2 的 execute 返回 [rows, fields]
  const rows = Array.isArray(result) ? result[0] : result;
  return Array.isArray(rows) ? (rows as RawRow[]) : [];
}

async function rawUpsert(state: State): Promise<void> {
  const items = JSON.stringify(state.items);
  const config = JSON.stringify(state.config);
  await getDb().execute(
    sql`INSERT INTO notepad_state (id, items, config) VALUES (1, ${items}, ${config})
        ON DUPLICATE KEY UPDATE items = VALUES(items), config = VALUES(config)`,
  );
}

let ready: Promise<void> | null = null;

async function init(): Promise<void> {
  await getDb().execute(sql`CREATE TABLE IF NOT EXISTS notepad_state (
    id INT PRIMARY KEY,
    items JSON NOT NULL,
    config JSON NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`);
  const rows = await rawSelect();
  if (rows.length === 0) {
    await rawUpsert({ items: [], config: defaultConfig() });
  }
}

function ensureReady(): Promise<void> {
  if (!ready) {
    ready = init().catch((error) => {
      // 失败不缓存 promise，下次请求重试初始化（数据库抖动可自愈）。
      ready = null;
      throw error;
    });
  }
  return ready;
}

let queue: Promise<unknown> = Promise.resolve();

/** 串行化所有读写，等价于原版的 threading.RLock。 */
export function withNotepadLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

export async function loadState(): Promise<State> {
  await ensureReady();
  const rows = await rawSelect();
  const row = rows[0];
  if (!row) {
    // 状态行可能被外部清空（环境重置等）。必须当场重新播种：
    // 否则后续写入若落到空行上，表现为"记了但刷新就没"。
    const seeded: State = { items: [], config: defaultConfig() };
    await rawUpsert(seeded);
    return seeded;
  }
  const parsedItems = parseJsonColumn<LegacyItem[]>(row.items, []);
  const storedConfig = parseJsonColumn<Partial<LegacyConfig>>(row.config, {});
  const defaults = defaultConfig();
  // 读取时即过滤历史推荐 chips 可能生成的三条示例；不整表清空，其他真实记录与配置原样保留。
  // 后续任意一次保存会把过滤后的 items 随单行 JSON upsert 持久化。
  const { items } = filterPresetRecommendationItems(Array.isArray(parsedItems) ? parsedItems : []);
  const migrated: LegacyConfig = { ...defaults, ...storedConfig };
  // 老配置没有 stt_provider 字段：如果部署默认已切到 funasr-local，不能继续复用旧的
  // 硅基流动 Base URL/Key 冒充本地服务。只迁移明显是云端默认值的旧字段。
  if (!Object.prototype.hasOwnProperty.call(storedConfig, "stt_provider") && defaults.stt_provider === "funasr-local") {
    const oldBase = String(storedConfig.stt_base_url || "").trim();
    const looksLikeCloudDefault = !oldBase || oldBase === defaults.base_url || oldBase.includes("siliconflow.cn");
    if (looksLikeCloudDefault) {
      migrated.stt_base_url = defaults.stt_base_url;
      migrated.stt_model = defaults.stt_model;
      migrated.stt_api_key = defaults.stt_api_key;
      migrated.stt_local_token = defaults.stt_local_token;
    }
  }
  return {
    items,
    config: migrated,
  };
}

export async function saveState(state: State): Promise<void> {
  await ensureReady();
  await rawUpsert(state);
}
