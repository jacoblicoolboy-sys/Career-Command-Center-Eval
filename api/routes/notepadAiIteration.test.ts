import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));

const notepadMocks = vi.hoisted(() => ({
  saveState: vi.fn(),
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

async function postJson(path: string, body: Record<string, unknown>) {
  return notepadLegacyRoutes.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("R4 区域 AI 自动评估契约", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notepadMocks.loadState.mockResolvedValue({ items: [], config: baseConfig(), requestKeys: {} });
  });

  afterEach(() => vi.restoreAllMocks());

  it("待办区域评估返回总结、重点和最多三条建议，且不写回事项", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(modelJson({
      summary: "复诊临近，血压记录稳定。",
      highlights: ["明早复诊", "血压稳定"],
      suggestions: ["整理病历", "空腹就医", "带用药清单", "多余建议"],
    }));

    const response = await postJson("/ai/assessment", {
      scope: "board",
      board: "todo",
      items: [{ id: "t1", title: "明天复诊", kind: "todo", due: "2026-12-05T09:00" }],
    });

    expect(response.status).toBe(200);
    const data = await response.json() as Record<string, unknown>;
    expect(data.summary).toContain("复诊");
    expect(data.highlights).toHaveLength(2);
    expect(data.suggestions).toHaveLength(3);
    expect(data.readOnly).toBe(true);
    expect(data.scope).toBe("board");
    expect(data.board).toBe("todo");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(notepadMocks.saveState).not.toHaveBeenCalled();
  });

  it("记录区域只接收 note 数据；空区域不调用模型", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const response = await postJson("/ai/assessment", {
      scope: "board",
      board: "note",
      items: [{ id: "t1", title: "待办", kind: "todo" }],
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "EMPTY_SCOPE" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("模型失败时不保存评估或修改事项", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("model unavailable"));
    const response = await postJson("/ai/assessment", {
      scope: "board",
      board: "todo",
      items: [{ id: "t1", title: "复诊", kind: "todo" }],
    });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "ASSESSMENT_FAILED" });
    expect(notepadMocks.saveState).not.toHaveBeenCalled();
  });
});

describe("R5 AI 结构化后直接保存与幂等", () => {
  let state: { items: unknown[]; config: ReturnType<typeof baseConfig>; requestKeys: Record<string, unknown> };

  beforeEach(() => {
    vi.clearAllMocks();
    state = { items: [], config: baseConfig(), requestKeys: {} };
    notepadMocks.loadState.mockImplementation(async () => state);
    notepadMocks.saveState.mockImplementation(async (next?: unknown) => {
      if (next) state = next as typeof state;
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("待办 AI 成功后直接入库；相同 client_request_id 重复请求不重复调用模型或创建事项", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(modelJson({
      reply: "已整理",
      items: [{ title: "提交周报", brief: "周五前", detail: "提醒我周五前提交周报", due: "", tags: [] }],
    }));

    const payload = { text: "提醒我周五前提交周报", kind: "todo", board: "todo", client_request_id: "ai-request-1" };
    const first = await postJson("/ai", payload);
    expect(first.status).toBe(200);
    const firstData = await first.json() as { items: Array<{ id: string }> };
    expect(firstData.items).toHaveLength(1);
    expect(state.items).toHaveLength(1);

    const second = await postJson("/ai", payload);
    expect(second.status).toBe(200);
    const secondData = await second.json() as { idempotentReplay?: boolean; items: Array<{ id: string }> };
    expect(secondData.idempotentReplay).toBe(true);
    expect(secondData.items[0]?.id).toBe(firstData.items[0]?.id);
    expect(state.items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(notepadMocks.saveState).toHaveBeenCalledTimes(1);
  });

  it("记录 AI 生成标题后直接保存 note，正文保留原文", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(modelJson({ title: "复诊血压记录" }));
    const original = "今天早上复查血压，医生说继续用药。";

    const response = await postJson("/ai", { text: original, kind: "note", board: "note", client_request_id: "note-request-1" });
    expect(response.status).toBe(200);
    const data = await response.json() as { item: { kind: string; title: string; detail: string } };
    expect(data.item.kind).toBe("note");
    expect(data.item.title).toBe("复诊血压记录");
    expect(data.item.detail).toBe(original);
    expect(state.items).toHaveLength(1);
  });

  it("AI 失败时不生成空事项，原文由前端保留", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));
    const response = await postJson("/ai", { text: "提醒我明天复诊", kind: "todo", client_request_id: "failed-request" });
    expect(response.status).toBe(502);
    const data = await response.json() as { error: string };
    expect(data.error).toContain("原文仍保留");
    expect(state.items).toHaveLength(0);
    expect(notepadMocks.saveState).not.toHaveBeenCalled();
  });

  it("普通 /api/items 的 client_id 重复提交也保持幂等", async () => {
    const itemPayload = { title: "手动事项", kind: "todo", client_id: "fixed-client-id" };
    const first = await postJson("/items", itemPayload);
    const second = await postJson("/items", itemPayload);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const secondData = await second.json() as { duplicate?: boolean };
    expect(secondData.duplicate).toBe(true);
    expect(state.items).toHaveLength(1);
  });
});
