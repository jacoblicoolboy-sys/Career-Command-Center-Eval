import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  ITERATION_SEED_ITEMS,
  displayIterationText,
  filterAndSortIterations,
  readIterationPlan,
  writeIterationPlan,
  writeGraphiteUrl,
  type IterationFilters,
  type IterationItem,
} from "./iterationPlan";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
  };
}

const filters: IterationFilters = {
  module: "all",
  priority: "all",
  status: "all",
  includeArchived: false,
  query: "",
};

describe("R1 iteration plan", () => {
  it("ships exactly seven seeded requirements with complete fields", () => {
    expect(ITERATION_SEED_ITEMS).toHaveLength(7);
    for (const item of ITERATION_SEED_ITEMS) {
      expect(item.id).toBeTruthy();
      expect(item.title).toBeTruthy();
      expect(item.module).toBeTruthy();
      expect(["P0", "P1", "P2"]).toContain(item.priority);
      expect(["想法", "待评估", "待开发", "进行中", "已完成", "已发布"]).toContain(item.status);
      expect(item.description.length).toBeGreaterThan(20);
      expect(item.createdAt).toBeTruthy();
      expect(item.updatedAt).toBeTruthy();
    }
  });

  it("persists and reloads through the versioned storage envelope", () => {
    const storage = memoryStorage();
    expect(readIterationPlan(storage).exists).toBe(false);
    expect(writeIterationPlan(storage, ITERATION_SEED_ITEMS)).toBe(true);
    const loaded = readIterationPlan(storage);
    expect(loaded.exists).toBe(true);
    expect(loaded.corrupted).toBe(false);
    expect(loaded.items.map(item => item.id)).toEqual(ITERATION_SEED_ITEMS.map(item => item.id));
  });

  it("recovers from corrupt JSON and incompatible versions without throwing", () => {
    const storage = memoryStorage();
    storage.setItem("ops-iteration-plan-v1", "{not-json");
    expect(readIterationPlan(storage).corrupted).toBe(true);
    expect(readIterationPlan(storage).items).toHaveLength(7);

    storage.setItem("ops-iteration-plan-v1", JSON.stringify({ schemaVersion: 99, items: [] }));
    expect(readIterationPlan(storage).corrupted).toBe(true);

    storage.setItem("ops-iteration-plan-v1", JSON.stringify({ schemaVersion: 1, items: [{ id: "x" }] }));
    const badItems = readIterationPlan(storage);
    expect(badItems.corrupted).toBe(true);
    expect(badItems.items).toHaveLength(7);
  });

  it("filters module, priority, status and archives, then sorts priority and update time", () => {
    const items: IterationItem[] = [
      { ...ITERATION_SEED_ITEMS[0], id: "a", priority: "P2", updatedAt: "2026-12-03T10:00:00+08:00", archived: false },
      { ...ITERATION_SEED_ITEMS[1], id: "b", priority: "P1", updatedAt: "2026-12-03T09:00:00+08:00", archived: false },
      { ...ITERATION_SEED_ITEMS[2], id: "c", priority: "P1", updatedAt: "2026-12-03T12:00:00+08:00", archived: true },
    ];
    expect(filterAndSortIterations(items, { ...filters, includeArchived: true }, "priority").map(i => i.id)).toEqual(["c", "b", "a"]);
    expect(filterAndSortIterations(items, { ...filters, includeArchived: false }, "priority").map(i => i.id)).toEqual(["b", "a"]);
    expect(filterAndSortIterations(items, { ...filters, priority: "P1", includeArchived: true }, "updatedDesc").map(i => i.id)).toEqual(["c", "b"]);
    expect(filterAndSortIterations(items, { ...filters, module: "记事本", includeArchived: true }, "priority").map(i => i.id)).toEqual(["c", "b"]);
    expect(filterAndSortIterations(items, { ...filters, status: "待开发", includeArchived: true }, "updatedAsc").map(i => i.id)).toEqual(["b", "a", "c"]);
  });

  it("handles unavailable storage", () => {
    const throwing = {
      getItem() { throw new Error("denied"); },
      setItem() { throw new Error("denied"); },
      removeItem() { throw new Error("denied"); },
    };
    expect(readIterationPlan(throwing).available).toBe(false);
    expect(writeIterationPlan(throwing, ITERATION_SEED_ITEMS)).toBe(false);
  });

  it("persists an intentionally emptied list as a valid empty plan", () => {
    const storage = memoryStorage();
    expect(writeIterationPlan(storage, [])).toBe(true);
    const loaded = readIterationPlan(storage);
    expect(loaded.exists).toBe(true);
    expect(loaded.corrupted).toBe(false);
    expect(loaded.items).toEqual([]);
  });

  it("rejects non-http(s) graphite URLs and normalizes safe URLs", () => {
    const storage = memoryStorage();
    expect(writeGraphiteUrl(storage, "javascript:alert(1)").ok).toBe(false);
    expect(writeGraphiteUrl(storage, "data:text/html,x").ok).toBe(false);
    const saved = writeGraphiteUrl(storage, "https://example.com/docs/eval");
    expect(saved.ok).toBe(true);
    expect(saved.url).toBe("https://example.com/docs/eval");
  });

  it("keeps attachment seed data but removes legacy visible naming in display text", () => {
    const legacySeed = ITERATION_SEED_ITEMS.find(item => item.id === "iteration-006");
    expect(legacySeed?.title).toContain("职引求职助手");
    const visible = displayIterationText(legacySeed?.title);
    expect(visible).not.toContain("职引求职助手");
    expect(visible).toContain("职引助手");
    expect(displayIterationText("职引求职助手")).toBe("职引助手");
  });

  it("keeps R6 internal id while user-visible navigation uses 职引助手", () => {
    const content = readFileSync("src/data/content.ts", "utf8");
    expect(content).toContain('id: "careerCopilot"');
    expect(content).toContain('name: "职引助手"');
    expect(content).not.toMatch(/id: "careerCopilot"[\s\S]*?职引求职助手/);
    const copilot = readFileSync("src/sections/CareerCopilot.tsx", "utf8");
    expect(copilot).toContain("职引助手");
    expect(copilot).not.toContain("职引求职助手");
  });
});
