import { describe, expect, it } from "vitest";
import {
  CAREER_DIRECTIONS,
  COMPANY_DIRECTORY,
  createCustomCompany,
  createTargetRecord,
  filterCompanies,
  findCompanyByName,
  markTargetSearchStarted,
  validateTargetRecord,
} from "./companies";
import { loadTargets, recordTargetSearchStarted, saveTargets, TARGET_STORAGE_KEY } from "./targets";
import { readCollection } from "./storage";
import { MemoryStorage } from "@/test/memoryStorage";

describe("company directory", () => {
  it("provides at least 30 unique, maintainable companies with required directions", () => {
    expect(COMPANY_DIRECTORY.length).toBeGreaterThanOrEqual(30);
    expect(new Set(COMPANY_DIRECTORY.map(company => company.id)).size).toBe(COMPANY_DIRECTORY.length);
    expect(new Set(COMPANY_DIRECTORY.map(company => company.name)).size).toBe(COMPANY_DIRECTORY.length);

    for (const direction of CAREER_DIRECTIONS) {
      expect(COMPANY_DIRECTORY.some(company => company.directions.includes(direction))).toBe(true);
    }
    expect(COMPANY_DIRECTORY.some(company => company.companyType === "established")).toBe(true);
    expect(COMPANY_DIRECTORY.some(company => company.companyType === "growth")).toBe(true);

    for (const company of COMPANY_DIRECTORY) {
      expect(company.sourceLabel).toContain("未实时核验");
      expect(company.dataUpdatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(company.verificationNote).toBeTruthy();
      if (company.companyType === "growth") expect(company.growthReason?.length).toBeGreaterThan(10);
    }
  });

  it("searches aliases and combines industry, direction and company type filters", () => {
    expect(findCompanyByName("Kimi")?.id).toBe("moonshot");
    expect(findCompanyByName("字节")?.id).toBe("bytedance");

    const aiGrowth = filterCompanies(COMPANY_DIRECTORY, {
      direction: "AI/大模型",
      companyType: "growth",
    });
    expect(aiGrowth.length).toBeGreaterThanOrEqual(5);
    expect(aiGrowth.every(company => company.directions.includes("AI/大模型") && company.companyType === "growth")).toBe(true);

    const games = filterCompanies(COMPANY_DIRECTORY, { industry: "游戏/文娱", query: "米哈游" });
    expect(games.map(company => company.id)).toEqual(["mihoyo"]);
  });

  it("creates a minimal custom company without mutating the public directory", () => {
    const before = COMPANY_DIRECTORY.length;
    const custom = createCustomCompany("  新观察公司  ", "2026-11-28T00:00:00.000Z");
    expect(custom.name).toBe("新观察公司");
    expect(custom.id).toMatch(/^custom_/);
    expect(custom.industry).toBe("未补充");
    expect(custom.website).toBeUndefined();
    expect(custom.companyType).toBe("unknown");
    expect(COMPANY_DIRECTORY).toHaveLength(before);
  });
});

describe("target records", () => {
  it("separates personal fields from company data and preserves intentional status", () => {
    const now = "2026-11-28T01:00:00.000Z";
    const target = {
      ...createTargetRecord("tencent", now),
      priority: "high" as const,
      notes: "只写在我的名单",
      tags: ["AI", "内推"],
      status: "interested" as const,
    };
    const searched = markTargetSearchStarted(target, "2026-11-28T02:00:00.000Z");
    expect(searched.status).toBe("interested");
    expect(searched.lastSearchAt).toBe("2026-11-28T02:00:00.000Z");
    expect(searched.notes).toBe(target.notes);

    const pending = markTargetSearchStarted(createTargetRecord("baidu", now), "2026-11-28T03:00:00.000Z");
    expect(pending.status).toBe("searched");
  });

  it("persists notes and tags without changing the public company entry", () => {
    const storage = new MemoryStorage();
    const target = {
      ...createTargetRecord("tencent", "2026-11-28T00:00:00.000Z"),
      notes: "下周再查",
      tags: ["平台", "优先"],
    };
    saveTargets([target], storage);
    const loaded = loadTargets(storage);
    expect(loaded.status).toBe("ok");
    expect(loaded.items[0].notes).toBe("下周再查");
    expect(loaded.items[0].tags).toEqual(["平台", "优先"]);
    expect(COMPANY_DIRECTORY.find(company => company.id === "tencent")?.verificationNote).not.toContain("下周再查");
  });

  it("records search time only for an existing valid target and does not overwrite corrupt storage", () => {
    const storage = new MemoryStorage();
    const target = createTargetRecord("tencent", "2026-11-28T00:00:00.000Z");
    saveTargets([target], storage);
    const updated = recordTargetSearchStarted(target.id, "2026-11-28T04:00:00.000Z", storage);
    expect(updated?.lastSearchAt).toBe("2026-11-28T04:00:00.000Z");
    expect(recordTargetSearchStarted("missing", "2026-11-28T05:00:00.000Z", storage)).toBeNull();

    const corrupt = new MemoryStorage({ [TARGET_STORAGE_KEY]: "{not-json" });
    const raw = corrupt.getItem(TARGET_STORAGE_KEY);
    expect(recordTargetSearchStarted(target.id, "2026-11-28T06:00:00.000Z", corrupt)).toBeNull();
    expect(corrupt.getItem(TARGET_STORAGE_KEY)).toBe(raw);
  });

  it("drops one malformed target while retaining valid records", () => {
    const valid = createTargetRecord("tencent");
    const result = readCollection(
      TARGET_STORAGE_KEY,
      "targets",
      validateTargetRecord,
      new MemoryStorage({
        [TARGET_STORAGE_KEY]: JSON.stringify({
          version: 1,
          targets: [valid, { id: "broken" }, null, 42],
        }),
      }),
    );
    expect(result.status).toBe("partial");
    expect(result.dropped).toBe(3);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe(valid.id);
  });
});
