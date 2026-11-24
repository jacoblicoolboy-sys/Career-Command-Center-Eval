import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/notepadStore", () => ({
  loadState: vi.fn(),
  saveState: vi.fn(),
  withNotepadLock: async <T>(fn: () => Promise<T>) => fn(),
}));
vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => null),
}));

import { notepadLegacyRoutes } from "./notepadLegacy";
import { loadState, saveState } from "../lib/notepadStore";
import { isModuleTitleTooLong, splitModuleTitleAndDetail, summarizeModuleTitle } from "@contracts/progressBoard";

const state = {
  items: [],
  config: {
    ai_enabled: true,
    api_key: "test-secret",
    base_url: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    stt_api_key: "",
    stt_base_url: "",
    stt_model: "",
    stt_auto_send: false,
  },
};

function aiResponse(payload: unknown): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }), {
    status: 200, headers: { "Content-Type": "application/json" },
  });
}

describe("progress board voice AI scene", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.config.api_key = "test-secret";
    vi.mocked(loadState).mockResolvedValue(state as unknown as Awaited<ReturnType<typeof loadState>>);
  });

  it("returns an AI project draft without saving notepad items", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(aiResponse({
      projectName: "求职助手",
      description: "岗位聚合项目",
      modules: [{ name: "岗位聚合", description: "处理动态招聘页面", status: "developing", progress: 40 }],
    }));
    try {
      const response = await notepadLegacyRoutes.request("/ai", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scene: "progress-project", text: "新增求职助手项目，岗位聚合模块开发中，进度 40%。" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { projectDraft?: { projectName: string; modules: Array<{ status: string; progress: number }> }; mode: string };
      expect(data.projectDraft?.projectName).toContain("求职助手");
      expect(data.projectDraft?.modules[0]?.status).toBe("developing");
      expect(data.projectDraft?.modules[0]?.progress).toBe(40);
      expect(data.mode).toBe("ai");
      expect(saveState).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { fetchMock.mockRestore(); }
  });

  it("still validates empty text for project scene", async () => {
    const response = await notepadLegacyRoutes.request("/ai", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scene: "progress-project", text: "  " }),
    });
    expect(response.status).toBe(400);
  });

  it("module draft carries the AI short title and full-text detail", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(aiResponse({
      name: "简历解析",
      description: "正在对接招聘网站的字段映射，下周处理 PDF 导出。",
      status: "developing",
      progress: 40,
    }));
    try {
      const response = await notepadLegacyRoutes.request("/ai", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scene: "progress-module", text: "简历解析模块正在对接字段映射，进度 40%。" }),
      });
      expect(response.status).toBe(200);
      const data = await response.json() as { moduleDraft?: { name: string; description: string; status: string; progress: number }; mode: string };
      expect(data.moduleDraft?.name.length).toBeLessThanOrEqual(10);
      expect(data.moduleDraft?.description).toContain("字段映射");
      expect(data.moduleDraft?.status).toBe("developing");
      expect(data.moduleDraft?.progress).toBe(40);
      expect(data.mode).toBe("ai");
      expect(saveState).not.toHaveBeenCalled();
    } finally { fetchMock.mockRestore(); }
  });

  it("missing API configuration returns an error instead of a local fallback draft", async () => {
    state.config.api_key = "";
    const response = await notepadLegacyRoutes.request("/ai", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scene: "progress-project", text: "新增一个项目" }),
    });
    expect(response.status).toBe(503);
    const data = await response.json() as { error: string; projectDraft?: unknown };
    expect(data.error).toContain("未使用其他模型或本地结果兜底");
    expect(data.projectDraft).toBeUndefined();
    expect(saveState).not.toHaveBeenCalled();
  });
});

describe("module title summarizing helpers", () => {
  it("keeps short titles untouched", () => {
    expect(summarizeModuleTitle("简历生成")).toBe("简历生成");
    expect(isModuleTitleTooLong("简历生成")).toBe(false);
  });

  it("flags titles longer than 10 chars", () => {
    expect(isModuleTitleTooLong("简历解析与岗位匹配模块")).toBe(true);
  });

  it("summarizes long titles to 10 chars or fewer", () => {
    const summary = summarizeModuleTitle("对接招聘网站字段映射的简历解析模块");
    expect(Array.from(summary).length).toBeLessThanOrEqual(10);
    expect(summary.length).toBeGreaterThan(0);
  });

  it("moves the full original title into detail", () => {
    const original = "对接招聘网站字段映射的简历解析模块";
    const { name, description } = splitModuleTitleAndDetail(original, "");
    expect(Array.from(name).length).toBeLessThanOrEqual(10);
    expect(description).toContain(original);
  });

  it("prepends the original title before existing detail", () => {
    const { name, description } = splitModuleTitleAndDetail("对接招聘网站字段映射的简历解析模块", "已有详情");
    expect(description.startsWith("对接招聘网站字段映射的简历解析模块")).toBe(true);
    expect(description).toContain("已有详情");
    expect(name).not.toBe("对接招聘网站字段映射的简历解析模块");
  });

  it("does not modify titles within the limit", () => {
    expect(splitModuleTitleAndDetail("记事本", "原有详情")).toEqual({ name: "记事本", description: "原有详情" });
  });
});
