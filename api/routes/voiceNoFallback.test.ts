import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));

import { config, configured, voiceRoutes } from "./voice";

const keys = [
  "VOICE_MOCK", "VOICE_LLM_BASE_URL", "VOICE_LLM_API_KEY", "VOICE_LLM_MODEL",
  "VOICE_LLM_FALLBACK_BASE_URL", "VOICE_LLM_FALLBACK_API_KEY", "VOICE_LLM_FALLBACK_MODEL",
] as const;
const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));

beforeEach(() => {
  process.env.VOICE_MOCK = "0";
  process.env.VOICE_LLM_BASE_URL = "https://company-only.example/v1";
  process.env.VOICE_LLM_API_KEY = "company-key";
  process.env.VOICE_LLM_MODEL = "company-model";
  process.env.VOICE_LLM_FALLBACK_BASE_URL = "https://must-not-be-called.example/v1";
  process.env.VOICE_LLM_FALLBACK_API_KEY = "fallback-key";
  process.env.VOICE_LLM_FALLBACK_MODEL = "fallback-model";
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

describe("voice has no model fallback", () => {
  it("备用环境变量不再参与语音配置", () => {
    const cfg = config();
    expect(cfg.llmBaseUrl).toBe("https://company-only.example/v1");
    expect(cfg.llmModel).toBe("company-model");
    expect(JSON.stringify(cfg)).not.toContain("fallback-model");
    expect(JSON.stringify(cfg)).not.toContain("must-not-be-called");
    expect(configured(cfg).llm).toBe(true);
  });

  it("千帆等自定义 Base URL 不被擅自插入 /v1", async () => {
    process.env.VOICE_LLM_BASE_URL = "https://qianfan.baidubce.com/v2/tokenplan/personal";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("stop after URL assertion"));
    await voiceRoutes.request("/llm-chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "你好" }] }),
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://qianfan.baidubce.com/v2/tokenplan/personal/chat/completions",
      expect.anything(),
    );
  });

  it("当前接口失败只请求一次并直接返回错误", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("company network unreachable"));
    const response = await voiceRoutes.request("/llm-chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "你好" }] }),
    });
    expect(response.status).toBe(502);
    const data = await response.json() as { error: string; text?: string };
    expect(data.error).toContain("未切换其他模型");
    expect(data.text).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://company-only.example/v1/chat/completions");
  });
});
