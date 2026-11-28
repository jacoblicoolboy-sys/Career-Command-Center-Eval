import { describe, expect, it } from "vitest";
import {
  buildFixtureJobs,
  buildFixtureSearchResult,
  careerJobId,
  findJobById,
  normalizeJob,
} from "./jobFixtures";
import { createMatchReport } from "./careerMatch";
import { makeJob, makeResume } from "@/test/careerFlowFixtures";

describe("job fixtures and IDs", () => {
  it("provides three clearly marked, stable fixtures per company without real job links", () => {
    const jobs = buildFixtureJobs("不存在的评测公司");
    expect(jobs).toHaveLength(3);
    expect(new Set(jobs.map(job => job.id)).size).toBe(3);
    expect(jobs.every(job => job.source === "fixture" && job.description.includes("本地评测 fixture"))).toBe(true);
    expect(jobs.every(job => job.url.includes("example.invalid"))).toBe(true);
    expect(buildFixtureJobs("不存在的评测公司").map(job => job.id)).toEqual(jobs.map(job => job.id));

    const other = buildFixtureJobs("另一家评测公司");
    expect(other.map(job => job.id).some(id => jobs.some(job => job.id === id))).toBe(false);
    const result = buildFixtureSearchResult("不存在的评测公司", "产品经理");
    expect(result.source).toBe("fixture");
    expect(result.notice).toContain("不代表该公司正在招聘");
  });

  it("prefixes live IDs by company and keeps normalized IDs stable", () => {
    const live = makeJob({ id: "12345", companyId: "tencent", source: "official" });
    expect(careerJobId(live)).toBe("official:tencent:12345");
    expect(normalizeJob(live).id).toBe("official:tencent:12345");
    expect(normalizeJob(normalizeJob(live)).id).toBe("official:tencent:12345");
  });

  it("extracts only known skills from existing live JD text when no skill array is supplied", () => {
    const job = normalizeJob(makeJob({
      title: "产品经理",
      skills: [],
      description: "负责 RAG 知识库与 Agent 编排，使用 SQL 分析效果。",
      requirement: "熟悉 A/B 测试和 Prompt；未列出的技术栈不作推断。",
    }));
    expect(job.skills).toContain("RAG");
    expect(job.skills).toContain("Agent编排");
    expect(job.skills).toContain("SQL");
    expect(job.skills).toContain("Prompt");
    expect(job.skills).not.toContain("Python");
  });

  it("can resolve a job from a report snapshot after the cache is cleared", () => {
    const job = normalizeJob(makeJob());
    const report = createMatchReport(job, makeResume(), { id: "report-1" });
    expect(findJobById(job.id, [], [report])?.company).toBe("评测公司");
    expect(findJobById("missing", [], [])).toBeUndefined();
  });
});
