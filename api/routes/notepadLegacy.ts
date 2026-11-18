/**
 * 原版记事本 API 兼容层。
 *
 * public/projects/notepad/index.html 请求
 * /api/state、/api/items、/api/ai、/api/config、/api/stt 这组原始路径，因此这里按
 * 原版 app.py 的协议逐个复刻，包括字段名、响应结构和提示文案。
 *
 * 注意：POST /api/ai 与工作台的 /api/ai/*（简历路由）同前缀不同方法+路径，
 * 本路由必须在 boot.ts 中先于 aiRoutes 注册。
 */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  loadState,
  saveState,
  withNotepadLock,
  type LegacyConfig,
  type LegacyItem,
} from "../lib/notepadStore";
import { localParse, nowMinute, shanghaiNow, pad } from "../lib/notepadLocal";
import { healthTagsForText, normalizeTags } from "../lib/health";

export const notepadLegacyRoutes = new Hono();

const DUE_RE = /(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2}))?/;

function normalizeDue(value: unknown): string {
  const s = String(value ?? "").trim();
  if (!s) return "";
  const m = s.match(DUE_RE);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = m[4] ? Number(m[4]) : 9;
  const mm = m[5] ? Number(m[5]) : 0;
  const dt = new Date(y, mo - 1, d, hh, mm);
  if (Number.isNaN(dt.getTime())) return "";
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return "";
  return `${y}-${pad(mo)}-${pad(d)}T${pad(hh)}:${pad(mm)}`;
}

function makeId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 8);
}

function buildItem(input: {
  title: unknown;
  brief?: unknown;
  detail?: unknown;
  due?: unknown;
  source?: string;
  kind?: unknown;
  tags?: unknown;
  autoHealth?: boolean;
}): LegacyItem {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  const brief = String(input.brief ?? "").trim().slice(0, 120);
  const detail = String(input.detail ?? "").trim().slice(0, 3000);
  const tags = normalizeTags(input.tags);
  if (input.autoHealth !== false && tags.length === 0) {
    tags.push(...healthTagsForText(title, brief, detail));
  }
  return {
    id: makeId(),
    title: title.slice(0, 60) || "未命名事项",
    brief,
    detail,
    due: normalizeDue(input.due),
    done: false,
    done_at: "",
    created: nowMinute(),
    source: input.source || "manual",
    kind: input.kind === "note" ? "note" : "todo",
    tags,
  };
}

function maskKey(key: string): string {
  const k = String(key || "").trim();
  if (!k) return "";
  if (k.length <= 8) return "*".repeat(k.length);
  return k.slice(0, 4) + "******" + k.slice(-4);
}

function publicConfig(cfg: LegacyConfig) {
  return {
    has_key: Boolean(cfg.api_key.trim()),
    base_url: cfg.base_url,
    model: cfg.model,
    stt_model: cfg.stt_model,
    stt_base_url: cfg.stt_base_url,
    has_stt_key: Boolean(cfg.stt_api_key.trim()),
    api_key_masked: maskKey(cfg.api_key),
    ai_enabled: cfg.ai_enabled !== false,
    stt_auto_send: cfg.stt_auto_send === true,
  };
}

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("请求体不是合法的 JSON 对象");
  }
  return body as Record<string, unknown>;
}

/* ---------- OpenAI 兼容调用（对应原版 chat_completion / transcribe_audio） ---------- */

async function chatCompletion(cfg: LegacyConfig, messages: Array<{ role: string; content: string }>): Promise<string> {
  const base = cfg.base_url.trim().replace(/\/+$/, "");
  const key = cfg.api_key.trim();
  const model = cfg.model.trim();
  if (!key) throw new Error("NO_KEY");
  if (!base || !model) throw new Error("配置不完整：请填写 Base URL 和模型名");

  let res: Response;
  try {
    res = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, temperature: 0.2, stream: false }),
      signal: AbortSignal.timeout(Math.max(5, Number(cfg.timeout) || 30) * 1000),
    });
  } catch (error) {
    throw new Error(`网络不通：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`接口返回 ${res.status}：${detail || "请检查 Key / 模型名 / Base URL"}`);
  }
  const payload = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("返回不是 OpenAI 兼容格式");
  return content;
}

/** 推理型模型有时会在 JSON 里夹 // 或 /* *\/ 注释（字符串外），先剥掉再解析。 */
function stripJsonComments(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function extractJson(text: string): Record<string, unknown> {
  let t = stripJsonComments(String(text || "")).trim();
  t = t.replace(/^```(?:json)?/, "").trim().replace(/```$/, "").trim();
  const start = t.indexOf("{");
  if (start < 0) throw new Error("模型没有返回 JSON");
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < t.length; i += 1) {
    const ch = t[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        const parsed = JSON.parse(t.slice(start, i + 1)) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("返回结构不对");
        return parsed as Record<string, unknown>;
      }
    }
  }
  throw new Error("JSON 不完整");
}

const AI_SYSTEM = `你是一个中文待办解析助手，负责把用户随口说的一句话变成待办事项。

当前时间：{now}（星期{wd}，时区 Asia/Shanghai）

只输出一个 JSON 对象，不要任何解释、不要 Markdown 代码块：
{"reply": "给用户看的一句话，20 字以内，语气自然", "items": [{"title": "标题", "brief": "一句话简介", "detail": "详情", "due": "YYYY-MM-DDTHH:MM", "tags": []}]}

规则：
1. title：6~14 个字，动宾短语，例如「提交下周周报」。
2. brief：补充关键信息（对象、地点、要带的东西），不超过 30 字，可为空字符串。
3. detail：把用户原话里的其余细节整理成一段通顺的话，可为空字符串。
4. due：把相对时间换算成绝对时间，格式严格为 YYYY-MM-DDTHH:MM。
   - 说了「上午/中午/下午/晚上」但没给钟点，分别取 09:00 / 12:00 / 14:00 / 20:00。
   - 只给日期没给钟点，取 09:00。
   - 完全没提时间，due 留空字符串。
5. 一句话里有好几件事就拆成多个 items，最多 6 个。
6. 不要编造用户没说过的信息，不要替用户加提醒方式、地点。
7. tags：逐项判断是否与健康相关。涉及就医、体检、用药、疾病、睡眠、心理健康、运动锻炼、饮食或体重管理时，填 ["健康"]；否则填 []。只根据该事项本身判断，不要把其他事项的健康标签带过来。
`;

async function aiParse(cfg: LegacyConfig, text: string): Promise<{ reply: string; items: LegacyItem[] }> {
  if (!cfg.api_key.trim()) throw new Error("NO_KEY");
  const now = shanghaiNow();
  const prompt = AI_SYSTEM.replace("{now}", `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`)
    .replace("{wd}", "一二三四五六日"[(now.getDay() + 6) % 7]);
  const content = await chatCompletion(cfg, [
    { role: "system", content: prompt },
    { role: "user", content: text },
  ]);
  const data = extractJson(content);
  const reply = String(data.reply || "").trim();
  const raw = data.items;
  if (!Array.isArray(raw)) throw new Error("items 不是数组");
  const items: LegacyItem[] = [];
  for (const entry of raw.slice(0, 6)) {
    if (!entry || typeof entry !== "object") continue;
    const it = entry as Record<string, unknown>;
    const title = String(it.title || "").trim();
    if (!title) continue;
    items.push(buildItem({
      title,
      brief: it.brief || "",
      detail: it.detail || text,
      due: it.due || "",
      source: "ai",
      tags: normalizeTags([
        ...normalizeTags(it.tags),
        ...healthTagsForText(title, it.brief || ""),
      ]),
      autoHealth: false,
    }));
  }
  if (items.length === 0) throw new Error("没有解析出事项");
  return { reply, items };
}

const AUDIO_EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

async function transcribeAudio(cfg: LegacyConfig, data: Uint8Array, mimeInput: unknown): Promise<{ text: string; model: string }> {
  const key = cfg.stt_api_key.trim() || cfg.api_key.trim();
  if (!key) throw new Error("还没有填 API Key，语音用不了");
  const base = (cfg.stt_base_url.trim() || cfg.base_url.trim()).replace(/\/+$/, "");
  const model = cfg.stt_model.trim() || "whisper-1";
  if (!base) throw new Error("没有可用的 Base URL");

  const mime = (String(mimeInput || "audio/webm").split(";")[0] || "audio/webm").trim().toLowerCase();
  const ext = AUDIO_EXT[mime] || "webm";
  const url = base + "/audio/transcriptions";

  async function call(fields: Record<string, string>): Promise<Response> {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const bytes = new ArrayBuffer(data.byteLength);
    new Uint8Array(bytes).set(data);
    form.append("file", new Blob([bytes], { type: mime || "audio/webm" }), `audio.${ext}`);
    return fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(Math.max(5, Number(cfg.timeout) || 30) * 1000),
    });
  }

  let res: Response;
  try {
    res = await call({ model, language: "zh", response_format: "json" });
    // 有些服务商（硅基流动等）只认 model，多传字段会 400：退回最小参数再试一次
    if (res.status === 400) res = await call({ model });
  } catch (error) {
    throw new Error(`网络不通：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    if (res.status === 401) throw new Error("Key 无效或没有转写权限（401）");
    if (res.status === 404) {
      throw new Error(
        "这家服务商没有 /audio/transcriptions 接口（404）。你要么换一家做转写，" +
        "要么在设置里给「语音 Base URL / 语音模型 / 语音 Key」单独填一套支持转写的。" +
        "国内能直接用的：硅基流动 https://api.siliconflow.cn/v1 + 模型 " +
        "FunAudioLLM/SenseVoiceSmall；火山方舟 https://ark.cn-beijing.volces.com/api/v3",
      );
    }
    throw new Error(`接口返回 ${res.status}：${detail || "未知原因"}`);
  }
  const obj = (await res.json().catch(() => null)) as { text?: string } | null;
  const text = String(obj?.text || "").trim();
  if (!text) throw new Error("没识别出内容（可能太短或太吵）");
  return { text, model };
}

/* ---------- 轻量限流：AI / STT 走真实付费接口，防止公开预览页被刷 ---------- */

const buckets = new Map<string, { count: number; reset: number }>();
function allowRequest(key: string, limit: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) {
    buckets.set(key, { count: 1, reset: now + 60_000 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}
function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/* ---------- 路由 ---------- */

notepadLegacyRoutes.get("/state", async (c) => {
  const state = await withNotepadLock(loadState);
  return c.json({ items: state.items, config: publicConfig(state.config), server_time: nowMinute() });
});

notepadLegacyRoutes.post("/items", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const title = String(body.title || "").trim();
  if (!title) return c.json({ error: "标题不能为空" }, 400);
  const item = buildItem({
    title,
    brief: body.brief || "",
    detail: body.detail || "",
    due: body.due || "",
    source: "manual",
    kind: body.kind || "todo",
    tags: body.tags,
    autoHealth: !("tags" in body),
  });
  const created = await withNotepadLock(async () => {
    const state = await loadState();
    state.items.push(item);
    await saveState(state);
    return item;
  });
  return c.json({ item: created });
});

notepadLegacyRoutes.post("/items/clear-done", async (c) => {
  const removed = await withNotepadLock(async () => {
    const state = await loadState();
    const done = state.items.filter((it) => it.done).length;
    state.items = state.items.filter((it) => !it.done);
    await saveState(state);
    return done;
  });
  return c.json({ removed });
});

/**
 * 旧版（React 重写版）数据找回：旧版把事项存在浏览器 localStorage，换原版嵌入后
 * 那些记录不会自动出现。工作台外壳在挂载记事本前调用这里，把旧数据按原字段导入；
 * 按 id 去重，重复执行安全。此端点是新增能力，不影响原版页面协议。
 */
notepadLegacyRoutes.post("/items/import", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  if (!Array.isArray(body.items)) return c.json({ error: "items 不是数组" }, 400);
  const result = await withNotepadLock(async () => {
    const state = await loadState();
    const existing = new Set(state.items.map((it) => it.id));
    let imported = 0;
    let skipped = 0;
    for (const entry of (body.items as unknown[]).slice(0, 500)) {
      if (!entry || typeof entry !== "object") continue;
      const raw = entry as Record<string, unknown>;
      const title = String(raw.title || "").replace(/\s+/g, " ").trim();
      if (!title) continue;
      const id = String(raw.id || "").trim() || makeId();
      if (existing.has(id)) {
        skipped += 1;
        continue;
      }
      const created = String(raw.created || "").trim();
      state.items.push({
        id,
        title: title.slice(0, 60),
        brief: String(raw.brief || "").trim().slice(0, 120),
        detail: String(raw.detail || "").trim().slice(0, 3000),
        due: normalizeDue(raw.due),
        done: Boolean(raw.done),
        done_at: String(raw.done_at || ""),
        created: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(created) ? created : nowMinute(),
        source: ["manual", "ai", "local"].includes(String(raw.source)) ? String(raw.source) : "manual",
        kind: raw.kind === "note" ? "note" : "todo",
        tags: normalizeTags(raw.tags),
      });
      existing.add(id);
      imported += 1;
    }
    if (imported > 0) await saveState(state);
    return { imported, skipped };
  });
  return c.json(result);
});

notepadLegacyRoutes.patch("/items/:id", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const id = c.req.param("id");
  const updated = await withNotepadLock(async () => {
    const state = await loadState();
    const item = state.items.find((it) => it.id === id);
    if (!item) return null;
    if ("title" in body) {
      const title = String(body.title ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      if (title) item.title = title;
    }
    if ("brief" in body) item.brief = String(body.brief ?? "").trim().slice(0, 120);
    if ("detail" in body) item.detail = String(body.detail ?? "").trim().slice(0, 3000);
    if ("due" in body) item.due = normalizeDue(body.due);
    if ("tags" in body) item.tags = normalizeTags(body.tags);
    if ("done" in body) {
      item.done = Boolean(body.done);
      item.done_at = item.done ? nowMinute() : "";
    }
    await saveState(state);
    return item;
  });
  if (!updated) return c.json({ error: "事项不存在" }, 404);
  return c.json({ item: updated });
});

notepadLegacyRoutes.delete("/items/:id", async (c) => {
  const id = c.req.param("id");
  const changed = await withNotepadLock(async () => {
    const state = await loadState();
    const before = state.items.length;
    state.items = state.items.filter((it) => it.id !== id);
    if (state.items.length === before) return false;
    await saveState(state);
    return true;
  });
  if (!changed) return c.json({ error: "事项不存在" }, 404);
  return c.json({ ok: true });
});

notepadLegacyRoutes.post("/ai", async (c) => {
  if (!allowRequest(`legacy-ai:${clientIp(c)}`, 12)) {
    return c.json({ error: "操作太频繁了，歇一分钟再试" }, 429);
  }
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const text = String(body.text || "").trim();
  if (!text) return c.json({ error: "要先说点什么" }, 400);
  if (text.length > 2000) return c.json({ error: "一句话太长了，分几段说吧" }, 400);

  const result = await withNotepadLock(async () => {
    const state = await loadState();
    let notice = "";
    let mode = "ai";
    let reply = "";
    let items: LegacyItem[] = [];
    if (state.config.ai_enabled === false) {
      mode = "local";
      const parsed = localParse(text);
      reply = parsed.reply;
      items = [buildItem({ ...parsed.item, source: "local" })];
      notice = "大模型解析已关闭，已用本地规则记下。";
    } else {
      try {
        const parsed = await aiParse(state.config, text);
        reply = parsed.reply;
        items = parsed.items;
      } catch (error) {
        mode = "local";
        const err = error instanceof Error ? error.message : String(error);
        const parsed = localParse(text);
        reply = parsed.reply;
        items = [buildItem({ ...parsed.item, source: "local" })];
        notice = err === "NO_KEY"
          ? "还没配置 AI，已先用本地规则记下。填好 API Key 后能拆得更准。"
          : `AI 调用失败（${err}），已用本地规则记下。`;
      }
    }
    state.items.push(...items);
    await saveState(state);
    return { reply, items, mode, notice };
  });
  return c.json(result);
});

notepadLegacyRoutes.post("/config", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const config = await withNotepadLock(async () => {
    const state = await loadState();
    const cfg = state.config;
    if ("base_url" in body) cfg.base_url = String(body.base_url || "").trim();
    if ("model" in body) cfg.model = String(body.model || "").trim();
    if (body.clear_key) cfg.api_key = "";
    const apiKey = String(body.api_key || "").trim();
    if (apiKey && !apiKey.includes("*")) cfg.api_key = apiKey;
    if ("stt_model" in body) cfg.stt_model = String(body.stt_model || "").trim();
    if ("stt_base_url" in body) cfg.stt_base_url = String(body.stt_base_url || "").trim();
    if ("ai_enabled" in body) cfg.ai_enabled = Boolean(body.ai_enabled);
    if ("stt_auto_send" in body) cfg.stt_auto_send = Boolean(body.stt_auto_send);
    const sttKey = String(body.stt_api_key || "").trim();
    if (sttKey && !sttKey.includes("*")) cfg.stt_api_key = sttKey;
    await saveState(state);
    return cfg;
  });
  return c.json({ config: publicConfig(config) });
});

notepadLegacyRoutes.post("/config/test", async (c) => {
  if (!allowRequest(`legacy-test:${clientIp(c)}`, 6)) {
    return c.json({ ok: false, error: "操作太频繁了，歇一分钟再试" });
  }
  const body = await readJson(c).catch(() => ({} as Record<string, unknown>));
  const state = await withNotepadLock(loadState);
  const cfg = { ...state.config };
  if (body.base_url) cfg.base_url = String(body.base_url || "").trim();
  if (body.model) cfg.model = String(body.model || "").trim();
  const key = String(body.api_key || "").trim();
  if (key && !key.includes("*")) cfg.api_key = key;
  if (!cfg.api_key.trim()) return c.json({ ok: false, error: "还没有填 API Key" });
  try {
    const reply = await chatCompletion(cfg, [{ role: "user", content: "只回复两个字：可用" }]);
    return c.json({ ok: true, reply: reply.trim().slice(0, 60), model: cfg.model, base_url: cfg.base_url });
  } catch (error) {
    return c.json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

notepadLegacyRoutes.post(
  "/stt",
  bodyLimit({ maxSize: 34 * 1024 * 1024, onError: (c) => c.json({ error: "音频超过 25MB，分几段说吧" }, 413) }),
  async (c) => {
    if (!allowRequest(`legacy-stt:${clientIp(c)}`, 15)) {
      return c.json({ error: "操作太频繁了，歇一分钟再试" }, 429);
    }
    const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
    if ("__error" in body) return c.json({ error: body.__error }, 400);
    let audioB64 = String(body.audio_base64 || "").trim();
    if (!audioB64) return c.json({ error: "没有收到音频数据" }, 400);
    if (audioB64.slice(0, 64).includes(",")) audioB64 = audioB64.split(",", 2)[1] || "";
    let raw: Uint8Array;
    try {
      const binary = atob(audioB64);
      raw = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    } catch {
      return c.json({ error: "音频数据不是合法的 base64" }, 400);
    }
    if (raw.length < 512) return c.json({ error: "录音太短了，按住多说两句" }, 400);
    if (raw.length > 25 * 1024 * 1024) return c.json({ error: "音频超过 25MB，分几段说吧" }, 400);
    const state = await withNotepadLock(loadState);
    try {
      const { text, model } = await transcribeAudio(state.config, raw, body.mime || "audio/webm");
      return c.json({ text, model, bytes: raw.length });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 502);
    }
  },
);
