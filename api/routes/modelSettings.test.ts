import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveModelSetting: vi.fn(),
  loadModelSettings: vi.fn(),
  saveState: vi.fn(),
}));
const { saveModelSetting, loadModelSettings, saveState } = mocks;
const state = {
  items: [],
  config: {
    base_url: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    api_key: "server-secret",
    timeout: 90,
    stt_model: "FunAudioLLM/SenseVoiceSmall",
    stt_base_url: "https://api.siliconflow.cn/v1",
    stt_api_key: "server-secret",
    lan_token: "",
    ai_enabled: true,
    stt_auto_send: false,
  },
};

vi.mock("../lib/modelSettingsStore", () => ({
  getModelOverride: vi.fn(() => ""),
  loadModelSettings: mocks.loadModelSettings,
  saveModelSetting: mocks.saveModelSetting,
}));
vi.mock("../lib/notepadStore", () => ({
  loadState: vi.fn(async () => state),
  saveState: mocks.saveState,
  withNotepadLock: async <T>(fn: () => Promise<T>) => fn(),
}));
vi.mock("./ai", () => ({
  aiConfig: vi.fn(() => ({
    apiKey: "server-secret",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
  })),
  modelOptions: vi.fn(() => [{
    id: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
    name: "DeepSeek R1 8B",
    description: "默认",
  }]),
}));
vi.mock("./voice", () => ({
  config: vi.fn(() => ({
    llmBaseUrl: "https://llm.internal.example/v1",
    llmApiKey: "company-secret",
    llmModel: "deepseek-v4-pro",
    fallbackBaseUrl: "https://api.siliconflow.cn/v1",
    fallbackApiKey: "server-secret",
    fallbackModel: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
    voiceType: 101016,
  })),
  configured: vi.fn(() => ({ asr: true, llm: true, tts: true })),
}));

import { modelSettingsRoutes } from "./modelSettings";

describe("model settings control center", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.config.model = "Qwen/Qwen2.5-7B-Instruct";
  });

  it("盘点四条 LLM 配置和三条语音服务，且不泄露任何密钥", async () => {
    const response = await modelSettingsRoutes.request("/");
    expect(response.status).toBe(200);
    const data = await response.json() as {
      endpoints: Array<{ target: string; provider: string }>;
      supportingServices: unknown[];
    };
    expect(data.endpoints.map(item => item.target)).toEqual([
      "resume", "notepad", "voice-company", "voice-fallback",
    ]);
    expect(data.supportingServices).toHaveLength(3);
    expect(JSON.stringify(data)).not.toContain("server-secret");
    expect(JSON.stringify(data)).not.toContain("company-secret");
  });

  it("保存简历模型到统一配置存储", async () => {
    const response = await modelSettingsRoutes.request("/resume", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "Qwen/Qwen3-8B" }),
    });
    expect(response.status).toBe(200);
    expect(saveModelSetting).toHaveBeenCalledWith("resume", "Qwen/Qwen3-8B");
  });

  it("记事本仍写入原配置，项目看板因此共享同一模型", async () => {
    const response = await modelSettingsRoutes.request("/notepad", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "Qwen/Qwen3-14B" }),
    });
    expect(response.status).toBe(200);
    expect(state.config.model).toBe("Qwen/Qwen3-14B");
    expect(saveState).toHaveBeenCalledWith(state);
    expect(saveModelSetting).not.toHaveBeenCalled();
  });

  it("拒绝未在候选目录中出现的模型", async () => {
    const response = await modelSettingsRoutes.request("/resume", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "not-allowed/model" }),
    });
    expect(response.status).toBe(400);
    expect(saveModelSetting).not.toHaveBeenCalled();
  });

  it("从 OpenAI 兼容目录发现文本模型并过滤嵌入模型", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      data: [
        { id: "Qwen/Qwen3-32B" },
        { id: "BAAI/bge-m3" },
        { id: "FunAudioLLM/SenseVoiceSmall" },
      ],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await modelSettingsRoutes.request("/?live=resume");
      expect(response.status).toBe(200);
      const data = await response.json() as {
        endpoints: Array<{ target: string; options: Array<{ id: string; source: string }> }>;
      };
      const resume = data.endpoints.find(item => item.target === "resume")!;
      expect(resume.options.some(option => option.id === "Qwen/Qwen3-32B" && option.source === "provider")).toBe(true);
      expect(resume.options.some(option => option.id.includes("bge") || option.id.includes("SenseVoice"))).toBe(false);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://api.siliconflow.cn/v1/models",
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer server-secret" }) }),
      );
    } finally {
      fetchMock.mockRestore();
    }
  });
});
