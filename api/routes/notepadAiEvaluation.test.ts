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
    stt_local_token: string;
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
    stt_local_token: "",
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

function modelResponse(content: unknown): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(content) } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

const jsonHeaders = { "Content-Type": "application/json", "x-forwarded-for": "test" };

describe("R4 automatic board-only AI evaluation", () => {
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

  it("evaluates only the requested todo/note board, caps suggestions at three and never saves", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => modelResponse({
      summary: "有 3 条事项，其中 1 条逾期风险。",
      focus: "先处理马上做的待办。",
      suggestions: ["处理提交周报", "跟进等待回复", "记录睡眠情况", "第四条应被截断"],
    }));
    try {
      const todo = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "eval-todo" },
        body: JSON.stringify({ board: "todo", filter: "all" }),
      });
      expect(todo.status).toBe(200);
      const todoData = await todo.json() as {
        summary: string; suggestions: string[]; dataCount: number; scopeLabel: string; dataSignature: string;
      };
      expect(todoData.summary).toContain("3 条");
      expect(todoData.suggestions).toHaveLength(3);
      expect(todoData.dataCount).toBe(2);
      expect(todoData.scopeLabel).toContain("当前待办");
      expect(todoData.dataSignature).toMatch(/^[0-9a-f]{8}$/);
      expect(fetchMock.mock.calls[0]?.[1]?.body).toContain("提交周报");
      expect(fetchMock.mock.calls[0]?.[1]?.body).not.toContain("记录：最近睡眠不好");

      const note = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "eval-note" },
        body: JSON.stringify({ board: "note" }),
      });
      expect(note.status).toBe(200);
      const noteData = await note.json() as { dataCount: number; scopeLabel: string; dataSignature: string };
      expect(noteData.dataCount).toBe(1);
      expect(noteData.scopeLabel).toContain("当前记录");
      expect(noteData.dataSignature).not.toBe(todoData.dataSignature);
      expect(fetchMock.mock.calls[1]?.[1]?.body).toContain("记录：最近睡眠不好");
      expect(fetchMock.mock.calls[1]?.[1]?.body).not.toContain("提交周报");
      expect(saveState).not.toHaveBeenCalled();
      expect(state.items).toHaveLength(3);
    } finally { fetchMock.mockRestore(); }
  });

  it("honors the current todo filter and returns explicit insufficient data without calling the model", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => modelResponse({
      summary: "等待事项需要跟进。",
      focus: "等待回复。",
      suggestions: ["跟进等待回复"],
    }));
    try {
      const waiting = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "eval-waiting" },
        body: JSON.stringify({ board: "todo", filter: "waiting" }),
      });
      expect(waiting.status).toBe(200);
      const waitingData = await waiting.json() as { dataCount: number; scopeLabel: string };
      expect(waitingData.dataCount).toBe(1);
      expect(waitingData.scopeLabel).toContain("等待");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const empty = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "eval-empty" },
        body: JSON.stringify({ board: "todo", filter: "done" }),
      });
      expect(empty.status).toBe(200);
      const emptyData = await empty.json() as { insufficient: boolean; message: string; suggestions: unknown[]; dataCount: number };
      expect(emptyData.insufficient).toBe(true);
      expect(emptyData.message).toContain("信息不足");
      expect(emptyData.suggestions).toEqual([]);
      expect(emptyData.dataCount).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("rejects overview/invalid scopes and reports failure without touching data", async () => {
    const overview = await notepadLegacyRoutes.request("/ai/evaluate", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "eval-overview" },
      body: JSON.stringify({ scope: "overview" }),
    });
    expect(overview.status).toBe(400);
    expect((await overview.json() as { error: string }).error).toContain("总览评估已移除");

    const invalid = await notepadLegacyRoutes.request("/ai/evaluate", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "eval-invalid" },
      body: JSON.stringify({ board: "everything" }),
    });
    expect(invalid.status).toBe(400);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("provider down"));
    try {
      const failed = await notepadLegacyRoutes.request("/ai/evaluate", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "eval-fail" },
        body: JSON.stringify({ board: "todo", filter: "all" }),
      });
      expect(failed.status).toBe(502);
      expect((await failed.json() as { error: string }).error).toContain("AI 评估失败");
      expect(state.items).toHaveLength(3);
      expect(saveState).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("changes the evaluation signature only when evaluated content changes", () => {
    const base = [
      item({ id: "a", title: "标题 A", kind: "todo", due: "2026-12-04T09:00", bucket: "now" }),
      item({ id: "b", title: "记录 B", kind: "note", tags: ["健康"] }),
    ];
    expect(evaluationSignature(base)).toBe(evaluationSignature([...base]));
    expect(evaluationSignature(base)).not.toBe(evaluationSignature([{ ...base[0], title: "标题 A 已修改" }, base[1]]));
    expect(evaluationSignature(base)).not.toBe(evaluationSignature([{ ...base[0], done: true }]));
  });
});

describe("R5 direct AI structure and save with idempotency", () => {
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

  it("directly saves todo drafts with fields and health tags, without any preview step", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => modelResponse({
      reply: "整理好了",
      items: [
        { title: "预约体检", brief: "空腹", detail: "下周三去体检", due: "", tags: ["健康"] },
        { title: "整理材料", brief: "", detail: "", due: "", tags: [] },
      ],
    }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/save", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "save-todo" },
        body: JSON.stringify({ text: "提醒我预约体检，还有整理材料", kind: "todo", source: "voice", client_request_id: "save-todo-1" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as {
        kind: string; mode: string; duplicate: boolean;
        items: Array<{ title: string; due: string; tags: string[]; source: string; kind: string }>;
      };
      expect(data.kind).toBe("todo");
      expect(data.mode).toBe("ai");
      expect(data.duplicate).toBe(false);
      expect(data.items).toHaveLength(2);
      expect(data.items[0]?.title).toBe("预约体检");
      expect(data.items[0]?.tags).toContain("健康");
      expect(data.items[0]?.due).toBe("");
      expect(data.items[0]?.source).toBe("voice");
      expect(data.items[0]?.kind).toBe("todo");
      expect(saveState).toHaveBeenCalledTimes(1);
      expect(state.items).toHaveLength(2);
    } finally { fetchMock.mockRestore(); }
  });

  it("directly saves a record with an AI title and original body", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => modelResponse({
      title: "近期睡眠与工作状态",
    }));
    try {
      const response = await notepadLegacyRoutes.request("/ai/save", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "save-note" },
        body: JSON.stringify({ text: "最近睡眠不好，工作也有点累", kind: "note", source: "manual", client_request_id: "save-note-1" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { items: Array<{ title: string; detail: string; kind: string }> };
      expect(data.items).toHaveLength(1);
      expect(data.items[0]?.title).toContain("睡眠");
      expect(data.items[0]?.detail).toBe("最近睡眠不好，工作也有点累");
      expect(data.items[0]?.kind).toBe("note");
      expect(saveState).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("deduplicates repeated requests and repeated clicks with the same client_request_id", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => modelResponse({
      reply: "整理好了",
      items: [
        { title: "预约体检", brief: "", detail: "", due: "", tags: [] },
        { title: "整理材料", brief: "", detail: "", due: "", tags: [] },
      ],
    }));
    try {
      const first = await notepadLegacyRoutes.request("/ai/save", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "save-idem-1" },
        body: JSON.stringify({ text: "两条事项", kind: "todo", source: "manual", client_request_id: "same-batch" }),
      });
      const second = await notepadLegacyRoutes.request("/ai/save", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "save-idem-2" },
        body: JSON.stringify({ text: "两条事项", kind: "todo", source: "manual", client_request_id: "same-batch" }),
      });
      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      const firstData = await first.json() as { items: Array<{ id: string }>; duplicate: boolean };
      const secondData = await second.json() as { items: Array<{ id: string }>; duplicate: boolean };
      expect(firstData.duplicate).toBe(false);
      expect(secondData.duplicate).toBe(true);
      expect(secondData.items.map((entry) => entry.id)).toEqual(firstData.items.map((entry) => entry.id));
      expect(state.items).toHaveLength(2);
      expect(saveState).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("requires kind and preserves the original by not saving on model failure or empty output", async () => {
    const missingKind = await notepadLegacyRoutes.request("/ai/save", {
      method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "save-missing-kind" },
      body: JSON.stringify({ text: "提醒我交周报" }),
    });
    expect(missingKind.status).toBe(400);

    const failing = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("provider down"));
    try {
      const failed = await notepadLegacyRoutes.request("/ai/save", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "save-fail" },
        body: JSON.stringify({ text: "提醒我交周报", kind: "todo", source: "manual", client_request_id: "save-fail" }),
      });
      expect(failed.status).toBe(502);
      expect((await failed.json() as { error: string }).error).toContain("原文仍保留");
      expect(state.items).toHaveLength(0);
      expect(saveState).not.toHaveBeenCalled();
    } finally { failing.mockRestore(); }

    const empty = vi.spyOn(globalThis, "fetch").mockImplementation(async () => modelResponse({ reply: "空", items: [] }));
    try {
      const failed = await notepadLegacyRoutes.request("/ai/save", {
        method: "POST", headers: { ...jsonHeaders, "x-forwarded-for": "save-empty" },
        body: JSON.stringify({ text: "提醒我交周报", kind: "todo", source: "manual", client_request_id: "save-empty" }),
      });
      expect(failed.status).toBe(502);
      expect((await failed.json() as { error: string }).error).toMatch(/没有解析出事项|没有返回可保存的事项/);
      expect(state.items).toHaveLength(0);
      expect(saveState).not.toHaveBeenCalled();
    } finally { empty.mockRestore(); }
  });
});
