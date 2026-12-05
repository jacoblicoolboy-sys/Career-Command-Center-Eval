import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveState: vi.fn(async () => undefined),
}));
vi.mock("../lib/notepadStore", () => ({
  loadState: vi.fn(),
  saveState: mocks.saveState,
  withNotepadLock: async <T>(fn: () => Promise<T>) => fn(),
}));
vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));

import { cleanSenseVoiceText, notepadLegacyRoutes } from "./notepadLegacy";
import { loadState } from "../lib/notepadStore";

type Config = {
  ai_enabled: boolean;
  api_key: string;
  base_url: string;
  model: string;
  timeout: number;
  stt_provider: "siliconflow" | "funasr-local";
  stt_api_key: string;
  stt_local_token: string;
  stt_base_url: string;
  stt_model: string;
  stt_auto_send: boolean;
  lan_token: string;
};

const state: { items: unknown[]; config: Config } = {
  items: [],
  config: {
    ai_enabled: true,
    api_key: "llm-key",
    base_url: "https://llm.example/v1",
    model: "llm-model",
    timeout: 30,
    stt_provider: "siliconflow",
    stt_api_key: "cloud-stt-key",
    stt_local_token: "",
    stt_base_url: "https://api.siliconflow.cn/v1",
    stt_model: "FunAudioLLM/SenseVoiceSmall",
    stt_auto_send: false,
    lan_token: "",
  },
};

const audio = Buffer.alloc(2048, 1).toString("base64");
const headers = { "Content-Type": "application/json", "x-forwarded-for": "stt-test" };

function setConfig(patch: Partial<Config>) {
  state.config = { ...state.config, ...patch };
}

describe("R7 notepad STT dual providers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.saveState.mockClear();
    setConfig({
      stt_provider: "siliconflow",
      stt_api_key: "cloud-stt-key",
      stt_local_token: "",
      stt_base_url: "https://api.siliconflow.cn/v1",
      stt_model: "FunAudioLLM/SenseVoiceSmall",
    });
    vi.mocked(loadState).mockResolvedValue(state as never);
  });

  it("keeps siliconflow as default request contract and cleans SenseVoice tags", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      text: "<|zh|><|NEUTRAL|><|Speech|>明天交周报<|woitn|>",
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-cloud" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { text: string; model: string; provider: string };
      expect(data.text).toBe("明天交周报");
      expect(data.model).toBe("FunAudioLLM/SenseVoiceSmall");
      expect(data.provider).toBe("siliconflow");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://api.siliconflow.cn/v1/audio/transcriptions");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer cloud-stt-key");
      const form = init.body as FormData;
      expect(form.get("model")).toBe("FunAudioLLM/SenseVoiceSmall");
      expect(form.get("language")).toBe("zh");
      expect(form.get("response_format")).toBe("json");
    } finally { fetchMock.mockRestore(); }
  });

  it("treats a legacy config without stt_provider as siliconflow", async () => {
    delete (state.config as Partial<Config>).stt_provider;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ text: "云端兼容" }), { status: 200 }));
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-legacy-config" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { provider: string };
      expect(data.provider).toBe("siliconflow");
      expect(fetchMock.mock.calls[0]?.[0]).toContain("siliconflow");
    } finally { fetchMock.mockRestore(); }
  });

  it("calls funasr-local without an Authorization header when no token is configured", async () => {
    setConfig({
      stt_provider: "funasr-local",
      stt_api_key: "cloud-stt-key-should-not-be-used",
      stt_local_token: "",
      stt_base_url: "http://127.0.0.1:8000/v1",
      stt_model: "sensevoice",
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      text: "本地识别文本",
      segments: [{ text: "本地识别" }, { text: "文本" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-local" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/wav" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { text: string; provider: string; model: string };
      expect(data.text).toBe("本地识别文本");
      expect(data.provider).toBe("funasr-local");
      expect(data.model).toBe("sensevoice");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("http://127.0.0.1:8000/v1/audio/transcriptions");
      expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
      const form = init.body as FormData;
      expect(form.get("model")).toBe("sensevoice");
      expect(form.get("response_format")).toBe("verbose_json");
      expect(form.get("language")).toBeNull();
    } finally { fetchMock.mockRestore(); }
  });

  it("sends an independent proxy token for local mode when configured", async () => {
    setConfig({
      stt_provider: "funasr-local",
      stt_api_key: "cloud-stt-key-should-not-be-used",
      stt_local_token: "proxy-token",
      stt_base_url: "https://funasr.internal.example/v1",
      stt_model: "sensevoice",
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ text: "ok" }), { status: 200 }));
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-local-token" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/m4a" }),
      });
      expect(response.status).toBe(200);
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer proxy-token");
    } finally { fetchMock.mockRestore(); }
  });

  it("does not silently fall back to the cloud when local FunASR fails", async () => {
    setConfig({
      stt_provider: "funasr-local",
      stt_api_key: "cloud-stt-key-should-not-be-used",
      stt_local_token: "",
      stt_base_url: "http://127.0.0.1:8000/v1",
      stt_model: "sensevoice",
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("down", { status: 503 }));
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-local-fail" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(response.status).toBe(502);
      const data = await response.json() as { error: string };
      expect(data.error).toContain("本地 FunASR");
      expect(data.error).toContain("未上传云端");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]?.[0]).toBe("http://127.0.0.1:8000/v1/audio/transcriptions");
    } finally { fetchMock.mockRestore(); }
  });

  it("reports local timeout without uploading to the cloud", async () => {
    setConfig({
      stt_provider: "funasr-local",
      stt_api_key: "cloud-stt-key-should-not-be-used",
      stt_local_token: "",
      stt_base_url: "http://127.0.0.1:8000/v1",
      stt_model: "sensevoice",
    });
    const timeoutError = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(timeoutError);
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-local-timeout" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(response.status).toBe(502);
      const data = await response.json() as { error: string };
      expect(data.error).toContain("本地 FunASR 转写超时");
      expect(data.error).toContain("未上传云端");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("reports local reverse-proxy authentication failures without uploading audio", async () => {
    setConfig({
      stt_provider: "funasr-local",
      stt_api_key: "cloud-stt-key-should-not-be-used",
      stt_local_token: "bad-proxy-token",
      stt_base_url: "https://funasr.internal.example/v1",
      stt_model: "sensevoice",
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("unauthorized", { status: 401 }));
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-local-401" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(response.status).toBe(502);
      const data = await response.json() as { error: string };
      expect(data.error).toContain("鉴权失败");
      expect(data.error).toContain("音频未上传云端");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("reports cloud failure without pretending local success", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("bad", { status: 500 }));
    try {
      const response = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-cloud-fail" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(response.status).toBe(502);
      const data = await response.json() as { error: string };
      expect(data.error).toContain("语音转写接口返回 500");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("handles timeout, empty result, invalid base64 and too-short audio", async () => {
    const timeoutError = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const timeoutMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(timeoutError);
    try {
      const timeout = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-timeout" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(timeout.status).toBe(502);
      expect((await timeout.json() as { error: string }).error).toContain("超时");
    } finally { timeoutMock.mockRestore(); }

    const emptyMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ text: "" }), { status: 200 }));
    try {
      const empty = await notepadLegacyRoutes.request("/stt", {
        method: "POST", headers: { ...headers, "x-forwarded-for": "stt-empty" },
        body: JSON.stringify({ audio_base64: audio, mime: "audio/webm" }),
      });
      expect(empty.status).toBe(502);
      expect((await empty.json() as { error: string }).error).toContain("未识别出内容");
    } finally { emptyMock.mockRestore(); }

    const bad = await notepadLegacyRoutes.request("/stt", {
      method: "POST", headers: { ...headers, "x-forwarded-for": "stt-bad" },
      body: JSON.stringify({ audio_base64: "%%%not-base64%%%", mime: "audio/webm" }),
    });
    expect(bad.status).toBe(400);

    const short = await notepadLegacyRoutes.request("/stt", {
      method: "POST", headers: { ...headers, "x-forwarded-for": "stt-short" },
      body: JSON.stringify({ audio_base64: Buffer.alloc(100).toString("base64"), mime: "audio/webm" }),
    });
    expect(short.status).toBe(400);
  });

  it("cleans all SenseVoice rich tags and joins verbose segments", () => {
    expect(cleanSenseVoiceText("<|zh|><|HAPPY|><|Speech|>你好<|Event|>世界<|woitn|>")).toBe("你好 世界");
    expect(cleanSenseVoiceText("  <|zh|>  \n 文本  ")).toBe("文本");
  });

  it("persists provider/base/model without leaking keys in the public config", async () => {
    const response = await notepadLegacyRoutes.request("/config", {
      method: "POST", headers,
      body: JSON.stringify({
        stt_provider: "funasr-local",
        stt_base_url: "http://127.0.0.1:9000/v1",
        stt_model: "sensevoice",
        stt_local_token: "proxy-token",
      }),
    });
    expect(response.status).toBe(200);
    const data = await response.json() as { config: Record<string, unknown> };
    expect(data.config.stt_provider).toBe("funasr-local");
    expect(data.config.stt_base_url).toBe("http://127.0.0.1:9000/v1");
    expect(data.config.stt_model).toBe("sensevoice");
    expect(data.config.has_stt_local_token).toBe(true);
    expect(JSON.stringify(data)).not.toContain("proxy-token");
    expect(mocks.saveState).toHaveBeenCalled();
  });
});
