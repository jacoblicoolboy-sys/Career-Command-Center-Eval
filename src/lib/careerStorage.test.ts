import { describe, expect, it } from "vitest";
import {
  CAREER_STORAGE,
  CAREER_STORAGE_VERSION,
  type FollowUpTask,
} from "@contracts/careerFlow";
import {
  cacheJobs,
  findCachedJob,
  jobSearchCacheKey,
  loadFollowUpTasks,
  loadJobSearchResult,
  loadMatchReports,
  loadTargetList,
  loadTargetView,
  parseFollowUpTask,
  saveJobSearchResult,
  saveFollowUpTasks,
  saveMatchReports,
  saveTargetList,
  saveTargetView,
  type StorageLike,
} from "@/lib/careerStorage";
import {
  createCustomTargetItem,
  createTargetItemFromDirectory,
  updateTargetItem,
} from "@/lib/targetList";
import { findDirectoryCompany } from "@/data/companyDirectory";
import {
  LOCAL_JOB_FIXTURES,
  buildGenericLocalJobResult,
  findFixtureJobById,
  searchLocalJobFixtures,
} from "@/data/jobFixtures";
import { findResumeProfile } from "@/data/resumeProfiles";
import { createMatchReport, createFollowUpDraftFromReport } from "@/lib/matching";

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

const NOW = "2026-11-28T08:00:00.000Z";

function targetItem() {
  const entry = findDirectoryCompany("腾讯");
  if (!entry) throw new Error("目录缺少腾讯");
  return createTargetItemFromDirectory(entry, NOW);
}

describe("浏览器本地持久化", () => {
  it("目标名单可保存、读取、编辑并恢复", () => {
    const storage = new MemoryStorage();
    const item = targetItem();
    expect(saveTargetList([item], storage).ok).toBe(true);

    const loaded = loadTargetList(storage);
    expect(loaded.error).toBe("");
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0]).toMatchObject({ companyId: "tencent", priority: "medium", status: "pending" });

    const edited = updateTargetItem(
      loaded.items,
      item.id,
      { priority: "high", status: "interested", note: "重点跟进", tags: ["内推", "游戏AI"] },
      NOW,
    );
    saveTargetList(edited, storage);
    const reloaded = loadTargetList(storage);
    expect(reloaded.items[0]).toMatchObject({
      priority: "high",
      status: "interested",
      note: "重点跟进",
      tags: ["内推", "游戏AI"],
    });
  });

  it("修改名单备注/标签不会改写公共公司目录", () => {
    const entry = findDirectoryCompany("腾讯");
    if (!entry) throw new Error("目录缺少腾讯");
    const before = JSON.stringify(entry);
    const items = [createTargetItemFromDirectory(entry, NOW)];
    updateTargetItem(items, items[0].id, { note: "只写名单", tags: ["私货"] }, NOW);
    expect(JSON.stringify(entry)).toBe(before);
    expect(entry.name).toBe("腾讯");
    expect(entry).not.toHaveProperty("priority");
    expect(entry).not.toHaveProperty("status");
    expect(entry).not.toHaveProperty("tags");
  });

  it("自定义公司只存在名单，不写入目录", () => {
    const storage = new MemoryStorage();
    const custom = createCustomTargetItem("某不存在创业公司", NOW);
    saveTargetList([custom], storage);
    const loaded = loadTargetList(storage);
    expect(loaded.items[0]).toMatchObject({
      isCustom: true,
      companyName: "某不存在创业公司",
      customIndustry: undefined,
    });
    expect(findDirectoryCompany("某不存在创业公司")).toBeNull();
  });

  it("损坏 JSON、版本不匹配、Storage 不可用都返回错误而不抛异常", () => {
    const broken = new MemoryStorage();
    broken.setItem(CAREER_STORAGE.targetList, "{not-json");
    const brokenResult = loadTargetList(broken);
    expect(brokenResult.items).toEqual([]);
    expect(brokenResult.error).toContain("损坏");

    const oldVersion = new MemoryStorage();
    oldVersion.setItem(
      CAREER_STORAGE.targetList,
      JSON.stringify({ version: 99, items: [targetItem()] }),
    );
    const oldResult = loadTargetList(oldVersion);
    expect(oldResult.items).toEqual([]);
    expect(oldResult.versionMismatch).toBe(true);
    expect(oldResult.error).toContain("版本");

    const unavailable = loadTargetList(null);
    expect(unavailable.available).toBe(false);
    expect(unavailable.items).toEqual([]);
    expect(unavailable.error).toContain("不可用");
    expect(saveTargetList([targetItem()], null).ok).toBe(false);
  });

  it("单条损坏记录只丢弃该条，其余记录仍可读取", () => {
    const storage = new MemoryStorage();
    const valid = targetItem();
    storage.setItem(
      CAREER_STORAGE.targetList,
      JSON.stringify({
        version: CAREER_STORAGE_VERSION,
        updatedAt: NOW,
        items: [valid, { id: "bad" }, { ...valid, id: "bad-2", priority: "urgent" }],
      }),
    );
    const loaded = loadTargetList(storage);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.dropped).toBe(2);
    expect(loaded.error).toContain("2 条");
  });

  it("浏览上下文（筛选条件）刷新后恢复", () => {
    const storage = new MemoryStorage();
    const view = {
      view: "list" as const,
      direction: "AI/大模型",
      industry: "人工智能",
      companyType: "growth",
      priority: "high",
      status: "searched",
      query: "智谱",
    };
    expect(saveTargetView(view, storage).ok).toBe(true);
    expect(loadTargetView(storage)).toEqual(view);
  });

  it("匹配报告保存后可按 ID 恢复，且快照内容完整", () => {
    const storage = new MemoryStorage();
    const job = findFixtureJobById("job-tencent-01");
    const resume = findResumeProfile("resume-005");
    expect(job).not.toBeNull();
    expect(resume).not.toBeNull();
    const report = createMatchReport(job!, resume!, { now: new Date(NOW) });
    expect(saveMatchReports([report], storage).ok).toBe(true);

    const loaded = loadMatchReports(storage);
    expect(loaded.error).toBe("");
    expect(loaded.items[0].id).toBe(report.id);
    expect(loaded.items[0].jobSnapshot.title).toBe(job!.title);
    expect(loaded.items[0].resumeSnapshot.resumeId).toBe("resume-005");
    expect(loaded.items[0].dimensions).toHaveLength(4);
  });

  it("损坏的报告记录被丢弃，不影响其它报告", () => {
    const storage = new MemoryStorage();
    const job = findFixtureJobById("job-tencent-01")!;
    const resume = findResumeProfile("resume-005")!;
    const report = createMatchReport(job, resume, { now: new Date(NOW) });
    storage.setItem(
      CAREER_STORAGE.matchReports,
      JSON.stringify({
        version: CAREER_STORAGE_VERSION,
        items: [report, { id: "rpt-bad" }],
      }),
    );
    const loaded = loadMatchReports(storage);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.dropped).toBe(1);
  });

  it("跟进任务保存后恢复；非法日期记录被丢弃", () => {
    const storage = new MemoryStorage();
    const job = findFixtureJobById("job-tencent-01")!;
    const resume = findResumeProfile("resume-005")!;
    const report = createMatchReport(job, resume, { now: new Date(NOW) });
    const draft = createFollowUpDraftFromReport(report, new Date(NOW));
    const task: FollowUpTask = {
      id: "fu-test-1",
      ...draft,
      jobId: report.jobId,
      resumeId: report.resumeId,
      reportId: report.id,
      done: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(saveFollowUpTasks([task], storage).ok).toBe(true);
    const loaded = loadFollowUpTasks(storage);
    expect(loaded.items[0]).toMatchObject({ id: "fu-test-1", reportId: report.id, dueDate: draft.dueDate });
    expect(parseFollowUpTask({ id: "bad", title: "x", dueDate: "2026-02-31" })).toBeNull();
  });

  it("最近一次岗位检索结果可恢复，并按目标名单 ID 隔离", () => {
    const storage = new MemoryStorage();
    const result = searchLocalJobFixtures("腾讯", "", new Date(NOW));
    expect(result.jobs.length).toBeGreaterThan(0);

    expect(saveJobSearchResult(
      result,
      { companyName: " 腾讯 ", keyword: "", targetId: "tgt-tencent" },
      storage,
    ).ok).toBe(true);
    const restored = loadJobSearchResult("腾讯", "", "tgt-tencent", storage);
    expect(restored?.result.jobs.length).toBe(result.jobs.length);
    expect(restored?.result.source).toBe("local-fixture");
    expect(restored?.companyName).toBe("腾讯");

    expect(loadJobSearchResult("腾讯", "", "tgt-other", storage)).toBeNull();
    expect(jobSearchCacheKey(" 腾讯 ", "", " tgt-tencent ")).toBe(
      jobSearchCacheKey("腾讯", "", "tgt-tencent"),
    );

    storage.setItem(CAREER_STORAGE.jobSearch, "{broken");
    expect(loadJobSearchResult("腾讯", "", "tgt-tencent", storage)).toBeNull();
  });

  it("目标名单旧记录缺少可选字段时按默认值恢复", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      CAREER_STORAGE.targetList,
      JSON.stringify({
        version: CAREER_STORAGE_VERSION,
        items: [{
          id: "tgt-old",
          companyId: "tencent",
          companyName: "腾讯",
          priority: "medium",
          status: "pending",
          createdAt: NOW,
          updatedAt: NOW,
        }],
      }),
    );
    const loaded = loadTargetList(storage);
    expect(loaded.items[0]).toMatchObject({ id: "tgt-old", tags: [], note: "" });
    expect(loaded.items[0].lastSearchedAt).toBeUndefined();
  });

  it("岗位缓存按 ID 合并，跨模块可解析岗位", () => {
    const storage = new MemoryStorage();
    const job = LOCAL_JOB_FIXTURES[0];
    expect(cacheJobs([job], storage).ok).toBe(true);
    expect(findCachedJob(job.id, storage)?.title).toBe(job.title);
    const updated = { ...job, title: `${job.title}（更新）` };
    cacheJobs([updated], storage);
    expect(findCachedJob(job.id, storage)?.title).toContain("更新");
  });

  it("本地机构样例检索：有结果、无结果和通用数据均为确定性行为", () => {
    const withJobs = searchLocalJobFixtures("腾讯", "", new Date(NOW));
    expect(withJobs.jobs.length).toBeGreaterThan(0);
    expect(withJobs.source).toBe("local-fixture");
    expect(withJobs.notice).toContain("本地评测岗位样例");

    const noJobs = searchLocalJobFixtures("腾讯", "完全不存在的关键词", new Date(NOW));
    expect(noJobs.jobs).toEqual([]);
    expect(noJobs.status).toBe("no-jobs");

    const unknownCompany = searchLocalJobFixtures("某不存在创业公司", "", new Date(NOW));
    expect(unknownCompany.jobs).toEqual([]);
    expect(unknownCompany.notice).toContain("公司名单与备注不受影响");

    const generic = buildGenericLocalJobResult("某不存在创业公司", "", new Date(NOW));
    expect(generic.jobs).toHaveLength(2);
    expect(generic.jobs.every(job => job.salaryRange === undefined)).toBe(true);
    expect(generic.jobs.every(job => job.location.includes("未知"))).toBe(true);
  });

  it("未知岗位/简历不抛出异常，解析为 null 或兜底档案", () => {
    expect(findFixtureJobById("job-not-exist")).toBeNull();
    expect(findResumeProfile("resume-999")).toBeNull();
    expect(loadMatchReports(null).items).toEqual([]);
  });
});
