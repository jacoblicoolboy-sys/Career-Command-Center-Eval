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
  items: [{ id: "existing-waiting", title: "原有等待事项", bucket: "waiting" }] as Array<{ id: string; title: string; bucket?: string; kind?: "todo" | "note" }>,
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

describe("notepad AI preview, confirmation and assessment", () => {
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

  it("AI 使用功能级配置生成预览，确认后才保存且重复确认不重复创建", async () => {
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
      expect(state.items).toHaveLength(1);
      expect(saveState).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledWith(
        "https://feature-only.example/v1/chat/completions",
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: "Bearer feature-key" }),
          body: expect.stringContaining('"model":"feature-model"'),
        }),
      );
      const preview = data.items[0] as unknown as { client_token: string; kind: string };
      expect(preview.client_token).toMatch(/^draft-/);
      const confirm = () => notepadLegacyRoutes.request("/items/confirm", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ ...preview, title: "提交周报", brief: "", detail: "", due: "", tags: [] }] }),
      });
      expect((await confirm()).status).toBe(200);
      expect((await confirm()).status).toBe(200);
      expect(state.items).toHaveLength(2);
      expect(state.items[0]?.title).toBe("提交周报");
      expect(state.items[0]?.bucket).toBe("now");
      expect(state.items[1]?.id).toBe("existing-waiting");
      expect(saveState).toHaveBeenCalledTimes(2);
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
      expect(data.error).toContain("原始输入已保留");
      expect(data.items).toBeUndefined();
      expect(state.items).toHaveLength(1);
      expect(state.items[0]?.id).toBe("existing-waiting");
      expect(saveState).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("手动记录使用同一结构化接口生成可编辑标题和正文，但不直接保存", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      choices: [{ message: { content: JSON.stringify({ items: [{ title: "周末复盘", detail: "本周完成了复盘", due: "编造时间", tags: [] }] }) } }],
    }));
    try {
      const response = await notepadLegacyRoutes.request("/ai", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "本周完成了复盘", kind: "note" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { items: Array<{ title: string; detail: string; kind: string; due: string }> };
      expect(data.items[0]).toMatchObject({ title: "周末复盘", detail: "本周完成了复盘", kind: "note", due: "" });
      expect(state.items).toHaveLength(1);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("总览和当前区域评估只读，建议最多三条且原事项不变", async () => {
    state.items = [
      { id: "todo-1", title: "待办", kind: "todo" },
      { id: "note-1", title: "记录", kind: "note" },
    ];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      choices: [{ message: { content: JSON.stringify({ summary: "总结", focus: "重点", advice: ["一", "二", "三", "四"] }) } }],
    }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/assess", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "board", board: "todo" }),
      });
      expect(response.status, await response.clone().text()).toBe(200);
      const data = await response.json() as { advice: string[]; count: number; readonly: boolean; source_ids: string[] };
      expect(data).toMatchObject({ count: 1, readonly: true, source_ids: ["todo-1"] });
      expect(data.advice).toEqual(["一", "二", "三"]);
      expect(state.items.map(item => item.id)).toEqual(["todo-1", "note-1"]);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("空数据评估明确提示信息不足且不调用模型", async () => {
    state.items = [];
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const response = await notepadLegacyRoutes.request("/ai/assess", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "overview", board: "todo" }),
    });
    expect(response.status).toBe(400);
    expect((await response.json() as { error: string }).error).toContain("信息不足");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(saveState).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });
});
