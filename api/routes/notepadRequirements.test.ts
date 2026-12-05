import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadState: vi.fn(),
  saveState: vi.fn(async () => undefined),
  withLock: async <T,>(fn: () => Promise<T> | T) => fn(),
  getFeatureConfig: vi.fn(() => null),
}));

vi.mock("../lib/notepadStore", () => ({
  loadState: mocks.loadState,
  saveState: mocks.saveState,
  withNotepadLock: mocks.withLock,
}));

vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: mocks.getFeatureConfig,
}));

import { notepadLegacyRoutes } from "./notepadLegacy";

function baseConfig() {
  return {
    ai_enabled: true,
    api_key: "test-llm-key",
    base_url: "https://llm.example/v1",
    model: "test-model",
    timeout: 30,
    stt_provider: "siliconflow",
    stt_model: "FunAudioLLM/SenseVoiceSmall",
    stt_base_url: "https://api.siliconflow.cn/v1",
    stt_api_key: "test-stt-key",
    stt_siliconflow_api_key: "test-stt-key",
    stt_funasr_base_url: "http://127.0.0.1:8000/v1",
    stt_funasr_api_key: "",
    stt_funasr_model: "sensevoice",
    stt_api_key_provider: "siliconflow",
    stt_auto_send: false,
  };
}

function chatJson(content: unknown) {
  return new Response(JSON.stringify({
    choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("C round: direct AI save and area-only assessment", () => {
  let state: { items: Array<Record<string, unknown>>; config: ReturnType<typeof baseConfig> };

  beforeEach(() => {
    vi.clearAllMocks();
    state = {
      items: [
        { id: "todo-1", title: "提交周报", brief: "", detail: "", due: "2026-12-05T09:00", done: false, kind: "todo", tags: [], bucket: "now", created: "2026-12-03T10:00" },
        { id: "note-1", title: "复诊记录", brief: "", detail: "医生提醒记录血压", due: "", done: false, kind: "note", tags: ["健康"], created: "2026-12-03T11:00" },
      ],
      config: baseConfig(),
    };
    mocks.loadState.mockResolvedValue(state);
  });

  it("saves todo AI result directly and merges repeated idempotent requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatJson({
      reply: "已整理",
      items: [{ title: "明早复查血压", brief: "", detail: "去医院复查", due: "2026-12-05T09:00", tags: ["健康"] }],
    }));

    const payload = { text: "明早九点去医院复查血压", kind: "todo", submitToken: "todo-token-1" };
    const first = await notepadLegacyRoutes.request("/ai", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    expect(first.status).toBe(200);
    const firstJson = await first.json() as { items: Array<{ id: string }>; duplicated: boolean };
    expect(firstJson.duplicated).toBe(false);
    expect(firstJson.items).toHaveLength(1);
    expect(mocks.saveState).toHaveBeenCalledTimes(1);
    expect(state.items[0]?.title).toBe("明早复查血压");

    const second = await notepadLegacyRoutes.request("/ai", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    const secondJson = await second.json() as { duplicated: boolean; items: Array<{ id: string }> };
    expect(second.status).toBe(200);
    expect(secondJson.duplicated).toBe(true);
    expect(secondJson.items[0]?.id).toBe(firstJson.items[0]?.id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.saveState).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it("saves note AI title directly without a preview confirmation endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatJson({ title: "血压复诊记录" }));
    const res = await notepadLegacyRoutes.request("/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "今天复诊，医生让继续记录早晚血压。", kind: "note", submitToken: "note-token-1" }),
    });
    expect(res.status).toBe(200);
    const data = await res.json() as { items: Array<{ kind: string; title: string; detail: string }> };
    expect(data.items[0]).toMatchObject({ kind: "note", title: "血压复诊记录" });
    expect(data.items[0]?.detail).toContain("早晚血压");
    expect(state.items.some(item => item.kind === "note" && item.title === "血压复诊记录")).toBe(true);
    fetchMock.mockRestore();
  });

  it("keeps original text and creates no item when AI fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("model unavailable"));
    const before = state.items.length;
    const res = await notepadLegacyRoutes.request("/ai", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "请整理这条待办", kind: "todo", submitToken: "fail-token" }),
    });
    expect(res.status).toBe(502);
    const data = await res.json() as { error: string };
    expect(data.error).toContain("原文已保留");
    expect(state.items).toHaveLength(before);
    expect(mocks.saveState).not.toHaveBeenCalled();
  });

  it("provides read-only todo and note assessments and rejects removed overview scope", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => chatJson({
      summary: "有一条待办和一条记录。",
      highlights: ["复诊时间明确"],
      suggestions: ["准备血压记录", "设置提醒", "带齐资料", "多余建议应截断"],
    }));

    const todoRes = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "todo" }),
    });
    expect(todoRes.status).toBe(200);
    const todo = await todoRes.json() as { scope: string; suggestions: string[]; readOnly: boolean };
    expect(todo.scope).toBe("todo");
    expect(todo.suggestions).toHaveLength(3);
    expect(todo.readOnly).toBe(true);

    const noteRes = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "note" }),
    });
    expect(noteRes.status).toBe(200);
    expect((await noteRes.json() as { scope: string }).scope).toBe("note");

    const overviewRes = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "overview" }),
    });
    expect(overviewRes.status).toBe(400);
    expect(mocks.saveState).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("does not fabricate assessment for an empty scope", async () => {
    state.items = [];
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const res = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "note" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json() as { code: string }).code).toBe("EMPTY_SCOPE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps FunASR and SiliconFlow key separation in config", async () => {
    state.config.stt_provider = "siliconflow";
    state.config.stt_api_key = "cloud-key";
    state.config.stt_siliconflow_api_key = "cloud-key";
    state.config.stt_funasr_api_key = "";

    const switched = await notepadLegacyRoutes.request("/config", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stt_provider: "funasr-local" }),
    });
    expect(switched.status).toBe(200);
    expect(state.config.stt_siliconflow_api_key).toBe("cloud-key");
    expect(state.config.stt_api_key).toBe("");

    const savedKey = await notepadLegacyRoutes.request("/config", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stt_provider: "funasr-local", stt_api_key: "proxy-token" }),
    });
    expect(savedKey.status).toBe(200);
    expect(state.config.stt_funasr_api_key).toBe("proxy-token");
    expect(state.config.stt_siliconflow_api_key).toBe("cloud-key");
  });
});
