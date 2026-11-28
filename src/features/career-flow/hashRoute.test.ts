import { describe, expect, it } from "vitest";
import { buildHash, hasReportContext, parseHash, safeReturnTo } from "./hashRoute";

 describe("hash deep links", () => {
  it("round-trips Chinese company names and related IDs without content in the URL", () => {
    const hash = buildHash("jobs", { company: "腾讯 科技", targetId: "target-1", returnTo: "#companies?view=list&query=腾讯" });
    const route = parseHash(hash);
    expect(route.section).toBe("jobs");
    expect(route.params.get("company")).toBe("腾讯 科技");
    expect(route.params.get("targetId")).toBe("target-1");
    expect(route.params.get("returnTo")).toBe("#companies?view=list&query=腾讯");
    expect(hash).not.toContain("岗位描述正文");
  });

  it("supports empty and missing parameters explicitly", () => {
    expect(parseHash("#careerCopilot?jobId=&resumeId=resume-001").params.has("jobId")).toBe(true);
    expect(hasReportContext(parseHash("#careerCopilot?jobId="))).toBe(true);
    expect(hasReportContext(parseHash("#careerCopilot"))).toBe(false);
    expect(parseHash("#jobs").params.get("jobId")).toBeNull();
  });

  it("limits return targets to known local sections", () => {
    expect(safeReturnTo("https://example.com/#jobs")).toBe("#companies?view=list");
    expect(safeReturnTo("#unknown?x=1")).toBe("#companies?view=list");
    expect(safeReturnTo("#companies?view=list&query=腾讯")).toBe(buildHash("companies", { view: "list", query: "腾讯" }));
    expect(safeReturnTo(`#jobs?company=${"x".repeat(1600)}`)).toBe("#companies?view=list");
  });
});
