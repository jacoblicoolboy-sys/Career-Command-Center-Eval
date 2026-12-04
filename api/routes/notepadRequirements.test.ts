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

function chatResponse(content: unknown) {
  return new Response(JSON.stringify({
    choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("R4/R5 notepad AI contracts", () => {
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

  it("R5 returns editable todo draft without saving, then bulk confirm saves once", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({
      reply: "已整理",
      items: [{ title: "明早复查血压", brief: "空腹去医院", detail: "带上市民卡", due: "2026-12-05T09:00", tags: ["健康"] }],
    }));

    const draftRes = await notepadLegacyRoutes.request("/ai/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "明早九点空腹去医院复查血压，带市民卡", kind: "todo" }),
    });
    expect(draftRes.status).toBe(200);
    const draft = await draftRes.json() as { saved: boolean; items: Array<Record<string, unknown>> };
    expect(draft.saved).toBe(false);
    expect(draft.items[0]?.title).toBe("明早复查血压");
    expect(draft.items[0]?.due).toBe("2026-12-05T09:00");
    expect(draft.items[0]?.tags).toEqual(["健康"]);
    expect(mocks.saveState).not.toHaveBeenCalled();
    expect(state.items).toHaveLength(2);

    const confirmBody = {
      submitToken: "token-todo-confirm",
      items: [{ ...draft.items[0], id: undefined }],
    };
    const first = await notepadLegacyRoutes.request("/items/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(confirmBody),
    });
    expect(first.status).toBe(200);
    const firstJson = await first.json() as { duplicated: boolean; items: Array<{ id: string }> };
    expect(firstJson.duplicated).toBe(false);
    expect(firstJson.items).toHaveLength(1);
    expect(mocks.saveState).toHaveBeenCalledTimes(1);

    const second = await notepadLegacyRoutes.request("/items/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(confirmBody),
    });
    const secondJson = await second.json() as { duplicated: boolean; items: unknown[] };
    expect(secondJson.duplicated).toBe(true);
    expect(secondJson.items).toHaveLength(1);
    expect(mocks.saveState).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it("R5 note draft keeps original text in detail and does not save before confirmation", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({ title: "血压复诊记录" }));
    const original = "今天复诊，医生让继续记录早晚血压。";
    const res = await notepadLegacyRoutes.request("/ai/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: original, kind: "note" }),
    });
    expect(res.status).toBe(200);
    const data = await res.json() as { items: Array<{ title: string; detail: string; kind: string }>; saved: boolean };
    expect(data.saved).toBe(false);
    expect(data.items[0]).toMatchObject({ title: "血压复诊记录", detail: original, kind: "note" });
    expect(mocks.saveState).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("R4 overview assessment returns read-only contract and never saves items", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(chatResponse({
      summary: "有一条待办和一条健康记录。",
      highlights: ["复诊与健康标签相关", "周报有明确时间"],
      suggestions: ["先确认复诊时间", "准备血压记录", "设置提醒", "多余建议应被截断"],
    }));
    const before = JSON.stringify(state.items);
    const res = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "overview", items: state.items }),
    });
    expect(res.status).toBe(200);
    const data = await res.json() as {
      summary: string; highlights: string[]; suggestions: string[]; readOnly: boolean; disclaimer: string; dataCount: number;
    };
    expect(data.summary).toContain("健康记录");
    expect(data.highlights.length).toBeLessThanOrEqual(4);
    expect(data.suggestions).toHaveLength(3);
    expect(data.readOnly).toBe(true);
    expect(data.disclaimer).toContain("AI 建议");
    expect(data.dataCount).toBe(2);
    expect(mocks.saveState).not.toHaveBeenCalled();
    expect(JSON.stringify(state.items)).toBe(before);
    fetchMock.mockRestore();
  });

  it("R4 empty scope does not call model or fabricate conclusion", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const res = await notepadLegacyRoutes.request("/ai/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "note", items: [] }),
    });
    expect(res.status).toBe(400);
    const data = await res.json() as { code: string };
    expect(data.code).toBe("EMPTY_SCOPE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("R5 bulk confirmation validates every draft before any save", async () => {
    const before = state.items.length;
    const res = await notepadLegacyRoutes.request("/items/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        submitToken: "invalid-bulk-token",
        items: [
          { kind: "todo", title: "合法草稿" },
          { kind: "todo", title: "   " },
        ],
      }),
    });
    expect(res.status).toBe(400);
    const data = await res.json() as { error: string };
    expect(data.error).toContain("标题不能为空");
    expect(mocks.saveState).not.toHaveBeenCalled();
    expect(state.items).toHaveLength(before);
  });

  it("R7 config switch separates FunASR and SiliconFlow keys", async () => {
    state.config.stt_provider = "siliconflow";
    state.config.stt_api_key = "cloud-key";
    state.config.stt_siliconflow_api_key = "cloud-key";
    state.config.stt_funasr_api_key = "";

    const switchRes = await notepadLegacyRoutes.request("/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stt_provider: "funasr-local" }),
    });
    expect(switchRes.status).toBe(200);
    const switched = await switchRes.json() as { config: { stt_provider: string; has_stt_key: boolean; has_funasr_key: boolean } };
    expect(switched.config.stt_provider).toBe("funasr-local");
    expect(switched.config.has_stt_key).toBe(false);
    expect(switched.config.has_funasr_key).toBe(false);
    expect(state.config.stt_siliconflow_api_key).toBe("cloud-key");

    const keyRes = await notepadLegacyRoutes.request("/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stt_provider: "funasr-local", stt_api_key: "proxy-token" }),
    });
    expect(keyRes.status).toBe(200);
    expect(state.config.stt_funasr_api_key).toBe("proxy-token");
    expect(state.config.stt_siliconflow_api_key).toBe("cloud-key");
    expect(state.config.stt_api_key_provider).toBe("funasr-local");
  });
});
