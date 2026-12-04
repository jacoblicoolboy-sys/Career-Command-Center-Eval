import { describe, expect, it } from "vitest";
import { SECTIONS } from "@/data/content";
import { resolveNavSection, SECTION_ALIASES } from "@/lib/navigation";

const valid = new Set(SECTIONS.map(section => section.id));
const isValid = (id: string) => valid.has(id);

describe("R6 名称调整后的深链兼容", () => {
  it("内部 ID 与导航展示名分离", () => {
    const copilot = SECTIONS.find(section => section.id === "careerCopilot");
    expect(copilot?.id).toBe("careerCopilot");
    expect(copilot?.name).toBe("职引助手");
    const legacyDisplayName = ["职引", "求职", "助手"].join("");
    expect(copilot?.name).not.toContain(legacyDisplayName);
  });

  it("旧 career-copilot 深链和迭代计划别名仍可解析", () => {
    expect(resolveNavSection("careerCopilot", isValid)).toBe("careerCopilot");
    expect(resolveNavSection("career-copilot", isValid)).toBe("careerCopilot");
    expect(resolveNavSection("career_copilot", isValid)).toBe("careerCopilot");
    expect(SECTION_ALIASES.copilot).toBe("careerCopilot");
    expect(resolveNavSection("iteration-plan", isValid)).toBe("iterationPlan");
    expect(resolveNavSection("unknown", isValid)).toBe("");
  });
});
