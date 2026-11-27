import { describe, expect, it } from "vitest";
import { RESUME_FILES } from "@contracts/resumes";
import {
  COMPANY_DIRECTORY,
  createCustomCompany,
  createTargetRecord,
  filterCompanies,
} from "./companies";
import {
  filterTargetRecords,
  loadCustomCompanies,
  loadTargets,
  recordTargetSearchStarted,
  saveCustomCompanies,
  saveTargets,
} from "./targets";
import {
  cacheJobs,
  createPreparedEvalJob,
  findEvalJobs,
  resolveJob,
} from "./jobs";
import { resolveResume } from "./resumes";
import {
  buildMatchReport,
  buildReportMarkdown,
  loadReports,
  saveReports,
  updateReportCustomization,
} from "./reports";
import {
  createFollowUpTask,
  loadFollowUpTasks,
  saveFollowUpTasks,
  validateFollowUpInput,
} from "./followups";
import { parseReturnTo } from "./navigation";
import { MemoryStorage } from "@/test/memoryStorage";

describe("end-to-end local career flow", () => {
  it("path A: known company -> job -> resume -> report -> follow-up, restored after refresh", () => {
    const storage = new MemoryStorage();
    const now = "2026-11-28T08:00:00.000Z";

    const company = COMPANY_DIRECTORY.find(item => item.name === "腾讯")!;
    const target = createTargetRecord(company.id, now);
    saveTargets([target], storage);
    recordTargetSearchStarted(target.id, "2026-11-28T08:05:00.000Z", storage);

    const jobs = findEvalJobs("腾讯", "产品经理");
    expect(jobs.length).toBeGreaterThan(0);
    const job = cacheJobs(jobs, storage)[0];
    const resumeFile = RESUME_FILES.find(file => file.id === "resume-003")!;
    expect(resolveJob(job.jobId, storage)?.title).toContain("产品经理");
    expect(resolveResume(resumeFile.id, [], storage)?.sha256).toBe(resumeFile.sha256);

    const report = buildMatchReport({ job, resumeFile, now, reportId: "report-path-a" });
    const edited = updateReportCustomization(report, {
      customSummary: "路径 A 的定制摘要",
      notes: "补充：确认岗位地点",
      customizationItems: report.customizationItems.map((item, index) => index === 0 ? { ...item, done: true } : item),
    }, "2026-11-28T08:10:00.000Z");
    saveReports([edited], storage);

    const input = {
      jobId: report.jobId,
      resumeId: report.resumeId,
      reportId: report.reportId,
      title: "投递跟进：腾讯 AI 产品",
      notes: "确认内推进度",
      dueDate: "2026-11-30",
    };
    const validation = validateFollowUpInput(input, { reports: [edited], tasks: [], today: "2026-11-28" });
    expect(validation.ok).toBe(true);
    const task = createFollowUpTask(input, "2026-11-28T08:15:00.000Z");
    saveFollowUpTasks([task], storage);

    // 模拟刷新：所有数据只从同一个 localStorage 快照恢复。
    const restoredTargets = loadTargets(storage).items;
    const restoredReports = loadReports(storage).items;
    const restoredTasks = loadFollowUpTasks(storage).items;
    expect(restoredTargets[0].lastSearchAt).toBe("2026-11-28T08:05:00.000Z");
    expect(restoredReports[0].customSummary).toBe("路径 A 的定制摘要");
    expect(restoredReports[0].result).toEqual(report.result);
    expect(restoredTasks[0]).toMatchObject({ reportId: report.reportId, dueDate: "2026-11-30", done: false });
    expect(resolveJob(task.jobId, storage)?.jobId).toBe(job.jobId);
    expect(resolveResume(task.resumeId, [], storage)?.id).toBe(resumeFile.id);

    const duplicate = validateFollowUpInput(input, {
      reports: restoredReports,
      tasks: restoredTasks,
      today: "2026-11-28",
    });
    expect(duplicate.code).toBe("duplicate");
    expect(buildReportMarkdown(restoredReports[0])).toContain("路径 A 的定制摘要");
    expect(RESUME_FILES.find(file => file.id === resumeFile.id)?.sha256).toBe(resumeFile.sha256);
  });

  it("path B: filter and add multiple growth companies, edit, restore, search each and return to filtered list", () => {
    const storage = new MemoryStorage();
    const discovered = filterCompanies(COMPANY_DIRECTORY, {
      direction: "AI/大模型",
      companyType: "growth",
    }).slice(0, 3);
    expect(discovered.length).toBeGreaterThanOrEqual(3);

    const now = "2026-11-28T08:00:00.000Z";
    let targets = discovered.map(company => createTargetRecord(company.id, now));
    saveTargets(targets, storage);

    targets = targets.map((target, index) => ({
      ...target,
      priority: index === 0 ? "high" as const : "medium" as const,
      status: index === 1 ? "paused" as const : "pending" as const,
      notes: `第 ${index + 1} 家备注`,
      tags: ["AI", `批次${index + 1}`],
    }));
    saveTargets(targets, storage);

    const restored = loadTargets(storage).items;
    expect(restored).toHaveLength(3);
    expect(restored[0].priority).toBe("high");
    expect(restored[1].status).toBe("paused");
    expect(restored[2].notes).toBe("第 3 家备注");

    const companyMap = new Map(COMPANY_DIRECTORY.map(company => [company.id, company]));
    const highPriority = filterTargetRecords(restored, companyMap, { priority: "high" });
    expect(highPriority).toHaveLength(1);
    const paused = filterTargetRecords(restored, companyMap, { status: "paused" });
    expect(paused).toHaveLength(1);

    const returnTo = "targetCompanies?view=list&priority=high&status=&listIndustry=";
    const parsedReturn = parseReturnTo(returnTo, ["targetCompanies"]);
    expect(parsedReturn?.params.get("view")).toBe("list");
    expect(parsedReturn?.params.get("priority")).toBe("high");

    for (const target of restored) {
      const company = companyMap.get(target.companyId)!;
      const updated = recordTargetSearchStarted(target.id, `2026-11-28T09:0${restored.indexOf(target)}:00.000Z`, storage);
      expect(updated?.lastSearchAt).toBeTruthy();
      expect(company.name.length).toBeGreaterThan(1);
    }
    expect(loadTargets(storage).items.every(target => Boolean(target.lastSearchAt))).toBe(true);
  });

  it("supports an unknown custom company and explicit no-result fixture preparation", () => {
    const storage = new MemoryStorage();
    const custom = createCustomCompany("云栖新观察", "2026-11-28T08:00:00.000Z");
    saveCustomCompanies([custom], storage);
    const target = createTargetRecord(custom.id);
    saveTargets([target], storage);

    expect(loadCustomCompanies(storage).items[0].name).toBe("云栖新观察");
    expect(loadTargets(storage).items[0].companyId).toBe(custom.id);
    expect(findEvalJobs("云栖新观察", "产品经理")).toHaveLength(0);

    const prepared = createPreparedEvalJob("云栖新观察", "产品经理");
    cacheJobs([prepared], storage);
    expect(prepared.fixture).toBe(true);
    expect(prepared.location).toBe("未知");
    expect(resolveJob(prepared.jobId, storage)?.company).toBe("云栖新观察");
  });
});
