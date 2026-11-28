import { describe, expect, it } from "vitest";
import type { Company, TargetCompany } from "@contracts/careerFlow";
import {
  EMPTY_TARGET_FILTERS,
  dateTimeToLocalInput,
  filterTargetCompanies,
  localInputToIso,
} from "./targetFilters";

const companies: Company[] = [
  {
    id: "company-ai", name: "AI 公司", industry: "人工智能", directions: ["AI／大模型"], type: "growth",
    source: "test", updatedAt: "2026-11-28", growthReason: "仅用于职业观察，不构成发展结论。",
  },
  {
    id: "company-game", name: "游戏公司", industry: "游戏", directions: ["游戏互动娱乐"], type: "mature",
    source: "test", updatedAt: "2026-11-28",
  },
];

function target(id: string, companyId: string, patch: Partial<TargetCompany> = {}): TargetCompany {
  return {
    id,
    companyId,
    priority: "medium",
    status: "pending",
    notes: "",
    tags: [],
    addedAt: "2026-11-28T00:00:00.000Z",
    ...patch,
  };
}

describe("target list filters", () => {
  const now = new Date(2026, 10, 28, 12, 0, 0).getTime();
  const targets = [
    target("never", "company-ai", { notes: "准备 AI 项目案例", tags: ["重点", "Agent"] }),
    target("today", "company-game", {
      priority: "high", status: "searched", notes: "游戏岗位待反馈", tags: ["游戏"],
      lastSearchedAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
    }),
    target("old", "company-ai", {
      priority: "low", status: "paused", notes: "暂缓", tags: ["观察"],
      lastSearchedAt: new Date(now - 15 * 24 * 60 * 60 * 1000).toISOString(),
    }),
  ];

  it("filters by notes, tags, industry, priority and status without mutating data", () => {
    const snapshot = JSON.stringify({ targets, companies });
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, query: "AI 项目" }, now).map(item => item.id)).toEqual(["never"]);
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, tag: "agent" }, now).map(item => item.id)).toEqual(["never"]);
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, industry: "游戏" }, now).map(item => item.id)).toEqual(["today"]);
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, priority: "high", status: "searched" }, now).map(item => item.id)).toEqual(["today"]);
    expect(JSON.stringify({ targets, companies })).toBe(snapshot);
  });

  it("filters never, today, seven-day and thirty-day search times", () => {
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, searchRange: "never" }, now).map(item => item.id)).toEqual(["never"]);
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, searchRange: "today" }, now).map(item => item.id)).toEqual(["today"]);
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, searchRange: "7d" }, now).map(item => item.id)).toEqual(["today"]);
    expect(filterTargetCompanies(targets, companies, { ...EMPTY_TARGET_FILTERS, searchRange: "30d" }, now).map(item => item.id).sort()).toEqual(["old", "today"]);
  });

  it("converts manually edited local search time and handles empty or invalid values", () => {
    const iso = localInputToIso("2026-11-28T09:30");
    expect(iso).toBeDefined();
    expect(dateTimeToLocalInput(iso)).toBe("2026-11-28T09:30");
    expect(localInputToIso("")).toBeUndefined();
    expect(dateTimeToLocalInput("not-a-date")).toBe("");
  });
});
