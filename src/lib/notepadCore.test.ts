import { describe, expect, it, vi } from "vitest";
import {
  createHoldGate,
  createRequestCoordinator,
  fingerprintItems,
  readDailyAssessment,
  writeDailyAssessment,
  readNotepadCache,
  writeNotepadCache,
} from "../../public/projects/notepad/core.js";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

const cachedItem = { id: "todo-1", title: "提交周报", kind: "todo", done: false, tags: [], request_id: "input-cache-1" };

describe("notepad success cache", () => {
  it("restores the last successful payload", () => {
    const storage = new MemoryStorage();
    expect(writeNotepadCache(storage, [cachedItem], { has_key: false }, "2026-12-04T00:00:00.000Z").ok).toBe(true);
    const restored = readNotepadCache(storage);
    expect(restored.status).toBe("ok");
    expect(restored.items[0]).toMatchObject({ id: "todo-1", title: "提交周报" });
    expect(restored.items[0]?.request_id).toBe("input-cache-1");
    expect(restored.savedAt).toBe("2026-12-04T00:00:00.000Z");
  });

  it("handles broken JSON, incompatible versions and unavailable storage", () => {
    const storage = new MemoryStorage();
    storage.setItem("career-ops-notepad-success-v1", "bad-json");
    expect(readNotepadCache(storage).status).toBe("corrupt");
    storage.setItem("career-ops-notepad-success-v1", JSON.stringify({ version: 99, savedAt: new Date().toISOString(), items: [] }));
    expect(readNotepadCache(storage).status).toBe("incompatible");
    expect(readNotepadCache(null).status).toBe("unavailable");
    expect(writeNotepadCache(null, [], {}).ok).toBe(false);
  });

  it("survives storage read and write exceptions", () => {
    const storage = {
      getItem() { throw new Error("denied"); },
      setItem() { throw new Error("quota"); },
    };
    expect(readNotepadCache(storage).status).toBe("unavailable");
    expect(writeNotepadCache(storage, [cachedItem], {}).ok).toBe(false);
  });

  it("drops invalid entries without losing valid cached entries", () => {
    const storage = new MemoryStorage();
    storage.setItem("career-ops-notepad-success-v1", JSON.stringify({ version: 1, savedAt: new Date().toISOString(), items: [cachedItem, { id: "broken" }] }));
    const restored = readNotepadCache(storage);
    expect(restored.items).toHaveLength(1);
    expect(restored.error).toContain("部分损坏");
  });
});

describe("daily board assessment cache", () => {
  const result = { summary: "总结", focus: "重点", advice: ["一"], generated_at: "2026-12-05T08:00:00.000Z", count: 1, readonly: true };

  it("hits only the same day, board and item fingerprint", () => {
    const storage = new MemoryStorage();
    expect(writeDailyAssessment(storage, "todo", "v1", result, "2026-12-05").ok).toBe(true);
    expect(readDailyAssessment(storage, "todo", "v1", "2026-12-05")).toMatchObject({ hit: true, result });
    expect(readDailyAssessment(storage, "todo", "v2", "2026-12-05").hit).toBe(false);
    expect(readDailyAssessment(storage, "note", "v1", "2026-12-05").hit).toBe(false);
    expect(readDailyAssessment(storage, "todo", "v1", "2026-12-06").hit).toBe(false);
  });

  it("keeps independent todo and note entries and limits advice", () => {
    const storage = new MemoryStorage();
    expect(writeDailyAssessment(storage, "todo", "v1", { ...result, advice: ["一", "二", "三", "四"] }, "2026-12-05").ok).toBe(true);
    expect(writeDailyAssessment(storage, "note", "v1", result, "2026-12-05").ok).toBe(true);
    expect(readDailyAssessment(storage, "todo", "v1", "2026-12-05").result?.advice).toEqual(["一", "二", "三"]);
    expect(readDailyAssessment(storage, "note", "v1", "2026-12-05").hit).toBe(true);
  });

  it("handles corrupt caches and unavailable storage without throwing", () => {
    const storage = new MemoryStorage();
    storage.setItem("career-ops-notepad-assessment-v1", "broken");
    expect(readDailyAssessment(storage, "todo", "v1", "2026-12-05").hit).toBe(false);
    expect(writeDailyAssessment(null, "todo", "v1", result, "2026-12-05").ok).toBe(false);
    expect(readDailyAssessment(null, "todo", "v1", "2026-12-05").hit).toBe(false);
  });
});

describe("notepad request ordering", () => {
  it("rejects older requests and responses arriving after local mutations", () => {
    const coordinator = createRequestCoordinator();
    const old = coordinator.begin();
    const latest = coordinator.begin();
    expect(coordinator.accepts(old)).toBe(false);
    expect(coordinator.accepts(latest)).toBe(true);
    coordinator.mutate();
    expect(coordinator.accepts(latest)).toBe(false);
    const afterMutation = coordinator.begin();
    expect(coordinator.accepts(afterMutation)).toBe(true);
  });
});

describe("notepad assessment snapshots", () => {
  it("normalizes malformed legacy tags instead of throwing", () => {
    expect(() => fingerprintItems([{ id: "legacy", title: "旧待办", tags: "invalid" }])).not.toThrow();
    expect(fingerprintItems([{ id: "legacy", tags: "invalid" }])).toBe(fingerprintItems([{ id: "legacy", tags: [] }]));
  });
});

describe("hold gate", () => {
  it("does not start for a short press", () => {
    vi.useFakeTimers();
    const start = vi.fn();
    const finish = vi.fn();
    const gate = createHoldGate({ thresholdMs: 350, onStart: start, onFinish: finish });
    gate.begin(1, 0, 0);
    vi.advanceTimersByTime(200);
    gate.end(1);
    vi.advanceTimersByTime(500);
    expect(start).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(false, false);
    vi.useRealTimers();
  });

  it("starts once after threshold and finishes once on release", () => {
    vi.useFakeTimers();
    const start = vi.fn();
    const finish = vi.fn();
    const gate = createHoldGate({ thresholdMs: 350, onStart: start, onFinish: finish });
    gate.begin("mouse", 0, 0);
    vi.advanceTimersByTime(351);
    gate.end("mouse");
    gate.end("mouse");
    expect(start).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith(true, false);
    vi.useRealTimers();
  });

  it("cancels on slide out and interruption", () => {
    vi.useFakeTimers();
    const finish = vi.fn();
    const cancelChange = vi.fn();
    const gate = createHoldGate({ thresholdMs: 350, onFinish: finish, onCancelChange: cancelChange });
    gate.begin("touch", 10, 100);
    vi.advanceTimersByTime(350);
    gate.move("touch", 10, 100, false);
    expect(cancelChange).toHaveBeenCalledWith(true);
    gate.cancel("touch");
    expect(finish).toHaveBeenCalledWith(true, true);
    expect(gate.state().active).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it("cancels a pending gesture before the timer can start", () => {
    vi.useFakeTimers();
    const start = vi.fn();
    const finish = vi.fn();
    const gate = createHoldGate({ thresholdMs: 350, onStart: start, onFinish: finish });
    gate.begin(2, 0, 0);
    gate.move(2, 30, 0, true);
    vi.advanceTimersByTime(500);
    expect(start).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(false, true);
    vi.useRealTimers();
  });
});
