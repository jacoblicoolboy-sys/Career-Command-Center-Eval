import { describe, expect, it } from "vitest";
import {
  buildSectionHash,
  parseSectionHash,
  safeReturnQuery,
  sectionHref,
} from "./careerNavigation";

describe("section deep links", () => {
  it("round-trips company, target, job, resume and report IDs through a refreshable hash", () => {
    const hash = buildSectionHash("jobs", {
      company: "米哈游",
      targetId: "target-1",
      jobId: "fixture:abc:ai-product",
      return: "view=list&priority=high",
    });
    const parsed = parseSectionHash(hash);
    expect(parsed.id).toBe("jobs");
    expect(parsed.params.get("company")).toBe("米哈游");
    expect(parsed.params.get("targetId")).toBe("target-1");
    expect(parsed.params.get("jobId")).toBe("fixture:abc:ai-product");
    expect(parsed.params.get("return")).toBe("view=list&priority=high");
    expect(parseSectionHash(sectionHref("careerCopilot", { reportId: "report-1" })).params.get("reportId")).toBe("report-1");
  });

  it("omits null and empty values and parses missing parameters safely", () => {
    expect(buildSectionHash("actions", { jobId: "", resumeId: null, reportId: "report-1" })).toBe("#actions?reportId=report-1");
    expect(parseSectionHash("#careerCopilot").params.toString()).toBe("");
    expect(parseSectionHash("").id).toBe("");
    expect(parseSectionHash("#/jobs?jobId=job-1").id).toBe("jobs");
    const emptyIds = parseSectionHash("#jobs?jobId=&targetId=");
    expect(emptyIds.params.has("jobId")).toBe(true);
    expect(emptyIds.params.has("targetId")).toBe(true);
    expect(emptyIds.params.get("jobId")).toBe("");
  });

  it("filters return context to known company list keys", () => {
    const result = safeReturnQuery("view=list&priority=high&status=searched&external=https%3A%2F%2Fexample.com", [
      "view",
      "priority",
      "status",
    ]);
    expect(result.get("view")).toBe("list");
    expect(result.get("priority")).toBe("high");
    expect(result.get("status")).toBe("searched");
    expect(result.has("external")).toBe(false);
  });
});
