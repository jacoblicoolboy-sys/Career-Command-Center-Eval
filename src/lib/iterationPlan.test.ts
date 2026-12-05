import { describe, expect, it } from "vitest";
import {
  DEFAULT_ITERATION_FILTER,
  ITERATION_PLAN_SEED,
  filterIterationItems,
  iterationModules,
  loadIterationPlan,
  normalizeIterationItem,
  resolveShimoLink,
  saveIterationPlan,
  validateStoredIterations,
  type IterationPlanItem,
} from "./iterationPlan";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

describe("R1 iteration plan", () => {
  it("seeds seven complete eval requirements", () => {
    expect(ITERATION_PLAN_SEED).toHaveLength(7);
    for (const item of ITERATION_PLAN_SEED) {
      expect(item.id).toBeTruthy();
      expect(item.title).toBeTruthy();
      expect(item.module).toBeTruthy();
      expect(["P0", "P1", "P2"]).toContain(item.priority);
      expect(item.description.length).toBeGreaterThan(20);
      expect(item.createdAt).toBeTruthy();
      expect(item.updatedAt).toBeTruthy();
    }
  });

  it("filters by module priority status and sorts priority or update time", () => {
    const p1 = filterIterationItems(ITERATION_PLAN_SEED, { ...DEFAULT_ITERATION_FILTER, priority: "P1" });
    expect(p1).toHaveLength(5);
    const notepadP2 = filterIterationItems(ITERATION_PLAN_SEED, { module: "记事本", priority: "P2" });
    expect(notepadP2.map((item) => item.id)).toEqual(["iteration-002"]);

    const updated = ITERATION_PLAN_SEED.map((item) => ({ ...item }));
    updated[1].updatedAt = "2026-12-10T00:00:00.000Z";
    const byUpdated = filterIterationItems(updated, { sort: "updated" });
    expect(byUpdated[0].id).toBe("iteration-002");
  });

  it("creates valid items and persists/reloads", () => {
    const storage = memoryStorage();
    const loaded = loadIterationPlan(storage);
    const item = normalizeIterationItem({
      title: "新迭代",
      module: "评测",
      priority: "P0",
      status: "想法",
      description: "详细说明",
      note: "",
      externalUrl: "",
    }, { now: "2026-12-04T00:00:00.000Z" });
    const next = [item, ...loaded.items];
    expect(saveIterationPlan(next, storage).ok).toBe(true);
    const reloaded = loadIterationPlan(storage);
    expect(reloaded.items[0].title).toBe("新迭代");
    expect(reloaded.available).toBe(true);
  });

  it("recovers from corrupt JSON and invalid stored shape", () => {
    const corrupt = memoryStorage({ "career-command-center:iteration-plan:v1": "{bad" });
    expect(loadIterationPlan(corrupt).warning).toContain("JSON");
    const invalid = memoryStorage({
      "career-command-center:iteration-plan:v1": JSON.stringify({ version: 1, items: [{ id: "x" }] }),
    });
    const result = loadIterationPlan(invalid);
    expect(result.warning).toContain("损坏");
    expect(result.items).toHaveLength(7);
    expect(validateStoredIterations([{ id: "x" }]).ok).toBe(false);
  });

  it("rejects unsafe external URLs and resolves safe Shimo link", () => {
    expect(() => normalizeIterationItem({
      title: "t", module: "m", priority: "P2", status: "想法", description: "d", externalUrl: "javascript:alert(1)",
    })).toThrow(/http/);
    expect(resolveShimoLink({}).configured).toBe(false);
    const link = resolveShimoLink({ shimoUrl: "https://shimo.example.test/doc" });
    expect(link.href).toBe("https://shimo.example.test/doc");
    expect(resolveShimoLink({ shimoUrl: "javascript:alert(1)" }).configured).toBe(false);
  });

  it("lists modules and excludes archived by default", () => {
    const items: IterationPlanItem[] = [
      { ...ITERATION_PLAN_SEED[0], archived: true },
      ITERATION_PLAN_SEED[1],
    ];
    expect(iterationModules(items)).toEqual(["全部", "整体", "记事本"]);
    expect(filterIterationItems(items)).toHaveLength(1);
    expect(filterIterationItems(items, { includeArchived: true })).toHaveLength(2);
    expect(filterIterationItems(items, { includeArchived: true, archiveOnly: true })).toHaveLength(1);
  });
});
