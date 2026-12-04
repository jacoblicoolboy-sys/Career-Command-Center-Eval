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

import { evaluationSignature, notepadLegacyRoutes } from "./notepadLegacy";
import { loadState, saveState } from "../lib/notepadStore";

type TestItem = {
  id: string;
  title: string;
  brief: string;
  detail: string;
  due: string;
  done: boolean;
  done_at: string;
  created: string;
  source: string;
  kind: "todo" | "note";
  tags: string[];
  bucket?: "now" | "waiting";
  client_key?: string;
};

const state: {
  items: TestItem[];
  config: {
    ai_enabled: boolean;
    api_key: string;
    base_url: string;
    model: string;
    timeout: number;
    stt_provider: "siliconflow" | "funasr-local";
    stt_api_key: string;
    stt_base_url: string;
    stt_model: string;
    stt_auto_send: boolean;
    lan_token: string;
  };
} = {
  items: [],
  config: {
    ai_enabled: true,
    api_key: "feature-key",
    base_url: "https://feature.example/v1",
    model: "feature-model",
    timeout: 30,
    stt_provider: "siliconflow",
    stt_api_key: "",
    stt_base_url: "https://api.siliconflow.cn/v1",
    stt_model: "FunAudioLLM/SenseVoiceSmall",
    stt_auto_send: false,
    lan_token: "",
  },
};

function item(partial: Partial<TestItem> & Pick<TestItem, "id" | "title" | "kind">): TestItem {
  return {
    brief: "",
    detail: "",
    due: "",
    done: false,
    done_at: "",
    created: "2026-12-03T09:00:00+08:00",
    source: "manual",
    tags: [],
    ...partial,
  };
}

const jsonHeaders = { "Content-Type": "application/json", "x-forwarded-for": "test" };

describe("R4 notepad read-only AI evaluation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.items = [
      item({ id: "todo-1", title: "提交周报", kind: "todo", due: "2026-12-03T09:00:00", bucket: "now" }),
      item({ id: "todo-2", title: "等待回复", kind: "todo", bucket: "waiting" }),
      item({ id: "note-1", title: "记录：最近睡眠不好", kind: "note", detail: "连续三天失眠" }),
    ];
    vi.mocked(loadState).mockResolvedValue(state as never);
    mocks.getFeatureConfig.mockReturnValue({
      baseUrl: "https://feature.example/v1",
      apiKey: "feature-key",
      model: "feature-model",
    });
  });

  it("filters overview/board scopes, returns max three suggestions and never saves", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            summary: "有 3 条事项，其中 1 条逾期风险。",
            focus: "先处理马上做的待办。",
            suggestions: ["处理提交周报", "跟进等待回复", "记录睡眠情况", "第四条应被截断"],
          }),
        },
      }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const overview = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: jsonHeaders,
        body: JSON.stringify({ scope: "overview" }),
      });
      expect(overview.status).toBe(200);
      const overviewData = await overview.json() as {
        summary: string; focus: string; suggestions: string[]; dataCount: number;
        scopeLabel: string; dataSignature: string; notice: string;
      };
      expect(overviewData.summary).toContain("3 条");
      expect(overviewData.suggestions).toHaveLength(3);
      expect(overviewData.dataCount).toBe(3);
      expect(overviewData.scopeLabel).toContain("全部待办与记录");
      expect(overviewData.dataSignature).toMatch(/^[0-9a-f]{8}$/);
      expect(overviewData.notice).toContain("AI 建议");
      expect(saveState).not.toHaveBeenCalled();
      expect(fetchMock.mock.calls[0]?.[1]?.body).toContain("提交周报");
      expect(fetchMock.mock.calls[0]?.[1]?.body).toContain("记录：最近睡眠不好");

      const board = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-board" },
        body: JSON.stringify({ scope: "board", board: "todo", filter: "waiting" }),
      });
      expect(board.status).toBe(200);
      const boardData = await board.json() as { scopeLabel: string; dataCount: number; dataSignature: string };
      expect(boardData.scopeLabel).toContain("等待");
      expect(boardData.dataCount).toBe(1);
      expect(boardData.dataSignature).not.toBe(overviewData.dataSignature);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("returns an explicit insufficient-data result for an empty scope", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const response = await notepadLegacyRoutes.request("/ai/evaluate", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-empty" },
      body: JSON.stringify({ scope: "board", board: "todo", filter: "done" }),
    });
    expect(response.status).toBe(200);
    const data = await response.json() as { insufficient: boolean; message: string; suggestions: unknown[]; dataCount: number };
    expect(data.insufficient).toBe(true);
    expect(data.message).toContain("信息不足");
    expect(data.suggestions).toEqual([]);
    expect(data.dataCount).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(saveState).not.toHaveBeenCalled();
  });

  it("rejects invalid scope and reports model failure without touching data", async () => {
    const invalid = await notepadLegacyRoutes.request("/ai/evaluate", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-invalid" },
      body: JSON.stringify({ scope: "everything" }),
    });
    expect(invalid.status).toBe(400);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("provider down"));
    try {
      const failed = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-fail" },
        body: JSON.stringify({ scope: "overview" }),
      });
      expect(failed.status).toBe(502);
      const data = await failed.json() as { error: string };
      expect(data.error).toContain("AI 评估失败");
      expect(state.items).toHaveLength(3);
      expect(saveState).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });
});

describe("R5 shared structure preview and idempotent save", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.items = [];
    vi.mocked(loadState).mockResolvedValue(state as never);
    mocks.getFeatureConfig.mockReturnValue({
      baseUrl: "https://feature.example/v1",
      apiKey: "feature-key",
      model: "feature-model",
    });
  });

  it("returns editable todo drafts without saving, including health tags and blank unknown due", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            reply: "整理好了",
            items: [
              { title: "预约体检", brief: "空腹", detail: "下周三去体检", due: "", tags: ["健康"] },
              { title: "整理材料", brief: "", detail: "", due: "", tags: [] },
            ],
          }),
        },
      }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/structure", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-structure-todo" },
        body: JSON.stringify({ text: "提醒我预约体检，还有整理材料", kind: "todo", source: "manual" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as {
        kind: string;
        drafts: Array<{ title: string; due: string; tags: string[] }>;
        mode: string;
      };
      expect(data.kind).toBe("todo");
      expect(data.mode).toBe("ai");
      expect(data.drafts).toHaveLength(2);
      expect(data.drafts[0]?.title).toBe("预约体检");
      expect(data.drafts[0]?.tags).toContain("健康");
      expect(data.drafts[0]?.due).toBe("");
      expect(saveState).not.toHaveBeenCalled();
      expect(state.items).toHaveLength(0);
    } finally { fetchMock.mockRestore(); }
  });

  it("generates a record title preview but does not save until items API is called", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ title: "近期睡眠与工作状态记录" }) } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/structure", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-structure-note" },
        body: JSON.stringify({ text: "最近睡眠不好，工作也有点累", kind: "note", source: "voice" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { kind: string; drafts: Array<{ title: string; detail: string }> };
      expect(data.kind).toBe("note");
      expect(data.drafts[0]?.title).toContain("睡眠");
      expect(data.drafts[0]?.detail).toContain("最近睡眠不好");
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("requires an explicit kind and keeps the original text on model failure", async () => {
    const missingKind = await notepadLegacyRoutes.request("/ai/structure", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-missing-kind" },
      body: JSON.stringify({ text: "提醒我交周报" }),
    });
    expect(missingKind.status).toBe(400);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("provider down"));
    try {
      const failed = await notepadLegacyRoutes.request("/ai/structure", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-structure-fail" },
        body: JSON.stringify({ text: "提醒我交周报", kind: "todo", source: "manual" }),
      });
      expect(failed.status).toBe(502);
      const data = await failed.json() as { error: string };
      expect(data.error).toContain("原文仍保留");
      expect(state.items).toHaveLength(0);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("deduplicates repeated confirmation with the same client_request_id", async () => {
    const first = await notepadLegacyRoutes.request("/items", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-idem-1" },
      body: JSON.stringify({ title: "唯一事项", kind: "todo", client_request_id: "preview-1" }),
    });
    const second = await notepadLegacyRoutes.request("/items", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "test-idem-2" },
      body: JSON.stringify({ title: "唯一事项", kind: "todo", client_request_id: "preview-1" }),
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const firstData = await first.json() as { item: { id: string }; duplicate: boolean };
    const secondData = await second.json() as { item: { id: string }; duplicate: boolean };
    expect(secondData.duplicate).toBe(true);
    expect(secondData.item.id).toBe(firstData.item.id);
    expect(state.items).toHaveLength(1);
    expect(saveState).toHaveBeenCalledTimes(1);
  });
});


describe("R4 evaluation data signature", () => {
  it("changes only when the evaluated item content changes", () => {
    const base = [
      item({ id: "a", title: "标题 A", kind: "todo", due: "2026-12-04T09:00", bucket: "now" }),
      item({ id: "b", title: "记录 B", kind: "note", tags: ["健康"] }),
    ];
    expect(evaluationSignature(base)).toBe(evaluationSignature([...base]));
    expect(evaluationSignature(base)).not.toBe(evaluationSignature([{ ...base[0], title: "标题 A 已修改" }, base[1]]));
    expect(evaluationSignature(base)).not.toBe(evaluationSignature([{ ...base[0], done: true }]));
  });
});
