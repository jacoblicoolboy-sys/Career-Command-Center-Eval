import { describe, expect, it } from "vitest";
import type { TargetCompany } from "@contracts/careerFlow";
import { createMatchReport } from "./careerMatch";
import {
  CAREER_FLOW_KEYS,
  addTargetToList,
  createFollowUpTask,
  isValidDueDate,
  loadReports,
  loadTargets,
  markTargetSearchStarted,
  readCollection,
  sanitizeTarget,
  saveTargets,
  updateReportInList,
  updateTargetInList,
  upsertReportInList,
  writeCollection,
  type StorageLike,
} from "./careerFlowStore";
import { makeJob, makeResume } from "@/test/careerFlowFixtures";

class MemoryStorage implements StorageLike {
  values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function target(overrides: Partial<TargetCompany> = {}): TargetCompany {
  return {
    id: "target-1",
    companyId: "company-1",
    priority: "medium",
    status: "pending",
    notes: "原始备注",
    tags: ["AI"],
    addedAt: "2026-11-28T08:00:00.000Z",
    ...overrides,
  };
}

describe("target list operations", () => {
  it("adds once, edits personal fields, and records search without resetting notes", () => {
    const added = addTargetToList([], "company-1", "2026-11-28T08:00:00.000Z");
    expect(added.duplicate).toBe(false);
    expect(added.targets).toHaveLength(1);

    const edited = updateTargetInList(added.targets, added.target.id, {
      priority: "high",
      status: "interested",
      notes: "保留这段备注",
      tags: ["重点", "游戏"],
    });
    const duplicate = addTargetToList(edited, "company-1");
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.targets).toBe(edited);
    expect(duplicate.target.notes).toBe("保留这段备注");

    const searched = markTargetSearchStarted(edited, added.target.id, "2026-11-28T09:00:00.000Z");
    expect(searched.found).toBe(true);
    expect(searched.target?.status).toBe("interested");
    expect(searched.target?.lastSearchedAt).toBe("2026-11-28T09:00:00.000Z");
    expect(searched.target?.notes).toBe("保留这段备注");
    expect(searched.target?.tags).toEqual(["重点", "游戏"]);

    const corrected = updateTargetInList(searched.targets, added.target.id, {
      lastSearchedAt: "2026-11-28T11:30:00.000Z",
    });
    expect(corrected[0].lastSearchedAt).toBe("2026-11-28T11:30:00.000Z");
    expect(corrected[0].notes).toBe("保留这段备注");

    const pending = updateTargetInList(edited, added.target.id, { status: "pending" });
    const searchedPending = markTargetSearchStarted(pending, added.target.id, "2026-11-28T10:00:00.000Z");
    expect(searchedPending.target?.status).toBe("searched");
    expect(markTargetSearchStarted(pending, "missing", "2026-11-28T10:00:00.000Z").found).toBe(false);
  });

  it("persists and restores targets through the versioned storage envelope", () => {
    const storage = new MemoryStorage();
    const initial = target();
    expect(saveTargets([initial], storage).ok).toBe(true);
    const raw = JSON.parse(storage.getItem(CAREER_FLOW_KEYS.targets)!);
    expect(raw.version).toBe(1);
    const loaded = loadTargets(storage);
    expect(loaded.status).toBe("ok");
    expect(loaded.items).toEqual([initial]);
  });
});

describe("storage corruption and availability", () => {
  it("distinguishes empty, corrupt JSON, wrong version and non-array data", () => {
    const storage = new MemoryStorage();
    expect(loadTargets(storage).status).toBe("empty");

    storage.setItem(CAREER_FLOW_KEYS.targets, "{not-json");
    const corrupt = loadTargets(storage);
    expect(corrupt.status).toBe("corrupt");
    expect(corrupt.items).toEqual([]);
    expect(corrupt.warning).toContain("无法解析");

    storage.setItem(CAREER_FLOW_KEYS.targets, JSON.stringify({ version: 99, data: [] }));
    const versioned = loadTargets(storage);
    expect(versioned.status).toBe("version");
    expect(versioned.warning).toContain("版本");
    expect(storage.getItem(CAREER_FLOW_KEYS.targets)).toContain("99");

    storage.setItem(CAREER_FLOW_KEYS.targets, JSON.stringify({ version: 1, data: {} }));
    expect(loadTargets(storage).status).toBe("corrupt");
  });

  it("keeps valid records and reports discarded malformed records", () => {
    const storage = new MemoryStorage();
    const valid = target();
    storage.setItem(CAREER_FLOW_KEYS.targets, JSON.stringify({
      version: 1,
      data: [null, { id: "broken" }, valid],
    }));
    const loaded = loadTargets(storage);
    expect(loaded.items).toEqual([valid]);
    expect(loaded.discarded).toBe(2);
    expect(loaded.status).toBe("invalid");
    expect(loaded.warning).toContain("忽略 2 条");
  });

  it("sanitizes invalid enum values without crashing and preserves notes", () => {
    const result = sanitizeTarget({ id: "target-1", companyId: "company-1", priority: "urgent", status: "unknown", notes: 42 });
    expect(result?.priority).toBe("medium");
    expect(result?.status).toBe("pending");
    expect(result?.notes).toBe("");
  });

  it("reports unavailable storage on read and write instead of throwing", () => {
    const storage: StorageLike = {
      getItem() { throw new Error("denied"); },
      setItem() { throw new Error("denied"); },
    };
    const loaded = loadTargets(storage);
    expect(loaded.status).toBe("unavailable");
    expect(loaded.warning).toContain("存储不可用");
    const saved = saveTargets([], storage);
    expect(saved.ok).toBe(false);
    expect(saved.warning).toContain("刷新后可能丢失");
  });

  it("restores unversioned and v0 lists while filling missing target fields", () => {
    const storage = new MemoryStorage();
    storage.setItem(CAREER_FLOW_KEYS.targets, JSON.stringify([{ id: "legacy-1", companyId: "company-1", notes: "旧备注" }]));
    const unversioned = loadTargets(storage);
    expect(unversioned.items[0]).toMatchObject({
      id: "legacy-1",
      companyId: "company-1",
      notes: "旧备注",
      priority: "medium",
      status: "pending",
      tags: [],
    });
    expect(unversioned.warning).toContain("无版本号");

    storage.setItem(CAREER_FLOW_KEYS.targets, JSON.stringify({
      version: 0,
      data: [{ id: "legacy-2", companyId: "company-2", priority: "high" }],
    }));
    const v0 = loadTargets(storage);
    expect(v0.items[0]).toMatchObject({ id: "legacy-2", priority: "high", status: "pending", notes: "" });
    expect(v0.warning).toContain("v0");
  });

  it("accepts a legacy report without schemaVersion and fills editable fields", () => {
    const storage = new MemoryStorage();
    const report = createMatchReport(makeJob(), makeResume(), { id: "report-old", generatedAt: "2026-11-28T08:00:00.000Z" });
    const legacy = { ...report } as Record<string, unknown>;
    delete legacy.schemaVersion;
    delete legacy.customSummary;
    delete legacy.supplement;
    storage.setItem(CAREER_FLOW_KEYS.reports, JSON.stringify({ version: 1, data: [legacy] }));
    const loaded = loadReports(storage);
    expect(loaded.items[0]).toMatchObject({ id: "report-old", customSummary: "", supplement: "" });
  });

  it("does not let one malformed report discard a valid historical report", () => {
    const storage = new MemoryStorage();
    const report = createMatchReport(makeJob(), makeResume(), { id: "report-valid", generatedAt: "2026-11-28T08:00:00.000Z" });
    writeCollection(CAREER_FLOW_KEYS.reports, [report], storage);
    const envelope = JSON.parse(storage.getItem(CAREER_FLOW_KEYS.reports)!);
    envelope.data.unshift({ id: "broken-report" });
    storage.setItem(CAREER_FLOW_KEYS.reports, JSON.stringify(envelope));
    const loaded = loadReports(storage);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].id).toBe("report-valid");
    expect(loaded.items[0].dimensions).toHaveLength(4);
    expect(loaded.items[0].job.company).toBe("评测公司");
  });
});

describe("report list persistence", () => {
  it("upserts and edits immutably without changing report identity", () => {
    const report = createMatchReport(makeJob(), makeResume(), { id: "report-1", generatedAt: "2026-11-28T08:00:00.000Z" });
    const reports = upsertReportInList([], report);
    const edited = updateReportInList(reports, report.id, { customSummary: "新摘要", supplement: "新补充" });
    expect(edited[0].customSummary).toBe("新摘要");
    expect(edited[0].supplement).toBe("新补充");
    expect(reports[0].customSummary).not.toBe("新摘要");
    expect(upsertReportInList(edited, { ...report, score: 90 })).toHaveLength(1);
    expect(upsertReportInList(edited, { ...report, score: 90 })[0].score).toBe(90);
  });
});

describe("follow-up task validation and duplication", () => {
  const report = createMatchReport(makeJob(), makeResume(), { id: "report-task", generatedAt: "2026-11-28T08:00:00.000Z" });
  const input = { title: "  跟进评测岗位  ", notes: "  准备项目材料  ", dueDate: "2026-12-05" };

  it("creates a task with all association IDs and trimmed content", () => {
    const result = createFollowUpTask([], report, input, { id: "task-1", now: "2026-11-28T08:00:00.000Z" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.task).toMatchObject({
      id: "task-1",
      reportId: "report-task",
      jobId: report.jobId,
      resumeId: report.resumeId,
      title: "跟进评测岗位",
      notes: "准备项目材料",
      dueDate: "2026-12-05",
      completed: false,
    });
    const duplicate = createFollowUpTask(result.tasks, report, input, { id: "task-2" });
    expect(duplicate.ok).toBe(false);
    if (duplicate.ok || duplicate.code !== "duplicate") throw new Error("Expected duplicate task");
    expect(duplicate.existing.id).toBe("task-1");
  });

  it.each([
    [{ title: "   ", notes: "", dueDate: "2026-12-05" }, "事项不能为空"],
    [{ title: "跟进", notes: "", dueDate: "" }, "请选择下次跟进日期"],
    [{ title: "跟进", notes: "", dueDate: "not-a-date" }, "日期无效"],
    [{ title: "跟进", notes: "", dueDate: "2026-02-30" }, "日期无效"],
    [{ title: "跟进", notes: "", dueDate: "2026-13-01" }, "日期无效"],
  ])("rejects invalid task input %j", (value, message) => {
    const result = createFollowUpTask([], report, value);
    expect(result.ok).toBe(false);
    if (result.ok || result.code !== "validation") throw new Error("Expected validation failure");
    expect(result.message).toContain(message);
  });

  it("accepts real leap days and rejects impossible ones", () => {
    expect(isValidDueDate("2028-02-29")).toBe(true);
    expect(isValidDueDate("2026-02-29")).toBe(false);
    expect(isValidDueDate("2026-11-28")).toBe(true);
    expect(isValidDueDate("2026-1-01")).toBe(false);
  });
});

describe("generic collection recovery", () => {
  it("returns an empty list for an empty store without writing to it", () => {
    const storage = new MemoryStorage();
    const result = readCollection("missing", () => null, storage);
    expect(result.status).toBe("empty");
    expect(storage.getItem("missing")).toBeNull();
  });
});
