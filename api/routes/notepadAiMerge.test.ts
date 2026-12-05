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
  items: [{ id: "existing-waiting", title: "原有等待事项", bucket: "waiting" }] as Array<{ id: string; title: string; bucket?: string; kind?: "todo" | "note"; request_id?: string }>,
  config: {
    ai_enabled: true,
    api_key: "old-key",
    base_url: "https://old.example/v1",
    model: "old-model",
    stt_api_key: "",
    stt_base_url: "",
    stt_model: "",
    stt_provider: "siliconflow",
    stt_auto_send: false,
  },
};

function chatResponse(payload: unknown): Response {
  return Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
}

function post(path: string, body: unknown) {
  return notepadLegacyRoutes.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("notepad direct AI save and automatic assessment API", () => {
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

  it("AI 直接保存待办并按请求 ID 合并重复请求", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({
      reply: "已整理", items: [{ title: "提交周报", brief: "不保留独立简介", detail: "周五前提交", due: "", tags: [] }],
    }));
    try {
      const request = () => post("/ai", { text: "提醒我提交周报", request_id: "input-test-1" });
      const response = await request();
      expect(response.status).toBe(200);
      const data = await response.json() as { items: Array<{ bucket: string; brief: string; request_id: string }> };
      expect(data.items[0]).toMatchObject({ bucket: "now", brief: "", request_id: "input-test-1" });
      expect(state.items).toHaveLength(2);
      expect(saveState).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://feature-only.example/v1/chat/completions",
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: "Bearer feature-key" }),
          body: expect.stringContaining('"model":"feature-model"'),
        }),
      );
      const duplicate = await request();
      expect(duplicate.status).toBe(200);
      expect((await duplicate.json() as { deduplicated: boolean }).deduplicated).toBe(true);
      expect(state.items).toHaveLength(2);
      expect(saveState).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("多条 AI 待办保持返回顺序与刷新后的存储顺序", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({
      items: [{ title: "第一项", detail: "" }, { title: "第二项", detail: "" }],
    }));
    try {
      const response = await post("/ai", { text: "两件事", request_id: "input-order-1" });
      expect(response.status).toBe(200);
      const data = await response.json() as { items: Array<{ title: string }> };
      expect(data.items.map(item => item.title)).toEqual(["第一项", "第二项"]);
      expect(state.items.map(item => item.title)).toEqual(["第一项", "第二项", "原有等待事项"]);
      expect(saveState).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("模型失败时不保存事项并明确保留原文", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("provider unavailable"));
    try {
      const response = await post("/ai", { text: "提醒我提交周报", request_id: "input-failure-1" });
      expect(response.status).toBe(502);
      expect((await response.json() as { error: string }).error).toContain("原始输入已保留");
      expect(state.items).toHaveLength(1);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("空结构化结果不会生成空事项", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({ items: [{ title: "" }] }));
    try {
      const response = await post("/ai", { text: "无法整理的内容", request_id: "input-empty-1" });
      expect(response.status).toBe(502);
      expect(state.items).toHaveLength(1);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("手动记录使用同一接口直接保存标题和正文", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({
      items: [{ title: "周末复盘", detail: "本周完成了复盘", due: "2026-01-01T09:00", tags: [] }],
    }));
    try {
      const response = await post("/ai", { text: "本周完成了复盘", kind: "note", request_id: "input-note-1" });
      expect(response.status).toBe(200);
      const data = await response.json() as { items: Array<{ title: string; detail: string; kind: string; due: string }> };
      expect(data.items[0]).toMatchObject({ title: "周末复盘", detail: "本周完成了复盘", kind: "note", due: "" });
      expect(state.items).toHaveLength(2);
      expect(state.items[1]).toMatchObject({ title: "周末复盘", kind: "note", request_id: "input-note-1" });
      expect(saveState).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("非法请求 ID 在调用模型前被拒绝", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const response = await post("/ai", { text: "内容", request_id: "bad id" });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(saveState).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("旧确认保存接口已经移除", async () => {
    const response = await post("/items/confirm", { items: [] });
    expect(response.status).toBe(404);
  });

  it("区域评估只读且建议最多三条", async () => {
    state.items = [{ id: "todo-1", title: "待办" }, { id: "note-1", title: "记录", kind: "note" }];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({ summary: "总结", focus: "重点", advice: ["一", "二", "三", "四"] }));
    try {
      const response = await post("/ai/assess", { board: "todo" });
      expect(response.status).toBe(200);
      const data = await response.json() as { advice: string[]; count: number; readonly: boolean; source_ids: string[] };
      expect(data).toMatchObject({ count: 1, readonly: true, source_ids: ["todo-1"] });
      expect(data.advice).toEqual(["一", "二", "三"]);
      expect(state.items.map(item => item.id)).toEqual(["todo-1", "note-1"]);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("总览评估被拒绝且空区域不调用模型", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const overview = await post("/ai/assess", { scope: "overview", board: "todo" });
    expect(overview.status).toBe(400);
    state.items = [];
    const empty = await post("/ai/assess", { board: "todo" });
    expect(empty.status).toBe(400);
    expect((await empty.json() as { error: string }).error).toContain("信息不足");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(saveState).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("拒绝非法转写提供方而不覆盖现有配置", async () => {
    const before = { ...state.config };
    const response = await post("/config", { stt_provider: "unknown-provider" });
    expect(response.status).toBe(400);
    expect(state.config).toEqual(before);
    expect(saveState).not.toHaveBeenCalled();
  });

  it("手动切换提供方时隔离模型、Base URL 和访问令牌", async () => {
    state.config.stt_api_key = "cloud-key";
    state.config.stt_base_url = "https://api.siliconflow.cn/v1";
    state.config.stt_model = "FunAudioLLM/SenseVoiceSmall";
    expect((await post("/config", { stt_provider: "funasr-local" })).status).toBe(200);
    expect(state.config).toMatchObject({ stt_provider: "funasr-local", stt_base_url: "http://127.0.0.1:8000/v1", stt_model: "sensevoice", stt_api_key: "" });
    state.config.stt_api_key = "proxy-token";
    expect((await post("/config", { stt_provider: "siliconflow" })).status).toBe(200);
    expect(state.config).toMatchObject({ stt_provider: "siliconflow", stt_base_url: "https://api.siliconflow.cn/v1", stt_model: "FunAudioLLM/SenseVoiceSmall", stt_api_key: "" });
  });
});
