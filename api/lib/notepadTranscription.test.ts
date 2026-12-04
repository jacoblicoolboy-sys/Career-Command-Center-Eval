import { describe, expect, it, vi } from "vitest";
import { cleanSenseVoiceText, transcribeNotepadAudio } from "./notepadTranscription";
import type { LegacyConfig } from "./notepadStore";

function config(provider: "siliconflow" | "funasr-local"): LegacyConfig {
  return {
    base_url: "https://api.siliconflow.cn/v1",
    model: "chat-model",
    api_key: "cloud-key",
    timeout: 5,
    stt_provider: provider,
    stt_model: provider === "funasr-local" ? "sensevoice" : "FunAudioLLM/SenseVoiceSmall",
    stt_base_url: provider === "funasr-local" ? "http://127.0.0.1:8000/v1" : "https://api.siliconflow.cn/v1",
    stt_api_key: provider === "funasr-local" ? "" : "cloud-key",
    lan_token: "",
    ai_enabled: true,
    stt_auto_send: false,
  };
}

function audio(kind: "webm" | "wav" | "m4a" = "webm"): Uint8Array {
  const bytes = new Uint8Array(1024);
  if (kind === "webm") bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
  if (kind === "wav") { bytes.set([0x52, 0x49, 0x46, 0x46]); bytes.set([0x57, 0x41, 0x56, 0x45], 8); }
  if (kind === "m4a") bytes.set([0x66, 0x74, 0x79, 0x70], 4);
  return bytes;
}

describe("notepad transcription providers", () => {
  it("calls local FunASR without a third-party key and cleans rich tags", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ text: "<|zh|><|HAPPY|><|Speech|>  本地转写内容" }));
    const result = await transcribeNotepadAudio(config("funasr-local"), audio(), "audio/webm", fetchMock);
    expect(result).toEqual({ text: "本地转写内容", model: "sensevoice", provider: "funasr-local" });
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:8000/v1/audio/transcriptions");
    expect(options?.headers).toEqual({});
    const form = options?.body as FormData;
    expect(form.get("model")).toBe("sensevoice");
    expect(form.get("response_format")).toBe("verbose_json");
    expect(form.get("file")).toBeInstanceOf(File);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends an independent proxy token only when configured", async () => {
    const cfg = config("funasr-local");
    cfg.stt_api_key = "proxy-token";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ text: "内容" }));
    await transcribeNotepadAudio(cfg, audio(), "audio/webm", fetchMock);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: "Bearer proxy-token" });
  });

  it("keeps the default cloud model and compatibility retry", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("bad request", { status: 400 }))
      .mockResolvedValueOnce(Response.json({ text: "云端内容" }));
    const result = await transcribeNotepadAudio(config("siliconflow"), audio(), "audio/webm", fetchMock);
    expect(result).toMatchObject({ text: "云端内容", model: "FunAudioLLM/SenseVoiceSmall", provider: "siliconflow" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: "Bearer cloud-key" });
  });

  it("never falls back to cloud when local service fails", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new Error("connection refused"));
    await expect(transcribeNotepadAudio(config("funasr-local"), audio(), "audio/webm", fetchMock)).rejects.toMatchObject({ status: 502 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("127.0.0.1");
  });

  it("reports timeout, empty result and unavailable service", async () => {
    const timeout = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    await expect(transcribeNotepadAudio(config("funasr-local"), audio(), "audio/webm", timeout)).rejects.toMatchObject({ status: 504 });
    const empty = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ text: "<|nospeech|>" }));
    await expect(transcribeNotepadAudio(config("funasr-local"), audio(), "audio/webm", empty)).rejects.toMatchObject({ status: 422 });
    const unavailable = vi.fn<typeof fetch>().mockResolvedValue(new Response("down", { status: 503 }));
    await expect(transcribeNotepadAudio(config("funasr-local"), audio(), "audio/webm", unavailable)).rejects.toThrow("503");
  });

  it("rejects invalid audio before any network request", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(transcribeNotepadAudio(config("funasr-local"), new Uint8Array(1024), "audio/webm", fetchMock)).rejects.toMatchObject({ status: 400 });
    await expect(transcribeNotepadAudio(config("funasr-local"), audio(), "audio/x-unknown", fetchMock)).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects non-string transcription payloads instead of fabricating text", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ text: { value: "not text" } }));
    await expect(transcribeNotepadAudio(config("funasr-local"), audio(), "audio/webm", fetchMock)).rejects.toMatchObject({ status: 502 });
    await expect(transcribeNotepadAudio(config("funasr-local"), audio(), "audio/webm", fetchMock)).rejects.toThrow("text 必须是字符串");
  });

  it("accepts existing WAV and M4A browser formats", async () => {
    const wavFetch = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ text: "wav" }));
    await expect(transcribeNotepadAudio(config("funasr-local"), audio("wav"), "audio/wav", wavFetch)).resolves.toMatchObject({ text: "wav" });
    const m4aFetch = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ text: "m4a" }));
    await expect(transcribeNotepadAudio(config("funasr-local"), audio("m4a"), "audio/mp4", m4aFetch)).resolves.toMatchObject({ text: "m4a" });
  });

  it("cleans supported rich-text markers without inventing text", () => {
    expect(cleanSenseVoiceText("<|zh|><|SAD|><|Speech|>  原文  <|/Speech|>")).toBe("原文");
    expect(cleanSenseVoiceText("<|nospeech|>")).toBe("");
  });
});
