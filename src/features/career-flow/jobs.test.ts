import { describe, expect, it } from "vitest";
import { RESUME_FILES } from "@contracts/resumes";
import type { OfficialJob } from "@contracts/jobs";
import { EVALUATION_JOBS_KEY, evaluationFromOfficialJob, fixtureForCompany, fixturesForCompany, JOB_FIXTURES, jobEvaluationId, lookupEvaluationJob, resolveEvaluationJob, saveEvaluationJob } from "./jobs";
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

  it("persists a live snapshot by stable ID", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    const saved = saveEvaluationJob(liveJob, storage);
    expect(saved).toEqual({ jobId: jobEvaluationId(liveJob), warning: "", canContinue: true });
    expect(resolveEvaluationJob(saved.jobId, storage)?.job).toEqual(liveJob);
    expect(jobEvaluationId(liveJob)).not.toBe(liveJob.id);
  });

  it("distinguishes healthy misses from corrupt and unavailable storage while keeping built-in fixtures available", () => {
    const jobId = jobEvaluationId(liveJob);
    const healthy = { getItem: () => null, setItem: () => undefined };
    expect(lookupEvaluationJob(jobId, healthy)).toEqual({ job: null, warning: "", status: "missing" });
    expect(lookupEvaluationJob(null, healthy)).toEqual({ job: null, warning: "", status: "missing" });

    const corrupt = { getItem: () => "{not-json", setItem: () => undefined };
    const corruptResult = lookupEvaluationJob(jobId, corrupt);
    expect(corruptResult.job).toBeNull();
    expect(corruptResult.status).toBe("storage-error");
    expect(corruptResult.warning).toContain("损坏");

    const unavailable = { getItem: () => { throw new Error("denied"); }, setItem: () => undefined };
    const unavailableResult = lookupEvaluationJob(jobId, unavailable);
    expect(unavailableResult.job).toBeNull();
    expect(unavailableResult.status).toBe("storage-error");
    expect(unavailableResult.warning).toContain("无法读取");

    expect(lookupEvaluationJob(JOB_FIXTURES[0].job.id, corrupt)).toEqual({ job: JOB_FIXTURES[0], warning: "", status: "ok" });
  });

  it("resolves a volatile snapshot after a write failure and persists it after storage recovers", () => {
    const values = new Map<string, string>();
    let failWrites = true;
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failWrites) throw new Error("quota");
        values.set(key, value);
      },
    };

    const saved = saveEvaluationJob(liveJob, storage);
    expect(saved.canContinue).toBe(true);
    expect(saved.warning).toContain("写入失败");
    const volatile = lookupEvaluationJob(saved.jobId, storage);
    expect(volatile.status).toBe("ok");
    expect(volatile.job?.job).toEqual(liveJob);
    expect(volatile.warning).toContain("当前会话");
    expect(resolveEvaluationJob(saved.jobId, storage)).toEqual(volatile.job);

    failWrites = false;
    const otherJob = { ...liveJob, id: "job-8", url: "https://example.com/jobs/8" };
    const recovered = saveEvaluationJob(otherJob, storage);
    expect(recovered).toEqual({ jobId: jobEvaluationId(otherJob), warning: "", canContinue: true });
    expect(lookupEvaluationJob(saved.jobId, storage)).toEqual({ job: volatile.job, warning: "", status: "ok" });
    expect(lookupEvaluationJob(recovered.jobId, storage).status).toBe("ok");
    expect(values.has(EVALUATION_JOBS_KEY)).toBe(true);
  });

  it("does not overwrite invalid data and can save after the stored value is repaired", () => {
    let raw = "{broken-json";
    let writes = 0;
    const storage = {
      getItem: () => raw,
      setItem: (_key: string, value: string) => { writes += 1; raw = value; },
    };

    const rejected = saveEvaluationJob(liveJob, storage);
    expect(rejected.canContinue).toBe(false);
    expect(rejected.warning).toContain("未保存");
    expect(rejected.warning).toContain("覆盖");
    expect(writes).toBe(0);
    expect(raw).toBe("{broken-json");

    raw = JSON.stringify({ version: 1, snapshots: [] });
    const recovered = saveEvaluationJob(liveJob, storage);
    expect(recovered).toEqual({ jobId: jobEvaluationId(liveJob), warning: "", canContinue: true });
    expect(writes).toBe(1);
    expect(lookupEvaluationJob(recovered.jobId, storage).job?.job).toEqual(liveJob);
  });

  it("uses only the session snapshot for unavailable reads and never attempts a persistent write", () => {
    let writes = 0;
    const storage = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { writes += 1; },
    };
    const saved = saveEvaluationJob(liveJob, storage);
    expect(saved.canContinue).toBe(true);
    expect(saved.warning).toContain("当前会话");
    expect(writes).toBe(0);
    const restored = lookupEvaluationJob(saved.jobId, storage);
    expect(restored.status).toBe("ok");
    expect(restored.job?.job).toEqual(liveJob);
    expect(restored.warning).toContain("当前会话");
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
