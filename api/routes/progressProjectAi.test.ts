import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/notepadStore", () => ({
  loadState: vi.fn(),
  saveState: vi.fn(),
  withNotepadLock: async <T>(fn: () => Promise<T>) => fn(),
}));

import { notepadLegacyRoutes } from "./notepadLegacy";
import { loadState, saveState } from "../lib/notepadStore";
import {
  isModuleTitleTooLong,
  splitModuleTitleAndDetail,
  summarizeModuleTitle,
} from "@contracts/progressBoard";

describe("progress board voice AI scene", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadState).mockResolvedValue({
      items: [],
      config: {
        ai_enabled: true,
        api_key: "",
        base_url: "",
        model: "",
        stt_api_key: "",
        stt_base_url: "",
        stt_model: "",
        stt_auto_send: false,
      },
    } as unknown as Awaited<ReturnType<typeof loadState>>);
  });

  it("returns an editable project draft without saving notepad items", async () => {
    const response = await notepadLegacyRoutes.request("/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scene: "progress-project",
        text: "新增求职助手项目，岗位聚合模块开发中，进度 40%，备注需要处理动态招聘页面。",
      }),
    });

    expect(response.status).toBe(200);
    const data = await response.json() as {
      projectDraft?: { projectName: string; modules: Array<{ status: string; progress: number }> };
      mode: string;
    };
    expect(data.projectDraft?.projectName).toContain("求职助手");
    expect(data.projectDraft?.modules.length).toBeGreaterThan(0);
    expect(["todo", "developing", "testing", "done", "paused"]).toContain(data.projectDraft?.modules[0]?.status);
    expect(data.mode).toBe("local");
    expect(saveState).not.toHaveBeenCalled();
  });

  it("still validates empty text for project scene", async () => {
    const response = await notepadLegacyRoutes.request("/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scene: "progress-project", text: "  " }),
    });
    expect(response.status).toBe(400);
  });

  it("module draft carries a short title and full-text detail", async () => {
    const response = await notepadLegacyRoutes.request("/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scene: "progress-module",
        text: "帮我记一下这个简历解析模块的事情：现在正在对接招聘网站的字段映射，进度 40%，下周开始做 PDF 导出，还要处理图片版简历的识别。",
      }),
    });

    expect(response.status).toBe(200);
    const data = await response.json() as {
      moduleDraft?: { name: string; description: string; status: string; progress: number };
      mode: string;
    };
    expect(data.moduleDraft?.name.length).toBeLessThanOrEqual(10);
    expect(data.moduleDraft?.description).toContain("字段映射");
    expect(data.moduleDraft?.status).toBe("developing");
    expect(data.moduleDraft?.progress).toBe(40);
    expect(data.mode).toBe("local");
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
