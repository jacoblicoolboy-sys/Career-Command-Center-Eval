import { describe, expect, it } from "vitest";
import { CAREER_STORAGE, type TargetListItem } from "@contracts/careerFlow";
import {
  dateTimeToLocalInput,
  filterTargetItems,
  localInputToIso,
  updateTargetItem,
} from "./targetList";
import { loadTargetView, saveTargetView, type StorageLike, type TargetViewState } from "./careerStorage";

const NOW_ISO = "2026-11-28T08:00:00.000Z";

function item(id: string, patch: Partial<TargetListItem> = {}): TargetListItem {
  return {
    id,
    companyId: `company-${id}`,
    companyName: `公司 ${id}`,
    isCustom: true,
    priority: "medium",
    status: "pending",
    note: "",
    tags: [],
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...patch,
  };
}

class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe("target list note, tag and search-time filters", () => {
  const now = new Date(2026, 10, 28, 12, 0, 0).getTime();
  const items = [
    item("never", { note: "准备 AI 项目案例", tags: ["重点", "Agent"] }),
    item("today", {
      status: "searched",
      note: "等待反馈",
      tags: ["游戏"],
      lastSearchedAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
    }),
    item("old", {
      status: "paused",
      note: "暂缓",
      tags: ["观察"],
      lastSearchedAt: new Date(now - 15 * 24 * 60 * 60 * 1000).toISOString(),
    }),
  ];

  it("filters by company or note and by case-insensitive tag without mutation", () => {
    const snapshot = JSON.stringify(items);
    expect(filterTargetItems(items, { query: "AI 项目", now }).map(entry => entry.id)).toEqual(["never"]);
    expect(filterTargetItems(items, { tag: "agent", now }).map(entry => entry.id)).toEqual(["never"]);
    expect(filterTargetItems(items, { query: "公司 today", now }).map(entry => entry.id)).toEqual(["today"]);
    expect(JSON.stringify(items)).toBe(snapshot);
  });

  it("filters never, today, seven-day and thirty-day search states", () => {
    expect(filterTargetItems(items, { searchRange: "never", now }).map(entry => entry.id)).toEqual(["never"]);
    expect(filterTargetItems(items, { searchRange: "today", now }).map(entry => entry.id)).toEqual(["today"]);
    expect(filterTargetItems(items, { searchRange: "7d", now }).map(entry => entry.id)).toEqual(["today"]);
    expect(filterTargetItems(items, { searchRange: "30d", now }).map(entry => entry.id).sort()).toEqual(["old", "today"]);
  });

  it("edits and restores manual search time without changing personal notes", () => {
    const iso = localInputToIso("2026-11-28T09:30");
    expect(iso).toBeDefined();
    expect(dateTimeToLocalInput(iso)).toBe("2026-11-28T09:30");
    const edited = updateTargetItem(items, "never", {
      lastSearchedAt: iso ?? "",
      note: "保留备注",
    }, NOW_ISO);
    expect(edited.find(entry => entry.id === "never")).toMatchObject({
      lastSearchedAt: iso,
      note: "保留备注",
      tags: ["重点", "Agent"],
    });
    expect(localInputToIso("")).toBeUndefined();
    expect(dateTimeToLocalInput("bad-date")).toBe("");
  });

  it("persists the additional filter state and keeps legacy view fixtures readable", () => {
    const storage = new MemoryStorage();
    const view: TargetViewState = {
      view: "list",
      direction: "AI/大模型",
      industry: "",
      companyType: "",
      priority: "high",
      status: "searched",
      query: "",
      noteQuery: "项目",
      tag: "重点",
      searchRange: "7d",
    };
    expect(saveTargetView(view, storage).ok).toBe(true);
    expect(loadTargetView(storage)).toMatchObject({ noteQuery: "项目", tag: "重点", searchRange: "7d" });

    storage.values.clear();
    storage.setItem(CAREER_STORAGE.targetView, JSON.stringify({ version: 1, view: "list", query: "旧版" }));
    const legacy = loadTargetView(storage);
    expect(legacy.noteQuery).toBeUndefined();
    expect(legacy.tag).toBeUndefined();
    expect(legacy.searchRange).toBeUndefined();
  });
});
