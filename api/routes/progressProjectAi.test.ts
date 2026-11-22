import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/notepadStore", () => ({
  loadState: vi.fn(),
  saveState: vi.fn(),
  withNotepadLock: async <T>(fn: () => Promise<T>) => fn(),
}));

import { notepadLegacyRoutes } from "./notepadLegacy";
import { loadState, saveState } from "../lib/notepadStore";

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
});
