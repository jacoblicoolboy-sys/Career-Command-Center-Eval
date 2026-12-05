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

const baselineItems = [
  { id: "todo-1", kind: "todo", title: "提交周报", detail: "周五前完成", done: false, due: "2026-12-05T09:00", tags: [] },
  { id: "note-1", kind: "note", title: "面试复盘", detail: "项目数据需要补充", tags: [] },
];

const state = {
  items: structuredClone(baselineItems),
  config: {
    ai_enabled: true,
    api_key: "old-key",
    base_url: "https://old.example/v1",
    model: "old-model",
    stt_provider: "siliconflow",
    stt_api_key: "",
    stt_local_api_key: "",
    stt_base_url: "",
    stt_model: "",
    stt_auto_send: false,
  },
};

function aiFetchMock() {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ reply: "已整理", items: [{ title: "提交周报", brief: "周五前", detail: "完成周报", due: "2026-12-05T09:00", tags: [] }] }) } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } }));
}

describe("R4/R5 direct-save endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.items = structuredClone(baselineItems);
    vi.mocked(loadState).mockResolvedValue(state as never);
    mocks.getFeatureConfig.mockReturnValue({ baseUrl: "https://feature.example/v1", apiKey: "feature-key", model: "feature-model" });
  });

  it("R5 /api/ai directly saves and is idempotent by clientRequestId", async () => {
    const fetchMock = aiFetchMock();
    const payload = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "提醒我周五上午提交周报", clientRequestId: "ai-req-1" }),
    } as const;

    const first = await notepadLegacyRoutes.request("/ai", payload);
    expect(first.status).toBe(200);
    const firstData = await first.json() as { items: Array<{ ai_request_id?: string }>; duplicate?: boolean };
    expect(firstData.items[0]?.ai_request_id).toBe("ai-req-1");
    expect(mocks.saveState).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await notepadLegacyRoutes.request("/ai", payload);
    expect(second.status).toBe(200);
    const secondData = await second.json() as { duplicate?: boolean; items: Array<{ id: string }> };
    expect(secondData.duplicate).toBe(true);
    expect(secondData.items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((state.items as Array<{ ai_request_id?: string }>).filter((item) => item.ai_request_id === "ai-req-1")).toHaveLength(1);
    fetchMock.mockRestore();
  });

  it("R5 note save idempotency key returns the same item on retry", async () => {
    const payload = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "幂等保存记录", kind: "note", detail: "原文", clientRequestId: "note-req-1" }),
    } as const;
    const first = await notepadLegacyRoutes.request("/items", payload);
    const firstData = await first.json() as { item: { id: string; client_request_id: string }; duplicate: boolean };
    expect(first.status).toBe(200);
    expect(firstData.duplicate).toBe(false);

    const second = await notepadLegacyRoutes.request("/items", payload);
    const secondData = await second.json() as { item: { id: string }; duplicate: boolean };
    expect(second.status).toBe(200);
    expect(secondData.duplicate).toBe(true);
    expect(secondData.item.id).toBe(firstData.item.id);
    expect(state.items.filter((item) => item.title === "幂等保存记录")).toHaveLength(1);
  });

  it("R4 generates todo-area read-only assessment without saving", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ summary: "聚焦周报", highlights: ["周报临近"], suggestions: ["先完成周报"] }) } }],
    }), { status: 200 }));
    const response = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "todos" }),
    });
    expect(response.status).toBe(200);
    const data = await response.json() as { assessment: { readOnly: boolean; suggestions: string[] } };
    expect(data.assessment.readOnly).toBe(true);
    expect(data.assessment.suggestions).toHaveLength(1);
    expect(mocks.saveState).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("R4 generates record-area assessment", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ summary: "记录主题集中", highlights: ["面试"], suggestions: ["沉淀复盘"] }) } }],
    }), { status: 200 }));
    const response = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "records" }),
    });
    expect(response.status).toBe(200);
    expect(mocks.saveState).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("R4 rejects removed overview scope and empty scope", async () => {
    const overview = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "overview" }),
    });
    expect(overview.status).toBe(400);
    vi.mocked(loadState).mockResolvedValue({ items: [], config: state.config } as never);
    const empty = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "todos" }),
    });
    expect(empty.status).toBe(400);
  });
});
