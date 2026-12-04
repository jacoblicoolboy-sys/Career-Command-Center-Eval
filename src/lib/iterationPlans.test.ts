import { describe, expect, it } from "vitest";
import {
  ITERATION_STORAGE_KEY,
  createInitialIterationItems,
  filterAndSortIterations,
  loadIterationPlans,
  safeExternalUrl,
  saveIterationPlans,
  type IterationStorage,
} from "./iterationPlans";

class MemoryStorage implements IterationStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

describe("iteration plans", () => {
  it("loads seven complete initial requirements", () => {
    const items = createInitialIterationItems();
    expect(items).toHaveLength(7);
    expect(items.map(item => item.id)).toEqual(Array.from({ length: 7 }, (_, index) => `iteration-00${index + 1}`));
    for (const item of items) {
      expect(item.title && item.module && item.description && item.createdAt && item.updatedAt).toBeTruthy();
      expect(item.externalUrl).toBe("");
      expect(item.archived).toBe(false);
    }
  });

  it("persists edits and restores them", () => {
    const storage = new MemoryStorage();
    const items = createInitialIterationItems();
    items[0]!.title = "已编辑计划";
    items[0]!.status = "进行中";
    expect(saveIterationPlans(items, storage)).toBe("");
    const restored = loadIterationPlans(storage);
    expect(restored.items[0]).toMatchObject({ title: "已编辑计划", status: "进行中" });
  });

  it("recovers from damaged and incompatible envelopes", () => {
    const storage = new MemoryStorage();
    storage.setItem(ITERATION_STORAGE_KEY, "broken");
    const damaged = loadIterationPlans(storage);
    expect(damaged.items).toHaveLength(7);
    expect(damaged.error).toContain("损坏");
    storage.setItem(ITERATION_STORAGE_KEY, JSON.stringify({ version: 2, items: [] }));
    expect(loadIterationPlans(storage).error).toContain("版本不兼容");
    expect(loadIterationPlans(null).available).toBe(false);
    expect(saveIterationPlans([], null)).toContain("不可用");
  });

  it("filters archives and sorts priority and update time", () => {
    const items = createInitialIterationItems();
    items[0]!.archived = true;
    items[0]!.updatedAt = "2026-12-04T00:00:00.000Z";
    expect(filterAndSortIterations(items, { module: "记事本", priority: "P1", status: "", archived: false, sort: "priority-asc" })).toHaveLength(4);
    expect(filterAndSortIterations(items, { module: "", priority: "", status: "", archived: false, sort: "priority-asc" })[0]?.priority).toBe("P1");
    expect(filterAndSortIterations(items, { module: "", priority: "", status: "", archived: true, sort: "updated-desc" })[0]?.id).toBe("iteration-001");
  });

  it("accepts only HTTP external links", () => {
    expect(safeExternalUrl("https://example.test/document")).toBe("https://example.test/document");
    expect(safeExternalUrl("javascript:alert(1)")).toBe("");
    expect(safeExternalUrl("https://user:password@example.test/document")).toBe("");
    expect(safeExternalUrl("not-a-url")).toBe("");
  });

  it("does not duplicate initial items after repeated restoration", () => {
    const storage = new MemoryStorage();
    expect(saveIterationPlans(createInitialIterationItems(), storage)).toBe("");
    const first = loadIterationPlans(storage);
    const second = loadIterationPlans(storage);
    expect(second.items.map(item => item.id)).toEqual(first.items.map(item => item.id));
    expect(new Set(second.items.map(item => item.id)).size).toBe(7);
    expect(saveIterationPlans([], storage)).toBe("");
    expect(loadIterationPlans(storage).items).toEqual([]);
  });
});
