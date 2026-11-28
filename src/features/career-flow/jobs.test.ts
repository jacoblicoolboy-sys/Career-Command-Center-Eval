import { describe, expect, it } from "vitest";
import { RESUME_FILES } from "@contracts/resumes";
import type { OfficialJob } from "@contracts/jobs";
import { evaluationFromOfficialJob, fixtureForCompany, fixturesForCompany, JOB_FIXTURES, jobEvaluationId, resolveEvaluationJob, saveEvaluationJob } from "./jobs";
import { RESUME_PROFILES, resolveResume } from "./resumeProfiles";

const liveJob: OfficialJob = { id: "job-7", companyId: "custom", company: "示例公司", title: "AI 产品经理", location: "北京市", category: "产品", description: "负责大模型与 RAG 产品，使用 SQL。", requirement: "3 年以上经验，20-30K，熟悉 Agent。", url: "https://example.com/jobs/7" };

describe("job and resume associations", () => {
  it("keeps fixtures explicit, deterministic and structurally consistent", () => {
    expect(JOB_FIXTURES.length).toBeGreaterThanOrEqual(5);
    expect(fixtureForCompany("腾讯").job.id).toBe("fixture-tencent-ai-product");
    expect(fixtureForCompany("尚不存在公司").job.id).toBe(fixtureForCompany("尚不存在公司").job.id);
    expect(fixturesForCompany("尚不存在公司")[0].source).toBe("fixture");
    expect(resolveEvaluationJob("missing-job")).toBeNull();
    for (const item of JOB_FIXTURES) expect(item.job.description).toContain("不是实时或真实在招岗位");
  });

  it("derives conservative live-job metadata without inventing missing fields", () => {
    const evaluated = evaluationFromOfficialJob(liveJob);
    expect(evaluated.requiredSkills).toEqual(expect.arrayContaining(["AI", "大模型", "RAG", "SQL", "Agent"]));
    expect(evaluated.minYears).toBe(3);
    expect(evaluated.salaryMinK).toBe(20);
    expect(evaluated.salaryMaxK).toBe(30);
    expect(evaluationFromOfficialJob({ ...liveJob, title: "产品经理", description: "", requirement: "" }).requiredSkills).toEqual([]);
    expect(evaluationFromOfficialJob({ ...liveJob, title: "产品运营", description: "Analyze retail detail and storage workflows.", requirement: "" }).requiredSkills).toEqual([]);
  });

  it("persists a live snapshot by stable ID and reports unavailable storage", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    const saved = saveEvaluationJob(liveJob, storage);
    expect(saved.warning).toBe("");
    expect(resolveEvaluationJob(saved.jobId, storage)?.job).toEqual(liveJob);
    expect(jobEvaluationId(liveJob)).not.toBe(liveJob.id);
    const failed = saveEvaluationJob(liveJob, { getItem: () => null, setItem: () => { throw new Error("quota"); } });
    expect(failed.warning).toContain("写入失败");
  });

  it("persists generated custom fixtures with their fixture identity", () => {
    const generated = fixtureForCompany("目录外自定义公司");
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    const saved = saveEvaluationJob(generated.job, storage);
    expect(saved.warning).toBe("");
    const restored = resolveEvaluationJob(saved.jobId, storage);
    expect(restored?.source).toBe("fixture");
    expect(restored?.job.company).toBe("目录外自定义公司");
    expect(restored?.requiredSkills).toEqual(generated.requiredSkills);
  });

  it("has one evaluation profile for each canonical resume and no altered file metadata", () => {
    expect(RESUME_FILES).toHaveLength(8);
    expect(Object.keys(RESUME_PROFILES).sort()).toEqual(RESUME_FILES.map(file => file.id).sort());
    for (const file of RESUME_FILES) {
      const resolved = resolveResume(file.id);
      expect(resolved?.file).toBe(file);
      expect(resolved?.profile.resumeId).toBe(file.id);
    }
    expect(resolveResume("uploaded-without-profile")).toBeNull();
  });
});
