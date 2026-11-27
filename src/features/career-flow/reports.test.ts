import { describe, expect, it } from "vitest";
import { RESUME_FILES } from "@contracts/resumes";
import { EVAL_JOB_FIXTURES, resolveJob } from "./jobs";
import { resolveResume } from "./resumes";
import {
  REPORT_STORAGE_KEY,
  buildMatchReport,
  buildReportMarkdown,
  loadReports,
  saveReports,
  updateReportCustomization,
  validateReport,
} from "./reports";
import { readCollection } from "./storage";
import { MemoryStorage } from "@/test/memoryStorage";

const now = "2026-11-28T08:00:00.000Z";
const resume = RESUME_FILES.find(file => file.id === "resume-003")!;

function sampleReport() {
  return buildMatchReport({
    job: EVAL_JOB_FIXTURES[0],
    resumeFile: resume,
    now,
    reportId: "report-test-1",
  });
}

describe("match reports", () => {
  it("builds a deterministic report with immutable job and resume snapshots", () => {
    const first = sampleReport();
    const second = sampleReport();
    expect(first.result).toEqual(second.result);
    expect(first.jobSnapshot.jobId).toBe(EVAL_JOB_FIXTURES[0].jobId);
    expect(first.resumeSnapshot.resumeId).toBe("resume-003");
    expect(first.resumeSnapshot.sha256).toBe(resume.sha256);
    expect(first.result.total).toBeGreaterThanOrEqual(0);
    expect(first.result.total).toBeLessThanOrEqual(100);

    const edited = updateReportCustomization(first, {
      customSummary: "人工修改后的摘要",
      notes: "补充说明",
      customizationItems: first.customizationItems.map(item => ({ ...item, done: true })),
    }, "2026-11-28T09:00:00.000Z");

    expect(edited.result).toEqual(first.result);
    expect(edited.jobSnapshot).toEqual(first.jobSnapshot);
    expect(edited.resumeSnapshot).toEqual(first.resumeSnapshot);
    expect(edited.customSummary).toBe("人工修改后的摘要");
    expect(edited.notes).toBe("补充说明");
    expect(edited.updatedAt).not.toBe(first.updatedAt);
  });

  it("exports Markdown with job, resume, time, score, customization and notes", () => {
    const report = {
      ...sampleReport(),
      customSummary: "定制摘要正文",
      notes: "需要人工确认薪资",
    };
    const markdown = buildReportMarkdown(report);
    expect(markdown).toContain(EVAL_JOB_FIXTURES[0].company);
    expect(markdown).toContain(EVAL_JOB_FIXTURES[0].title);
    expect(markdown).toContain(resume.name);
    expect(markdown).toContain(report.createdAt);
    expect(markdown).toContain(`${report.result.total}/100`);
    expect(markdown).toContain("## 定制事项");
    expect(markdown).toContain("定制摘要正文");
    expect(markdown).toContain("需要人工确认薪资");
    expect(markdown).toContain("不是大模型分析");
    expect(markdown).toContain("本地评测 fixture");
  });

  it("round-trips reports through versioned local storage and skips malformed records", () => {
    const storage = new MemoryStorage();
    const report = sampleReport();
    saveReports([report], storage);
    const loaded = loadReports(storage);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].reportId).toBe(report.reportId);
    expect(loaded.items[0].result).toEqual(report.result);

    const raw = JSON.parse(storage.getItem(REPORT_STORAGE_KEY)!);
    raw.reports.push({ reportId: "broken" }, null);
    storage.setItem(REPORT_STORAGE_KEY, JSON.stringify(raw));
    const partial = loadReports(storage);
    expect(partial.status).toBe("partial");
    expect(partial.items).toHaveLength(1);
    expect(partial.dropped).toBe(2);
  });

  it("does not crash on corrupt report JSON or unsupported versions", () => {
    const corrupt = new MemoryStorage({ [REPORT_STORAGE_KEY]: "not-json" });
    expect(loadReports(corrupt).status).toBe("corrupt");
    const future = new MemoryStorage({
      [REPORT_STORAGE_KEY]: JSON.stringify({ version: 999, reports: [] }),
    });
    expect(loadReports(future).status).toBe("unsupported-version");
    expect(readCollection(REPORT_STORAGE_KEY, "reports", validateReport, future).items).toEqual([]);
  });

  it("resolves fixture jobs and static resumes by ID, and reports missing IDs clearly", () => {
    const storage = new MemoryStorage();
    expect(resolveJob(EVAL_JOB_FIXTURES[0].jobId, storage)?.company).toBe("腾讯");
    expect(resolveJob("missing-job", storage)).toBeNull();
    expect(resolveResume("resume-008", [], storage)?.name).toContain("银行方向");
    expect(resolveResume("missing-resume", [], storage)).toBeNull();
  });
});
