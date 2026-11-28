import { describe, expect, it } from "vitest";
import {
  calculateMatch,
  canonicalSkill,
  createMatchReport,
  parseSalaryRange,
  reportToMarkdown,
} from "./careerMatch";
import { makeJob, makeResume } from "@/test/careerFlowFixtures";

describe("deterministic matching", () => {
  it("uses 50/20/15/15 weights and gives 100 for equivalent complete inputs", () => {
    const result = calculateMatch(makeJob(), makeResume());
    expect(result.score).toBe(100);
    expect(result.dimensions.map(item => [item.key, item.weight, item.score, item.weightedScore])).toEqual([
      ["skills", 50, 100, 50],
      ["experience", 20, 100, 20],
      ["salary", 15, 100, 15],
      ["location", 15, 100, 15],
    ]);
    expect(calculateMatch(makeJob(), makeResume())).toEqual(result);
  });

  it("calculates partial gaps without negative or out-of-range scores", () => {
    const job = makeJob({
      skills: ["AI产品", "RAG", "SQL", "Python"],
      experienceYears: 5,
      salary: { min: 10, max: 12, currency: "CNY", period: "month" },
      location: "上海",
    });
    const resume = makeResume({
      experienceYears: 3,
      expectedSalary: { min: 20, max: 25, currency: "CNY", period: "month" },
      preferredLocations: ["北京"],
    });
    const result = calculateMatch(job, resume);
    expect(result.dimensions.map(item => item.score)).toEqual([75, 60, 60, 0]);
    expect(result.score).toBe(59);
    expect(result.evidence.filter(item => item.status === "missing").length).toBeGreaterThanOrEqual(4);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it("treats missing experience, salary and location as unknown neutral evidence, not full matches", () => {
    const result = calculateMatch(
      makeJob({ experienceYears: null, salary: null, location: "地点见官网" }),
      makeResume({ expectedSalary: null, preferredLocations: [] }),
    );
    expect(result.dimensions.find(item => item.key === "experience")?.score).toBe(50);
    expect(result.dimensions.find(item => item.key === "salary")?.score).toBe(50);
    expect(result.dimensions.find(item => item.key === "location")?.score).toBe(50);
    expect(result.score).toBe(75);
    expect(result.evidence.filter(item => item.status === "unknown").map(item => item.dimension)).toEqual([
      "experience",
      "salary",
      "location",
    ]);
    expect(result.summary).toContain("信息不足");
  });

  it("handles empty skills and empty resume skills without NaN or treating them as satisfied", () => {
    const noRequirements = calculateMatch(makeJob({ skills: [] }), makeResume({ skills: [] }));
    expect(noRequirements.dimensions[0].score).toBe(50);
    expect(noRequirements.dimensions[0].status).toBe("unknown");
    expect(Number.isFinite(noRequirements.score)).toBe(true);

    const noResumeSkills = calculateMatch(makeJob(), makeResume({ skills: [] }));
    expect(noResumeSkills.dimensions[0].score).toBe(50);
    expect(noResumeSkills.evidence.filter(item => item.dimension === "skills").every(item => item.status === "unknown")).toBe(true);
  });

  it("normalizes synonyms, case, whitespace and duplicate required skills", () => {
    expect(canonicalSkill("Product Manager")).toBe("产品经理");
    expect(canonicalSkill("A/B 测试")).toBe("AB实验");
    expect(canonicalSkill("LLM")).toBe("大模型");
    const job = makeJob({ skills: ["RAG", "rag", "检索增强生成", "SQL", "sql", "", "AI 产品经理"] });
    const resume = makeResume({ skills: ["检索增强生成", "SQL", "AI产品"] });
    const result = calculateMatch(job, resume);
    expect(result.dimensions[0].summary).toContain("3/3");
    expect(result.dimensions[0].score).toBe(100);
  });

  it("survives malformed numeric fields and missing strings", () => {
    const job = makeJob({
      skills: ["", null, 42] as unknown as string[],
      experienceYears: Number.NaN,
      salary: { min: -1, max: Number.NaN, currency: "CNY", period: "month" },
      location: "",
    });
    const resume = makeResume({
      skills: [undefined, {}] as unknown as string[],
      experienceYears: Number.POSITIVE_INFINITY,
      expectedSalary: { min: 8, max: 4 } as never,
      preferredLocations: [],
    });
    const result = calculateMatch(job, resume);
    expect(Number.isFinite(result.score)).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.dimensions.every(item => Number.isFinite(item.score) && Number.isFinite(item.weightedScore))).toBe(true);
  });

  it("parses only explicit comparable salary ranges", () => {
    expect(parseSalaryRange("15-25K")?.min).toBe(15);
    expect(parseSalaryRange("20K–30K·14薪")?.max).toBe(30);
    expect(parseSalaryRange("15,000-25,000元/月")?.min).toBe(15);
    expect(parseSalaryRange("30-40万/年")).toBeNull();
    expect(parseSalaryRange("面议")).toBeNull();
    expect(parseSalaryRange("")).toBeNull();
    expect(parseSalaryRange("15-25")).toBeNull();
  });
});

describe("report snapshots and export", () => {
  it("does not change historical report data when source job or resume objects change", () => {
    const job = makeJob();
    const resume = makeResume();
    const report = createMatchReport(job, resume, { id: "report-fixed", generatedAt: "2026-11-28T08:00:00.000Z" });
    job.company = "后来修改的公司";
    job.title = "后来修改的岗位";
    job.skills.push("后来新增技能");
    resume.skills.push("Python");
    resume.expectedSalary = { min: 1, max: 2, currency: "CNY", period: "month" };

    expect(report.id).toBe("report-fixed");
    expect(report.job.company).toBe("评测公司");
    expect(report.job.title).toBe("AI 产品经理");
    expect(report.job.skills).toEqual(["AI产品", "RAG", "SQL"]);
    expect(report.resume.skills).toEqual(["AI 产品经理", "检索增强生成", "sql", "SQL", ""]);
    expect(report.score).toBe(100);
  });

  it("escapes special Markdown from current edits and handles empty editable fields", () => {
    const report = createMatchReport(makeJob(), makeResume(), { id: "report-markdown-special" });
    report.customizations[0].checked = true;
    report.customizations[0].text = "第一行\n# 不是标题 *重点* [链接](https://example.invalid)";
    report.customSummary = "";
    report.supplement = "补充第一行\n- 不是列表\n> 不是引用";
    const markdown = reportToMarkdown(report);

    expect(markdown).toContain("- [x] 第一行<br>\\# 不是标题 \\*重点\\* \\[链接\\](https://example.invalid)");
    expect(markdown).toContain("## 定制摘要\n\n未填写");
    expect(markdown).toContain("补充第一行\n\\- 不是列表\n\\> 不是引用");
    expect(markdown).not.toContain("\n# 不是标题");
    expect(markdown).not.toContain("\n- 不是列表");
  });

  it("exports required job, resume, time, summary, customization and supplement fields", () => {
    const report = createMatchReport(makeJob(), makeResume(), {
      id: "report-export",
      generatedAt: "2026-11-28T08:00:00.000Z",
    });
    report.customSummary = "可编辑的定制摘要";
    report.supplement = "补充说明：先核实岗位地点。";
    report.customizations[0].checked = true;
    report.customizations[0].text = "可编辑事项文本";
    const markdown = reportToMarkdown(report);

    expect(markdown).toContain("评测公司 · AI 产品经理");
    expect(markdown).toContain("评测简历.pdf");
    expect(markdown).toContain("2026-11-28T08:00:00.000Z");
    expect(markdown).toContain("匹配总分：100/100");
    expect(markdown).toContain("## 匹配摘要");
    expect(markdown).toContain("## 已满足项");
    expect(markdown).toContain("## 未满足项");
    expect(markdown).toContain("## 信息不足项");
    expect(markdown).toContain("可编辑的定制摘要");
    expect(markdown).toContain("补充说明：先核实岗位地点。");
    expect(markdown).toContain("可编辑事项文本");
    expect(markdown).toMatch(/- \[x\] 可编辑事项文本/);
    expect(markdown).toContain("不是大模型分析");
  });
});
