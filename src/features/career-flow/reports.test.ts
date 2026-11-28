import type { ResumeFile } from "@contracts/resumes";
import { describe, expect, it } from "vitest";
import { customizationMarkdown } from "./markdown";
import { jobEvaluationId } from "./jobs";
import {
  createMatchReport,
  EMPTY_REPORT_STATE,
  generateCustomization,
  getReport,
  normalizeReportState,
  REPORT_STORAGE_KEY,
  upsertCustomization,
  upsertReport,
} from "./reports";
import type {
  EvaluationJob,
  MatchReport,
  ReportCustomization,
  ReportState,
  ResumeEvaluationProfile,
} from "./types";

const NOW = "2026-11-28T10:20:30.000Z";

function makeJob(): EvaluationJob {
  return {
    job: {
      id: "job-1",
      companyId: "custom",
      company: "示例科技",
      title: "AI 平台工程师",
      location: "北京市",
      category: "技术",
      department: "平台研发",
      updatedAt: "2026-11-01T00:00:00.000Z",
      description: "负责 AI 平台建设",
      requirement: "熟悉 JavaScript 和大模型",
      url: "https://jobs.example.com/job-1",
    },
    requiredSkills: ["JS", "大模型"],
    minYears: 4,
    salaryMinK: 30,
    salaryMaxK: 50,
    source: "fixture",
  };
}

function makeProfile(): ResumeEvaluationProfile {
  return {
    resumeId: "resume-1",
    skills: ["JavaScript", "LLM"],
    yearsExperience: 5,
    expectedSalaryMinK: 40,
    expectedSalaryMaxK: 60,
    preferredLocations: ["北京"],
    summary: "五年平台开发经验",
    evidence: ["负责过平台项目"],
  };
}

function makeFile(): ResumeFile {
  return {
    id: "resume-1",
    name: "平台工程师_示例简历.pdf",
    path: "仿真简历库/平台工程师_示例简历.pdf",
    year: "2026",
    kind: "pdf",
    size: 1024,
    sha256: "abc123",
    key: "eval/resume-1",
    contentType: "application/pdf",
    uploadedAt: "2026-11-02T00:00:00.000Z",
    source: "upload",
  };
}

function makeReport(id = "report-1"): MatchReport {
  const job = makeJob();
  return createMatchReport(job, jobEvaluationId(job.job), makeFile(), makeProfile(), "target-1", NOW, id);
}

function makeCustomization(
  reportId = "report-1",
  updatedAt = "2026-11-28T11:00:00.000Z",
): ReportCustomization {
  return {
    reportId,
    summary: "人工核对后针对性修改。",
    items: [
      { id: "item-1", text: "补充平台项目证据", checked: false },
      { id: "item-2", text: "核对岗位地点", checked: true },
    ],
    notes: "仅写入真实经历。",
    updatedAt,
  };
}

function stateWithReport(report: MatchReport): ReportState {
  return { version: 1, reports: [report], customizations: {} };
}

describe("createMatchReport", () => {
  it("deeply snapshots job, file, profile, and all nested arrays", () => {
    const job = makeJob();
    const file = makeFile();
    const profile = makeProfile();
    const expectedJob = structuredClone(job);
    const expectedFile = structuredClone(file);
    const expectedProfile = structuredClone(profile);

    const report = createMatchReport(job, "external-job-id", file, profile, null, NOW, "report-1");

    job.job.title = "已修改岗位";
    job.job.department = "已修改部门";
    job.requiredSkills[0] = "Python";
    job.requiredSkills.push("RAG");
    job.minYears = 20;
    file.name = "已修改简历.pdf";
    profile.skills[0] = "Go";
    profile.preferredLocations.push("上海");
    profile.evidence[0] = "已修改证据";

    expect(report).toMatchObject({
      version: 1,
      id: "report-1",
      jobId: "external-job-id",
      resumeId: "resume-1",
      targetId: null,
      createdAt: NOW,
      algorithmVersion: "weighted-v1",
    });
    expect(report.jobSnapshot).toEqual(expectedJob);
    expect(report.resumeSnapshot.file).toEqual(expectedFile);
    expect(report.resumeSnapshot.profile).toEqual(expectedProfile);
    expect(report.jobSnapshot).not.toBe(job);
    expect(report.jobSnapshot.job).not.toBe(job.job);
    expect(report.resumeSnapshot.file).not.toBe(file);
    expect(report.resumeSnapshot.profile).not.toBe(profile);
    expect(report.resumeSnapshot.profile.skills).not.toBe(profile.skills);
    expect(report.result.total).toBe(100);
  });

  it("uses only supplied IDs/time and is deterministic for identical inputs", () => {
    const first = makeReport();
    const second = makeReport();
    expect(second).toEqual(first);
    expect(first.createdAt).toBe(NOW);
    expect(first.targetId).toBe("target-1");
  });
});

describe("report state operations", () => {
  it("exports the storage defaults and finds reports by ID", () => {
    expect(REPORT_STORAGE_KEY).toEqual(expect.any(String));
    expect(REPORT_STORAGE_KEY.length).toBeGreaterThan(0);
    expect(EMPTY_REPORT_STATE).toEqual({ version: 1, reports: [], customizations: {} });
    const report = makeReport();
    const state = stateWithReport(report);
    expect(getReport(state, "report-1")).toBe(report);
    expect(getReport(state, "missing")).toBeNull();
  });

  it("appends new reports immutably and never replaces an existing ID", () => {
    const first = makeReport("report-1");
    const other = makeReport("report-2");
    const empty: ReportState = { version: 1, reports: [], customizations: {} };
    const withFirst = upsertReport(empty, first);
    const withOther = upsertReport(withFirst, other);

    expect(empty.reports).toEqual([]);
    expect(withFirst.reports.map(report => report.id)).toEqual(["report-1"]);
    expect(withOther.reports.map(report => report.id)).toEqual(["report-2", "report-1"]);

    const replacement = { ...first, createdAt: "2026-11-29T00:00:00.000Z" };
    const preserved = upsertReport(withOther, replacement);
    expect(preserved).toBe(withOther);
    expect(preserved.reports.map(report => report.id)).toEqual(["report-2", "report-1"]);
    expect(getReport(preserved, "report-1")?.createdAt).toBe(NOW);
    expect(getReport(withOther, "report-1")?.createdAt).toBe(NOW);
  });

  it("clones a newly appended report so later input mutations cannot leak in", () => {
    const report = makeReport();
    const state = upsertReport(EMPTY_REPORT_STATE, report);

    report.jobSnapshot.job.title = "外部后续修改";
    report.result.gaps.push("外部后续修改");
    expect(getReport(state, report.id)?.jobSnapshot.job.title).toBe("AI 平台工程师");
    expect(getReport(state, report.id)?.result.gaps).toEqual([]);
    expect(EMPTY_REPORT_STATE.reports).toEqual([]);
  });

  it("updates customization without changing the report snapshot or previous state", () => {
    const report = makeReport();
    const initial = stateWithReport(report);
    const snapshotBefore = JSON.stringify(report);
    const customization = makeCustomization();
    const next = upsertCustomization(initial, customization);

    expect(initial.customizations).toEqual({});
    expect(next.reports).toBe(initial.reports);
    expect(next.customizations[report.id]).toEqual(customization);
    expect(next.customizations[report.id]).not.toBe(customization);

    customization.summary = "外部修改";
    customization.items[0].text = "外部修改";
    expect(next.customizations[report.id].summary).toBe("人工核对后针对性修改。");
    expect(next.customizations[report.id].items[0].text).toBe("补充平台项目证据");

    const edited: ReportCustomization = {
      ...next.customizations[report.id],
      summary: "第二次编辑",
      items: [{ id: "item-1", text: "已完成修改", checked: true }],
      notes: "新的备注",
      updatedAt: "2026-11-28T12:00:00.000Z",
    };
    const final = upsertCustomization(next, edited);
    expect(final.customizations[report.id]).toEqual(edited);
    expect(next.customizations[report.id].summary).toBe("人工核对后针对性修改。");
    expect(JSON.stringify(final.reports[0])).toBe(snapshotBefore);
    expect(JSON.stringify(report)).toBe(snapshotBefore);
  });
});

describe("generateCustomization", () => {
  it("is deterministic apart from caller-supplied reportId and updatedAt", () => {
    const result = makeReport().result;
    const anonymous = generateCustomization(result);
    const first = generateCustomization(result, "report-1", NOW);
    const second = generateCustomization(result, "report-1", NOW);
    const otherMetadata = generateCustomization(result, "report-2", "2026-11-29T00:00:00.000Z");

    expect(anonymous.reportId).toBe("");
    expect(anonymous.updatedAt).toBe("");
    expect(second).toEqual(first);
    expect({ ...first, reportId: "", updatedAt: "" }).toEqual(anonymous);
    expect(otherMetadata.summary).toBe(first.summary);
    expect(otherMetadata.items).toEqual(first.items);
    expect(otherMetadata.notes).toBe(first.notes);
    expect(first.summary).toContain("本地确定性规则");
    expect(first.summary).toContain("未使用 AI");
    expect(first.notes).toBe("");
  });

  it("always supplies at least one editable item, including for a full match", () => {
    const customization = generateCustomization(makeReport().result, "report-1", NOW);
    expect(customization.items.length).toBeGreaterThanOrEqual(1);
    expect(customization.items[0].text.trim().length).toBeGreaterThan(0);
    expect(customization.items[0].checked).toBe(false);
  });

  it("creates useful unchecked actions for every gap and insufficiency", () => {
    const report = createMatchReport(
      {
        ...makeJob(),
        requiredSkills: ["JS", "TS", "RAG", "AI"],
        minYears: null,
        salaryMinK: null,
        salaryMaxK: null,
      },
      "job-1",
      makeFile(),
      { ...makeProfile(), skills: ["JS"], preferredLocations: ["上海"] },
      null,
      NOW,
      "partial-report",
    );
    const customization = generateCustomization(report.result, report.id, NOW);
    expect(customization.items).toHaveLength(report.result.gaps.length + report.result.insufficient.length);
    expect(customization.items.length).toBeGreaterThan(1);
    expect(customization.items.every(item => item.text.trim().length > 0 && !item.checked)).toBe(true);
    expect(new Set(customization.items.map(item => item.id)).size).toBe(customization.items.length);
    expect(customization.items.some(item => item.text.includes("补齐评估信息"))).toBe(true);
    expect(customization.items.some(item => item.text.includes("针对性调整"))).toBe(true);
  });
});

describe("normalizeReportState", () => {
  it("skips malformed individual records while preserving all valid records", () => {
    const first = makeReport("report-1");
    const second = makeReport("report-2");
    const firstCustomization = makeCustomization("report-1");
    const secondCustomization = makeCustomization("report-2");
    const invalidScore = {
      ...makeReport("bad-score"),
      result: { ...makeReport("bad-score").result, total: 101 },
    };
    const invalidSnapshot = {
      ...makeReport("bad-snapshot"),
      jobSnapshot: { ...makeJob(), requiredSkills: [42] },
    };
    const raw = {
      version: 1,
      reports: [first, null, invalidScore, invalidSnapshot, second, "bad"],
      customizations: {
        "report-1": firstCustomization,
        "report-2": secondCustomization,
        "bad-summary": { ...makeCustomization("bad-summary"), summary: 42 },
        "bad-item": { ...makeCustomization("bad-item"), items: [{ id: "x", text: "x" }] },
        "bad-key": { ...makeCustomization("different-id") },
        unrelated: null,
      },
    };

    const normalized = normalizeReportState(raw);
    expect(normalized.reports.map(report => report.id)).toEqual(["report-1", "report-2"]);
    expect(Object.keys(normalized.customizations).sort()).toEqual(["report-1", "report-2"]);
    expect(normalized.customizations["report-1"]).toEqual(firstCustomization);
    expect(normalized.reports[0]).toEqual(first);
  });

  it("round-trips valid first-round reports and customizations unchanged", () => {
    const state: ReportState = {
      version: 1,
      reports: [makeReport("report-1"), makeReport("report-2")],
      customizations: {
        "report-1": makeCustomization("report-1"),
        "report-2": makeCustomization("report-2"),
      },
    };
    const persisted = JSON.parse(JSON.stringify(state)) as unknown;

    expect(normalizeReportState(persisted)).toEqual(state);
  });

  it("rejects in-range tampering of totals, dimensions, evidence, and result arrays", () => {
    const tamper = (id: string, edit: (report: MatchReport) => void): MatchReport => {
      const report = makeReport(id);
      edit(report);
      return report;
    };
    const tampered = [
      tamper("total", report => {
        report.result.total = 99;
      }),
      tamper("score", report => {
        report.result.dimensions.skills.score = 49;
      }),
      tamper("status", report => {
        report.result.dimensions.skills.status = "unmet";
      }),
      tamper("evidence", report => {
        report.result.dimensions.skills.evidence = ["伪造但格式有效的证据"];
      }),
      tamper("satisfied", report => {
        report.result.satisfied.push("伪造的满足项");
      }),
      tamper("gaps", report => {
        report.result.gaps.push("伪造的差距项");
      }),
      tamper("insufficient", report => {
        report.result.insufficient.push("伪造的信息不足项");
      }),
    ];

    for (const report of tampered) {
      expect(normalizeReportState({ version: 1, reports: [report], customizations: {} }).reports).toEqual([]);
    }
  });

  it("rejects empty or incoherent report, job, file, and profile IDs", () => {
    const fileMismatch = makeReport("file-mismatch");
    const profileMismatch = makeReport("profile-mismatch");
    const invalid: MatchReport[] = [
      { ...makeReport("empty-report-id"), id: "   " },
      { ...makeReport("empty-job-id"), jobId: "" },
      { ...makeReport("empty-resume-id"), resumeId: "" },
      { ...makeReport("job-mismatch"), jobId: "job-1" },
      { ...makeReport("resume-mismatch"), resumeId: "resume-2" },
      {
        ...fileMismatch,
        resumeSnapshot: {
          ...fileMismatch.resumeSnapshot,
          file: { ...fileMismatch.resumeSnapshot.file, id: "resume-2" },
        },
      },
      {
        ...profileMismatch,
        resumeSnapshot: {
          ...profileMismatch.resumeSnapshot,
          profile: { ...profileMismatch.resumeSnapshot.profile, resumeId: "resume-2" },
        },
      },
    ];

    expect(normalizeReportState({ version: 1, reports: invalid, customizations: {} }).reports).toEqual([]);
  });

  it("rejects duplicate report IDs without replacing the first valid snapshot", () => {
    const first = makeReport("duplicate");
    const duplicate = {
      ...makeReport("other"),
      id: first.id,
      createdAt: "2026-11-29T00:00:00.000Z",
    };
    const unique = makeReport("unique");

    const normalized = normalizeReportState({
      version: 1,
      reports: [first, duplicate, unique],
      customizations: {},
    });
    expect(normalized.reports.map(report => report.id)).toEqual(["duplicate", "unique"]);
    expect(normalized.reports[0]).toEqual(first);
    expect(normalized.reports[0].createdAt).toBe(NOW);
  });

  it("deeply detaches normalized values from the parsed input", () => {
    const report = makeReport();
    const customization = makeCustomization();
    const raw = {
      version: 1,
      reports: [report],
      customizations: { [report.id]: customization },
    };
    const normalized = normalizeReportState(raw);
    report.jobSnapshot.job.title = "输入后续修改";
    report.resumeSnapshot.profile.skills.push("Python");
    report.result.dimensions.skills.evidence.push("输入后续修改");
    customization.items[0].text = "输入后续修改";

    expect(normalized.reports[0].jobSnapshot.job.title).toBe("AI 平台工程师");
    expect(normalized.reports[0].resumeSnapshot.profile.skills).toEqual(["JavaScript", "LLM"]);
    expect(normalized.reports[0].result.dimensions.skills.evidence).toHaveLength(1);
    expect(normalized.customizations[report.id].items[0].text).toBe("补充平台项目证据");
  });

  it("handles malformed roots and non-array collections without throwing", () => {
    for (const value of [null, undefined, [], {}, { version: 2 }, "bad", 42]) {
      expect(normalizeReportState(value)).toEqual({ version: 1, reports: [], customizations: {} });
    }
    expect(
      normalizeReportState({ version: 1, reports: {}, customizations: [] }),
    ).toEqual({ version: 1, reports: [], customizations: {} });
  });
});

describe("customizationMarkdown", () => {
  it("includes job, resume, times, scores, evidence, every checkbox, notes, and local notice", () => {
    const report = makeReport();
    const customization = makeCustomization();
    const markdown = customizationMarkdown(report, customization);

    expect(markdown).toContain("AI 平台工程师");
    expect(markdown).toContain("示例科技");
    expect(markdown).toContain("北京市");
    expect(markdown).toContain("平台工程师");
    expect(markdown).toContain("resume-1");
    expect(markdown).toContain(NOW);
    expect(markdown).toContain(customization.updatedAt);
    expect(markdown).toContain("总分：**100/100**");
    for (const dimension of Object.values(report.result.dimensions)) {
      expect(markdown).toContain(dimension.label);
      expect(markdown).toContain(`${dimension.score}/${dimension.weight}`);
      expect(markdown).toContain(dimension.evidence[0]);
    }
    expect(markdown).toContain(customization.summary);
    expect(markdown).toContain("- [ ] 补充平台项目证据");
    expect(markdown).toContain("- [x] 核对岗位地点");
    expect(markdown).toContain(customization.notes);
    expect(markdown).toContain("本地确定性规则");
    expect(markdown).toContain("未调用 AI");
    expect(customizationMarkdown(report, customization)).toBe(markdown);
  });

  it("escapes raw HTML and active Markdown, flattens inline breaks, and preserves note lines", () => {
    const job = makeJob();
    job.job.title = "AI <Lead> & R&D";
    job.job.company = "<script>alert(1)</script>";
    const file = { ...makeFile(), name: "resume_[final].pdf" };
    const report = createMatchReport(job, "job-1", file, makeProfile(), null, NOW, "report-1");
    const customization: ReportCustomization = {
      reportId: report.id,
      summary: "本地摘要 <b>不安全</b>",
      items: [
        { id: "1", text: "完善 [RAG] <script>", checked: false },
        { id: "2", text: "已核对 **经验**", checked: true },
      ],
      notes: "第一行 <i>备注</i>\n第二行 [链接](javascript:alert(1))",
      updatedAt: NOW,
    };
    const before = JSON.stringify({ report, customization });
    const markdown = customizationMarkdown(report, customization);

    expect(markdown).not.toMatch(/<\/?[a-z][^>]*>/i);
    expect(markdown).not.toContain("<script>");
    expect(markdown).toContain("&lt;script&gt;");
    expect(markdown).toContain("AI &lt;Lead&gt; &amp; R&amp;D");
    expect(markdown).toContain("完善 \\[RAG\\] &lt;script&gt;");
    expect(markdown).toContain("已核对 \\*\\*经验\\*\\*");
    expect(markdown).toContain("第一行 &lt;i&gt;备注&lt;/i&gt;  \n第二行");
    expect(markdown).toContain("\\[链接\\]\\(javascript:alert\\(1\\)\\)");
    expect(JSON.stringify({ report, customization })).toBe(before);
  });

  it("exports explicit empty states without manufacturing checklist items or notes", () => {
    const report = makeReport();
    const customization: ReportCustomization = {
      ...makeCustomization(),
      items: [],
      notes: "",
    };
    const markdown = customizationMarkdown(report, customization);
    expect(markdown).toContain("## 定制清单\n\n- 无");
    expect(markdown).toContain("## 备注\n\n无");
  });
});
