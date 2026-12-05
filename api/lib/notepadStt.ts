export type NotepadSttProvider = "siliconflow" | "funasr-local";

export interface NotepadSttConfigInput {
  stt_provider?: unknown;
  provider?: unknown;
  stt_model?: unknown;
  stt_base_url?: unknown;
  stt_local_base_url?: unknown;
  stt_api_key?: unknown;
  stt_local_api_key?: unknown;
  api_key?: unknown;
  base_url?: unknown;
  timeout?: unknown;
}

export interface ResolvedNotepadSttTarget {
  provider: NotepadSttProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
}

export class NotepadSttError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = "NotepadSttError";
    this.code = code;
    this.status = status;
  }
}

const SILICONFLOW_BASE_URL = "https://api.siliconflow.cn/v1";
const SILICONFLOW_MODEL = "FunAudioLLM/SenseVoiceSmall";
const FUNASR_LOCAL_BASE_URL = "http://127.0.0.1:8000/v1";
const FUNASR_LOCAL_MODEL = "sensevoice";

function envValue(env: Record<string, string | undefined>, ...keys: string[]): string {
  for (const key of keys) {
    const value = env[key];
    if (value && value.trim()) return value.trim();
  }
  return "";
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function resolveNotepadSttTarget(
  input: NotepadSttConfigInput = {},
  env: Record<string, string | undefined> = process.env,
): ResolvedNotepadSttTarget {
  const envProvider = stringValue(env.NOTEPAD_STT_PROVIDER).toLowerCase();
  const providerRaw = stringValue(input.stt_provider || input.provider || envProvider).toLowerCase();
  const provider: NotepadSttProvider = providerRaw === "funasr-local" ? "funasr-local" : "siliconflow";
  const timeoutRaw = Number(env.NOTEPAD_STT_TIMEOUT_MS ?? input.timeout ?? 90_000);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : 90_000;

  const envIsLocal = envProvider === "funasr-local";
  const envIsCloud = !envProvider || envProvider === "siliconflow";

  if (provider === "funasr-local") {
    const baseUrl = envValue(env, "FUNASR_LOCAL_STT_BASE_URL")
      || (envIsLocal ? envValue(env, "NOTEPAD_STT_BASE_URL") : "")
      || stringValue(input.stt_local_base_url)
      || stringValue(input.stt_base_url)
      || FUNASR_LOCAL_BASE_URL;
    const model = envValue(env, "FUNASR_LOCAL_STT_MODEL")
      || (envIsLocal ? envValue(env, "NOTEPAD_STT_MODEL") : "")
      || stringValue(input.stt_model)
      || FUNASR_LOCAL_MODEL;
    const apiKey = envValue(env, "FUNASR_LOCAL_STT_API_KEY")
      || (envIsLocal ? envValue(env, "NOTEPAD_STT_API_KEY") : "")
      || stringValue(input.stt_local_api_key);
    return { provider, baseUrl: baseUrl.replace(/\/+$/, ""), model, apiKey, timeoutMs };
  }

  const baseUrl = envValue(env, "SILICONFLOW_STT_BASE_URL")
    || (envIsCloud ? envValue(env, "NOTEPAD_STT_BASE_URL") : "")
    || envValue(env, "SILICONFLOW_BASE_URL", "AI_BASE_URL")
    || stringValue(input.stt_base_url)
    || stringValue(input.base_url)
    || SILICONFLOW_BASE_URL;
  const model = envValue(env, "SILICONFLOW_STT_MODEL")
    || (envIsCloud ? envValue(env, "NOTEPAD_STT_MODEL") : "")
    || stringValue(input.stt_model)
    || SILICONFLOW_MODEL;
  const apiKey = envValue(env, "SILICONFLOW_STT_API_KEY")
    || (envIsCloud ? envValue(env, "NOTEPAD_STT_API_KEY") : "")
    || envValue(env, "SILICONFLOW_API_KEY", "AI_API_KEY")
    || stringValue(input.stt_api_key)
    || stringValue(input.api_key);
  return { provider, baseUrl: baseUrl.replace(/\/+$/, ""), model, apiKey, timeoutMs };
}

export function assertNotepadSttTarget(target: ResolvedNotepadSttTarget): void {
  let url: URL;
  try {
    url = new URL(target.baseUrl);
  } catch {
    throw new NotepadSttError("STT_INVALID_BASE_URL", "转写服务 Base URL 无效", 502);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new NotepadSttError("STT_INVALID_BASE_URL", "转写服务仅支持 http(s) Base URL", 502);
  }
  if (target.provider === "siliconflow" && !target.apiKey) {
    throw new NotepadSttError("STT_MISSING_CLOUD_KEY", "云端语音转写缺少 NOTEPAD_STT_API_KEY 或 SILICONFLOW_API_KEY", 503);
  }
  if (target.provider === "funasr-local" && url.protocol === "http:" && !["127.0.0.1", "localhost", "::1"].includes(url.hostname)) {
    throw new NotepadSttError("STT_LOCAL_INSECURE_REMOTE", "在线 FunASR 必须通过 HTTPS 反向代理或私有网络访问", 502);
  }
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

export function cleanSenseVoiceMarkers(text: unknown): string {
  return String(text ?? "")
    .replace(/<\|[^|]*\|>/g, " ")
    .replace(/\[(?:HAPPY|SAD|ANGRY|NEUTRAL|FEARFUL|DISGUSTED|SURPRISED|SPEECH|LAUGHTER|APPLAUSE|BGM|COUGH|SNEEZE|BREAK|NOISE)\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function audioFile(data: Uint8Array, mimeInput: unknown): { blob: Blob; mime: string; ext: string; fileName: string } {
  const mime = (stringValue(mimeInput) || "audio/webm").split(";")[0].toLowerCase();
  if (data.byteLength < 512) throw new NotepadSttError("STT_EMPTY_AUDIO", "录音太短了，按住多说两句", 400);
  if (data.byteLength > 25 * 1024 * 1024) throw new NotepadSttError("STT_AUDIO_TOO_LARGE", "音频超过 25MB，分几段说吧", 413);
  const ext = AUDIO_EXT[mime] || "webm";
  const bytes = new ArrayBuffer(data.byteLength);
  new Uint8Array(bytes).set(data);
  return { blob: new Blob([bytes], { type: mime || "audio/webm" }), mime, ext, fileName: `audio.${ext}` };
}

function mapHttpError(status: number, detail: string, provider: NotepadSttProvider): NotepadSttError {
  if (status === 408 || status === 504) return new NotepadSttError("STT_TIMEOUT", "转写服务响应超时，请稍后重试或手动切换提供方", 504);
  if (status === 400 || status === 415 || status === 422) return new NotepadSttError("STT_INVALID_AUDIO", "音频无法被转写服务解码，请尝试 WAV/M4A 或缩短录音", 400);
  if (status === 401 || status === 403) return new NotepadSttError("STT_AUTH_FAILED", "转写服务鉴权失败，请检查 API Key 或反向代理令牌", 502);
  if (status === 413) return new NotepadSttError("STT_AUDIO_TOO_LARGE", "音频超过服务允许大小", 413);
  if (status === 429) return new NotepadSttError("STT_RATE_LIMITED", "转写服务繁忙或触发限流，请稍后重试", 429);
  if (status >= 500) {
    return new NotepadSttError(
      "STT_SERVICE_UNAVAILABLE",
      provider === "funasr-local" ? "本地 FunASR 服务不可用；不会自动上传到云端。" : "云端转写服务不可用，请稍后重试。",
      502,
    );
  }
  return new NotepadSttError("STT_HTTP_ERROR", `转写接口返回 ${status}：${detail.slice(0, 160)}`, 502);
}

export async function transcribeNotepadAudio(
  config: NotepadSttConfigInput,
  data: Uint8Array,
  mimeInput: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<{ text: string; model: string; provider: NotepadSttProvider }> {
  const target = resolveNotepadSttTarget(config);
  assertNotepadSttTarget(target);
  const file = audioFile(data, mimeInput);
  const url = `${target.baseUrl}/audio/transcriptions`;
  const form = new FormData();
  form.append("file", file.blob, file.fileName);
  form.append("model", target.model);
  form.append("response_format", "json");

  const headers: Record<string, string> = {};
  if (target.apiKey) headers.Authorization = `Bearer ${target.apiKey}`;

  const controller = new AbortController();
  let timeoutReject: ((error: Error) => void) | undefined;
  const timeoutPromise = new Promise<Response>((_, reject) => {
    timeoutReject = reject;
  });
  const timer = setTimeout(() => {
    controller.abort(new Error("timeout"));
    timeoutReject?.(new NotepadSttError("STT_TIMEOUT", "转写请求超时；本地模式不会静默切换云端。", 504));
  }, target.timeoutMs);
  let response: Response;
  let responseText = "";
  try {
    try {
      response = await Promise.race([
        fetchImpl(url, { method: "POST", headers, body: form, signal: controller.signal }),
        timeoutPromise,
      ]);
      responseText = await response.text();
    } catch (error) {
      if (controller.signal.aborted) throw new NotepadSttError("STT_TIMEOUT", "转写请求超时；本地模式不会静默切换云端。", 504);
      throw new NotepadSttError(
        "STT_NETWORK_ERROR",
        target.provider === "funasr-local" ? "连不上本地 FunASR 服务；不会自动上传到云端。" : `网络不通：${error instanceof Error ? error.message : String(error)}`,
        502,
      );
    }
    if (!response.ok) throw mapHttpError(response.status, responseText, target.provider);
    let payload: { text?: unknown };
    try {
      payload = JSON.parse(responseText) as { text?: unknown };
    } catch {
      throw new NotepadSttError("STT_BAD_RESPONSE", "转写服务返回了无法解析的响应", 502);
    }
    const text = cleanSenseVoiceMarkers(payload.text);
    if (!text) throw new NotepadSttError("STT_EMPTY_RESULT", "没识别出内容（可能太短、太吵或无语音）", 502);
    return { text, model: target.model, provider: target.provider };
  } finally {
    clearTimeout(timer);
  }
}
