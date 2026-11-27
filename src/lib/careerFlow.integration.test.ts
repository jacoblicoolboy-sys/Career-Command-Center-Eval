import { describe, expect, it } from "vitest";
import { searchCompanyDirectory } from "@/data/companies";
import { COMPANY_SEEDS } from "@/data/companies";
import { buildFixtureJobs } from "./jobFixtures";
import { createMatchReport } from "./careerMatch";
import { buildSectionHash, parseSectionHash } from "./careerNavigation";
import {
  CAREER_FLOW_KEYS,
  addTargetToList,
  createFollowUpTask,
  loadFollowUps,
  loadReports,
  loadTargets,
  markTargetSearchStarted,
  saveFollowUps,
  saveJobCache,
  saveReports,
  saveTargets,
  updateTargetInList,
  type StorageLike,
} from "./careerFlowStore";

class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe("cross-module user flows", () => {
  it("path A: company search → job → resume → report → follow-up survives reload", () => {
    const storage = new MemoryStorage();
    let targets = addTargetToList([], "custom-known", "2026-11-28T08:00:00.000Z").targets;
    const targetId = targets[0].id;
    targets = markTargetSearchStarted(targets, targetId, "2026-11-28T08:05:00.000Z").targets;
    saveTargets(targets, storage);

    const job = buildFixtureJobs("已知评测公司")[0];
    saveJobCache([job], storage);
    const report = createMatchReport(job, {
      id: "resume-004",
      name: "2024-04-15_产品经理_陈明远.pdf",
      path: "仿真简历库/2024-04-15_产品经理_陈明远.pdf",
      sha256: "eval",
      title: "AI 产品经理",
      summary: "评测摘要",
      skills: job.skills,
      experienceYears: 7,
      expectedSalary: { min: 18, max: 25, currency: "CNY", period: "month" },
      preferredLocations: ["上海", "北京"],
      education: "本科",
      highlights: [],
      source: "curated-eval-profile",
    }, { id: "report-path-a", generatedAt: "2026-11-28T08:10:00.000Z" });
    saveReports([report], storage);

    const restoredReports = loadReports(storage).items;
    expect(restoredReports[0].jobId).toBe(job.id);
    expect(restoredReports[0].resumeId).toBe("resume-004");
    const created = createFollowUpTask([], restoredReports[0], {
      title: `跟进：${job.title}`,
      notes: "准备项目材料",
      dueDate: "2026-12-05",
    }, { id: "task-path-a", now: "2026-11-28T08:15:00.000Z" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    saveFollowUps(created.tasks, storage);

    const restoredTasks = loadFollowUps(storage).items;
    expect(restoredTasks[0]).toMatchObject({
      id: "task-path-a",
      reportId: "report-path-a",
      jobId: job.id,
      resumeId: "resume-004",
    });
    const link = parseSectionHash(buildSectionHash("actions", {
      jobId: restoredTasks[0].jobId,
      resumeId: restoredTasks[0].resumeId,
      reportId: restoredTasks[0].reportId,
    }));
    expect(link.id).toBe("actions");
    expect(link.params.get("reportId")).toBe("report-path-a");
    expect(link.params.get("jobId")).toBe(job.id);
    expect(link.params.get("resumeId")).toBe("resume-004");
    expect(loadTargets(storage).items[0].lastSearchedAt).toBe("2026-11-28T08:05:00.000Z");
  });

  it("path B: filter multiple companies, edit and restore notes, then preserve return context for each search", () => {
    const storage = new MemoryStorage();
    const companies = searchCompanyDirectory(COMPANY_SEEDS, "", { direction: "AI／大模型", type: "growth" }).slice(0, 2);
    expect(companies.length).toBeGreaterThanOrEqual(2);

    let targets = companies.reduce((list, company) => addTargetToList(list, company.id, "2026-11-28T08:00:00.000Z").targets, [] as ReturnType<typeof addTargetToList>["targets"]);
    for (const [index, target] of targets.entries()) {
      targets = updateTargetInList(targets, target.id, {
        priority: index === 0 ? "high" : "low",
        notes: `第 ${index + 1} 家公司的个人备注`,
        tags: ["观察"],
      });
    }
    saveTargets(targets, storage);

    const restored = loadTargets(storage);
    expect(restored.items).toHaveLength(2);
    expect(restored.items.map(target => target.notes).sort()).toEqual(["第 1 家公司的个人备注", "第 2 家公司的个人备注"]);
    expect(restored.items.map(target => target.priority).sort()).toEqual(["high", "low"]);

    const returnQuery = "view=list&listIndustry=&priority=high&status=searched";
    for (const target of restored.items) {
      const marked = markTargetSearchStarted(restored.items, target.id, "2026-11-28T09:00:00.000Z");
      expect(marked.target?.notes).toContain("个人备注");
      const jobsLink = parseSectionHash(buildSectionHash("jobs", {
        company: companies.find(company => company.id === target.companyId)?.name,
        targetId: target.id,
        from: "companies",
        return: returnQuery,
      }));
      expect(jobsLink.params.get("targetId")).toBe(target.id);
      expect(jobsLink.params.get("return")).toBe(returnQuery);
      const back = parseSectionHash(buildSectionHash("companies", new URLSearchParams(returnQuery)));
      expect(back.params.get("priority")).toBe("high");
      expect(back.params.get("status")).toBe("searched");
    }
    expect(storage.getItem(CAREER_FLOW_KEYS.targets)).toContain("第 1 家公司的个人备注");
  });
});
