import { describe, expect, it } from "vitest";
import { SECTIONS } from "@/data/content";
import { buildHash, parseHash } from "@/lib/navigation";

describe("R6 职引助手 rename compatibility", () => {
  it("uses the new visible name while keeping the internal section id", () => {
    const section = SECTIONS.find((item) => item.id === "careerCopilot");
    expect(section?.name).toBe("职引助手");
    expect(section?.id).toBe("careerCopilot");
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
