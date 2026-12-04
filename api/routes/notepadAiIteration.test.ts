import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));

const notepadMocks = vi.hoisted(() => ({
  saveState: vi.fn(async () => undefined),
  loadState: vi.fn(),
}));

vi.mock("../lib/notepadStore", () => ({
  loadState: notepadMocks.loadState,
  saveState: notepadMocks.saveState,
  withNotepadLock: async (fn: () => unknown) => fn(),
}));

import { notepadLegacyRoutes } from "./notepadLegacy";

function baseConfig() {
  return {
    base_url: "https://models.example/v1",
    model: "chat-model",
    api_key: "model-key",
    timeout: 30,
    stt_provider: "siliconflow" as const,
    stt_model: "FunAudioLLM/SenseVoiceSmall",
    stt_base_url: "https://api.siliconflow.cn/v1",
    stt_api_key: "stt-key",
    lan_token: "",
    ai_enabled: true,
    stt_auto_send: false,
  };
}

function modelJson(payload: unknown) {
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(payload) } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("R4 记事本 AI 评估", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notepadMocks.loadState.mockResolvedValue({ items: [], config: baseConfig() });
  });

  afterEach(() => vi.restoreAllMocks());

  it("总览评估只返回总结、重点和最多三条建议，并标记只读", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(modelJson({
      summary: "复诊临近，血压记录稳定。",
      highlights: ["复诊临近", "血压记录稳定"],
      suggestions: ["今晚准备病历", "明早空腹就医", "记录用药", "多余第四条"],
    }));

    const response = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: "overview",
        items: [
          { id: "t1", title: "明天复诊", kind: "todo", due: "2026-12-05T09:00" },
          { id: "n1", title: "血压记录", kind: "note", detail: "120/80" },
        ],
      }),
    });

    expect(response.status).toBe(200);
    const data = await response.json() as Record<string, unknown>;
    expect(data.summary).toContain("复诊");
    expect(data.highlights).toHaveLength(2);
    expect(data.suggestions).toHaveLength(3);
    expect(data.readOnly).toBe(true);
    expect(data.scope).toBe("overview");
    expect(data.count).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(notepadMocks.saveState).not.toHaveBeenCalled();
  });

  it("当前标签为空时不调用模型，返回信息不足", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const response = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "board", board: "note", items: [{ id: "t1", title: "待办", kind: "todo" }] }),
    });

    expect(response.status).toBe(400);
    const data = await response.json() as { code: string };
    expect(data.code).toBe("EMPTY_SCOPE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("模型失败时返回错误且不写入事项", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("model unavailable"));
    const response = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "board", board: "todo", items: [{ id: "t1", title: "复诊", kind: "todo" }] }),
    });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "ASSESSMENT_FAILED" });
    expect(notepadMocks.saveState).not.toHaveBeenCalled();
  });
});

describe("R5 手动/语音共用 AI 结构化预览与幂等保存", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notepadMocks.loadState.mockResolvedValue({ items: [], config: baseConfig() });
  });

  afterEach(() => vi.restoreAllMocks());

  it("待办结构接口只返回草稿，不直接入库", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(modelJson({
      reply: "已整理",
      items: [{ title: "提交周报", brief: "周五前", detail: "记得提交周报", due: "", tags: [] }],
    }));

    const response = await notepadLegacyRoutes.request("/ai/structure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "提醒我周五前提交周报", kind: "todo" }),
    });

    expect(response.status).toBe(200);
    const data = await response.json() as { kind: string; drafts: Array<Record<string, unknown>> };
    expect(data.kind).toBe("todo");
    expect(data.drafts[0]).toMatchObject({ title: "提交周报", brief: "周五前", detail: "记得提交周报" });
    expect(data.drafts[0]?.clientId).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(notepadMocks.saveState).not.toHaveBeenCalled();
  });

  it("记录结构接口生成标题并在草稿详情保留原文", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(modelJson({ title: "复诊血压记录" }));
    const original = "今天早上复查血压，医生说继续用药。";

    const response = await notepadLegacyRoutes.request("/ai/structure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: original, kind: "note" }),
    });

    expect(response.status).toBe(200);
    const data = await response.json() as { drafts: Array<Record<string, unknown>> };
    expect(data.drafts[0]?.title).toBe("复诊血压记录");
    expect(data.drafts[0]?.detail).toBe(original);
    expect(data.drafts[0]?.kind).toBe("note");
    expect(notepadMocks.saveState).not.toHaveBeenCalled();
  });

  it("相同 client_id 重复确认只创建一个事项", async () => {
    const state = { items: [], config: baseConfig() };
    notepadMocks.loadState.mockResolvedValue(state);
    const payload = {
      title: "提交周报",
      detail: "周五前提交",
      kind: "todo",
      source: "ai",
      client_id: "fixed-draft-id",
    };

    const first = await notepadLegacyRoutes.request("/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const second = await notepadLegacyRoutes.request("/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const secondData = await second.json() as { duplicate?: boolean; item: { id: string; client_id?: string } };
    expect(secondData.duplicate).toBe(true);
    expect(secondData.item.client_id).toBe("fixed-draft-id");
    expect(state.items).toHaveLength(1);
    expect(notepadMocks.saveState).toHaveBeenCalledTimes(1);
  });
});
