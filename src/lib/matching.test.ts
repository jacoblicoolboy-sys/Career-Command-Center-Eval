import { describe, expect, it } from "vitest";
import type { FollowUpTask, MatchReport, ResumeProfile } from "@contracts/careerFlow";
import type { OfficialJob } from "@contracts/jobs";
import { findFixtureJobById } from "@/data/jobFixtures";
import { findResumeProfile } from "@/data/resumeProfiles";
import {
  buildMatchReportMarkdown,
  createFollowUpDraftFromReport,
  createMatchReport,
  extractCities,
  isValidDateInput,
  parseExperienceYears,
  parseSalaryRange,
  tokensMatch,
  validateFollowUpDraft,
  markdownFileName,
} from "@/lib/matching";

const NOW = new Date("2026-11-28T08:00:00.000Z");

function makeJob(overrides: Partial<OfficialJob> = {}): OfficialJob {
  return {
    id: "job-test-01",
    companyId: "custom",
    company: "测试公司",
    title: "AI 产品经理",
    location: "北京",
    category: "产品",
    department: "AI 产品",
    description: "负责大模型应用产品规划与落地。",
    requirement: "3 年产品经验；熟悉 RAG、Prompt 与 Agent 编排。",
    url: "https://example.com/jobs/1",
    skills: ["AI", "产品经理", "RAG", "Prompt", "Agent 编排"],
    salaryRange: "25-40K",
    experienceYears: 3,
    source: "local-fixture",
    ...overrides,
  };
}

function makeResume(overrides: Partial<ResumeProfile> = {}): ResumeProfile {
  return {
    resumeId: "resume-test",
    name: "测试简历",
    fileName: "test.pdf",
    year: "2026",
    skills: ["大模型", "产品经理", "知识库", "提示词", "智能体"],
    experienceYears: 5,
    expectedSalary: "20-30K",
    preferredLocations: ["北京", "远程"],
    summary: "AI 产品经验。",
    highlights: [],
    source: "eval-simulation",
    ...overrides,
  };
}

describe("确定性匹配引擎", () => {
  it("相同输入得到完全相同的评分与依据", () => {
    const job = findFixtureJobById("job-tencent-01")!;
    const resume = findResumeProfile("resume-005")!;
    const first = createMatchReport(job, resume, { now: NOW });
    const second = createMatchReport(job, resume, { now: NOW });
    expect(first.id).toBe(second.id);
    expect(first.score).toBe(second.score);
    expect(first.dimensions).toEqual(second.dimensions);
    expect(first.satisfied).toEqual(second.satisfied);
    expect(first.unmet).toEqual(second.unmet);
    expect(first.insufficient).toEqual(second.insufficient);
    expect(first.engine).toBe("deterministic-local-rules-v1");
  });

  it("总分 0～100，权重固定为 50/20/15/15", () => {
    const report = createMatchReport(makeJob(), makeResume(), { now: NOW });
    expect(report.score).toBeGreaterThanOrEqual(0);
    expect(report.score).toBeLessThanOrEqual(100);
    expect(report.dimensions.map(item => item.weight)).toEqual([50, 20, 15, 15]);
    for (const dimension of report.dimensions) {
      expect(Number.isFinite(dimension.score)).toBe(true);
      expect(dimension.score).toBeGreaterThanOrEqual(0);
      expect(dimension.score).toBeLessThanOrEqual(100);
    }
  });

  it("更换岗位或简历后评分会合理变化", () => {
    const aiJob = findFixtureJobById("job-tencent-01")!;
    const contentJob = findFixtureJobById("job-xiaohongshu-01")!;
    const aiResume = findResumeProfile("resume-005")!;
    const bankResume = findResumeProfile("resume-008")!;
    const base = createMatchReport(aiJob, aiResume, { now: NOW });
    const changedJob = createMatchReport(contentJob, aiResume, { now: NOW });
    const changedResume = createMatchReport(aiJob, bankResume, { now: NOW });
    expect(changedJob.score).not.toBe(base.score);
    expect(changedResume.score).not.toBe(base.score);
    expect(changedJob.jobId).toBe(contentJob.id);
    expect(changedResume.resumeId).toBe("resume-008");
  });

  it("处理技能同义词、大小写和重复关键词", () => {
    expect(tokensMatch("AI", "大模型")).toBe(true);
    expect(tokensMatch("RAG", "知识库")).toBe(true);
    expect(tokensMatch("Agent 编排", "智能体")).toBe(true);
    expect(tokensMatch("Prompt", "提示词")).toBe(true);
    const report = createMatchReport(
      makeJob({ skills: ["AI", "ai", "AI ", "RAG", "Agent 编排", "Prompt"] }),
      makeResume({ skills: ["大模型", "知识库", "智能体", "提示词"] }),
      { now: NOW },
    );
    const skills = report.dimensions.find(item => item.key === "skills")!;
    expect(skills.score).toBe(100);
    expect(skills.status).toBe("matched");
  });

  it("岗位技能缺失时不按完全匹配：技能维度 50 分且标记信息不足", () => {
    const report = createMatchReport(
      makeJob({ skills: [], title: "综合管理", department: "综合事务", description: "负责日常沟通。", requirement: "沟通能力。" }),
      makeResume(),
      { now: NOW },
    );
    const skills = report.dimensions.find(item => item.key === "skills")!;
    expect(skills.status).toBe("insufficient");
    expect(skills.score).toBe(50);
    expect(report.insufficient.some(item => item.includes("技能"))).toBe(true);
  });

  it("简历技能为空时技能为 0 分且标记信息不足", () => {
    const report = createMatchReport(makeJob(), makeResume({ skills: [] }), { now: NOW });
    const skills = report.dimensions.find(item => item.key === "skills")!;
    expect(skills.score).toBe(0);
    expect(skills.status).toBe("insufficient");
    expect(report.insufficient.some(item => item.includes("简历技能"))).toBe(true);
  });

  it("无薪资、无地点、无经验时标记信息不足，不当作完全匹配", () => {
    const report = createMatchReport(
      makeJob({
        salaryRange: undefined,
        experienceYears: undefined,
        location: "未知（待补充）",
        requirement: "负责产品工作。",
      }),
      makeResume({ expectedSalary: "面议", preferredLocations: [], experienceYears: null }),
      { now: NOW },
    );
    for (const key of ["salary", "location", "experience"] as const) {
      const dimension = report.dimensions.find(item => item.key === key)!;
      expect(dimension.status).toBe("insufficient");
      expect(dimension.score).toBe(50);
    }
    expect(report.score).toBeLessThan(100);
    expect(Number.isFinite(report.score)).toBe(true);
  });

  it("薪资区间有重叠时匹配，期望下限高于岗位上限时按差距扣分", () => {
    const overlap = createMatchReport(
      makeJob({ salaryRange: "25-40K" }),
      makeResume({ expectedSalary: "20-30K" }),
      { now: NOW },
    );
    expect(overlap.dimensions.find(item => item.key === "salary")?.status).toBe("matched");

    const gap = createMatchReport(
      makeJob({ salaryRange: "20-25K" }),
      makeResume({ expectedSalary: "35-45K" }),
      { now: NOW },
    );
    const salary = gap.dimensions.find(item => item.key === "salary")!;
    expect(salary.status).toBe("partial");
    expect(salary.score).toBeGreaterThan(0);
    expect(salary.score).toBeLessThan(100);
  });

  it("地点相同或包含远程时匹配，否则未满足", () => {
    const matched = createMatchReport(makeJob({ location: "北京" }), makeResume(), { now: NOW });
    expect(matched.dimensions.find(item => item.key === "location")?.status).toBe("matched");

    const remote = createMatchReport(
      makeJob({ location: "深圳" }),
      makeResume({ preferredLocations: ["远程"] }),
      { now: NOW },
    );
    expect(remote.dimensions.find(item => item.key === "location")?.status).toBe("matched");

    const mismatch = createMatchReport(
      makeJob({ location: "深圳" }),
      makeResume({ preferredLocations: ["北京"] }),
      { now: NOW },
    );
    expect(mismatch.dimensions.find(item => item.key === "location")?.status).toBe("unmatched");
  });

  it("极端空数据不产生 NaN、负分、超过 100 分或异常", () => {
    const emptyResume = makeResume({
      skills: [],
      experienceYears: null,
      expectedSalary: null,
      preferredLocations: [],
      summary: "",
    });
    const emptyJob = makeJob({
      skills: [],
      salaryRange: undefined,
      experienceYears: undefined,
      location: "",
      description: "",
      requirement: "",
    });
    const report = createMatchReport(emptyJob, emptyResume, { now: NOW });
    expect(Number.isFinite(report.score)).toBe(true);
    expect(report.score).toBeGreaterThanOrEqual(0);
    expect(report.score).toBeLessThanOrEqual(100);
    expect(report.dimensions).toHaveLength(4);
    expect(() => buildMatchReportMarkdown(report)).not.toThrow();
  });

  it("保存快照：修改原始岗位/简历后报告不静默改变", () => {
    const job = makeJob();
    const resume = makeResume();
    const report = createMatchReport(job, resume, { now: NOW });
    const originalScore = report.score;
    const originalTitle = report.jobSnapshot.title;

    job.title = "被改掉的标题";
    job.skills?.push("新增技能");
    resume.skills.push("新增简历技能");
    resume.expectedSalary = "99-100K";

    expect(report.jobSnapshot.title).toBe(originalTitle);
    expect(report.jobSnapshot.skills).not.toContain("新增技能");
    expect(report.resumeSnapshot.skills).not.toContain("新增简历技能");
    expect(report.resumeSnapshot.expectedSalary).toBe("20-30K");
    expect(report.score).toBe(originalScore);
  });

  it("生成可勾选、可编辑的定制事项和摘要", () => {
    const report = createMatchReport(
      makeJob({ skills: ["AI", "产品经理", "不存在的技能"], salaryRange: "20-25K", location: "深圳" }),
      makeResume({ expectedSalary: "35-45K", preferredLocations: ["北京"] }),
      { now: NOW },
    );
    expect(report.customization.items.length).toBeGreaterThan(0);
    expect(report.customization.items.every(item => item.source === "gap")).toBe(true);
    expect(report.customization.summary).toContain(report.jobSnapshot.title);

    const edited = {
      ...report,
      customization: {
        ...report.customization,
        summary: "改过的摘要",
        items: report.customization.items.map(item => ({ ...item, done: true })),
        updatedAt: "2026-11-29T00:00:00.000Z",
      },
    };
    expect(edited.score).toBe(report.score);
    expect(edited.jobSnapshot).toEqual(report.jobSnapshot);
    expect(edited.resumeSnapshot).toEqual(report.resumeSnapshot);
  });

  it("Markdown 导出包含岗位、简历、生成时间、匹配摘要、定制事项和补充说明", () => {
    const report = createMatchReport(makeJob(), makeResume(), { now: NOW });
    const markdown = buildMatchReportMarkdown(report);
    expect(markdown).toContain("简历定制说明");
    expect(markdown).toContain(report.jobSnapshot.title);
    expect(markdown).toContain(report.jobSnapshot.company);
    expect(markdown).toContain(report.resumeSnapshot.name);
    expect(markdown).toContain(report.createdAt);
    expect(markdown).toContain(`匹配总分：${report.score}/100`);
    expect(markdown).toContain("## 匹配摘要");
    expect(markdown).toContain("## 定制事项");
    expect(markdown).toContain("## 补充说明");
    expect(markdown).toContain("不跨设备同步");
    expect(markdownFileName(report)).toMatch(/^匹配定制-.+\.md$/);
  });

  it("Markdown 处理特殊字符、换行、空字段和空定制事项", () => {
    const report = createMatchReport(
      makeJob({
        company: "A|B 公司",
        title: "产品经理\n副标题",
        location: "",
        salaryRange: undefined,
      }),
      makeResume({ name: "简历|版本", summary: "" }),
      { now: NOW },
    );
    const withCustomization: MatchReport = {
      ...report,
      customization: {
        summary: "第一行\n第二行 | 竖线",
        items: [
          { id: "i1", text: "补充 A|B 证据\n并量化", done: true, source: "manual" },
          { id: "i2", text: "   ", done: false, source: "manual" },
        ],
        updatedAt: NOW.toISOString(),
      },
    };
    const markdown = buildMatchReportMarkdown(withCustomization);
    expect(markdown).toContain("- 地点：未知");
    expect(markdown).toContain("- 薪资：未知");
    expect(markdown).toContain("第一行\n第二行 | 竖线");
    expect(markdown).toContain("- [x] 补充 A\\|B 证据 并量化");
    expect(markdown).not.toContain("- [ ]   ");
    expect(markdown).toContain("A\\|B 公司");
    expect(markdown).toContain("简历\\|版本");
  });

  it("跟进草稿与校验：必填、非法日期、重复创建", () => {
    const report = createMatchReport(makeJob(), makeResume(), { now: NOW });
    const draft = createFollowUpDraftFromReport(report, NOW);
    expect(draft.title).toContain(report.jobSnapshot.company);
    expect(isValidDateInput(draft.dueDate)).toBe(true);
    expect(validateFollowUpDraft(draft, { reportId: report.id, existing: [] })).toBe("");

    expect(validateFollowUpDraft({ ...draft, title: "" }, { existing: [] })).toContain("标题");
    expect(validateFollowUpDraft({ ...draft, dueDate: "2026-02-31" }, { existing: [] })).toContain("日期");
    expect(validateFollowUpDraft({ ...draft, dueDate: "" }, { existing: [] })).toContain("日期");

    const existing: FollowUpTask = {
      id: "fu-1",
      ...draft,
      jobId: report.jobId,
      resumeId: report.resumeId,
      reportId: report.id,
      done: false,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    };
    expect(
      validateFollowUpDraft(draft, { reportId: report.id, existing: [existing] }),
    ).toContain("已存在");
    expect(
      validateFollowUpDraft(draft, { reportId: report.id, existing: [existing], editingId: "fu-1" }),
    ).toBe("");
  });

  it("解析辅助函数对缺失/异常输入返回 null 或空数组", () => {
    expect(parseExperienceYears("3-5年")).toBe(3);
    expect(parseExperienceYears("经验不限")).toBeNull();
    expect(parseExperienceYears("")).toBeNull();
    expect(parseSalaryRange("25-45K")).toMatchObject({ min: 25, max: 45 });
    expect(parseSalaryRange("面议")).toBeNull();
    expect(parseSalaryRange("")).toBeNull();
    expect(extractCities("北京 / 上海")).toEqual(["北京", "上海"]);
    expect(extractCities("未知")).toEqual([]);
    expect(tokensMatch("", "AI")).toBe(false);
  });
});
