import { describe, expect, it } from "vitest";
import { ITERATION_PLAN_SEED } from "@/data/iterationPlanSeed";
import { readEnvelope, writeEnvelope, type StorageLike } from "@/lib/careerStorage";
import {
  EMPTY_ITERATION_DRAFT,
  createIterationPlanItem,
  filterIterationPlanItems,
  iterationPlanStats,
  loadIterationPlanInitialState,
  normalizeExternalUrl,
  parseIterationPlanItem,
  removeIterationPlanItem,
  setIterationArchived,
  sortIterationPlanItems,
  updateIterationPlanItem,
  validateIterationDraft,
} from "@/lib/iterationPlan";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
}

const now = "2026-12-04T10:00:00.000Z";

describe("R1 iteration plan data", () => {
  it("ships exactly the seven first-round items with complete fields", () => {
    expect(ITERATION_PLAN_SEED).toHaveLength(7);
    expect(new Set(ITERATION_PLAN_SEED.map((item) => item.id)).size).toBe(7);
    for (const item of ITERATION_PLAN_SEED) {
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.module.length).toBeGreaterThan(0);
      expect(["P0", "P1", "P2"]).toContain(item.priority);
      expect(["想法", "待评估", "待开发", "进行中", "已完成", "已发布"]).toContain(item.status);
      expect(item.description.length).toBeGreaterThan(0);
      expect(item.createdAt).toBeTruthy();
      expect(item.updatedAt).toBeTruthy();
    }
    expect(ITERATION_PLAN_SEED.find((item) => item.id === "iteration-006")?.module).toBe("求职助手");
  });

  it("validates required fields and rejects unsafe external links", () => {
    const empty = validateIterationDraft(EMPTY_ITERATION_DRAFT);
    expect(empty.value).toBeNull();
    expect(empty.errors.title).toBeTruthy();
    expect(empty.errors.module).toBeTruthy();

    expect(normalizeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeExternalUrl("https://user:pass@example.com/doc")).toBeNull();
    expect(normalizeExternalUrl("https://example.com/doc")).toBe("https://example.com/doc");

    const invalid = validateIterationDraft({ ...EMPTY_ITERATION_DRAFT, title: "x", module: "整体", externalUrl: "ftp://example.com" });
    expect(invalid.errors.externalUrl).toBeTruthy();
  });

  it("creates, edits, archives and deletes items", () => {
    const item = createIterationPlanItem(
      { ...EMPTY_ITERATION_DRAFT, title: "新迭代", module: "整体", priority: "P0", status: "想法" },
      now,
      "iteration-new",
    );
    expect(item.id).toBe("iteration-new");
    expect(item.updatedAt).toBe(now);
    expect(item.archived).toBe(false);

    const edited = updateIterationPlanItem([item], item.id, { ...item, title: "更新后的迭代" }, "2026-12-04T11:00:00.000Z");
    expect(edited[0].title).toBe("更新后的迭代");
    expect(edited[0].updatedAt).toBe("2026-12-04T11:00:00.000Z");

    const archived = setIterationArchived(edited, item.id, true, "2026-12-04T12:00:00.000Z");
    expect(archived[0].archived).toBe(true);
    expect(iterationPlanStats(archived).archived).toBe(1);
    expect(removeIterationPlanItem(archived, item.id)).toHaveLength(0);
  });

  it("filters by module, priority, status, keyword and archive state", () => {
    const filters = { module: "记事本", priority: "P1", status: "待开发", keyword: "", includeArchived: false };
    const matched = filterIterationPlanItems(ITERATION_PLAN_SEED, filters);
    expect(matched.length).toBeGreaterThan(0);
    expect(matched.every((item) => item.module === "记事本" && item.priority === "P1" && item.status === "待开发")).toBe(true);

    const keyword = filterIterationPlanItems(ITERATION_PLAN_SEED, { ...filters, module: "", priority: "", status: "", keyword: "FunASR" });
    expect(keyword.map((item) => item.id)).toEqual(["iteration-007"]);

    const archivedItem = { ...ITERATION_PLAN_SEED[0], archived: true };
    expect(filterIterationPlanItems([archivedItem], { ...filters, module: "", priority: "", status: "" })).toHaveLength(0);
    expect(filterIterationPlanItems([archivedItem], { ...filters, module: "", priority: "", status: "", includeArchived: true })).toHaveLength(1);
  });

  it("sorts by priority and updated time in both directions", () => {
    const sample = [
      { ...ITERATION_PLAN_SEED[1], id: "p2", priority: "P2" as const, updatedAt: "2026-12-03T09:00:00+08:00" },
      { ...ITERATION_PLAN_SEED[2], id: "p1", priority: "P1" as const, updatedAt: "2026-12-04T09:00:00+08:00" },
      { ...ITERATION_PLAN_SEED[3], id: "p0", priority: "P0" as const, updatedAt: "2026-12-02T09:00:00+08:00" },
    ];
    expect(sortIterationPlanItems(sample, "priority", "asc").map((item) => item.id)).toEqual(["p0", "p1", "p2"]);
    expect(sortIterationPlanItems(sample, "priority", "desc").map((item) => item.id)).toEqual(["p2", "p1", "p0"]);
    expect(sortIterationPlanItems(sample, "updatedAt", "desc").map((item) => item.id)).toEqual(["p1", "p2", "p0"]);
    expect(sortIterationPlanItems(sample, "updatedAt", "asc").map((item) => item.id)).toEqual(["p0", "p2", "p1"]);
  });

  it("drops corrupt records and normalizes legacy module naming", () => {
    expect(parseIterationPlanItem(null)).toBeNull();
    expect(parseIterationPlanItem({ id: "x", title: "", module: "整体" })).toBeNull();
    const parsed = parseIterationPlanItem({
      ...ITERATION_PLAN_SEED[5],
      module: "职引求职助手",
      externalUrl: "javascript:alert(1)",
    });
    expect(parsed?.externalUrl).toBe("");
    expect(parsed?.title).toBe(ITERATION_PLAN_SEED[5].title);
    const legacy = parseIterationPlanItem({ ...ITERATION_PLAN_SEED[5], module: "职引求职助手" });
    expect(legacy?.module).toBe("求职助手");
    const older = parseIterationPlanItem({ ...ITERATION_PLAN_SEED[5], module: "职引助手" });
    expect(older?.module).toBe("求职助手");
  });

  it("round-trips the versioned envelope and handles damage/version mismatch/storage unavailable", () => {
    const storage = memoryStorage();
    const write = writeEnvelope("ops-iteration-plan-v1", ITERATION_PLAN_SEED, storage);
    expect(write.ok).toBe(true);
    const read = readEnvelope("ops-iteration-plan-v1", parseIterationPlanItem, storage);
    expect(read.items).toHaveLength(7);
    expect(read.error).toBe("");

    storage.data.set("ops-iteration-plan-v1", "{broken");
    const broken = readEnvelope("ops-iteration-plan-v1", parseIterationPlanItem, storage);
    expect(broken.items).toHaveLength(0);
    expect(broken.error).toContain("损坏");

    storage.data.set("ops-iteration-plan-v1", JSON.stringify({ version: 999, updatedAt: now, items: ITERATION_PLAN_SEED }));
    const mismatch = readEnvelope("ops-iteration-plan-v1", parseIterationPlanItem, storage);
    expect(mismatch.items).toHaveLength(0);
    expect(mismatch.versionMismatch).toBe(true);

    const unavailable = readEnvelope("ops-iteration-plan-v1", parseIterationPlanItem, null);
    expect(unavailable.available).toBe(false);
    expect(unavailable.error).toContain("不可用");
  });
});


describe("R1 initialization edge cases", () => {
  it("seeds exactly once and preserves an intentionally empty plan", () => {
    const storage = memoryStorage();
    const first = loadIterationPlanInitialState(storage, "2026-12-04T10:00:00.000Z");
    expect(first.items).toHaveLength(7);
    expect(first.warning).toBe("");
    const second = loadIterationPlanInitialState(storage, "2026-12-05T10:00:00.000Z");
    expect(second.items).toHaveLength(7);
    expect(second.lastSavedAt).toBeTruthy();

    const empty = memoryStorage();
    writeEnvelope("ops-iteration-plan-v1", [], empty);
    const loaded = loadIterationPlanInitialState(empty, "2026-12-06T10:00:00.000Z");
    expect(loaded.items).toHaveLength(0);
    expect(loaded.warning).toBe("");
  });

  it("recovers from corrupt and old-version data instead of showing a blank plan", () => {
    const corrupt = memoryStorage({ "ops-iteration-plan-v1": "{broken" });
    const fromCorrupt = loadIterationPlanInitialState(corrupt, "2026-12-04T10:00:00.000Z");
    expect(fromCorrupt.items).toHaveLength(7);
    expect(fromCorrupt.warning).toContain("损坏");

    const old = memoryStorage({
      "ops-iteration-plan-v1": JSON.stringify({ version: 0, updatedAt: "2026-12-01T00:00:00.000Z", items: [] }),
    });
    const fromOld = loadIterationPlanInitialState(old, "2026-12-04T10:00:00.000Z");
    expect(fromOld.items).toHaveLength(7);
    expect(fromOld.warning).toContain("版本");
  });

  it("keeps the plan usable when storage writes fail", () => {
    const failing: StorageLike = {
      getItem: () => null,
      setItem: () => { throw new Error("quota"); },
    };
    const loaded = loadIterationPlanInitialState(failing, "2026-12-04T10:00:00.000Z");
    expect(loaded.items).toHaveLength(7);
    expect(loaded.warning).toContain("本地保存失败");
    expect(loaded.lastSavedAt).toBe("");
  });
});
