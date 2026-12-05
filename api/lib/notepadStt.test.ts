import { describe, expect, it, vi } from "vitest";
import {
  cleanSenseVoiceMarkers,
  resolveNotepadSttTarget,
  transcribeNotepadAudio,
} from "./notepadStt";

const audio = new Uint8Array(1024).fill(7);

describe("R7 notepad STT provider contract", () => {
  it("defaults to SiliconFlow without changing existing model", () => {
    const target = resolveNotepadSttTarget({}, {});
    expect(target.provider).toBe("siliconflow");
    expect(target.baseUrl).toBe("https://api.siliconflow.cn/v1");
    expect(target.model).toBe("FunAudioLLM/SenseVoiceSmall");
  });

  it("resolves loopback FunASR without an Authorization header", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("http://127.0.0.1:8000/v1/audio/transcriptions");
      expect(init?.headers).toEqual({});
      const form = init?.body as FormData;
      expect(form.get("model")).toBe("sensevoice");
      expect(form.get("response_format")).toBe("json");
      return new Response(JSON.stringify({ text: "<|zh|><|HAPPY|>本地文本" }), { status: 200 });
    });
    const result = await transcribeNotepadAudio(
      { stt_provider: "funasr-local", stt_base_url: "http://127.0.0.1:8000/v1" },
      audio,
      "audio/webm",
      fetchMock as unknown as typeof fetch,
    );
    expect(result.text).toBe("本地文本");
    expect(result.provider).toBe("funasr-local");
    expect(cleanSenseVoiceMarkers("[LAUGHTER] 继续")).toBe("继续");
  });

  it("sends proxy token only when configured", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({ Authorization: "Bearer proxy-token" });
      return new Response(JSON.stringify({ text: "ok" }), { status: 200 });
    });
    await transcribeNotepadAudio(
      { stt_provider: "funasr-local", stt_local_api_key: "proxy-token" },
      audio,
      "audio/wav",
      fetchMock as unknown as typeof fetch,
    );
  });

  it("does not inherit cloud provider environment for a local-only target", () => {
    const target = resolveNotepadSttTarget(
      { stt_provider: "funasr-local" },
      {
        NOTEPAD_STT_PROVIDER: "siliconflow",
        NOTEPAD_STT_BASE_URL: "https://cloud.example/v1",
        NOTEPAD_STT_MODEL: "cloud-model",
        NOTEPAD_STT_API_KEY: "cloud-key",
      },
    );
    expect(target.baseUrl).toBe("http://127.0.0.1:8000/v1");
    expect(target.model).toBe("sensevoice");
    expect(target.apiKey).toBe("");
  });

  it("uses generic STT environment when deployment provider is explicitly local", () => {
    const target = resolveNotepadSttTarget(
      {},
      {
        NOTEPAD_STT_PROVIDER: "funasr-local",
        NOTEPAD_STT_BASE_URL: "https://funasr.proxy.example/v1",
        NOTEPAD_STT_MODEL: "sensevoice",
        NOTEPAD_STT_API_KEY: "proxy-token",
      },
    );
    expect(target.provider).toBe("funasr-local");
    expect(target.baseUrl).toBe("https://funasr.proxy.example/v1");
    expect(target.apiKey).toBe("proxy-token");
  });

  it("rejects empty audio before calling provider", async () => {
    const fetchMock = vi.fn();
    await expect(transcribeNotepadAudio({ stt_provider: "funasr-local" }, new Uint8Array([1]), "audio/webm", fetchMock as unknown as typeof fetch)).rejects.toMatchObject({ code: "STT_EMPTY_AUDIO" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns empty-result failure instead of fake success", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: "<|zh|>" }), { status: 200 }));
    await expect(transcribeNotepadAudio({ stt_provider: "funasr-local" }, audio, "audio/wav", fetchMock as unknown as typeof fetch)).rejects.toMatchObject({ code: "STT_EMPTY_RESULT" });
  });

  it("local failure never falls back to SiliconFlow", async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      urls.push(url);
      return new Response("down", { status: 503 });
    });
    await expect(transcribeNotepadAudio({ stt_provider: "funasr-local" }, audio, "audio/wav", fetchMock as unknown as typeof fetch)).rejects.toMatchObject({ code: "STT_SERVICE_UNAVAILABLE" });
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("127.0.0.1");
    expect(urls[0]).not.toContain("siliconflow");
  });

  it("classifies timeout", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    await expect(transcribeNotepadAudio(
      { stt_provider: "funasr-local", timeout: 20 },
      audio,
      "audio/wav",
      fetchMock as unknown as typeof fetch,
    )).rejects.toMatchObject({ code: "STT_TIMEOUT" });
  });
});
