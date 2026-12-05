import type { LegacyConfig } from "./notepadStore";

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

function failure(message: string, status = 502): Error {
  return Object.assign(new Error(message), { status });
}

function hasBytes(data: Uint8Array, offset: number, expected: number[]): boolean {
  return expected.every((value, index) => data[offset + index] === value);
}

export function validAudioSignature(data: Uint8Array, mime: string): boolean {
  if (mime === "audio/webm") return hasBytes(data, 0, [0x1a, 0x45, 0xdf, 0xa3]);
  if (mime === "audio/ogg") return hasBytes(data, 0, [0x4f, 0x67, 0x67, 0x53]);
  if (mime === "audio/mp4" || mime === "audio/m4a") return hasBytes(data, 4, [0x66, 0x74, 0x79, 0x70]);
  if (mime === "audio/wav" || mime === "audio/x-wav") return hasBytes(data, 0, [0x52, 0x49, 0x46, 0x46]) && hasBytes(data, 8, [0x57, 0x41, 0x56, 0x45]);
  if (mime === "audio/mpeg" || mime === "audio/mp3") return hasBytes(data, 0, [0x49, 0x44, 0x33]) || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0);
  return false;
}

export function cleanSenseVoiceText(value: unknown): string {
  return String(value ?? "")
    .replace(/<\|[^|]*\|>/g, "")
    .replace(/<\/?(?:zh|en|yue|ja|ko|nospeech|speech|happy|sad|angry|neutral|laughter|applause)>/gi, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export async function transcribeNotepadAudio(
  cfg: LegacyConfig,
  data: Uint8Array,
  mimeInput: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<{ text: string; model: string; provider: "siliconflow" | "funasr-local" }> {
  const provider = cfg.stt_provider === "funasr-local" ? "funasr-local" : "siliconflow";
  const local = provider === "funasr-local";
  const key = local ? cfg.stt_api_key.trim() : (cfg.stt_api_key.trim() || cfg.api_key.trim());
  const base = (local ? cfg.stt_base_url.trim() : (cfg.stt_base_url.trim() || cfg.base_url.trim())).replace(/\/+$/, "");
  const model = local ? "sensevoice" : (cfg.stt_model.trim() || "FunAudioLLM/SenseVoiceSmall");
  if (!base) throw failure(local ? "本地转写未完成配置：请填写 FunASR Base URL" : "没有可用的 Base URL", 503);
  if (!local && !key) throw failure("还没有填 API Key，语音用不了", 503);
  if (local && !/^https?:\/\//i.test(base)) throw failure("FunASR Base URL 必须是 HTTP 或 HTTPS 地址", 400);
  const mime = (String(mimeInput || "audio/webm").split(";")[0] || "audio/webm").trim().toLowerCase();
  const ext = AUDIO_EXT[mime];
  if (!ext) throw failure("不支持的音频类型，请使用 WebM、M4A、WAV、Ogg 或 MP3", 400);
  if (data.length < 512) throw failure("录音太短了，按住多说两句", 400);
  if (!validAudioSignature(data, mime)) throw failure("音频内容无法识别或与声明类型不一致", 400);
  const url = base + "/audio/transcriptions";

  async function call(fields: Record<string, string>): Promise<Response> {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const bytes = new ArrayBuffer(data.byteLength);
    new Uint8Array(bytes).set(data);
    form.append("file", new Blob([bytes], { type: mime }), `audio.${ext}`);
    const headers: Record<string, string> = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    return fetchImpl(url, {
      method: "POST",
      headers,
      body: form,
      signal: AbortSignal.timeout(Math.max(5, Number(cfg.timeout) || 30) * 1000),
    });
  }

  let res: Response;
  try {
    res = await call(local ? { model, response_format: "verbose_json" } : { model, language: "zh", response_format: "json" });
    if (!local && res.status === 400) res = await call({ model });
  } catch (error) {
    if (error instanceof Error && /timeout|abort/i.test(error.name + error.message)) throw failure("转写服务超时，请稍后重试", 504);
    throw failure(`${local ? "本地 FunASR 服务不可用" : "转写服务网络不通"}：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    if (res.status === 401) throw failure(local ? "FunASR 反向代理令牌无效（401）" : "Key 无效或没有转写权限（401）", 502);
    if (res.status === 404) throw failure(`${local ? "本地 FunASR" : "转写服务"}没有 /v1/audio/transcriptions 接口（404）`);
    throw failure(`${local ? "本地 FunASR" : "转写服务"}返回 ${res.status}：${detail || "未知原因"}`);
  }
  const obj = (await res.json().catch(() => null)) as { text?: unknown } | null;
  if (typeof obj?.text !== "string") throw failure("转写服务返回格式无效：text 必须是字符串");
  const text = cleanSenseVoiceText(obj?.text);
  if (!text) throw failure("没识别出内容（可能太短、无语音或太吵）", 422);
  return { text, model, provider };
}
