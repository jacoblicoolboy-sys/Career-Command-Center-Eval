export type SttProvider = "siliconflow" | "funasr-local";

export interface SttStoredConfig {
  stt_provider?: string;
  stt_model?: string;
  stt_base_url?: string;
  stt_api_key?: string;
  stt_siliconflow_api_key?: string;
  stt_funasr_base_url?: string;
  stt_funasr_api_key?: string;
  stt_funasr_model?: string;
  stt_api_key_provider?: string;
  base_url?: string;
  api_key?: string;
  timeout?: number;
}

export interface ResolveSttConfigOptions {
  env?: Record<string, string | undefined>;
  stored?: SttStoredConfig;
}

export interface ResolvedSttConfig {
  provider: SttProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  responseFormat: "json" | "verbose_json";
}

export interface SttSuccess {
  text: string;
  model: string;
  provider: SttProvider;
}

export class SttProviderError extends Error {
  status: number;
  provider: SttProvider;

  constructor(provider: SttProvider, status: number, message: string) {
    super(message);
    this.name = "SttProviderError";
    this.status = status;
    this.provider = provider;
  }
}

export const SILICONFLOW_STT_BASE_URL = "https://api.siliconflow.cn/v1";
export const SILICONFLOW_STT_MODEL = "FunAudioLLM/SenseVoiceSmall";
export const FUNASR_DEFAULT_BASE_URL = "http://127.0.0.1:8000/v1";
export const FUNASR_STT_MODEL = "sensevoice";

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

export function normalizeSttProvider(value: unknown): SttProvider {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "funasr-local" || raw === "funasr" || raw === "local") return "funasr-local";
  return "siliconflow";
}

function trimTrailingSlash(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function isLoopbackUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

function isSiliconFlowDefaultBase(value: string): boolean {
  const normalized = trimTrailingSlash(value).toLowerCase();
  return normalized === SILICONFLOW_STT_BASE_URL || normalized === "https://api.siliconflow.cn/v1";
}

export function resolveSttConfig(options: ResolveSttConfigOptions = {}): ResolvedSttConfig {
  const env = options.env ?? process.env;
  const stored = options.stored ?? {};
  const provider = normalizeSttProvider(
    stored.stt_provider || env.NOTEPAD_STT_PROVIDER || "siliconflow",
  );
  const timeoutSeconds = Math.max(5, Number(stored.timeout || env.NOTEPAD_STT_TIMEOUT || 90) || 90);

  if (provider === "funasr-local") {
    const genericBase = trimTrailingSlash(stored.stt_base_url || "");
    const storedFunasrBase = trimTrailingSlash(stored.stt_funasr_base_url || "");
    const envProvider = normalizeSttProvider(env.NOTEPAD_STT_PROVIDER || "");
    const genericEnvBase = envProvider === "funasr-local" ? trimTrailingSlash(env.NOTEPAD_STT_BASE_URL || "") : "";
    const genericEnvModel = envProvider === "funasr-local" ? (env.NOTEPAD_STT_MODEL || "").trim() : "";
    const genericEnvKey = envProvider === "funasr-local" ? (env.NOTEPAD_STT_API_KEY || "").trim() : "";
    const currentStoredBase = stored.stt_provider === "funasr-local" && genericBase && !isSiliconFlowDefaultBase(genericBase)
      ? genericBase
      : "";
    const baseUrl = trimTrailingSlash(
      env.NOTEPAD_FUNASR_BASE_URL ||
        env.NOTEPAD_STT_FUNASR_BASE_URL ||
        genericEnvBase ||
        currentStoredBase ||
        storedFunasrBase ||
        FUNASR_DEFAULT_BASE_URL,
    );
    const storedFunasrKey =
      env.NOTEPAD_FUNASR_API_KEY ||
      env.NOTEPAD_STT_FUNASR_API_KEY ||
      genericEnvKey ||
      stored.stt_funasr_api_key ||
      "";
    const providerScopedStoredKey = stored.stt_api_key_provider === "funasr-local"
      ? (stored.stt_api_key || "")
      : "";
    const apiKey = (storedFunasrKey || providerScopedStoredKey || "").trim();
    const model =
      env.NOTEPAD_FUNASR_MODEL ||
      env.NOTEPAD_STT_FUNASR_MODEL ||
      (genericEnvModel === FUNASR_STT_MODEL ? genericEnvModel : "") ||
      (stored.stt_model === FUNASR_STT_MODEL ? stored.stt_model : "") ||
      stored.stt_funasr_model ||
      FUNASR_STT_MODEL;
    return {
      provider,
      baseUrl,
      model: model.trim(),
      apiKey,
      timeoutMs: timeoutSeconds * 1000,
      responseFormat: "verbose_json",
    };
  }

  const baseUrl = trimTrailingSlash(
    env.NOTEPAD_STT_BASE_URL ||
      stored.stt_base_url ||
      stored.base_url ||
      SILICONFLOW_STT_BASE_URL,
  );
  const model =
    env.NOTEPAD_STT_MODEL ||
    stored.stt_model ||
    SILICONFLOW_STT_MODEL;
  const apiKey = (
    env.NOTEPAD_STT_API_KEY ||
    stored.stt_siliconflow_api_key ||
    (stored.stt_api_key_provider !== "funasr-local" ? stored.stt_api_key : "") ||
    stored.api_key ||
    env.SILICONFLOW_API_KEY ||
    env.AI_API_KEY ||
    ""
  ).trim();

  return {
    provider,
    baseUrl,
    model: model.trim(),
    apiKey,
    timeoutMs: timeoutSeconds * 1000,
    responseFormat: "json",
  };
}

export function cleanTranscriptText(input: unknown): string {
  return String(input ?? "")
    .replace(/<\|[^|]*\|>/g, " ")
    .replace(/\[(?:LAUGHTER|NOISE|SPEECH|BGM|APPLAUSE|COUGH|SNEEZE|BREATH|MUSIC)\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isLikelyAudioBytes(data: Uint8Array, mimeInput?: unknown): boolean {
  const mime = String(mimeInput || "").split(";")[0].trim().toLowerCase();
  if (mime === "video/webm" || mime === "video/mp4") return true;
  if (mime === "text/plain" || mime === "application/json") return false;
  if (data.length < 12) return false;
  const ascii = (start: number, length: number) =>
    String.fromCharCode(...data.slice(start, start + length));
  const hasKnownAudioSignature =
    (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE")
    || ascii(0, 4) === "OggS"
    || (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3)
    || ascii(4, 4) === "ftyp"
    || ascii(0, 3) === "ID3"
    || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0);
  if (hasKnownAudioSignature) return true;

  const sample = data.slice(0, Math.min(data.length, 512));
  let printable = 0;
  for (const byte of sample) {
    if ((byte >= 0x20 && byte <= 0x7e) || byte === 0x09 || byte === 0x0a || byte === 0x0d) printable += 1;
  }
  const looksLikeText = printable / sample.length > 0.92;
  if (looksLikeText) return false;

  // 浏览器录音通常带 audio/webm;codecs=opus 等 MIME；二进制但容器签名缺失时
  // 仍交给提供方解码，避免误伤不同浏览器产生的封装。
  if (mime.startsWith("audio/")) return true;
  // 浏览器录音的 MIME 可能为空，WebM/Opus 是当前记事本主路径。
  return data[0] === 0x1a && data[1] === 0x45;
}

function responseText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  if (typeof record.text === "string") return cleanTranscriptText(record.text);
  if (typeof record.result === "string") return cleanTranscriptText(record.result);
  if (Array.isArray(record.text)) return cleanTranscriptText(record.text.join(" "));
  return "";
}

export async function transcribeWithConfig(
  config: ResolvedSttConfig,
  data: Uint8Array,
  mimeInput: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<SttSuccess> {
  const mime = (String(mimeInput || "audio/webm").split(";")[0] || "audio/webm").trim().toLowerCase();
  const ext = AUDIO_EXT[mime] || "webm";
  const url = `${config.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`;
  const form = new FormData();
  form.append("model", config.model);
  form.append("response_format", config.responseFormat);
  form.append("language", "zh");
  const bytes = new ArrayBuffer(data.byteLength);
  new Uint8Array(bytes).set(data);
  form.append("file", new Blob([bytes], { type: mime || "audio/webm" }), `audio.${ext}`);

  const headers = new Headers();
  if (config.apiKey) headers.set("Authorization", `Bearer ${config.apiKey}`);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: form,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (error) {
    throw new SttProviderError(
      config.provider,
      502,
      config.provider === "funasr-local"
        ? `本地 FunASR 转写服务不可用或超时：${error instanceof Error ? error.message : String(error)}。未自动切换到云端。`
        : `云端语音转写网络不通：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    if (config.provider === "funasr-local") {
      const message = response.status === 404
        ? "FunASR 服务缺少 /v1/audio/transcriptions 契约，请确认使用官方 HTTP 服务和 sensevoice 模型。"
        : response.status === 401 || response.status === 403
          ? "FunASR 反向代理鉴权失败，请检查独立访问令牌。"
          : `本地 FunASR 返回 ${response.status}：${detail || "音频无法解码或服务异常"}`;
      throw new SttProviderError(config.provider, response.status === 400 ? 422 : 502, message);
    }
    if (response.status === 401) {
      throw new SttProviderError(config.provider, 502, "云端语音 Key 无效或没有转写权限（401）");
    }
    throw new SttProviderError(config.provider, 502, `云端转写接口返回 ${response.status}：${detail || "未知原因"}`);
  }

  const payload = await response.json().catch(() => null) as unknown;
  const text = responseText(payload);
  if (!text) {
    throw new SttProviderError(
      config.provider,
      422,
      config.provider === "funasr-local"
        ? "FunASR 未识别出有效文本（空音频、无语音或解码失败）；未伪造转写结果。"
        : "云端转写未返回有效文本（可能太短、太吵或无语音）。",
    );
  }
  return { text, model: config.model, provider: config.provider };
}
