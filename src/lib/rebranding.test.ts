import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SECTIONS } from "@/data/content";
import { buildHash, parseHash } from "@/lib/navigation";

describe("R6 求职助手 rename compatibility", () => {
  it("uses the new visible name while keeping the internal section id", () => {
    const section = SECTIONS.find((item) => item.id === "careerCopilot");
    expect(section?.name).toBe("求职助手");
    expect(section?.id).toBe("careerCopilot");
  });

  it("has no old visible name in navigation, copilot page or iframe copy", () => {
    const files = [
      new URL("../data/content.ts", import.meta.url),
      new URL("../sections/CareerCopilot.tsx", import.meta.url),
      new URL("../../public/projects/career-copilot/index.html", import.meta.url),
      new URL("../../public/projects/career-copilot/app.js", import.meta.url),
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toContain("职引求职助手");
      expect(source).not.toContain("职引助手");
    }
  });

  it("keeps old deep links and query parameters parseable", () => {
    const oldLink = buildHash("careerCopilot", {
      view: "match",
      reportId: "report-1",
      jobId: "job-1",
      resumeId: "resume-1",
    });
    const parsed = parseHash(oldLink);
    expect(parsed.section).toBe("careerCopilot");
    expect(parsed.params.get("view")).toBe("match");
    expect(parsed.params.get("reportId")).toBe("report-1");
  });
});
