import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));

const saveState: any = vi.fn(async () => undefined);
const loadState: any = vi.fn();

vi.mock("../lib/notepadStore", () => ({
  loadState: (...args: unknown[]) => loadState(...(args as [unknown])),
  saveState: (...args: unknown[]) => saveState(...args),
  withNotepadLock: async (fn: () => unknown) => fn(),
}));

import { notepadLegacyRoutes } from "./notepadLegacy";

const audioBase64 = Buffer.alloc(1024, 7).toString("base64");

function config(overrides: Record<string, unknown> = {}) {
  return {
    base_url: "https://models.example/v1",
    model: "chat-model",
    api_key: "llm-key",
    timeout: 30,
    stt_provider: "siliconflow",
    stt_model: "FunAudioLLM/SenseVoiceSmall",
    stt_base_url: "https://api.siliconflow.cn/v1",
    stt_api_key: "sf-stt-key",
    lan_token: "",
    ai_enabled: true,
    stt_auto_send: false,
    ...overrides,
  };
}

async function postStt() {
  return notepadLegacyRoutes.request("/stt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ audio_base64: audioBase64, mime: "audio/webm" }),
  });
}

describe("R7 记事本 STT 双提供方", () => {
  beforeEach(() => {
    saveState.mockClear();
    loadState.mockReset();
    loadState.mockResolvedValue({ items: [], config: config() });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("默认保持 siliconflow 请求契约和鉴权", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      JSON.stringify({ text: "云端识别文本" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));

    const response = await postStt();
    expect(response.status).toBe(200);
    const data = await response.json() as { provider: string; model: string; text: string };
    expect(data.provider).toBe("siliconflow");
    expect(data.model).toBe("FunAudioLLM/SenseVoiceSmall");
    expect(data.text).toBe("云端识别文本");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.siliconflow.cn/v1/audio/transcriptions");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer sf-stt-key");
    const form = init.body as FormData;
    expect(form.get("model")).toBe("FunAudioLLM/SenseVoiceSmall");
    expect(form.get("response_format")).toBe("json");
  });

  it("funasr-local 使用官方 sensevoice 契约，回环无 Key 时不发送空 Authorization，并清理富文本标记", async () => {
    loadState.mockResolvedValue({
      items: [],
      config: config({
        stt_provider: "funasr-local",
        stt_model: "FunAudioLLM/SenseVoiceSmall",
        stt_base_url: "",
        stt_api_key: "",
      }),
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      JSON.stringify({ text: "<|zh|><|NEUTRAL|><|Speech|>  你好，血压正常。 <|endofspeech|>" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));

    const response = await postStt();
    expect(response.status).toBe(200);
    const data = await response.json() as { provider: string; model: string; text: string };
    expect(data.provider).toBe("funasr-local");
    expect(data.model).toBe("sensevoice");
    expect(data.text).toBe("你好，血压正常。");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:8000/v1/audio/transcriptions");
    expect(new Headers(init.headers).get("authorization")).toBeNull();
    const form = init.body as FormData;
    expect(form.get("model")).toBe("sensevoice");
    expect(form.get("response_format")).toBe("json");
    expect(form.get("file")).toBeInstanceOf(Blob);
  });

  it("funasr-local 可使用反向代理令牌", async () => {
    loadState.mockResolvedValue({
      items: [],
      config: config({
        stt_provider: "funasr-local",
        stt_base_url: "https://funasr.example.internal/v1",
        stt_api_key: "proxy-token",
      }),
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      JSON.stringify({ text: "ok" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));

    await postStt();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://funasr.example.internal/v1/audio/transcriptions");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer proxy-token");
  });

  it("本地服务失败只请求本地，不静默回退云端", async () => {
    loadState.mockResolvedValue({
      items: [],
      config: config({ stt_provider: "funasr-local", stt_base_url: "http://127.0.0.1:8000/v1", stt_api_key: "" }),
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed ECONNREFUSED"));

    const response = await postStt();
    expect(response.status).toBe(502);
    const data = await response.json() as { error: string };
    expect(data.error).toContain("FunASR");
    expect(data.error).toContain("未自动切换");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("127.0.0.1:8000");
  });

  it("本地空识别结果返回真实失败，不伪造文本", async () => {
    loadState.mockResolvedValue({
      items: [],
      config: config({ stt_provider: "funasr-local", stt_api_key: "" }),
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      JSON.stringify({ text: "<|zh|><|HAPPY|>" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));

    const response = await postStt();
    expect(response.status).toBe(502);
    const data = await response.json() as { error: string };
    expect(data.error).toContain("未识别出有效文本");
  });

  it("配置接口可切换到 funasr-local 并写入本地默认值", async () => {
    const state = { items: [], config: config() };
    loadState.mockResolvedValue(state);
    const response = await notepadLegacyRoutes.request("/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stt_provider: "funasr-local" }),
    });
    expect(response.status).toBe(200);
    const data = await response.json() as { config: Record<string, unknown> };
    expect(data.config.stt_provider).toBe("funasr-local");
    expect(data.config.stt_base_url).toBe("http://127.0.0.1:8000/v1");
    expect(data.config.stt_model).toBe("sensevoice");
    expect(saveState).toHaveBeenCalled();
  });
});
