import { createHash, createHmac, randomInt, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { getModelOverride, loadModelSettings } from "../lib/modelSettingsStore";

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

type ChatMessage = z.infer<typeof messageSchema>;
type VoiceModel = "auto" | "company" | "free";

interface VoiceConfig {
  appId: string;
  secretId: string;
  secretKey: string;
  voiceType: number;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  fallbackBaseUrl: string;
  fallbackApiKey: string;
  fallbackModel: string;
  searchTimeoutMs: number;
  ttsChunkChars: number;
  streamTimeoutMs: number;
}

interface Endpoint {
  baseUrl: string;
  apiKey: string;
  model: string;
  fallback: boolean;
  key: "company" | "free";
}

interface MockFlags {
  forced: boolean;
  asr: boolean;
  llm: boolean;
  tts: boolean;
}

type TtsProviderResult =
  | { ok: true; audio: string }
  | { ok: false; error: string; retryable: boolean };

export const voiceRoutes = new Hono();

function clampNumber(value: string | undefined, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function config(): VoiceConfig {
  return {
    appId: process.env.TENCENT_VOICE_APP_ID || "",
    secretId: process.env.TENCENT_SECRET_ID || "",
    secretKey: process.env.TENCENT_SECRET_KEY || "",
    voiceType: Number(process.env.TENCENT_VOICE_TYPE) || DEFAULT_VOICE_TYPE,
    llmBaseUrl: (process.env.VOICE_LLM_BASE_URL || "").replace(/\/+$/, ""),
    llmApiKey: process.env.VOICE_LLM_API_KEY || "",
    llmModel: getModelOverride("voice-company") || process.env.VOICE_LLM_MODEL || "deepseek-v4-pro",
    fallbackBaseUrl: (process.env.VOICE_LLM_FALLBACK_BASE_URL || process.env.AI_BASE_URL || "https://api.siliconflow.cn/v1").replace(/\/+$/, ""),
    fallbackApiKey: process.env.VOICE_LLM_FALLBACK_API_KEY || process.env.SILICONFLOW_API_KEY || process.env.AI_API_KEY || "",
    fallbackModel: getModelOverride("voice-fallback") || process.env.VOICE_LLM_FALLBACK_MODEL || process.env.AI_MODEL || "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
    searchTimeoutMs: clampNumber(process.env.VOICE_SEARCH_TIMEOUT_MS, 5000, 1200, 15_000),
    // 腾讯云一次性合成接口对文本长度较敏感；服务端兜底切短，浏览器端会按首句更激进地切分。
    ttsChunkChars: clampNumber(process.env.VOICE_TTS_CHUNK_CHARS, 100, 40, 140),
    streamTimeoutMs: clampNumber(process.env.VOICE_STREAM_TIMEOUT_MS, 120_000, 30_000, 180_000),
  };
}

export function configured(cfg: VoiceConfig = config()) {
  return {
    asr: Boolean(cfg.appId && cfg.secretId && cfg.secretKey),
    llm: Boolean((cfg.llmBaseUrl && cfg.llmApiKey) || (cfg.fallbackBaseUrl && cfg.fallbackApiKey)),
    tts: Boolean(cfg.secretId && cfg.secretKey),
  };
}

/**
 * 无真实 Key 时的本地模拟驱动：
 * - 显式 VOICE_MOCK=1/true/yes/on：任何环境都强制模拟（仅用于本地/评测）；
 * - 未显式关闭且非 production：对应能力缺 Key 时自动开启，方便 npm run dev 本地验证；
 * - production 不静默模拟，避免线上缺配置时把提示音当成真实语音服务。
 */
export function getMockFlags(cfg: VoiceConfig = config()): MockFlags {
  const raw = (process.env.VOICE_MOCK ?? process.env.VOICE_MOCK_DRIVER ?? "").trim().toLowerCase();
  const forced = ["1", "true", "yes", "on"].includes(raw);
  const disabled = ["0", "false", "no", "off"].includes(raw);
  const localAuto = process.env.NODE_ENV !== "production" && !disabled;
  const real = configured(cfg);
  return {
    forced,
    asr: forced || (localAuto && !real.asr),
    llm: forced || (localAuto && !real.llm),
    tts: forced || (localAuto && !real.tts),
  };
}

voiceRoutes.get("/status", async (c) => {
  await loadModelSettings().catch(() => undefined);
  const cfg = config();
  const mock = getMockFlags(cfg);
  return c.json({
    configured: configured(cfg),
    mock,
    model: cfg.llmModel,
    fallbackModel: cfg.fallbackApiKey ? cfg.fallbackModel : "",
    voiceType: cfg.voiceType,
    searchTimeoutMs: cfg.searchTimeoutMs,
    ttsChunkChars: cfg.ttsChunkChars,
  });
});

voiceRoutes.get("/asr-sign", (c) => {
  const cfg = config();
  const mock = getMockFlags(cfg);
  if (mock.forced || !cfg.appId || !cfg.secretId || !cfg.secretKey) {
    if (mock.asr) {
      return c.json({
        mock: true,
        driver: "browser-vad-simulation",
        url: "",
        voice_id: `mock-${randomUUID()}`,
        expired: Math.floor(Date.now() / 1000) + 3600,
      });
    }
    return c.json({ error: "语音识别尚未配置腾讯云密钥。可在本地设置 VOICE_MOCK=1 使用模拟驱动。" }, 503);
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
    mock: false,
    url: `wss://${ASR_HOST}/asr/v2/${cfg.appId}?${query}&signature=${encodeURIComponent(signature)}`,
    voice_id: voiceId,
  });
});

voiceRoutes.post("/llm-chat", bodyCap, async (c) => {
  await loadModelSettings().catch(() => undefined);
  const cfg = config();
  const parsed = chatSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "对话内容不完整。" }, 400);
  }

  const mock = getMockFlags(cfg);
  const searchResult = await maybeWebSearch(parsed.data.search, parsed.data.messages, cfg, mock.llm);
  const messages = buildChatMessages(parsed.data.messages, searchResult);
  const endpoints = selectEndpoints(cfg, parsed.data.model);

  if (mock.forced || !endpoints.length) {
    if (mock.llm) {
      return c.json({
        text: createMockChatReply(parsed.data.messages),
        model: "mock-voice-driver",
        fallback: true,
        mock: true,
      });
    }
    return c.json({ error: parsed.data.model === "auto" ? "主模型和备用模型都尚未配置。" : "所选模型尚未配置，请切换其他模型。" }, 503);
  }

  for (const endpoint of endpoints) {
    try {
      const text = await requestChat(endpoint.baseUrl, endpoint.apiKey, endpoint.model, messages);
      return c.json({ text, model: endpoint.model, fallback: endpoint.fallback });
    } catch {
      // The company LLM is only reachable on some networks. Try the configured
      // free fallback before surfacing a provider failure to the caller.
    }
  }
  if (mock.llm) {
    return c.json({
      text: createMockChatReply(parsed.data.messages),
      model: "mock-voice-driver",
      fallback: true,
      mock: true,
      providerError: true,
    });
  }
  return c.json({ error: parsed.data.model === "auto" ? "主模型和备用模型暂时都无法连接，请稍后重试。" : "所选模型暂时无法连接，请切换模型或稍后重试。" }, 502);
});

voiceRoutes.post("/llm-stream", bodyCap, async (c) => {
  await loadModelSettings().catch(() => undefined);
  const cfg = config();
  const parsed = chatSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "对话内容不完整。" }, 400);
  }

  const mock = getMockFlags(cfg);
  const searchResult = await maybeWebSearch(parsed.data.search, parsed.data.messages, cfg, mock.llm);
  const messages = buildChatMessages(parsed.data.messages, searchResult);
  const endpoints = selectEndpoints(cfg, parsed.data.model);
  const useMock = mock.llm && (mock.forced || endpoints.length === 0);

  if (!endpoints.length && !useMock) {
    return c.json({ error: "语音对话模型尚未配置。可在本地设置 VOICE_MOCK=1 使用模拟驱动。" }, 503);
  }

  const encoder = new TextEncoder();
  const requestSignal = c.req.raw.signal;
  const sseHeaders = {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let sentAnyDelta = false;
      const send = (event: Record<string, unknown>) => {
        if (closed || requestSignal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Client may already be gone; nothing else to clean up here.
        }
      };
      const onAbort = () => {
        closed = true;
        try {
          controller.error(new Error("client disconnected"));
        } catch {
          // Already closed.
        }
      };
      requestSignal.addEventListener("abort", onAbort, { once: true });

      try {
        if (useMock) {
          const fullText = createMockChatReply(parsed.data.messages);
          send({ type: "meta", model: "mock-voice-driver", fallback: true, mock: true });
          for await (const piece of createMockTokenStream(fullText)) {
            if (requestSignal.aborted) break;
            sentAnyDelta = true;
            send({ type: "delta", text: piece });
          }
          if (!requestSignal.aborted) {
            send({ type: "done", text: fullText, mock: true });
          }
          return;
        }

        let lastError = "模型流式接口暂时不可用。";
        for (const endpoint of endpoints) {
          if (requestSignal.aborted) break;
          const upstreamSignal = combineAbortSignals([
            AbortSignal.timeout(cfg.streamTimeoutMs),
            requestSignal,
          ]);
          let response: Response;
          try {
            response = await openChatStream(endpoint, messages, upstreamSignal);
          } catch (error) {
            lastError = error instanceof Error ? error.message : lastError;
            continue;
          }

          const iterator = readChatStream(response)[Symbol.asyncIterator]();
          let first: IteratorResult<string>;
          try {
            first = await iterator.next();
          } catch (error) {
            lastError = error instanceof Error ? error.message : lastError;
            continue;
          }

          if (first.done || !first.value) {
            lastError = "模型没有返回流式文本。";
            continue;
          }

          send({ type: "meta", model: endpoint.model, fallback: endpoint.fallback });
          let fullText = first.value;
          sentAnyDelta = true;
          send({ type: "delta", text: first.value });

          try {
            while (true) {
              if (requestSignal.aborted) break;
              const next = await iterator.next();
              if (next.done) break;
              const delta = next.value;
              if (!delta) continue;
              fullText += delta;
              sentAnyDelta = true;
              send({ type: "delta", text: delta });
            }
          } catch (error) {
            if (requestSignal.aborted) break;
            send({
              type: "error",
              error: error instanceof Error ? `流式回复中断：${error.message.slice(0, 120)}` : "流式回复中断。",
              partialText: fullText,
            });
            return;
          }

          if (requestSignal.aborted) break;
          const trimmed = fullText.trim();
          if (!trimmed) {
            lastError = "模型没有返回有效文本。";
            continue;
          }
          send({ type: "done", text: trimmed, model: endpoint.model, fallback: endpoint.fallback });
          return;
        }

        if (!requestSignal.aborted) {
          // 尚未发出过 delta 时，浏览器端还可以降级到非流式 /llm-chat 再试一次。
          send({ type: "error", error: sentAnyDelta ? "流式回复中断，请重试。" : "主模型和备用模型的流式接口暂时都无法连接。", canFallback: !sentAnyDelta });
        }
      } catch (error) {
        if (!requestSignal.aborted) {
          send({ type: "error", error: error instanceof Error ? error.message : "流式对话失败。" });
        }
      } finally {
        requestSignal.removeEventListener("abort", onAbort);
        close();
      }
    },
  });

  return new Response(stream, { headers: sseHeaders });
});

voiceRoutes.post("/tts", bodyCap, async (c) => {
  const cfg = config();
  const parsed = ttsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "播报文本不完整。" }, 400);
  }

  const text = sanitizeSpeechText(parsed.data.text);
  if (!text) {
    return c.json({ error: "没有可播报的有效文本。" }, 400);
  }

  const mock = getMockFlags(cfg);
  if (mock.forced || !cfg.secretId || !cfg.secretKey) {
    if (mock.tts) {
      return c.json({
        audio: createMockWavBase64(text),
        mime: "audio/wav",
        mock: true,
        chunks: 1,
        chars: Array.from(text).length,
      });
    }
    return c.json({ error: "语音播报尚未配置腾讯云密钥。可在本地设置 VOICE_MOCK=1 使用模拟驱动。" }, 503);
  }

  const voiceType = parsed.data.voice_type || cfg.voiceType;
  const chunks = splitSpeechText(text, cfg.ttsChunkChars, cfg.ttsChunkChars);

  if (chunks.length === 1) {
    const result = await synthesizeWithTencent(cfg, chunks[0], voiceType);
    if (!result.ok) return c.json({ error: result.error }, 502);
    return c.json({ audio: result.audio, mime: "audio/mpeg", chunks: 1 });
  }

  // 正常浏览器端会按句并发调用 /tts；这里仅为直接调用长文本接口的场景兜底。
  const buffers: Buffer[] = new Array(chunks.length);
  try {
    await mapConcurrent(chunks, 3, async (chunk, index) => {
      const result = await synthesizeWithTencent(cfg, chunk, voiceType);
      if (!result.ok) throw new Error(`第 ${index + 1} 段合成失败：${result.error}`);
      buffers[index] = Buffer.from(result.audio, "base64");
    });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message.slice(0, 240) : "长文本语音合成失败。" }, 502);
  }

  return c.json({
    audio: Buffer.concat(buffers).toString("base64"),
    mime: "audio/mpeg",
    chunks: chunks.length,
  });
});

async function requestChat(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
) {
  const endpoint = buildChatEndpoint(baseUrl);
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

async function openChatStream(endpoint: Endpoint, messages: ChatMessage[], signal: AbortSignal) {
  const response = await fetch(buildChatEndpoint(endpoint.baseUrl), {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${endpoint.apiKey}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      model: endpoint.model,
      messages,
      stream: true,
      max_tokens: endpoint.model.includes("R1") ? 1600 : 600,
    }),
  });
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    throw new Error(`LLM stream provider returned ${response.status} ${detail.slice(0, 160)}`.trim());
  }
  return response;
}

async function* readChatStream(response: Response): AsyncGenerator<string> {
  if (!response.body) throw new Error("模型流式响应没有 body。");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handleLine = function* (line: string): Generator<string> {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(":")) return;
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;

    let event: Record<string, unknown>;
    try {
      event = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    if (event.error && typeof event.error === "object") {
      const error = event.error as Record<string, unknown>;
      throw new Error(typeof error.message === "string" ? error.message : "模型流式返回错误。");
    }
    const choices = Array.isArray(event.choices) ? event.choices as Record<string, unknown>[] : [];
    const choice = choices[0];
    if (!choice || typeof choice !== "object") return;
    const delta = (choice.delta ?? choice.message ?? {}) as Record<string, unknown>;
    const content = delta.content ?? choice.text;
    if (typeof content === "string" && content) {
      yield content;
      return;
    }
    if (Array.isArray(content)) {
      for (const part of content as unknown[]) {
        if (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string") {
          yield (part as Record<string, string>).text;
        }
      }
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        yield* handleLine(line);
        newlineIndex = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) yield* handleLine(buffer);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be released after abort.
    }
  }
}

async function synthesizeWithTencent(cfg: VoiceConfig, text: string, voiceType: number): Promise<TtsProviderResult> {
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const payload = JSON.stringify({
    Text: text,
    SessionId: randomUUID(),
    ModelType: 1,
    VoiceType: voiceType,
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

  let lastError = "语音合成接口暂时无法连接。";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let response: Response;
    let data: Record<string, unknown>;
    try {
      response = await fetch(`https://${TTS_HOST}/`, {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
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
      data = await response.json().catch(() => ({})) as Record<string, unknown>;
    } catch {
      if (attempt < 3) {
        await delay(350 * attempt);
        continue;
      }
      return { ok: false, error: lastError, retryable: true };
    }

    const result = data.Response && typeof data.Response === "object" ? data.Response as Record<string, unknown> : {};
    const providerError = result.Error && typeof result.Error === "object" ? result.Error as Record<string, unknown> : {};
    const providerMessage = typeof providerError.Message === "string" ? providerError.Message : `语音合成接口返回 ${response.status}`;
    const providerCode = typeof providerError.Code === "string" ? providerError.Code : "";

    if (!response.ok || result.Error) {
      const retryable = response.status === 429 || response.status >= 500
        || /limit|busy|timeout|internal|requestlimit|繁忙|超时|限流|频繁/i.test(`${providerCode} ${providerMessage}`);
      if (retryable && attempt < 3) {
        lastError = providerMessage.slice(0, 240);
        await delay(450 * attempt);
        continue;
      }
      return { ok: false, error: providerMessage.slice(0, 240), retryable };
    }

    const audio = typeof result.Audio === "string" ? result.Audio.trim() : "";
    if (!audio || audio.length < 64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(audio)) {
      if (attempt < 3) {
        await delay(350 * attempt);
        continue;
      }
      return { ok: false, error: "语音合成没有返回有效音频。", retryable: true };
    }
    return { ok: true, audio };
  }

  return { ok: false, error: lastError, retryable: true };
}

function selectEndpoints(cfg: VoiceConfig, model: VoiceModel): Endpoint[] {
  const candidates: Endpoint[] = [
    { baseUrl: cfg.llmBaseUrl, apiKey: cfg.llmApiKey, model: cfg.llmModel, fallback: false, key: "company" },
    { baseUrl: cfg.fallbackBaseUrl, apiKey: cfg.fallbackApiKey, model: cfg.fallbackModel, fallback: true, key: "free" },
  ];
  const allEndpoints = candidates.filter((endpoint) => Boolean(endpoint.baseUrl && endpoint.apiKey));

  return model === "auto"
    ? allEndpoints
    : allEndpoints.filter((endpoint) => endpoint.key === model);
}

async function maybeWebSearch(
  enabled: boolean,
  messages: ChatMessage[],
  cfg: VoiceConfig,
  mockLlm: boolean,
): Promise<string> {
  if (!enabled) return "";
  const query = [...messages].reverse().find((message) => message.role === "user")?.content || "";
  if (!query.trim()) return "";
  if (mockLlm) return "【本地模拟联网搜索】未发起真实外网请求，请直接基于用户问题给出演示回答。";
  return webSearch(query, cfg.searchTimeoutMs);
}

export function buildChatMessages(messages: ChatMessage[], searchResult = ""): ChatMessage[] {
  const result = [...messages];
  if (searchResult.trim()) {
    result.unshift({
      role: "system",
      content: `以下是针对用户问题的实时搜索结果，请基于这些结果回答；若搜索结果不足以回答，请如实说明。\n\n搜索结果：\n${searchResult}`,
    });
  }
  result.unshift({
    role: "system",
    content: "你是职业作战指挥台里的语音助手。用自然、简洁、适合播报的中文回答，不使用 Markdown 标题或表情符号；除非用户要求展开，每次回答控制在 180 字以内。",
  });
  return result;
}

export function sanitizeSpeechText(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/[`*_#>~|]/g, " ")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[\u{2600}-\u{27BF}]/gu, "")
    .replace(/\uFE0F/g, "")
    .replace(/\u200D/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

/**
 * 按中文/英文句读切分并重新打包，避免把 180 字回答整段送给一次性 TTS。
 * firstMaxChars 可让浏览器把首句压得更短，优先听到声音。
 */
export function splitSpeechText(input: string, maxChars = 100, firstMaxChars = maxChars): string[] {
  const text = sanitizeSpeechText(input);
  if (!text) return [];
  const max = clampNumber(String(maxChars), 100, 24, 160);
  const firstMax = clampNumber(String(firstMaxChars), max, 24, max);
  const units = text.match(/[\s\S]+?[。！？!?；;，、,：:\n]|[\s\S]+$/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  let limit = firstMax;

  const pushCurrent = () => {
    const value = current.trim();
    if (value) chunks.push(value);
    current = "";
    limit = max;
  };

  for (const rawUnit of units) {
    let unit = rawUnit.trim();
    if (!unit) continue;

    while (unit.length > limit) {
      if (current) pushCurrent();
      const windowText = unit.slice(0, limit);
      const separatorIndexes = ["，", "、", "；", ",", ":", "：", " "].map((sep) => windowText.lastIndexOf(sep));
      const lastSeparator = Math.max(...separatorIndexes);
      const cut = lastSeparator >= Math.floor(limit * 0.45) ? lastSeparator + 1 : limit;
      chunks.push(unit.slice(0, cut).trim());
      unit = unit.slice(cut).trim();
      limit = max;
    }

    if (!unit) continue;
    if (current && current.length + unit.length > limit) pushCurrent();
    current += unit;
    if (current.length >= limit) pushCurrent();
  }
  if (current.trim()) pushCurrent();
  return chunks.filter(Boolean);
}

export function createMockChatReply(messages: ChatMessage[]): string {
  const lastUser = [...messages].reverse().find((message) => message.role === "user")?.content.trim() ?? "";
  const question = lastUser.replace(/\s+/g, " ").slice(0, 80);
  let topic = "我会把回答按句切开，第一句优先合成和播放，后面的句子边预取边排队。";
  if (/慢|延迟|卡顿|等待|反应/.test(lastUser)) {
    topic = "关于响应慢：现在识别中间结果会实时显示，模型改用流式输出，第一句完整后立刻合成播报，后续句子并行预取，不再等整段回答和整段音频。";
  } else if (/不播|没声音|无声|听不到|语音/.test(lastUser)) {
    topic = "关于不播报：长文本会先分句，合成失败会自动重试，云端不可用时浏览器朗读会兜底；播放结束、出错和被打断都会同步复位界面状态。";
  } else if (/杂音|噪音|过滤|语气词|嗯|啊|呃/.test(lastUser)) {
    topic = "关于声音过滤：浏览器会先学习环境底噪，只有持续足够时间的人声才会送入识别；短促碰撞声、纯语气词和识别为空的声音会被丢弃。";
  } else if (/打断|插话|停止|别说|暂停/.test(lastUser)) {
    topic = "关于打断：只有持续人声并出现有效识别文本时，才会停止播报。打断后会取消模型和合成请求、清空播放队列与残余音频，然后干净地回到聆听。";
  }
  const intro = question ? `我收到了你的模拟问题：${question}。` : "我在，请讲。";
  return `${intro}当前没有使用真实模型密钥，这是本地模拟回复。${topic}你也可以在演示页点击杂音、语气词或持续人声，观察状态机切换。`;
}

export function createMockWavBase64(input: string): string {
  const chars = Array.from(input).length;
  const durationSeconds = Math.min(3.2, Math.max(0.45, 0.28 + chars * 0.035));
  const sampleRate = 16_000;
  const sampleCount = Math.floor(sampleRate * durationSeconds);
  const dataBytes = sampleCount * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);

  // 柔和的双音提示音，仅用于无 Key 本地验证音频播放队列与打断，不模拟真实音色。
  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.035);
    const release = Math.min(1, Math.max(0, (durationSeconds - t) / 0.12));
    const envelope = attack * release;
    const frequency = 196 + 18 * Math.sin(i / (sampleRate * 0.18));
    const sample = 0.1 * envelope * (
      Math.sin(2 * Math.PI * frequency * t)
      + 0.28 * Math.sin(2 * Math.PI * frequency * 1.5 * t)
    );
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 0x7fff), 44 + i * 2);
  }
  return buffer.toString("base64");
}

async function* createMockTokenStream(text: string): AsyncGenerator<string> {
  const chars = Array.from(text);
  const step = clampNumber(process.env.VOICE_MOCK_STREAM_CHARS, 4, 1, 12);
  const delayMs = clampNumber(process.env.VOICE_MOCK_STREAM_DELAY_MS, 16, 0, 500);
  for (let i = 0; i < chars.length; i += step) {
    yield chars.slice(i, i + step).join("");
    if (delayMs > 0) await delay(delayMs);
  }
}

function buildChatEndpoint(baseUrl: string) {
  return baseUrl.endsWith("/v1") ? `${baseUrl}/chat/completions` : `${baseUrl}/v1/chat/completions`;
}

function combineAbortSignals(signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    const onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    controller.signal.addEventListener("abort", () => signal.removeEventListener("abort", onAbort), { once: true });
  }
  return controller.signal;
}

async function mapConcurrent<T, R>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hmacSha256(key: string | Buffer, value: string) {
  return createHmac("sha256", key).update(value).digest();
}

async function webSearch(query: string, timeoutMs: number) {
  try {
    const response = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query.slice(0, 240))}&format=rss`, {
      signal: AbortSignal.timeout(timeoutMs),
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
    // 搜索是增强能力：超时或失败时不带搜索结果继续对话，避免让语音首句一直等搜索。
    return "";
  }
}

function decodeEntities(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
