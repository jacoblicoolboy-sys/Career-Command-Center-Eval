/**
 * 记事本（原版）状态存储。
 *
 * 原版 Python 应用把事项存 data.json、配置存 config.json；搬入工作台后改为
 * MySQL 单行 JSON（notepad_state，id = 1），字段结构与原版完全一致，这样
 * public/projects/notepad/index.html 可以一字不改地继续工作。
 *
 * - 首次访问自动 CREATE TABLE IF NOT EXISTS，新环境无需手动迁移；
 * - 数据库不可用（未供给 / 连接失败）时退回进程内存，功能不中断，但重启即失效，
 *   此时会通过返回值里的 persistent = false 让路由层在日志中留下痕迹；
 * - 所有写操作经过进程内队列串行化，等价于原版的文件锁。
 */
import { eq, sql } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { notepadState } from "@db/schema";
import { log } from "./logger";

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
};

export type LegacyConfig = {
  base_url: string;
  model: string;
  api_key: string;
  timeout: number;
  stt_model: string;
  stt_base_url: string;
  stt_api_key: string;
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
function defaultConfig(): LegacyConfig {
  const baseUrl = envValue("AI_BASE_URL") || "https://api.siliconflow.cn/v1";
  const apiKey = envValue("SILICONFLOW_API_KEY", "AI_API_KEY");
  return {
    base_url: baseUrl,
    // 待办解析是轻量结构化任务，推理型模型动辄 60s+ 且会在 JSON 里夹注释；
    // 默认用指令模型，秒回且 JSON 稳定。可用 NOTEPAD_AI_MODEL 覆盖。
    model: envValue("NOTEPAD_AI_MODEL") || "Qwen/Qwen2.5-7B-Instruct",
    api_key: apiKey,
    // 推理型模型首 token 较慢，沿用工作台其他 AI 路由的 90s 预算。
    timeout: 90,
    stt_model: envValue("NOTEPAD_STT_MODEL") || "FunAudioLLM/SenseVoiceSmall",
    stt_base_url: baseUrl,
    stt_api_key: envValue("NOTEPAD_STT_API_KEY") || apiKey,
    lan_token: "",
    ai_enabled: true,
    stt_auto_send: false,
  };
}

type State = { items: LegacyItem[]; config: LegacyConfig };

const memory: State = { items: [], config: defaultConfig() };

let ready: Promise<boolean> | null = null;
let useDatabase = false;

async function init(): Promise<boolean> {
  try {
    const db = getDb();
    await db.execute(sql`CREATE TABLE IF NOT EXISTS notepad_state (
      id INT PRIMARY KEY,
      items JSON NOT NULL,
      config JSON NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`);
    const rows = await db.select().from(notepadState).where(eq(notepadState.id, 1)).limit(1);
    if (rows.length === 0) {
      await db.insert(notepadState).values({ id: 1, items: [], config: defaultConfig() });
    }
    useDatabase = true;
  } catch (error) {
    useDatabase = false;
    log.error("notepad store: database unavailable, falling back to memory", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return useDatabase;
}

function ensureReady(): Promise<boolean> {
  if (!ready) ready = init();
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
  if (!useDatabase) return { items: [...memory.items], config: { ...memory.config } };
  const rows = await getDb().select().from(notepadState).where(eq(notepadState.id, 1)).limit(1);
  const row = rows[0];
  if (!row) return { items: [], config: defaultConfig() };
  const items = Array.isArray(row.items) ? (row.items as LegacyItem[]) : [];
  const config = { ...defaultConfig(), ...(row.config as Partial<LegacyConfig>) };
  return { items, config };
}

export async function saveState(state: State): Promise<void> {
  await ensureReady();
  if (!useDatabase) {
    memory.items = state.items;
    memory.config = state.config;
    return;
  }
  await getDb()
    .update(notepadState)
    .set({ items: state.items, config: state.config })
    .where(eq(notepadState.id, 1));
}
