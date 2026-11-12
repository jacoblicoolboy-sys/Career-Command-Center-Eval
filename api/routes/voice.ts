import { createHash, createHmac, randomInt, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

const DEFAULT_VOICE_TYPE = 101016;
const ASR_HOST = "asr.cloud.tencent.com";
const TTS_HOST = "tts.tencentcloudapi.com";
const bodyCap = bodyLimit({ maxSize: 96 * 1024, onError: (c) => c.json({ error: "请求内容过大。" }, 413) });

const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string().trim().min(1).max(5000),
});
const chatSchema = z.object({
  messages: z.array(messageSchema).min(1).max(30),
  search: z.boolean().optional().default(false),
  model: z.enum(["auto", "company", "free"]).optional().default("auto"),
});
const ttsSchema = z.object({
  text: z.string().trim().min(1, "文本为空。").max(1200, "单次播报文本过长。"),
  voice_type: z.number().int().positive().optional(),
});

export const voiceRoutes = new Hono();

function config() {
  return {
    appId: process.env.TENCENT_VOICE_APP_ID || "",
    secretId: process.env.TENCENT_SECRET_ID || "",
    secretKey: process.env.TENCENT_SECRET_KEY || "",
    voiceType: Number(process.env.TENCENT_VOICE_TYPE) || DEFAULT_VOICE_TYPE,
    llmBaseUrl: (process.env.VOICE_LLM_BASE_URL || "").replace(/\/+$/, ""),
    llmApiKey: process.env.VOICE_LLM_API_KEY || "",
    llmModel: process.env.VOICE_LLM_MODEL || "deepseek-v4-pro",
    fallbackBaseUrl: (process.env.VOICE_LLM_FALLBACK_BASE_URL || process.env.AI_BASE_URL || "https://api.siliconflow.cn/v1").replace(/\/+$/, ""),
    fallbackApiKey: process.env.VOICE_LLM_FALLBACK_API_KEY || process.env.SILICONFLOW_API_KEY || process.env.AI_API_KEY || "",
    fallbackModel: process.env.VOICE_LLM_FALLBACK_MODEL || process.env.AI_MODEL || "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
  };
}

function configured() {
  const cfg = config();
  return {
    asr: Boolean(cfg.appId && cfg.secretId && cfg.secretKey),
    llm: Boolean((cfg.llmBaseUrl && cfg.llmApiKey) || (cfg.fallbackBaseUrl && cfg.fallbackApiKey)),
    tts: Boolean(cfg.secretId && cfg.secretKey),
  };
}

voiceRoutes.get("/status", (c) => {
  const cfg = config();
  return c.json({
    configured: configured(),
    model: cfg.llmModel,
    fallbackModel: cfg.fallbackApiKey ? cfg.fallbackModel : "",
    voiceType: cfg.voiceType,
  });
});

voiceRoutes.get("/asr-sign", (c) => {
  const cfg = config();
  if (!cfg.appId || !cfg.secretId || !cfg.secretKey) {
    return c.json({ error: "语音识别尚未配置腾讯云密钥。" }, 503);
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const voiceId = randomUUID();
  const params: Record<string, string> = {
    engine_model_type: "16k_zh",
    expired: String(timestamp + 3600),
    needvad: "1",
    nonce: String(randomInt(100000, 1000000000)),
    secretid: cfg.secretId,
    timestamp: String(timestamp),
    voice_format: "1",
    voice_id: voiceId,
  };
  const query = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join("&");
  const signText = `${ASR_HOST}/asr/v2/${cfg.appId}?${query}`;
  const signature = createHmac("sha1", cfg.secretKey).update(signText).digest("base64");
  return c.json({
    url: `wss://${ASR_HOST}/asr/v2/${cfg.appId}?${query}&signature=${encodeURIComponent(signature)}`,
    voice_id: voiceId,
  });
});

voiceRoutes.post("/llm-chat", bodyCap, async (c) => {
  const cfg = config();
  if ((!cfg.llmBaseUrl || !cfg.llmApiKey) && (!cfg.fallbackBaseUrl || !cfg.fallbackApiKey)) {
    return c.json({ error: "语音对话模型尚未配置。" }, 503);
  }
  const parsed = chatSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "对话内容不完整。" }, 400);
  }

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [...parsed.data.messages];
  if (parsed.data.search) {
    const query = [...messages].reverse().find((message) => message.role === "user")?.content || "";
    const searchResult = query ? await webSearch(query) : "";
    if (searchResult) {
      messages.unshift({
        role: "system",
        content: `以下是针对用户问题的实时搜索结果，请基于这些结果回答；若搜索结果不足以回答，请如实说明。\n\n搜索结果：\n${searchResult}`,
      });
    }
  }
  messages.unshift({
    role: "system",
    content: "你是职业作战指挥台里的语音助手。用自然、简洁、适合播报的中文回答，不使用 Markdown 标题或表情符号；除非用户要求展开，每次回答控制在 180 字以内。",
  });

  const allEndpoints = [
    { baseUrl: cfg.llmBaseUrl, apiKey: cfg.llmApiKey, model: cfg.llmModel, fallback: false, key: "company" },
    { baseUrl: cfg.fallbackBaseUrl, apiKey: cfg.fallbackApiKey, model: cfg.fallbackModel, fallback: true, key: "free" },
  ].filter((endpoint) => endpoint.baseUrl && endpoint.apiKey);
  const endpoints = parsed.data.model === "auto"
    ? allEndpoints
    : allEndpoints.filter((endpoint) => endpoint.key === parsed.data.model);
  if (!endpoints.length) return c.json({ error: "所选模型尚未配置，请切换其他模型。" }, 503);

  for (const endpoint of endpoints) {
    try {
      const text = await requestChat(endpoint.baseUrl, endpoint.apiKey, endpoint.model, messages);
      return c.json({ text, model: endpoint.model, fallback: endpoint.fallback });
    } catch {
      // The company LLM is only reachable on some networks. Try the configured
      // free fallback before surfacing a provider failure to the caller.
    }
  }
  return c.json({ error: parsed.data.model === "auto" ? "主模型和备用模型暂时都无法连接，请稍后重试。" : "所选模型暂时无法连接，请切换模型或稍后重试。" }, 502);
});

voiceRoutes.post("/tts", bodyCap, async (c) => {
  const cfg = config();
  if (!cfg.secretId || !cfg.secretKey) {
    return c.json({ error: "语音播报尚未配置腾讯云密钥。" }, 503);
  }
  const parsed = ttsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "播报文本不完整。" }, 400);
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const payload = JSON.stringify({
    Text: parsed.data.text,
    SessionId: randomUUID(),
    ModelType: 1,
    VoiceType: parsed.data.voice_type || cfg.voiceType,
    Codec: "mp3",
    SampleRate: 16000,
  });
  const contentType = "application/json; charset=utf-8";
  const canonicalHeaders = `content-type:${contentType}\nhost:${TTS_HOST}\n`;
  const signedHeaders = "content-type;host";
  const hashedPayload = sha256Hex(payload);
  const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${hashedPayload}`;
  const credentialScope = `${date}/tts/tc3_request`;
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`;
  const secretDate = hmacSha256(`TC3${cfg.secretKey}`, date);
  const secretService = hmacSha256(secretDate, "tts");
  const secretSigning = hmacSha256(secretService, "tc3_request");
  const signature = createHmac("sha256", secretSigning).update(stringToSign).digest("hex");
  const authorization = `TC3-HMAC-SHA256 Credential=${cfg.secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const response = await fetch(`https://${TTS_HOST}/`, {
      method: "POST",
      signal: AbortSignal.timeout(35_000),
      headers: {
        Authorization: authorization,
        "Content-Type": contentType,
        Host: TTS_HOST,
        "X-TC-Action": "TextToVoice",
        "X-TC-Timestamp": String(timestamp),
        "X-TC-Version": "2019-08-23",
      },
      body: payload,
    });
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    const result = data.Response && typeof data.Response === "object" ? data.Response as Record<string, unknown> : {};
    if (!response.ok || result.Error) {
      const providerError = result.Error && typeof result.Error === "object" ? result.Error as Record<string, unknown> : {};
      const message = typeof providerError.Message === "string" ? providerError.Message : `语音合成接口返回 ${response.status}`;
      return c.json({ error: message.slice(0, 240) }, 502);
    }
    if (typeof result.Audio !== "string" || !result.Audio) {
      return c.json({ error: "语音合成没有返回音频。" }, 502);
    }
    return c.json({ audio: result.Audio });
  } catch {
    return c.json({ error: "语音合成接口暂时无法连接。" }, 502);
  }
});

async function requestChat(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
) {
  const endpoint = baseUrl.endsWith("/v1") ? `${baseUrl}/chat/completions` : `${baseUrl}/v1/chat/completions`;
  const response = await fetch(endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(90_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ model, messages, max_tokens: model.includes("R1") ? 1600 : 600 }),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`LLM provider returned ${response.status}`);
  const choices = Array.isArray(payload.choices) ? payload.choices as Record<string, unknown>[] : [];
  const message = choices[0]?.message && typeof choices[0].message === "object"
    ? choices[0].message as Record<string, unknown>
    : {};
  const text = typeof message.content === "string" ? message.content.trim() : "";
  if (!text) throw new Error("LLM provider returned no text");
  return text;
}

function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hmacSha256(key: string | Buffer, value: string) {
  return createHmac("sha256", key).update(value).digest();
}

async function webSearch(query: string) {
  try {
    const response = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query.slice(0, 240))}&format=rss`, {
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; CareerOpsVoice/1.0)" },
    });
    if (!response.ok) return "";
    const xml = await response.text();
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 5).map((match, index) => {
      const item = match[1];
      const title = item.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() || "";
      const description = item.match(/<description>([\s\S]*?)<\/description>/)?.[1]?.replace(/<[^>]+>/g, "").trim() || "";
      return `${index + 1}. ${decodeEntities(title)}\n   ${decodeEntities(description).slice(0, 200)}`;
    }).join("\n");
  } catch {
    return "";
  }
}

function decodeEntities(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
