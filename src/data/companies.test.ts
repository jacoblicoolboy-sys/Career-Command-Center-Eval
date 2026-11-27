import { describe, expect, it } from "vitest";
import {
  COMPANY_DIRECTIONS,
  type CompanyDirection,
} from "@contracts/careerFlow";
import {
  COMPANY_SEEDS,
  COMPANY_DIRECTORY_SOURCE,
  searchCompanyDirectory,
} from "./companies";

describe("company directory", () => {
  it("contains at least 30 unique, maintainable public company records", () => {
    expect(COMPANY_SEEDS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(COMPANY_SEEDS.map(company => company.id)).size).toBe(COMPANY_SEEDS.length);
    expect(new Set(COMPANY_SEEDS.map(company => company.name)).size).toBe(COMPANY_SEEDS.length);
    for (const company of COMPANY_SEEDS) {
      expect(company.industry.length).toBeGreaterThan(0);
      expect(company.source.length).toBeGreaterThan(0);
      expect(company.updatedAt.length).toBeGreaterThan(0);
      expect(COMPANY_DIRECTORY_SOURCE).toContain("不是实时企业数据库");
      for (const url of [company.website, company.careersUrl, company.sourceUrl].filter(Boolean)) {
        expect(["http:", "https:"]).toContain(new URL(url!).protocol);
      }
    }
  });

  it("covers all five directions and both mature and observation types", () => {
    for (const direction of COMPANY_DIRECTIONS) {
      expect(COMPANY_SEEDS.some(company => company.directions.includes(direction)), direction).toBe(true);
    }
    expect(COMPANY_SEEDS.some(company => company.type === "mature")).toBe(true);
    expect(COMPANY_SEEDS.some(company => company.type === "growth")).toBe(true);
    for (const company of COMPANY_SEEDS.filter(item => item.type === "growth")) {
      expect(company.growthReason?.length).toBeGreaterThan(10);
      expect(company.growthReason).toMatch(/不|非|仅/);
    }
  });

  it("searches names and aliases and combines industry, direction and type filters", () => {
    expect(searchCompanyDirectory(COMPANY_SEEDS, "字节").some(company => company.id === "bytedance")).toBe(true);
    expect(searchCompanyDirectory(COMPANY_SEEDS, "DeepSeek").some(company => company.id === "deepseek")).toBe(true);
    const direction = "游戏互动娱乐" satisfies CompanyDirection;
    const games = searchCompanyDirectory(COMPANY_SEEDS, "", { direction, type: "growth" });
    expect(games.length).toBeGreaterThan(0);
    expect(games.every(company => company.directions.includes(direction) && company.type === "growth")).toBe(true);
    const industry = games[0].industry;
    const filtered = searchCompanyDirectory(COMPANY_SEEDS, "", { direction, industry });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every(company => company.industry === industry && company.directions.includes(direction))).toBe(true);
    expect(searchCompanyDirectory(COMPANY_SEEDS, "绝对不存在的公司名称")).toEqual([]);
  });
});
