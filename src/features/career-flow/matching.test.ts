import { describe, expect, it } from "vitest";
import {
  MATCH_WEIGHTS,
  buildCustomizationItems,
  calculateMatchResult,
  canonicalizeSkill,
  parseSalaryRangeK,
  type MatchJobInput,
  type MatchResumeInput,
} from "./matching";

const completeJob: MatchJobInput = {
  title: "产品经理",
  skills: ["Product Manager", "SQL", "A/B Testing", "Data Analysis", "SQL", " sql "],
  minYears: 3,
  salary: "20-30K",
  location: "深圳",
};

const completeResume: MatchResumeInput = {
  skills: ["product manager", "SQL", "AB Test", "data analysis", "SQL"],
  yearsExperience: 5,
  expectedSalary: "22-28K",
  locations: ["深圳市"],
};

describe("deterministic matching", () => {
  it("uses the required 50/20/15/15 weights", () => {
    expect(MATCH_WEIGHTS).toEqual({ skills: 50, experience: 20, salary: 15, location: 15 });
    expect(Object.values(MATCH_WEIGHTS).reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  it("handles synonyms, case, repeated and empty skills without double counting", () => {
    expect(canonicalizeSkill("Product Manager")).toBe("产品经理");
    expect(canonicalizeSkill("AB Test")).toBe("A/B 实验");
    const result = calculateMatchResult(completeJob, completeResume);
    const skills = result.dimensions.find(item => item.key === "skills")!;
    expect(skills.status).toBe("matched");
    expect(skills.score).toBe(100);
    expect(skills.matched).toHaveLength(4);
    expect(skills.missing).toHaveLength(0);
    expect(result.total).toBe(100);
  });

  it("returns identical results for identical inputs", () => {
    const first = calculateMatchResult(completeJob, completeResume);
    const second = calculateMatchResult({ ...completeJob }, { ...completeResume });
    expect(first).toEqual(second);
  });

  it("marks missing salary, location and experience as insufficient rather than full matches", () => {
    const result = calculateMatchResult(
      { ...completeJob, salary: undefined, location: "未知", minYears: undefined },
      { ...completeResume, expectedSalary: undefined, locations: [], yearsExperience: undefined },
    );
    for (const key of ["experience", "salary", "location"] as const) {
      const dimension = result.dimensions.find(item => item.key === key)!;
      expect(dimension.status).toBe("insufficient");
      expect(dimension.score).toBe(50);
    }
    expect(result.insufficient.length).toBeGreaterThanOrEqual(3);
    expect(result.total).toBeLessThan(100);
  });

  it("treats empty resume content as insufficient and empty job requirements safely", () => {
    const result = calculateMatchResult(
      { title: "未知岗位", description: "", requirement: "", skills: [] },
      { skills: [], summary: "", evidenceText: "", content: "" },
    );
    expect(result.total).toBe(50);
    expect(result.dimensions.every(item => item.status === "insufficient")).toBe(true);
    expect(result.satisfied).toHaveLength(0);
    expect(Number.isNaN(result.total)).toBe(false);
  });

  it("never returns NaN, negative or above 100 for malformed numeric inputs", () => {
    const weirdJob = {
      ...completeJob,
      minYears: Number.POSITIVE_INFINITY,
      salaryRangeK: { min: Number.NaN, max: 999999 },
    } as MatchJobInput;
    const weirdResume = {
      ...completeResume,
      yearsExperience: Number.NEGATIVE_INFINITY,
      expectedSalaryRangeK: { min: -100, max: Number.POSITIVE_INFINITY },
    } as MatchResumeInput;
    const result = calculateMatchResult(weirdJob, weirdResume);
    expect(result.total).toBeGreaterThanOrEqual(0);
    expect(result.total).toBeLessThanOrEqual(100);
    for (const dimension of result.dimensions) {
      expect(Number.isFinite(dimension.score)).toBe(true);
      expect(dimension.score).toBeGreaterThanOrEqual(0);
      expect(dimension.score).toBeLessThanOrEqual(100);
    }
  });

  it("parses monthly salary ranges and does not confuse experience years with salary", () => {
    expect(parseSalaryRangeK("25-40K·14薪")).toMatchObject({ min: 25, max: 40 });
    expect(parseSalaryRangeK("20k-30k")).toMatchObject({ min: 20, max: 30 });
    expect(parseSalaryRangeK("3-5年经验")).toBeUndefined();
    expect(parseSalaryRangeK("薪资面议")).toBeUndefined();
  });

  it("produces editable customization items for gaps and unknowns", () => {
    const result = calculateMatchResult(
      { ...completeJob, skills: ["SQL", "RAG", "模型评测"], location: "北京" },
      { ...completeResume, skills: ["SQL"], expectedSalary: undefined, locations: ["上海"] },
    );
    const items = buildCustomizationItems(result, completeJob);
    expect(items.some(item => item.text.includes("RAG"))).toBe(true);
    expect(items.some(item => item.text.includes("薪资"))).toBe(true);
    expect(items.some(item => item.text.includes("地点"))).toBe(true);
    expect(new Set(items.map(item => item.id)).size).toBe(items.length);
  });
});
