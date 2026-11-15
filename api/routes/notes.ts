import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { aiConfig, modelOptions } from "./ai";

const REQUEST_TIMEOUT = 90_000;
const PARSE_MINUTE_LIMIT = 8;
const PARSE_DAY_LIMIT = 80;
const STT_MINUTE_LIMIT = 10;
const STT_DAY_LIMIT = 120;

type RateBucket = {
  minuteCount: number;
  minuteResetAt: number;
  dayCount: number;
  dayResetAt: number;
};

const buckets = new Map<string, RateBucket>();

const parseSchema = z.object({
  text: z.string().trim().min(1, "要先说点什么。").max(2000, "内容太长了，请控制在 2000 字以内。"),
  model: z.string().trim().max(160).optional(),
});

const transcribeSchema = z.object({
  audio_base64: z.string().trim().min(1, "没有收到音频数据。"),
  mime: z.string().trim().max(80).optional(),
});

const publicModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  provider: z.string(),
  cost: z.enum(["free", "credits"]),
  costLabel: z.string(),
  description: z.string(),
});

export const notesRoutes = new Hono();

function clientIp(c: { req: { header: (name: string) => string | undefined } }) {
  const forwarded = c.req.header("x-forwarded-for") || "";
  return forwarded.split(",")[0]?.trim() || "local";
}

function allowRequest(key: string, minuteLimit: number, dayLimit: number) {
  const now = Date.now();
  const current = buckets.get(key) || {
    minuteCount: 0,
    minuteResetAt: now + 60_000,
    dayCount: 0,
    dayResetAt: now + 24 * 60 * 60 * 1000,
  };

  if (now >= current.minuteResetAt) {
    current.minuteCount = 0;
    current.minuteResetAt = now + 60_000;
  }
  if (now >= current.dayResetAt) {
    current.dayCount = 0;
    current.dayResetAt = now + 24 * 60 * 60 * 1000;
  }

  current.minuteCount += 1;
  current.dayCount += 1;
  buckets.set(key, current);

  if (buckets.size > 1000) {
    for (const [bucketKey, bucket] of buckets) {
      if (now >= bucket.dayResetAt) buckets.delete(bucketKey);
    }
  }

  return current.minuteCount <= minuteLimit && current.dayCount <= dayLimit;
}

function normalizeDue(value: unknown) {
  const raw = String(typeof value === "string" ? value : "").trim();
  const match = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2}))?/);
  if (!match) return "";
  const [, year, month, day, hour, minute] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    hour ? Number(hour) : 9,
    minute ? Number(minute) : 0,
    0,
    0,
  );
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function cleanText(value: unknown, maxLength: number) {
  return String(typeof value === "string" ? value : "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function extractJsonObject(text: string): Record<string, unknown> {
  const source = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const start = source.indexOf("{");
  if (start < 0) throw new Error("模型没有返回 JSON。");

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') inString = true;
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return JSON.parse(source.slice(start, index + 1)) as Record<string, unknown>;
      }
    }
  }
  throw new Error("模型返回的 JSON 不完整。");
}

async function requestChat(baseUrl: string, apiKey: string, model: string, messages: Array<{ role: string; content: string }>) {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ model, messages, temperature: 0.2, stream: false }),
  });

  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const detail = typeof payload.error === "object" && payload.error
      ? JSON.stringify(payload.error).slice(0, 240)
      : JSON.stringify(payload).slice(0, 240);
    throw new Error(`模型接口返回 ${response.status}${detail ? `：${detail}` : ""}`);
  }

  const choices = Array.isArray(payload.choices) ? payload.choices as Record<string, unknown>[] : [];
  const message = choices[0]?.message && typeof choices[0].message === "object"
    ? choices[0].message as Record<string, unknown>
    : {};
  const content = typeof message.content === "string" ? message.content.trim() : "";
  if (!content) throw new Error("模型没有返回内容，请稍后重试。");
  return content;
}

function buildParseMessages(text: string) {
  const now = new Date();
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  const pad = (n: number) => String(n).padStart(2, "0");
  const nowText = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const system = [
    "你是一个中文待办解析助手，负责把用户随口说的一句话变成待办事项。",
    `当前时间：${nowText}（星期${weekdays[now.getDay()]}，时区 Asia/Shanghai）`,
    "",
    "只输出一个 JSON 对象，不要任何解释、不要 Markdown 代码块：",
    '{"reply":"给用户看的一句话，20 字以内，语气自然","items":[{"title":"标题","brief":"一句话简介","detail":"详情","due":"YYYY-MM-DDTHH:MM"}]}',
    "",
    "规则：",
    "1. title：6~14 个字，动宾短语，例如「提交下周周报」。",
    "2. brief：补充关键信息（对象、地点、要带的东西），不超过 30 字，可为空字符串。",
    "3. detail：把用户原话里的其余细节整理成一段通顺的话，可为空字符串。",
    "4. due：把相对时间换算成绝对时间，格式严格为 YYYY-MM-DDTHH:MM。",
    "   - 说了「上午/中午/下午/晚上」但没给钟点，分别取 09:00 / 12:00 / 14:00 / 20:00。",
    "   - 只给日期没给钟点，取 09:00。",
    "   - 完全没提时间，due 留空字符串。",
    "5. 一句话里有好几件事就拆成多个 items，最多 6 个。",
    "6. 不要编造用户没说过的信息，不要替用户加提醒方式、地点。",
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: text },
  ];
}

function sttConfig() {
  return {
    baseUrl: (process.env.NOTEPAD_STT_BASE_URL || process.env.AI_BASE_URL || "https://api.siliconflow.cn/v1").replace(/\/+$/, ""),
    apiKey: process.env.NOTEPAD_STT_API_KEY || process.env.SILICONFLOW_API_KEY || process.env.AI_API_KEY || "",
    model: process.env.NOTEPAD_STT_MODEL || "FunAudioLLM/SenseVoiceSmall",
  };
}

function audioExtension(mime: string) {
  const normalized = mime.split(";")[0].trim().toLowerCase();
  if (normalized === "audio/ogg") return "ogg";
  if (normalized === "audio/mp4" || normalized === "audio/m4a" || normalized === "audio/x-m4a") return "m4a";
  if (normalized === "audio/mpeg" || normalized === "audio/mp3") return "mp3";
  if (normalized === "audio/wav" || normalized === "audio/x-wav" || normalized === "audio/wave") return "wav";
  return "webm";
}

notesRoutes.get("/status", (c) => {
  const models = modelOptions().map((option) => {
    let configured = false;
    try {
      configured = Boolean(aiConfig(option.id).apiKey);
    } catch {
      configured = false;
    }
    const parsed = publicModelSchema.safeParse({ ...option, configured: undefined });
    return {
      ...(parsed.success ? parsed.data : {
        id: option.id,
        name: option.name,
        provider: option.provider,
        cost: option.cost,
        costLabel: option.costLabel,
        description: option.description,
      }),
      configured,
    };
  });
  const defaultModel = modelOptions()[0]?.id || "";
  let aiConfigured = false;
  try {
    aiConfigured = Boolean(aiConfig().apiKey);
  } catch {
    aiConfigured = false;
  }
  const stt = sttConfig();
  return c.json({
    ai: { configured: aiConfigured, defaultModel, models },
    stt: { configured: Boolean(stt.apiKey), model: stt.model },
  });
});

notesRoutes.post("/parse", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "请求内容过大。" }, 413) }), async (c) => {
  const ip = clientIp(c);
  if (!allowRequest(`parse:${ip}`, PARSE_MINUTE_LIMIT, PARSE_DAY_LIMIT)) {
    return c.json({ error: "解析请求太频繁，请稍后再试；每天也有次数保护。" }, 429);
  }

  const parsed = parseSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "请求参数不完整。" }, 400);
  }

  try {
    const { apiKey, baseUrl, model } = aiConfig(parsed.data.model);
    if (!apiKey) return c.json({ error: "模型服务尚未配置。" }, 503);

    const content = await requestChat(baseUrl, apiKey, model, buildParseMessages(parsed.data.text));
    const payload = extractJsonObject(content);
    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const items = rawItems.slice(0, 6).map((value) => {
      const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
      return {
        title: cleanText(item.title, 60) || cleanText(parsed.data.text, 16) || "未命名事项",
        brief: cleanText(item.brief, 120),
        detail: cleanText(item.detail, 3000) || parsed.data.text,
        due: normalizeDue(item.due),
      };
    }).filter((item) => item.title);

    if (!items.length) return c.json({ error: "没有解析出事项。" }, 502);
    return c.json({
      reply: cleanText(payload.reply, 60) || `记下了：${items[0].title}`,
      items,
      model,
      mode: "ai",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "模型解析暂时失败。";
    return c.json({ error: message }, 502);
  }
});

notesRoutes.post("/transcribe", bodyLimit({ maxSize: 34 * 1024 * 1024, onError: (c) => c.json({ error: "音频过大，请分段录制。" }, 413) }), async (c) => {
  const ip = clientIp(c);
  if (!allowRequest(`stt:${ip}`, STT_MINUTE_LIMIT, STT_DAY_LIMIT)) {
    return c.json({ error: "转写请求太频繁，请稍后再试。" }, 429);
  }

  const parsed = transcribeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "请求参数不完整。" }, 400);
  }

  const cfg = sttConfig();
  if (!cfg.apiKey) return c.json({ error: "语音转写尚未配置服务端模型。" }, 503);

  let base64 = parsed.data.audio_base64.trim();
  if (base64.includes(",")) base64 = base64.slice(base64.indexOf(",") + 1);
  let audio: Buffer;
  try {
    audio = Buffer.from(base64, "base64");
  } catch {
    return c.json({ error: "音频数据不是合法的 base64。" }, 400);
  }
  if (audio.byteLength < 512) return c.json({ error: "录音太短了，按住多说两句。" }, 400);
  if (audio.byteLength > 25 * 1024 * 1024) return c.json({ error: "音频超过 25MB，分几段说吧。" }, 400);

  const mime = (parsed.data.mime || "audio/webm").split(";")[0].trim() || "audio/webm";
  const form = new FormData();
  form.append("model", cfg.model);
  form.append("file", new Blob([audio], { type: mime }), `audio.${audioExtension(mime)}`);

  try {
    const response = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
      method: "POST",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form,
    });
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      const detail = typeof payload.error === "object" && payload.error
        ? JSON.stringify(payload.error).slice(0, 240)
        : JSON.stringify(payload).slice(0, 240);
      return c.json({ error: `转写接口返回 ${response.status}${detail ? `：${detail}` : ""}` }, 502);
    }
    const text = typeof payload.text === "string" ? payload.text.trim() : "";
    if (!text) return c.json({ error: "没识别出内容（可能太短或太吵）。" }, 502);
    return c.json({ text, model: cfg.model, bytes: audio.byteLength });
  } catch (error) {
    const message = error instanceof Error ? error.message : "语音转写暂时失败。";
    return c.json({ error: message }, 502);
  }
});
