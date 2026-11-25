import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveChatCompletionsUrl, resolveModelListUrl } from "@contracts/modelSettings";

const mocks = vi.hoisted(() => ({
  saveFeatureConfig: vi.fn(),
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));
const { saveFeatureConfig, loadModelSettings, getFeatureConfig } = mocks;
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
  getFeatureConfig: mocks.getFeatureConfig,
  loadModelSettings: mocks.loadModelSettings,
  saveFeatureConfig: mocks.saveFeatureConfig,
}));
vi.mock("../lib/notepadStore", () => ({
  loadState: vi.fn(async () => state),
  withNotepadLock: async <T>(fn: () => Promise<T>) => fn(),
}));
vi.mock("./ai", () => ({
  aiConfig: vi.fn(() => ({
    apiKey: "server-secret",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
  })),
}));
vi.mock("./voice", () => ({
  config: vi.fn(() => ({
    llmBaseUrl: "https://llm.internal.example/v1",
    llmApiKey: "company-secret",
    llmModel: "deepseek-v4-pro",
    voiceType: 101016,
  })),
  configured: vi.fn(() => ({ asr: true, llm: true, tts: true })),
}));

import { modelSettingsRoutes } from "./modelSettings";

const jsonHeaders = { "Content-Type": "application/json" };

describe("OpenAI-compatible API URL resolution", () => {
  it("Base URL 只补对话接口路径，不自动添加 /v1", () => {
    expect(resolveChatCompletionsUrl("https://qianfan.baidubce.com/v2/tokenplan/personal")).toBe(
      "https://qianfan.baidubce.com/v2/tokenplan/personal/chat/completions",
    );
    expect(resolveChatCompletionsUrl("https://api.siliconflow.cn/v1/")).toBe(
      "https://api.siliconflow.cn/v1/chat/completions",
    );
  });

  it("完整对话地址原样使用，模型目录复用其根地址", () => {
    const endpoint = "https://api.siliconflow.cn/v1/chat/completions";
    expect(resolveChatCompletionsUrl(endpoint)).toBe(endpoint);
    expect(resolveModelListUrl(endpoint)).toBe("https://api.siliconflow.cn/v1/models");
    expect(resolveModelListUrl("https://api.siliconflow.cn/v1")).toBe("https://api.siliconflow.cn/v1/models");
  });
});

describe("feature-level model settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getFeatureConfig.mockReturnValue(null);
  });

  it("盘点六个独立功能，不合并项目与模块，也不泄露密钥", async () => {
    const response = await modelSettingsRoutes.request("/");
    expect(response.status).toBe(200);
    const data = await response.json() as {
      endpoints: Array<{ target: string; module: string; functionName: string }>;
      supportingServices: unknown[];
      fallbackPolicy: string;
    };
    expect(data.endpoints.map(item => item.target)).toEqual([
      "resume-tailor", "notepad-todo", "notepad-record-title",
      "progress-project", "progress-module", "voice-chat",
    ]);
    expect(data.endpoints.find(item => item.target === "progress-project")?.functionName).not.toBe(
      data.endpoints.find(item => item.target === "progress-module")?.functionName,
    );
    expect(data.supportingServices).toHaveLength(3);
    expect(data.fallbackPolicy).toBe("none");
    expect(JSON.stringify(data)).not.toContain("server-secret");
    expect(JSON.stringify(data)).not.toContain("company-secret");
  });

  it("保存简历功能的完整配置，空白 Key 保留服务端当前值", async () => {
    const response = await modelSettingsRoutes.request("/resume-tailor", {
      method: "PUT", headers: jsonHeaders,
      body: JSON.stringify({ baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen3-8B" }),
    });
    expect(response.status).toBe(200);
    expect(saveFeatureConfig).toHaveBeenCalledWith("resume-tailor", {
      baseUrl: "https://api.siliconflow.cn/v1",
      model: "Qwen/Qwen3-8B",
      apiKey: "server-secret",
    });
  });

  it("模块草稿独立保存新 Key，不写回记事本共享配置", async () => {
    const response = await modelSettingsRoutes.request("/progress-module", {
      method: "PUT", headers: jsonHeaders,
      body: JSON.stringify({ baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen3-14B", apiKey: "module-secret" }),
    });
    expect(response.status).toBe(200);
    expect(saveFeatureConfig).toHaveBeenCalledWith("progress-module", {
      baseUrl: "https://api.siliconflow.cn/v1",
      model: "Qwen/Qwen3-14B",
      apiKey: "module-secret",
    });
    expect(state.config.model).toBe("Qwen/Qwen2.5-7B-Instruct");
    expect(state.config.api_key).toBe("server-secret");
  });

  it("拒绝不在当前接口候选目录中的模型", async () => {
    const response = await modelSettingsRoutes.request("/resume-tailor", {
      method: "PUT", headers: jsonHeaders,
      body: JSON.stringify({ baseUrl: "https://api.siliconflow.cn/v1", model: "not-allowed/model" }),
    });
    expect(response.status).toBe(400);
    expect(saveFeatureConfig).not.toHaveBeenCalled();
  });

  it("用尚未保存的新地址和新 Key 检测文本模型，并过滤嵌入与转写模型", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      data: [
        { id: "Qwen/Qwen3-32B" },
        { id: "BAAI/bge-m3" },
        { id: "FunAudioLLM/SenseVoiceSmall" },
      ],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await modelSettingsRoutes.request("/discover", {
        method: "POST", headers: jsonHeaders,
        body: JSON.stringify({ target: "resume-tailor", baseUrl: "https://new-provider.example/v1", apiKey: "replacement-secret" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { options: Array<{ id: string; source: string }> };
      expect(data.options.some(option => option.id === "Qwen/Qwen3-32B" && option.source === "provider")).toBe(true);
      expect(data.options.some(option => option.id.includes("bge") || option.id.includes("SenseVoice"))).toBe(false);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://new-provider.example/v1/models",
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer replacement-secret" }) }),
      );
    } finally { fetchMock.mockRestore(); }
  });

  it("当前接口检测失败时直接报错，不请求第二个模型地址", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("unavailable", { status: 503 }));
    try {
      const response = await modelSettingsRoutes.request("/discover", {
        method: "POST", headers: jsonHeaders,
        body: JSON.stringify({ target: "voice-chat", baseUrl: "https://llm.internal.example/v1", apiKey: "company-secret" }),
      });
      expect(response.status).not.toBe(200);
      const data = await response.json() as { error: string };
      expect(data.error).toContain("没有尝试其他模型");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });
});
