import { describe, expect, it } from "vitest";
import type { OfficialJob } from "@contracts/jobs";
import { jobEvaluationId } from "./jobs";
import { readSavedJobs, SAVED_JOBS_KEY, writeSavedJobs, type SavedJob } from "./savedJobs";
import type { StorageLike } from "./storage";

const base: OfficialJob = {
  id: "one", companyId: "custom", company: "示例公司", title: "岗位一", location: "北京", category: "产品",
  description: "职责", requirement: "要求", url: "https://example.com/shared",
};

function saved(job: OfficialJob): SavedJob {
  return { ...job, active: true, savedAt: "2026-11-28T00:00:00.000Z" };
}

describe("legacy saved job safety and identity", () => {
  it("isolates corrupt JSON without any mount-time write", () => {
    let writes = 0;
    const storage: StorageLike = { getItem: () => "{bad-json", setItem: () => { writes += 1; } };
    const result = readSavedJobs(storage);
    expect(result.readError).toBe(true);
    expect(result.warning).toContain("未覆盖原数据");
    expect(result.jobs).toEqual([]);
    expect(writes).toBe(0);
  });

  it("keeps different IDs sharing a URL and isolates only exact duplicates", () => {
    const first = saved(base);
    const second = saved({ ...base, id: "two", title: "岗位二" });
    expect(jobEvaluationId(first)).not.toBe(jobEvaluationId(second));
    const storage: StorageLike = { getItem: () => JSON.stringify([first, second, first]), setItem: () => undefined };
    const result = readSavedJobs(storage);
    expect(result.jobs.map(job => job.id)).toEqual(["one", "two"]);
    expect(result.warning).toContain("1 条");
  });

  it("reports write failure instead of claiming durable persistence", () => {
    const result = writeSavedJobs([saved(base)], { getItem: () => null, setItem: () => { throw new Error("quota"); } });
    expect(result.warning).toContain("未能持久保存");
    expect(result.warning).toContain("刷新或路由变化会丢失");
  });

  it("preserves the legacy raw array format on explicit successful writes", () => {
    let raw = "";
    const jobs = [saved(base)];
    const result = writeSavedJobs(jobs, { getItem: () => null, setItem: (key, value) => { expect(key).toBe(SAVED_JOBS_KEY); raw = value; } });
    expect(result.warning).toBe("");
    expect(JSON.parse(raw)).toEqual(jobs);
    expect(JSON.parse(raw).version).toBeUndefined();
  });
});
