import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveState: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(),
}));
vi.mock("../lib/notepadStore", () => ({
  loadState: vi.fn(),
  saveState: mocks.saveState,
  withNotepadLock: async <T>(fn: () => Promise<T>) => fn(),
}));
vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: mocks.getFeatureConfig,
}));

import { notepadLegacyRoutes } from "./notepadLegacy";
import { loadState, saveState } from "../lib/notepadStore";

const state = {
  items: [{ id: "existing-waiting", title: "原有等待事项", bucket: "waiting" }],
  config: {
    ai_enabled: true,
    api_key: "old-key",
    base_url: "https://old.example/v1",
    model: "old-model",
    stt_api_key: "",
    stt_base_url: "",
    stt_model: "",
    stt_auto_send: false,
  },
};

describe("notepad AI merge keeps PR22 ordering and PR24 no-fallback behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.items = [{ id: "existing-waiting", title: "原有等待事项", bucket: "waiting" }];
    vi.mocked(loadState).mockResolvedValue(state as unknown as Awaited<ReturnType<typeof loadState>>);
    mocks.getFeatureConfig.mockReturnValue({
      baseUrl: "https://feature-only.example/v1",
      apiKey: "feature-key",
      model: "feature-model",
    });
  });

  it("AI 新待办使用功能级配置并插入马上做组顶部", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ reply: "已整理", items: [{ title: "提交周报", brief: "", detail: "", due: "", tags: [] }] }) } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await notepadLegacyRoutes.request("/ai", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "提醒我提交周报" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { mode: string; items: Array<{ bucket: string }> };
      expect(data.mode).toBe("ai");
      expect(data.items[0]?.bucket).toBe("now");
      expect(state.items[0]?.title).toBe("提交周报");
      expect(state.items[0]?.bucket).toBe("now");
      expect(state.items[1]?.id).toBe("existing-waiting");
      expect(saveState).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://feature-only.example/v1/chat/completions",
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: "Bearer feature-key" }),
          body: expect.stringContaining('"model":"feature-model"'),
        }),
      );
    } finally { fetchMock.mockRestore(); }
  });

  it("当前模型失败时直接报错且不写入本地兜底待办", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("provider unavailable"));
    try {
      const response = await notepadLegacyRoutes.request("/ai", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "提醒我提交周报" }),
      });
      expect(response.status).toBe(502);
      const data = await response.json() as { error: string; items?: unknown[] };
      expect(data.error).toContain("未使用其他模型或本地结果兜底");
      expect(data.items).toBeUndefined();
      expect(state.items).toHaveLength(1);
      expect(state.items[0]?.id).toBe("existing-waiting");
      expect(saveState).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });
});
