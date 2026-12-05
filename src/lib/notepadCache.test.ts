import { describe, expect, it } from "vitest";
import * as NotepadCache from "../../public/projects/notepad/notepad-cache.js";

describe("R2 notepad local cache", () => {
  it("writes and reads a versioned successful state", () => {
    const storage = NotepadCache.memoryStorage();
    expect(NotepadCache.writeCache(storage, {
      items: [{ id: "1", title: "复查血压", kind: "todo", tags: ["健康"] }],
      board: "todo",
      filter: "all",
    })).toBe(true);
    const result = NotepadCache.readCache(storage);
    expect(result.ok).toBe(true);
    expect(result.corrupted).toBe(false);
    expect(result.items[0]?.title).toBe("复查血压");
    expect(result.board).toBe("todo");
  });

  it("treats broken JSON, wrong version and invalid item arrays as corrupt", () => {
    const storage = NotepadCache.memoryStorage();
    storage.setItem(NotepadCache.CACHE_KEY, "{broken");
    expect(NotepadCache.readCache(storage).corrupted).toBe(true);

    storage.setItem(NotepadCache.CACHE_KEY, JSON.stringify({ version: 9, items: [] }));
    expect(NotepadCache.readCache(storage).corrupted).toBe(true);

    storage.setItem(NotepadCache.CACHE_KEY, JSON.stringify({ version: 1, items: [{ noTitle: true }] }));
    expect(NotepadCache.readCache(storage).corrupted).toBe(true);
  });

  it("degrades when storage throws", () => {
    const storage = {
      getItem() { throw new Error("blocked"); },
      setItem() { throw new Error("blocked"); },
      removeItem() { throw new Error("blocked"); },
    };
    expect(NotepadCache.readCache(storage).available).toBe(false);
    expect(NotepadCache.writeCache(storage, { items: [] })).toBe(false);
  });

  it("guards out-of-order refreshes so stale responses cannot overwrite newer state", () => {
    const guard = NotepadCache.createRequestGuard();
    const first = guard.next();
    const second = guard.next();
    expect(guard.isLatest(first)).toBe(false);
    expect(guard.isLatest(second)).toBe(true);
  });

  it("preserves the last successful timestamp supplied by the runtime", () => {
    const storage = NotepadCache.memoryStorage();
    const savedAt = "2026-12-04T01:00:00.000Z";
    NotepadCache.writeCache(storage, { items: [], savedAt, board: "todo", filter: "all" });
    expect(NotepadCache.readCache(storage).savedAt).toBe(savedAt);
  });

  it("detects mutations that raced with an in-flight background refresh", () => {
    expect(NotepadCache.isMutationRace(0, 0)).toBe(false);
    expect(NotepadCache.isMutationRace(2, 2)).toBe(false);
    expect(NotepadCache.isMutationRace(2, 3)).toBe(true);
  });
});
