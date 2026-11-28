import { describe, expect, it } from "vitest";
import { COMPANY_SEEDS, COMPANY_SEED_UPDATED_AT } from "./companySeeds";
import {
  COMPANY_STORAGE_KEY,
  EMPTY_COMPANY_STATE,
  addTarget,
  createCustomCompany,
  filterCompanies,
  filterTargets,
  markTargetSearchStarted,
  normalizeCompanyState,
  removeTarget,
  targetAssociation,
  updateTarget,
} from "./companyStore";
import { readVersioned } from "./storage";

const NOW = "2026-11-27T08:00:00.000Z";
const LATER = "2026-11-27T09:00:00.000Z";
const SEARCH_TIME = "2026-11-27T10:00:00.000Z";
const REQUIRED_DIRECTIONS = [
  "AI/大模型",
  "游戏互动娱乐",
  "智能汽车",
  "内容平台",
  "企业服务",
] as const;

function storageContaining(raw: string) {
  return {
    getItem: () => raw,
    setItem: () => undefined,
  };
}

describe("company seed catalog", () => {
  it("contains a substantial, uniquely identified and consistently sourced catalog", () => {
    expect(COMPANY_SEEDS.length).toBeGreaterThanOrEqual(35);
    expect(new Set(COMPANY_SEEDS.map(company => company.id)).size).toBe(
      COMPANY_SEEDS.length
    );
    expect(Object.isFrozen(COMPANY_SEEDS)).toBe(true);

    for (const company of COMPANY_SEEDS) {
      expect(company.id).toMatch(/^[a-z0-9-]+$/);
      expect(company.name.trim()).not.toBe("");
      expect(company.updatedAt).toBe(COMPANY_SEED_UPDATED_AT);
      expect(company.updatedAt).toBe("2026-11-27");
      expect(company.sourceLabel.trim()).not.toBe("");
      expect(company.sourceUrl).toBe(company.officialUrl);
      expect(["mature", "growth"]).toContain(company.kind);
      expect(company.directions.length).toBeGreaterThan(0);
    }

    expect(COMPANY_SEEDS.some(company => company.kind === "mature")).toBe(true);
    expect(COMPANY_SEEDS.some(company => company.kind === "growth")).toBe(true);
  });

  it("represents exactly the five supported career directions", () => {
    const directions = new Set(
      COMPANY_SEEDS.flatMap(company => company.directions)
    );
    expect([...directions].sort()).toEqual([...REQUIRED_DIRECTIONS].sort());
    for (const company of COMPANY_SEEDS) {
      expect(
        company.directions.every(direction =>
          REQUIRED_DIRECTIONS.includes(direction)
        )
      ).toBe(true);
      expect(new Set(company.directions).size).toBe(company.directions.length);
    }
  });

  it("uses cautious observations rather than investment conclusions for growth entries", () => {
    const growthCompanies = COMPANY_SEEDS.filter(
      company => company.kind === "growth"
    );
    expect(growthCompanies.length).toBeGreaterThan(0);

    for (const company of growthCompanies) {
      expect(company.observationReason).toBeTruthy();
      expect(company.observationReason).toMatch(/观察|关注/);
      expect(company.observationReason).toMatch(/谨慎|仍需|不代表|不作为/);
      expect(company.observationReason).not.toMatch(
        /建议买入|值得投资|稳赚|必涨|回报可期/
      );
    }
  });

  it("uses only known HTTPS URL fields and leaves unknown custom-company URLs empty", () => {
    for (const company of COMPANY_SEEDS) {
      for (const value of [
        company.officialUrl,
        company.careersUrl,
        company.sourceUrl,
      ]) {
        if (value === null) continue;
        const url = new URL(value);
        expect(url.protocol).toBe("https:");
        expect(url.hostname).not.toMatch(/example\.(com|org|net)$/);
        expect(value).not.toMatch(/unknown|placeholder|待补充/i);
      }
      expect(company.officialUrl).not.toBeNull();
      expect(company.sourceUrl).not.toBeNull();
    }

    const unknown = createCustomCompany("尚未核实的公司", NOW);
    expect(unknown.officialUrl).toBeNull();
    expect(unknown.careersUrl).toBeNull();
    expect(unknown.sourceUrl).toBeNull();
  });
});

describe("company filtering", () => {
  it("filters by query, industry, direction and kind, including combined filters", () => {
    const queryResults = filterCompanies(COMPANY_SEEDS, { query: "moonshot" });
    expect(queryResults.map(company => company.id)).toContain("moonshot-ai");

    const autoAI = filterCompanies(COMPANY_SEEDS, {
      industry: "智能汽车",
      direction: "AI/大模型",
    });
    expect(autoAI.length).toBeGreaterThan(0);
    expect(autoAI.every(company => company.industry === "智能汽车")).toBe(true);
    expect(
      autoAI.every(company => company.directions.includes("AI/大模型"))
    ).toBe(true);

    const growthEnterprise = filterCompanies(COMPANY_SEEDS, {
      direction: "企业服务",
      kind: "growth",
    });
    expect(growthEnterprise.length).toBeGreaterThan(0);
    expect(growthEnterprise.every(company => company.kind === "growth")).toBe(
      true
    );
    expect(
      growthEnterprise.every(company => company.directions.includes("企业服务"))
    ).toBe(true);

    expect(
      filterCompanies(COMPANY_SEEDS, {
        industry: "all",
        direction: "all",
        kind: "all",
      })
    ).toHaveLength(COMPANY_SEEDS.length);
  });

  it("finds custom unknown companies without inventing classifications", () => {
    const custom = createCustomCompany("独立软件工作室", NOW);
    const catalog = [...COMPANY_SEEDS, custom];
    expect(
      filterCompanies(catalog, {
        query: "独立软件",
        industry: "未知",
        kind: "unknown",
      })
    ).toEqual([custom]);
    expect(
      filterCompanies(catalog, { query: "独立软件", direction: "AI/大模型" })
    ).toEqual([]);
  });
});

describe("company target state", () => {
  it("adds a target once and returns the existing target on duplicate company IDs", () => {
    const first = addTarget(EMPTY_COMPANY_STATE, "openai", NOW);
    expect(first.created).toBe(true);
    expect(first.target).toMatchObject({
      companyId: "openai",
      priority: "medium",
      status: "pending",
      createdAt: NOW,
      updatedAt: NOW,
      lastSearchAt: null,
    });
    expect(first.target.id).not.toBe("");
    expect(EMPTY_COMPANY_STATE.targets).toEqual([]);

    const duplicate = addTarget(first.state, "openai", LATER);
    expect(duplicate.created).toBe(false);
    expect(duplicate.target).toBe(first.target);
    expect(duplicate.state).toBe(first.state);
    expect(duplicate.state.targets).toHaveLength(1);
    expect(duplicate.target.createdAt).toBe(NOW);
  });

  it("creates trimmed custom unknown companies with stable local IDs", () => {
    const first = createCustomCompany("  新发现的公司  ", NOW);
    const second = createCustomCompany("另一家公司", NOW);

    expect(first).toMatchObject({
      name: "新发现的公司",
      industry: "未知",
      directions: [],
      kind: "unknown",
      officialUrl: null,
      careersUrl: null,
      sourceUrl: null,
      updatedAt: NOW,
      observationReason: null,
    });
    expect(first.sourceLabel).toContain("未核实");
    expect(first.id).not.toBe(second.id);
    expect(() => createCustomCompany("   ", NOW)).toThrow("公司名称不能为空");
  });

  it("updates targets immutably without changing the seed catalog", () => {
    const seedsBefore = JSON.stringify(COMPANY_SEEDS);
    const added = addTarget(EMPTY_COMPANY_STATE, "microsoft", NOW);
    const updated = updateTarget(
      added.state,
      added.target.id,
      {
        priority: "high",
        status: "interested",
        note: "关注云平台团队",
        tags: ["AI", "企业服务"],
      },
      LATER
    );

    expect(updated).not.toBe(added.state);
    expect(updated.targets[0]).toMatchObject({
      companyId: "microsoft",
      priority: "high",
      status: "interested",
      note: "关注云平台团队",
      tags: ["AI", "企业服务"],
      createdAt: NOW,
      updatedAt: LATER,
      lastSearchAt: null,
    });
    expect(added.target.priority).toBe("medium");
    expect(added.target.note).toBe("");
    expect(JSON.stringify(COMPANY_SEEDS)).toBe(seedsBefore);
  });

  it("marks search started with a timestamp while preserving note and tags", () => {
    const added = addTarget(EMPTY_COMPANY_STATE, "tesla", NOW);
    const annotated = updateTarget(
      added.state,
      added.target.id,
      { note: "先核对岗位地点", tags: ["智能汽车", "高压"] },
      LATER
    );
    const started = markTargetSearchStarted(
      annotated,
      added.target.id,
      SEARCH_TIME
    );

    expect(started.targets[0]).toMatchObject({
      status: "started",
      note: "先核对岗位地点",
      tags: ["智能汽车", "高压"],
      updatedAt: SEARCH_TIME,
      lastSearchAt: SEARCH_TIME,
    });
    expect(annotated.targets[0]?.status).toBe("pending");
    expect(annotated.targets[0]?.lastSearchAt).toBeNull();

    const removed = removeTarget(started, added.target.id);
    expect(removed.targets).toEqual([]);
    expect(started.targets).toHaveLength(1);
    expect(removeTarget(EMPTY_COMPANY_STATE, "missing")).toBe(
      EMPTY_COMPANY_STATE
    );
  });

  it("validates a coherent target association and requires a nonempty company ID", () => {
    const added = addTarget(EMPTY_COMPANY_STATE, "openai", NOW);

    expect(targetAssociation(added.state, added.target.id, "openai")).toEqual({
      target: added.target,
      error: "",
    });
    const empty = targetAssociation(added.state, added.target.id, "   ");
    expect(empty.target).toBeNull();
    expect(empty.error).not.toBe("");
  });

  it("rejects an association when the target does not exist", () => {
    const added = addTarget(EMPTY_COMPANY_STATE, "openai", NOW);
    const result = targetAssociation(added.state, "missing-target", "openai");

    expect(result.target).toBeNull();
    expect(result.error).toContain("找不到");
  });

  it("rejects a target whose company ID does not match the requested company", () => {
    const added = addTarget(EMPTY_COMPANY_STATE, "openai", NOW);
    const result = targetAssociation(added.state, added.target.id, "microsoft");

    expect(result.target).toBeNull();
    expect(result.error).toContain("不匹配");
  });

  it("retains orphan personal data for recovery but rejects its association", () => {
    const added = addTarget(EMPTY_COMPANY_STATE, "deleted-company", NOW);
    const annotated = updateTarget(
      added.state,
      added.target.id,
      { priority: "high", note: "保留的个人备注", tags: ["私人标签"] },
      LATER
    );
    const state = normalizeCompanyState({
      version: 1,
      customCompanies: [],
      targets: annotated.targets,
    });

    expect(state.targets).toEqual(annotated.targets);
    expect(state.targets[0]).toMatchObject({
      companyId: "deleted-company",
      priority: "high",
      note: "保留的个人备注",
      tags: ["私人标签"],
    });
    const result = targetAssociation(state, added.target.id, "deleted-company");
    expect(result.target).toBeNull();
    expect(result.error).toContain("不在目录中");
  });

  it("filters targets by catalog industry and by target priority and status", () => {
    const openAI = addTarget(EMPTY_COMPANY_STATE, "openai", NOW);
    const tesla = addTarget(openAI.state, "tesla", NOW);
    const custom = createCustomCompany("自定义企业", NOW);
    const withCustom = addTarget(tesla.state, custom.id, NOW);
    const prioritized = updateTarget(
      withCustom.state,
      openAI.target.id,
      { priority: "high" },
      LATER
    );
    const interested = updateTarget(
      prioritized,
      tesla.target.id,
      { status: "interested" },
      LATER
    );
    const catalog = [...COMPANY_SEEDS, custom];

    expect(
      filterTargets(interested.targets, catalog, { industry: "智能汽车" }).map(
        target => target.id
      )
    ).toEqual([tesla.target.id]);
    expect(
      filterTargets(interested.targets, catalog, { priority: "high" }).map(
        target => target.id
      )
    ).toEqual([openAI.target.id]);
    expect(
      filterTargets(interested.targets, catalog, { status: "interested" }).map(
        target => target.id
      )
    ).toEqual([tesla.target.id]);
    expect(
      filterTargets(interested.targets, catalog, { industry: "未知" }).map(
        target => target.id
      )
    ).toEqual([withCustom.target.id]);
    expect(
      filterTargets(interested.targets, catalog, {
        industry: "all",
        priority: "all",
        status: "all",
      })
    ).toHaveLength(3);
  });
});

describe("company state persistence", () => {
  it("falls back safely when stored JSON is corrupt", () => {
    const result = readVersioned(
      COMPANY_STORAGE_KEY,
      1,
      EMPTY_COMPANY_STATE,
      normalizeCompanyState,
      storageContaining("{not-json")
    );
    expect(result.value).toBe(EMPTY_COMPANY_STATE);
    expect(result.warning).toContain("损坏");
    expect(result.status).toBe("invalid");
  });

  it("reports unavailable storage without throwing", () => {
    const result = readVersioned(
      COMPANY_STORAGE_KEY,
      1,
      EMPTY_COMPANY_STATE,
      normalizeCompanyState,
      null
    );
    expect(result.value).toBe(EMPTY_COMPANY_STATE);
    expect(result.warning).toContain("存储不可用");
  });

  it("reserves seed IDs so corrupt custom records cannot override catalog entries", () => {
    const validCompany = createCustomCompany("保留的自定义公司", NOW);
    const seed = COMPANY_SEEDS[0];
    const seedsBefore = JSON.stringify(COMPANY_SEEDS);
    const seedCollision = {
      ...validCompany,
      id: seed.id,
      name: "伪造的种子公司",
      sourceLabel: "不可信记录",
    };

    const normalized = normalizeCompanyState({
      version: 1,
      customCompanies: [seedCollision, validCompany],
      targets: [],
    });
    expect(normalized.customCompanies).toEqual([validCompany]);
    expect(normalized.customCompanies.some(company => company.id === seed.id)).toBe(false);
    expect(COMPANY_SEEDS[0]).toEqual(seed);
    expect(JSON.stringify(COMPANY_SEEDS)).toBe(seedsBefore);
  });

  it("skips individual malformed records while retaining valid companies and targets", () => {
    const validCompany = createCustomCompany("有效自定义公司", NOW);
    const validTarget = addTarget(
      EMPTY_COMPANY_STATE,
      validCompany.id,
      NOW
    ).target;
    const malformedCompany = {
      ...validCompany,
      id: "bad-company",
      industry: "不存在的行业",
    };
    const malformedTarget = {
      ...validTarget,
      id: "bad-target",
      companyId: "other",
      priority: "urgent",
    };
    const stored = JSON.stringify({
      version: 1,
      customCompanies: [validCompany, malformedCompany, null],
      targets: [validTarget, malformedTarget, 42],
    });

    const result = readVersioned(
      COMPANY_STORAGE_KEY,
      1,
      EMPTY_COMPANY_STATE,
      normalizeCompanyState,
      storageContaining(stored)
    );
    expect(result.warning).toBe("");
    expect(result.value.version).toBe(1);
    expect(result.value.customCompanies).toEqual([validCompany]);
    expect(result.value.targets).toEqual([validTarget]);
  });
});
