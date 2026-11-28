import { describe, expect, it } from "vitest";
import type { FollowUpTask, TargetListItem } from "@contracts/careerFlow";
import {
  COMPANY_DIRECTORY,
  findDirectoryCompany,
} from "@/data/companyDirectory";
import {
  findFixtureJobById,
  searchLocalJobFixtures,
} from "@/data/jobFixtures";
import { findResumeProfile } from "@/data/resumeProfiles";
import {
  cacheJobs,
  findCachedJob,
  loadFollowUpTasks,
  loadMatchReports,
  loadTargetList,
  loadTargetView,
  saveFollowUpTasks,
  saveMatchReports,
  saveTargetList,
  saveTargetView,
  type StorageLike,
} from "@/lib/careerStorage";
import {
  addTargetItem,
  createCustomTargetItem,
  createTargetItemFromDirectory,
  filterTargetItems,
  markTargetSearchStarted,
  targetDisplay,
  targetSearchParams,
  updateTargetItem,
} from "@/lib/targetList";
import {
  buildMatchReportMarkdown,
  createFollowUpDraftFromReport,
  createMatchReport,
  validateFollowUpDraft,
} from "@/lib/matching";
import { buildHash, parseHash, pickParams } from "@/lib/navigation";

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const NOW = "2026-11-28T08:00:00.000Z";

describe("路径 A：已知公司名 → 岗位 → 简历 → 报告 → 跟进", () => {
  it("完整流程可持久化，并且刷新后仍能读取", () => {
    const storage = new MemoryStorage();
    const tencent = findDirectoryCompany("腾讯");
    expect(tencent).not.toBeNull();

    // 目标公司：加入名单（或不加入名单直接检索），并记录检索动作。
    const target = createTargetItemFromDirectory(tencent!, NOW);
    const added = addTargetItem([], target);
    expect(added.added).toBe(true);
    saveTargetList(added.items, storage);
    let targets = loadTargetList(storage).items;
    targets = markTargetSearchStarted(targets, target.id, "", NOW);
    saveTargetList(targets, storage);
    expect(loadTargetList(storage).items[0]).toMatchObject({
      status: "searched",
      lastSearchedAt: NOW,
    });

    // 岗位检索：本地评测样例（明确标注，不冒充官网实时结果）。
    const search = searchLocalJobFixtures("腾讯", "", new Date(NOW));
    expect(search.source).toBe("local-fixture");
    expect(search.jobs.length).toBeGreaterThan(0);
    const job = search.jobs[0];
    cacheJobs([job], storage);
    const resolvedJob = findCachedJob(job.id, storage) ?? findFixtureJobById(job.id);
    expect(resolvedJob?.id).toBe(job.id);

    // 简历库：选择 8 份评测简历之一，生成报告；原文件不被改写（这里只读档案）。
    const resume = findResumeProfile("resume-005");
    expect(resume?.resumeId).toBe("resume-005");
    const report = createMatchReport(job, resume!, { now: new Date(NOW) });
    saveMatchReports([report], storage);
    const reports = loadMatchReports(storage).items;
    expect(reports.find(item => item.id === report.id)).toBeTruthy();
    expect(reports[0].score).toBeGreaterThanOrEqual(0);
    expect(reports[0].score).toBeLessThanOrEqual(100);
    expect(buildMatchReportMarkdown(reports[0])).toContain(report.jobSnapshot.title);

    // 行动待办：预填 → 校验 → 创建 → 刷新读取 → 重复创建反馈。
    const draft = createFollowUpDraftFromReport(report, new Date(NOW));
    expect(validateFollowUpDraft(draft, { reportId: report.id, existing: [] })).toBe("");
    const task: FollowUpTask = {
      id: "fu-path-a",
      ...draft,
      jobId: report.jobId,
      resumeId: report.resumeId,
      reportId: report.id,
      done: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    saveFollowUpTasks([task], storage);
    expect(loadFollowUpTasks(storage).items[0]).toMatchObject({
      id: "fu-path-a",
      reportId: report.id,
      dueDate: draft.dueDate,
    });
    expect(
      validateFollowUpDraft(draft, { reportId: report.id, existing: [task] }),
    ).toContain("已存在");
  });

  it("深链只传 ID；参数缺失/记录不存在时有明确可判定结果", () => {
    const job = findFixtureJobById("job-tencent-01")!;
    const resume = findResumeProfile("resume-005")!;
    const report = createMatchReport(job, resume, { now: new Date(NOW) });

    const resumeHash = buildHash("resumes", { jobId: job.id, returnTo: "jobs" });
    const resumeRoute = parseHash(resumeHash);
    expect(resumeRoute.section).toBe("resumes");
    expect(resumeRoute.params.get("jobId")).toBe(job.id);
    expect(resumeRoute.params.has("resumeText")).toBe(false);

    const reportHash = buildHash("careerCopilot", {
      view: "match",
      jobId: job.id,
      resumeId: resume.resumeId,
      reportId: report.id,
    });
    const reportRoute = parseHash(reportHash);
    expect(reportRoute.params.get("reportId")).toBe(report.id);
    expect(pickParams(reportRoute.params, ["jobId", "resumeId", "reportId"])).toEqual({
      jobId: job.id,
      resumeId: resume.resumeId,
      reportId: report.id,
    });

    const actionHash = buildHash("actions", {
      reportId: report.id,
      jobId: job.id,
      resumeId: resume.resumeId,
      prefill: "1",
    });
    expect(parseHash(actionHash).params.get("prefill")).toBe("1");

    expect(findFixtureJobById("job-does-not-exist")).toBeNull();
    expect(findResumeProfile("resume-does-not-exist")).toBeNull();
    expect(loadMatchReports(new MemoryStorage()).items).toEqual([]);
  });
});

describe("路径 B：按方向发现多家公司 → 名单编辑 → 刷新恢复 → 逐家检索并返回", () => {
  it("多家公司批量加入、编辑优先级/备注/标签并在刷新后恢复", () => {
    const storage = new MemoryStorage();
    const discovered = COMPANY_DIRECTORY.filter(
      entry => entry.direction === "AI/大模型" && entry.industry === "人工智能",
    ).slice(0, 3);
    expect(discovered.length).toBe(3);
    expect(discovered.some(entry => entry.companyType === "growth")).toBe(true);

    let targets: TargetListItem[] = [];
    for (const entry of discovered) {
      const result = addTargetItem(targets, createTargetItemFromDirectory(entry, NOW));
      targets = result.items;
      expect(result.added).toBe(true);
    }
    expect(targets).toHaveLength(3);
    const firstItem = targets.find(item => item.companyName === discovered[0].name)!;
    const secondItem = targets.find(item => item.companyName === discovered[1].name)!;
    const thirdItem = targets.find(item => item.companyName === discovered[2].name)!;

    targets = updateTargetItem(
      targets,
      firstItem.id,
      { priority: "high", status: "interested", note: "优先聊 AI 平台岗", tags: ["AI", "平台"] },
      NOW,
    );
    targets = updateTargetItem(
      targets,
      secondItem.id,
      { priority: "low", note: "先观察产品动态" },
      NOW,
    );
    targets = markTargetSearchStarted(targets, thirdItem.id, "产品经理", NOW);
    saveTargetList(targets, storage);

    const reloaded = loadTargetList(storage).items;
    expect(reloaded).toHaveLength(3);
    expect(reloaded.find(item => item.companyName === discovered[0].name)).toMatchObject({
      companyName: discovered[0].name,
      priority: "high",
      status: "interested",
      note: "优先聊 AI 平台岗",
      tags: ["AI", "平台"],
    });
    expect(reloaded.find(item => item.companyName === discovered[2].name)).toMatchObject({
      companyName: discovered[2].name,
      status: "searched",
      lastSearchKeyword: "产品经理",
    });

    // 再次加入同一公司不会产生重复记录。
    const duplicate = addTargetItem(
      reloaded,
      createTargetItemFromDirectory(discovered[0], NOW),
    );
    expect(duplicate.added).toBe(false);
    expect(duplicate.items).toHaveLength(3);
  });

  it("方向筛选同时包含头部公司和成长／潜力观察公司", () => {
    const directionMatches = COMPANY_DIRECTORY.filter(
      entry => entry.direction === "智能汽车",
    );
    expect(directionMatches.some(entry => entry.companyType === "head")).toBe(true);
    expect(directionMatches.some(entry => entry.companyType === "growth")).toBe(true);

    const items = directionMatches.map(entry => createTargetItemFromDirectory(entry, NOW));
    const headItems = filterTargetItems(items, { direction: "智能汽车", companyType: "head" });
    const growthItems = filterTargetItems(items, { direction: "智能汽车", companyType: "growth" });
    expect(headItems.length).toBeGreaterThan(0);
    expect(growthItems.length).toBeGreaterThan(0);
    expect(headItems.every(item => targetDisplay(item).companyType === "头部／成熟公司")).toBe(true);
    expect(growthItems.every(item => targetDisplay(item).companyType === "成长／潜力观察公司")).toBe(true);
  });

  it("自定义公司补充行业后可按行业筛选，且不写入公共目录", () => {
    const custom = updateTargetItem(
      [createCustomTargetItem("某自定义公司", NOW)],
      createCustomTargetItem("某自定义公司", NOW).id,
      { customIndustry: "人工智能", customDirection: "AI/大模型", customWebsite: "https://example.com" },
      NOW,
    );
    const filtered = filterTargetItems(custom, { industry: "人工智能", direction: "AI/大模型" });
    expect(filtered).toHaveLength(1);
    expect(findDirectoryCompany("某自定义公司")).toBeNull();
  });

  it("修改目标名单备注不会改写已生成报告的快照与评分", () => {
    const storage = new MemoryStorage();
    const job = findFixtureJobById("job-tencent-01")!;
    const resume = findResumeProfile("resume-005")!;
    const report = createMatchReport(job, resume, { now: new Date(NOW) });
    const entry = findDirectoryCompany("腾讯")!;
    let targets = [createTargetItemFromDirectory(entry, NOW)];
    targets = markTargetSearchStarted(targets, targets[0].id, "AI", NOW);
    saveTargetList(targets, storage);
    saveMatchReports([report], storage);

    const edited = updateTargetItem(
      loadTargetList(storage).items,
      targets[0].id,
      { note: "报告生成后才写的备注", priority: "high" },
      "2026-11-29T00:00:00.000Z",
    );
    saveTargetList(edited, storage);

    const reloadedReport = loadMatchReports(storage).items[0];
    expect(reloadedReport.score).toBe(report.score);
    expect(reloadedReport.jobSnapshot).toEqual(report.jobSnapshot);
    expect(reloadedReport.resumeSnapshot).toEqual(report.resumeSnapshot);
    expect(loadTargetList(storage).items[0].note).toBe("报告生成后才写的备注");
  });

  it("筛选条件与浏览上下文刷新后恢复，逐家检索时备注仍保留", () => {
    const storage = new MemoryStorage();
    let targets: TargetListItem[] = COMPANY_DIRECTORY
      .filter(entry => entry.direction === "游戏互动娱乐")
      .slice(0, 3)
      .map(entry => createTargetItemFromDirectory(entry, NOW));
    targets = updateTargetItem(targets, targets[0].id, { priority: "high", note: "重点看游戏 AI" }, NOW);
    targets = updateTargetItem(targets, targets[1].id, { status: "paused", note: "暂缓到明年" }, NOW);
    saveTargetList(targets, storage);

    saveTargetView(
      {
        view: "list",
        direction: "游戏互动娱乐",
        industry: "",
        companyType: "",
        priority: "high",
        status: "",
        query: "",
      },
      storage,
    );
    const view = loadTargetView(storage);
    expect(view).toMatchObject({ view: "list", direction: "游戏互动娱乐", priority: "high" });

    const filtered = filterTargetItems(loadTargetList(storage).items, {
      priority: "high",
      direction: "游戏互动娱乐",
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].note).toBe("重点看游戏 AI");

    // 逐家检索：每家都记录“已发起检索”，即使关键词无结果也不影响名单和备注。
    let current = loadTargetList(storage).items;
    for (const item of current) {
      current = markTargetSearchStarted(current, item.id, "无结果关键词", NOW);
      const result = searchLocalJobFixtures(item.companyName, "无结果关键词", new Date(NOW));
      expect(result.jobs).toEqual([]);
      saveTargetList(current, storage);
    }
    const after = loadTargetList(storage).items;
    expect(after.every(item => item.status !== "pending")).toBe(true);
    expect(after.find(item => item.companyName === targets[0].companyName)?.note).toBe("重点看游戏 AI");
    expect(after.find(item => item.companyName === targets[1].companyName)?.note).toBe("暂缓到明年");
  });

  it("从名单进入岗位检索的参数只含公司名、名单 ID 和返回路径；返回后恢复名单视图", () => {
    const entry = findDirectoryCompany("米哈游")!;
    const item = createTargetItemFromDirectory(entry, NOW);
    const params = targetSearchParams(item);
    expect(params).toEqual({
      company: "米哈游",
      targetId: item.id,
      keyword: "",
      returnTo: "targetCompanies",
    });

    const hash = buildHash("jobs", params);
    const route = parseHash(hash);
    expect(route.section).toBe("jobs");
    expect(route.params.get("company")).toBe("米哈游");
    expect(route.params.get("targetId")).toBe(item.id);
    expect(route.params.has("keyword")).toBe(true);
    expect(route.params.get("keyword")).toBe("");

    const storage = new MemoryStorage();
    saveTargetView(
      {
        view: "list",
        direction: "游戏互动娱乐",
        industry: "",
        companyType: "",
        priority: "",
        status: "",
        query: "",
      },
      storage,
    );
    const backHash = buildHash("targetCompanies", { view: "list" });
    expect(parseHash(backHash).params.get("view")).toBe("list");
    expect(loadTargetView(storage).direction).toBe("游戏互动娱乐");
  });

  it("自定义公司不在目录中也能创建；检索无结果后名单和备注仍保留", () => {
    const storage = new MemoryStorage();
    const custom = createCustomTargetItem("某垂直 AI 创业公司", NOW);
    const targets = updateTargetItem(
      addTargetItem([], custom).items,
      custom.id,
      { note: "只凭公司名创建，后续补充信息", priority: "high", tags: ["待核实"] },
      NOW,
    );
    saveTargetList(targets, storage);

    const result = searchLocalJobFixtures(custom.companyName, "", new Date(NOW));
    expect(result.jobs).toEqual([]);
    expect(result.status).toBe("no-jobs");
    expect(result.notice).toContain("公司名单与备注不受影响");

    const reloaded = loadTargetList(storage).items[0];
    expect(reloaded.note).toBe("只凭公司名创建，后续补充信息");
    expect(reloaded.tags).toEqual(["待核实"]);
    expect(findDirectoryCompany(custom.companyName)).toBeNull();
  });
});
