import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadState: vi.fn(),
  saveState: vi.fn(async () => undefined),
  withLock: async <T,>(fn: () => Promise<T> | T) => fn(),
}));

vi.mock("../lib/notepadStore", () => ({
  loadState: mocks.loadState,
  saveState: mocks.saveState,
  withNotepadLock: mocks.withLock,
}));

vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));

import { notepadLegacyRoutes } from "./notepadLegacy";
import {
  FUNASR_DEFAULT_BASE_URL,
  SILICONFLOW_STT_BASE_URL,
  SILICONFLOW_STT_MODEL,
  cleanTranscriptText,
  resolveSttConfig,
  transcribeWithConfig,
} from "../lib/notepadStt";

function audioBytes(): Uint8Array {
  const bytes = new Uint8Array(1024);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x41, 0x56, 0x45], 8);
  return bytes;
}

describe("R7 STT provider adapter", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to siliconflow cloud contract", () => {
    const cfg = resolveSttConfig({
      env: {},
      stored: { api_key: "cloud-key", base_url: "https://api.siliconflow.cn/v1" },
    });
    expect(cfg.provider).toBe("siliconflow");
    expect(cfg.baseUrl).toBe(SILICONFLOW_STT_BASE_URL);
    expect(cfg.model).toBe(SILICONFLOW_STT_MODEL);
    expect(cfg.apiKey).toBe("cloud-key");
  });

  it("resolves local FunASR defaults and omits authorization for loopback without token", async () => {
    const cfg = resolveSttConfig({ env: {}, stored: { stt_provider: "funasr-local" } });
    expect(cfg.provider).toBe("funasr-local");
    expect(cfg.baseUrl).toBe(FUNASR_DEFAULT_BASE_URL);
    expect(cfg.model).toBe("sensevoice");
    expect(cfg.apiKey).toBe("");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ text: "<|zh|><|HAPPY|><|Speech|>你好" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const result = await transcribeWithConfig(cfg, audioBytes(), "audio/wav");
    expect(result.text).toBe("你好");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://127.0.0.1:8000/v1/audio/transcriptions");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBeNull();
    const form = init?.body as FormData;
    expect(form.get("model")).toBe("sensevoice");
    expect(form.get("response_format")).toBe("verbose_json");
    expect(form.get("file")).toBeInstanceOf(Blob);
  });

  it("sends an independent proxy token for protected FunASR deployment", async () => {
    const cfg = resolveSttConfig({
      env: { NOTEPAD_FUNASR_API_KEY: "proxy-token" },
      stored: { stt_provider: "funasr-local", stt_base_url: "https://funasr.proxy.example/v1" },
    });
    expect(cfg.apiKey).toBe("proxy-token");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ text: "ok" }), { status: 200 }),
    );
    await transcribeWithConfig(cfg, audioBytes(), "audio/webm");
    const headers = new Headers(fetchMock.mock.calls[0]![1]?.headers);
    expect(headers.get("authorization")).toBe("Bearer proxy-token");
  });

  it("does not turn empty FunASR tags into a fake success", async () => {
    const cfg = resolveSttConfig({ env: {}, stored: { stt_provider: "funasr-local" } });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ text: "<|zh|><|NEUTRAL|>" }), { status: 200 }),
    );
    await expect(transcribeWithConfig(cfg, audioBytes(), "audio/wav")).rejects.toMatchObject({
      status: 422,
      provider: "funasr-local",
    });
  });

  it("route surfaces local failure and never silently calls cloud fallback", async () => {
    mocks.loadState.mockResolvedValue({
      items: [],
      config: {
        stt_provider: "funasr-local",
        stt_base_url: "http://127.0.0.1:9000/v1",
        stt_model: "sensevoice",
        stt_api_key: "",
        api_key: "cloud-key-must-not-be-used",
        base_url: SILICONFLOW_STT_BASE_URL,
      },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));
    const response = await notepadLegacyRoutes.request("/stt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audio_base64: Buffer.from(audioBytes()).toString("base64"),
        mime: "audio/wav",
      }),
    });
    expect(response.status).toBe(502);
    const data = await response.json() as { provider: string; error: string };
    expect(data.provider).toBe("funasr-local");
    expect(data.error).toContain("未自动切换到云端");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("http://127.0.0.1:9000/v1/audio/transcriptions");
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain("api.siliconflow.cn");
  });
});

describe("SenseVoice marker cleanup", () => {
  it("removes language, emotion and event tags", () => {
    expect(cleanTranscriptText("<|zh|><|HAPPY|><|Speech|>明早九点复诊<|endoftext|>")).toBe("明早九点复诊");
  });

  it("rejects long text pretending to be an audio MIME", async () => {
    const { isLikelyAudioBytes } = await import("../lib/notepadStt");
    const text = new TextEncoder().encode("not-an-audio-file ".repeat(80));
    expect(isLikelyAudioBytes(text, "audio/webm")).toBe(false);
  });
});

describe("R7 second-round provider separation", () => {
  it("uses current FunASR generic base/model and provider-scoped proxy key", () => {
    const cfg = resolveSttConfig({
      env: {},
      stored: {
        stt_provider: "funasr-local",
        stt_base_url: "https://funasr.proxy.example/v1",
        stt_model: "sensevoice",
        stt_api_key: "proxy-token",
        stt_api_key_provider: "funasr-local",
        stt_funasr_base_url: "http://127.0.0.1:8000/v1",
        stt_funasr_model: "sensevoice",
      },
    });
    expect(cfg.baseUrl).toBe("https://funasr.proxy.example/v1");
    expect(cfg.model).toBe("sensevoice");
    expect(cfg.apiKey).toBe("proxy-token");
  });

  it("does not leak a stored cloud key to loopback FunASR without an explicit FunASR scope", () => {
    const cfg = resolveSttConfig({
      env: {},
      stored: {
        stt_provider: "funasr-local",
        stt_base_url: "http://127.0.0.1:8000/v1",
        stt_model: "sensevoice",
        stt_api_key: "siliconflow-cloud-key",
        stt_api_key_provider: "siliconflow",
      },
    });
    expect(cfg.baseUrl).toBe("http://127.0.0.1:8000/v1");
    expect(cfg.apiKey).toBe("");
  });

  it("accepts generic NOTEPAD_STT_* compatibility variables when env selects FunASR", () => {
    const cfg = resolveSttConfig({
      stored: {},
      env: {
        NOTEPAD_STT_PROVIDER: "funasr-local",
        NOTEPAD_STT_BASE_URL: "http://funasr.env.example/v1",
        NOTEPAD_STT_MODEL: "sensevoice",
        NOTEPAD_STT_API_KEY: "env-proxy-token",
      },
    });
    expect(cfg.provider).toBe("funasr-local");
    expect(cfg.baseUrl).toBe("http://funasr.env.example/v1");
    expect(cfg.model).toBe("sensevoice");
    expect(cfg.apiKey).toBe("env-proxy-token");
  });
});
