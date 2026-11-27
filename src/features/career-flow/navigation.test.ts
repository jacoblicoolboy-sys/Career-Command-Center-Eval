import { describe, expect, it } from "vitest";
import { buildSectionHash, parseHashRoute, parseReturnTo, readRoute, routeKey } from "./navigation";

describe("deep-link routing", () => {
  it("parses section query parameters from hash and legacy search forms", () => {
    expect(parseHashRoute("#jobs?company=%E8%85%BE%E8%AE%AF&targetId=target_tencent").section).toBe("jobs");
    expect(parseHashRoute("#jobs?company=%E8%85%BE%E8%AE%AF").params.get("company")).toBe("腾讯");

    const fromSearch = readRoute("#careerCopilot", "?jobId=job-1&resumeId=resume-003");
    expect(fromSearch.section).toBe("careerCopilot");
    expect(fromSearch.params.get("jobId")).toBe("job-1");

    const hashWins = readRoute("#careerCopilot?reportId=r1", "?reportId=stale");
    expect(hashWins.params.get("reportId")).toBe("r1");
  });

  it("builds stable links and ignores empty parameters", () => {
    expect(buildSectionHash("resumes", { jobId: "j1", resumeId: undefined, from: "jobs" }))
      .toBe("#resumes?jobId=j1&from=jobs");
    expect(routeKey(new URLSearchParams("b=2&a=1"))).toBe("a=1&b=2");
  });

  it("only allows internal return links to whitelisted sections", () => {
    expect(parseReturnTo("targetCompanies?view=list&priority=high", ["targetCompanies"])?.params.get("priority")).toBe("high");
    expect(parseReturnTo("#targetCompanies?view=list", ["targetCompanies"])?.section).toBe("targetCompanies");
    expect(parseReturnTo("https://evil.example", ["targetCompanies"])).toBeNull();
    expect(parseReturnTo("//evil.example", ["targetCompanies"])).toBeNull();
    expect(parseReturnTo("jobs?jobId=j1", ["targetCompanies"])).toBeNull();
    expect(parseReturnTo("targetCompanies\nhttps://evil.example", ["targetCompanies"])).toBeNull();
  });
});
