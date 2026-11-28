import { afterEach, describe, expect, it, vi } from "vitest";
import { RESUME_FILES } from "@contracts/resumes";
import { EVAL_JOB_FIXTURES } from "./jobs";
import { buildMatchReport, buildReportMarkdown, updateReportCustomization } from "./reports";
import { cacheResumeFiles, resolveResume } from "./resumes";
import { readCollection, writeCollection } from "./storage";
import { filterTargetRecords } from "./targets";
import { COMPANY_DIRECTORY, createTargetRecord } from "./companies";
import { pushHashParams, replaceHashParams } from "./navigation";
import { MemoryStorage, unavailableStorage } from "@/test/memoryStorage";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("round2 persistence and recovery", () => {
  it("reports storage write failure instead of claiming success", () => {
    expect(writeCollection("k", "items", [{ id: "x" }], unavailableStorage).ok).toBe(false);
    const storage = new MemoryStorage();
    expect(writeCollection("k", "items", [], storage).ok).toBe(true);
    expect(readCollection("k", "items", value => value, storage).status).toBe("ok");
  });

  it("isolates unsupported old versions and allows an explicit empty reset", () => {
    const storage = new MemoryStorage({
      "career-target-companies-v1": JSON.stringify({ version: 0, targets: [{ id: "old" }] }),
    });
    const old = readCollection(
      "career-target-companies-v1",
      "targets",
      value => value as never,
      storage,
    );
    expect(old.status).toBe("unsupported-version");
    expect(old.items).toEqual([]);

    expect(writeCollection("career-target-companies-v1", "targets", [], storage).ok).toBe(true);
    const reset = readCollection(
      "career-target-companies-v1",
      "targets",
      value => value as never,
      storage,
    );
    expect(reset.status).toBe("ok");
    expect(reset.items).toEqual([]);
  });

  it("keeps an uploaded resume resolvable in the same SPA session when storage is unavailable", () => {
    const file = {
      ...RESUME_FILES[0],
      id: "upload-round2-memory-only",
      name: "round2-upload.pdf",
    };
    expect(cacheResumeFiles([file], null)).toBe(false);
    expect(resolveResume(file.id, [], null)?.name).toBe("round2-upload.pdf");
  });

  it("filters target records by industry without changing company directory", () => {
    const company = COMPANY_DIRECTORY.find(item => item.id === "moonshot")!;
    const target = createTargetRecord(company.id);
    const map = new Map([[company.id, company]]);
    expect(filterTargetRecords([target], map, { industry: "人工智能" })).toHaveLength(1);
    expect(filterTargetRecords([target], map, { industry: "游戏/文娱" })).toHaveLength(0);
    expect(COMPANY_DIRECTORY.find(item => item.id === company.id)?.industry).toBe("人工智能");
  });
});

describe("round2 report export", () => {
  it("exports the current edited summary and customization items, not the initial example", () => {
    const report = buildMatchReport({
      job: EVAL_JOB_FIXTURES[0],
      resumeFile: RESUME_FILES[3],
      now: "2026-11-28T08:00:00.000Z",
      reportId: "report-round2-export",
    });
    const edited = updateReportCustomization(report, {
      customSummary: "ROUND2_CURRENT_SUMMARY",
      notes: "ROUND2_CURRENT_NOTES",
      customizationItems: report.customizationItems.map((item, index) => index === 0
        ? { ...item, text: "ROUND2_EDITED_ITEM", detail: "ROUND2_EDITED_DETAIL", done: true }
        : item),
    });
    const markdown = buildReportMarkdown(edited);
    expect(markdown).toContain("ROUND2_CURRENT_SUMMARY");
    expect(markdown).toContain("ROUND2_CURRENT_NOTES");
    expect(markdown).toContain("ROUND2_EDITED_ITEM");
    expect(markdown).toContain("ROUND2_EDITED_DETAIL");
    expect(markdown).toMatch(/- \[x\] \*\*ROUND2_EDITED_ITEM\*\*/);
    expect(markdown).not.toContain("可编辑定制摘要正文");
    expect(edited.result).toEqual(report.result);
  });
});

describe("round2 history notification", () => {
  it("pushes a report route and notifies subscribers; filter replacement stays silent", () => {
    const pushState = vi.fn();
    const replaceState = vi.fn();
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", {
      location: { pathname: "/", search: "", hash: "#careerCopilot" },
      history: { pushState, replaceState },
      dispatchEvent,
    });

    pushHashParams("careerCopilot", { reportId: "report-r2", returnTo: "targetCompanies?view=list" });
    expect(pushState).toHaveBeenCalledWith(
      undefined,
      "",
      "/#careerCopilot?reportId=report-r2&returnTo=targetCompanies%3Fview%3Dlist",
    );
    expect(dispatchEvent).toHaveBeenCalledTimes(1);

    replaceHashParams("targetCompanies", { view: "list", priority: "high" });
    expect(replaceState).toHaveBeenCalledWith(
      undefined,
      "",
      "/#targetCompanies?view=list&priority=high",
    );
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });
});
