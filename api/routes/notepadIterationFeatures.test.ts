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
import { loadState } from "../lib/notepadStore";

const state = {
  items: [
    { id: "todo-1", kind: "todo", title: "提交周报", detail: "周五前完成", done: false, due: "2026-12-05T09:00", tags: [] },
    { id: "note-1", kind: "note", title: "面试复盘", detail: "项目数据需要补充", tags: [] },
  ],
  config: {
    ai_enabled: true,
    api_key: "old-key",
    base_url: "https://old.example/v1",
    model: "old-model",
    stt_provider: "siliconflow",
    stt_api_key: "",
    stt_base_url: "",
    stt_model: "",
    stt_auto_send: false,
  },
};

describe("R4/R5 notepad iteration endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadState).mockResolvedValue(state as never);
    mocks.getFeatureConfig.mockReturnValue({
      baseUrl: "https://feature.example/v1",
      apiKey: "feature-key",
      model: "feature-model",
    });
  });

  it("R5 structures todo into an editable draft without saving", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ title: "提交周报", brief: "周五前", detail: "完成周报并发送", due: "2026-12-05T09:00", tags: [] }) } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "提醒我周五上午提交周报", targetType: "todo" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { targetType: string; draft: { title: string; kind: string } };
      expect(data.targetType).toBe("todo");
      expect(data.draft.kind).toBe("todo");
      expect(data.draft.title).toBe("提交周报");
      expect(mocks.saveState).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("R5 structures record title and preserves original body without saving", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ title: "面试复盘" }) } }],
    }), { status: 200 }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "今天面试被追问项目指标", targetType: "note" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { draft: { title: string; detail: string; kind: string } };
      expect(data.draft.kind).toBe("note");
      expect(data.draft.title).toBe("面试复盘");
      expect(data.draft.detail).toContain("项目指标");
      expect(mocks.saveState).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("R5 rejects ambiguous target type", async () => {
    const response = await notepadLegacyRoutes.request("/ai/structure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "内容", targetType: "maybe" }),
    });
    expect(response.status).toBe(400);
    expect(mocks.saveState).not.toHaveBeenCalled();
  });

  it("R5 repeated confirm with same clientRequestId does not create duplicates", async () => {
    const payload = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "幂等保存待办", kind: "todo", clientRequestId: "req-idempotent-1" }),
    } as const;
    const first = await notepadLegacyRoutes.request("/items", payload);
    expect(first.status).toBe(200);
    const firstData = await first.json() as { item: { id: string; client_request_id: string }; duplicate: boolean };
    expect(firstData.duplicate).toBe(false);
    expect(firstData.item.client_request_id).toBe("req-idempotent-1");

    const second = await notepadLegacyRoutes.request("/items", payload);
    expect(second.status).toBe(200);
    const secondData = await second.json() as { item: { id: string }; duplicate: boolean };
    expect(secondData.duplicate).toBe(true);
    expect(secondData.item.id).toBe(firstData.item.id);
    expect(state.items.filter((item) => item.title === "幂等保存待办")).toHaveLength(1);
    expect(mocks.saveState).toHaveBeenCalledTimes(1);
  });

  it("R4 generates read-only assessment for requested scope and does not save", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ summary: "整体聚焦周报与面试复盘", highlights: ["周报临近"], suggestions: ["先完成周报"] }) } }],
    }), { status: 200 }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/assessment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "overview" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { assessment: { summary: string; readOnly: boolean; suggestions: string[] } };
      expect(data.assessment.readOnly).toBe(true);
      expect(data.assessment.suggestions).toHaveLength(1);
      expect(mocks.saveState).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("R4 refuses empty scope without calling model", async () => {
    vi.mocked(loadState).mockResolvedValue({ items: [], config: state.config } as never);
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const response = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "todos" }),
    });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
