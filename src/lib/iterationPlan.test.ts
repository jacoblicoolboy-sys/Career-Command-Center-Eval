import { describe, expect, it } from "vitest";
import {
  DEFAULT_ITERATION_FILTERS,
  INITIAL_ITERATION_ITEMS,
  filterIterationItems,
  sortIterationItems,
} from "@/data/iterationPlan";
import {
  ITERATION_PLAN_STORAGE_KEY,
  loadIterationPlan,
  saveIterationPlan,
} from "@/lib/iterationPlanStorage";
import type { StorageLike } from "@/lib/careerStorage";

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe("R1 版本迭代计划", () => {
  it("初始化七项评测需求并持久化刷新恢复", () => {
    const storage = new MemoryStorage();
    const first = loadIterationPlan(storage);
    expect(first.items).toHaveLength(7);
    expect(first.items.map(item => item.id)).toEqual(INITIAL_ITERATION_ITEMS.map(item => item.id));
    expect(first.items.every(item => item.title && item.module && item.status && item.priority)).toBe(true);

    const edited = [{ ...first.items[0], title: "更新后的迭代计划", updatedAt: "2026-12-04T01:00:00.000Z" }];
    const saved = saveIterationPlan(edited, "https://example.com/archive", storage);
    expect(saved.ok).toBe(true);

    const reloaded = loadIterationPlan(storage);
    expect(reloaded.items).toHaveLength(1);
    expect(reloaded.items[0].title).toBe("更新后的迭代计划");
    expect(reloaded.graphiteUrl).toBe("https://example.com/archive");
  });

  it("损坏 JSON、版本不兼容和缺少字段时回退到安全初始数据", () => {
    const broken = new MemoryStorage();
    broken.setItem(ITERATION_PLAN_STORAGE_KEY, "{broken");
    const brokenResult = loadIterationPlan(broken);
    expect(brokenResult.items).toHaveLength(7);
    expect(brokenResult.warning).toContain("损坏");

    const wrongVersion = new MemoryStorage();
    wrongVersion.setItem(ITERATION_PLAN_STORAGE_KEY, JSON.stringify({ version: 99, items: [] }));
    const versionResult = loadIterationPlan(wrongVersion);
    expect(versionResult.items).toHaveLength(7);
    expect(versionResult.warning).toContain("版本");

    const missingFields = new MemoryStorage();
    missingFields.setItem(
      ITERATION_PLAN_STORAGE_KEY,
      JSON.stringify({ version: 1, items: [{ id: "x" }], updatedAt: new Date().toISOString() }),
    );
    const missingResult = loadIterationPlan(missingFields);
    expect(missingResult.items).toHaveLength(7);
    expect(missingResult.warning).toContain("不完整");
  });

  it("存储不可用和非法外链返回明确失败而不抛异常", () => {
    const unavailable = loadIterationPlan(null);
    expect(unavailable.available).toBe(false);
    expect(unavailable.items).toHaveLength(7);
    expect(saveIterationPlan(unavailable.items, "", null).ok).toBe(false);

    const storage = new MemoryStorage();
    const invalidUrl = saveIterationPlan(INITIAL_ITERATION_ITEMS, "javascript:alert(1)", storage);
    expect(invalidUrl.ok).toBe(false);
    expect(invalidUrl.warning).toContain("http(s)");
  });

  it("支持模块、优先级、状态、归档和关键词筛选", () => {
    const items = INITIAL_ITERATION_ITEMS;
    expect(filterIterationItems(items, { ...DEFAULT_ITERATION_FILTERS, module: "记事本" })).toHaveLength(5);
    expect(filterIterationItems(items, { ...DEFAULT_ITERATION_FILTERS, priority: "P1" })).toHaveLength(5);
    expect(filterIterationItems(items, { ...DEFAULT_ITERATION_FILTERS, status: "待开发" })).toHaveLength(7);
    expect(filterIterationItems(items, { ...DEFAULT_ITERATION_FILTERS, query: "FunASR" })).toHaveLength(1);

    const archived = items.map((item, index) => ({ ...item, archived: index === 0 }));
    expect(filterIterationItems(archived, DEFAULT_ITERATION_FILTERS)).toHaveLength(6);
    expect(filterIterationItems(archived, { ...DEFAULT_ITERATION_FILTERS, archive: "archived" })).toHaveLength(1);
    expect(filterIterationItems(archived, { ...DEFAULT_ITERATION_FILTERS, archive: "all" })).toHaveLength(7);
  });

  it("用户删空并保存后刷新仍为空列表，不会重新播种七项", () => {
    const storage = new MemoryStorage();
    expect(saveIterationPlan([], "", storage).ok).toBe(true);

    const reloaded = loadIterationPlan(storage);
    expect(reloaded.items).toEqual([]);
    expect(reloaded.warning).toBe("");

    const raw = JSON.parse(storage.getItem("career-command-iteration-plan-v1") || "{}");
    expect(raw.version).toBe(1);
    expect(Array.isArray(raw.items)).toBe(true);
    expect(raw.items).toHaveLength(0);
  });

  it("支持按优先级和更新时间排序", () => {
    const items = [
      { ...INITIAL_ITERATION_ITEMS[0], id: "p2", priority: "P2" as const, updatedAt: "2026-12-04T03:00:00.000Z" },
      { ...INITIAL_ITERATION_ITEMS[2], id: "p1-new", priority: "P1" as const, updatedAt: "2026-12-04T02:00:00.000Z" },
      { ...INITIAL_ITERATION_ITEMS[6], id: "p1-old", priority: "P1" as const, updatedAt: "2026-12-04T01:00:00.000Z" },
      { ...INITIAL_ITERATION_ITEMS[5], id: "p0", priority: "P0" as const, updatedAt: "2026-12-04T00:00:00.000Z" },
    ];
    const byPriority = sortIterationItems(items, "priority", "asc").map(item => item.id);
    expect(byPriority).toEqual(["p0", "p1-new", "p1-old", "p2"]);

    const byUpdated = sortIterationItems(items, "updated", "desc").map(item => item.id);
    expect(byUpdated[0]).toBe("p2");
    expect(byUpdated[byUpdated.length - 1]).toBe("p0");
  });
});
