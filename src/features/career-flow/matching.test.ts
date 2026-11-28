import { describe, expect, it } from "vitest";
import { matchJobResume } from "./matching";
import type { EvaluationJob, ResumeEvaluationProfile } from "./types";

function makeJob(overrides: Partial<EvaluationJob> = {}): EvaluationJob {
  return {
    job: {
      id: "job-1",
      companyId: "custom",
      company: "示例科技",
      title: "前端工程师",
      location: "北京市",
      category: "技术",
      description: "负责产品开发",
      requirement: "具备相关经验",
      url: "https://jobs.example.com/job-1",
    },
    requiredSkills: ["JavaScript", "TypeScript"],
    minYears: 4,
    salaryMinK: 30,
    salaryMaxK: 50,
    source: "fixture",
    ...overrides,
  };
}

function makeProfile(
  overrides: Partial<ResumeEvaluationProfile> = {},
): ResumeEvaluationProfile {
  return {
    resumeId: "resume-1",
    skills: ["JS", "TS"],
    yearsExperience: 4,
    expectedSalaryMinK: 40,
    expectedSalaryMaxK: 60,
    preferredLocations: ["北京"],
    summary: "示例简历",
    evidence: ["四年开发经验"],
    ...overrides,
  };
}

function atLocation(location: string): EvaluationJob {
  const job = makeJob();
  return { ...job, job: { ...job.job, location } };
}

function expectLegalScores(result: ReturnType<typeof matchJobResume>): void {
  expect(Number.isInteger(result.total)).toBe(true);
  expect(result.total).toBeGreaterThanOrEqual(0);
  expect(result.total).toBeLessThanOrEqual(100);
  for (const dimension of Object.values(result.dimensions)) {
    expect(Number.isFinite(dimension.score)).toBe(true);
    expect(dimension.score).toBeGreaterThanOrEqual(0);
    expect(dimension.score).toBeLessThanOrEqual(dimension.weight);
    expect(Math.round(dimension.score * 100) / 100).toBe(dimension.score);
  }
}

describe("matchJobResume weighted scoring", () => {
  it("calculates every fixed weight by hand without renormalizing", () => {
    const result = matchJobResume(
      makeJob({
        requiredSkills: ["JS", "TS", "RAG", "AI"],
        minYears: 8,
        salaryMinK: 30,
        salaryMaxK: 40,
      }),
      makeProfile({
        skills: ["javascript", "人工智能"],
        yearsExperience: 2,
        expectedSalaryMinK: 50,
        expectedSalaryMaxK: 60,
        preferredLocations: ["上海"],
      }),
    );

    // Skills: 2/4 * 50 = 25; experience: 2/8 * 20 = 5.
    // Salary intervals do not overlap and 上海 does not match 北京.
    expect(result.dimensions.skills.score).toBe(25);
    expect(result.dimensions.experience.score).toBe(5);
    expect(result.dimensions.salary.score).toBe(0);
    expect(result.dimensions.location.score).toBe(0);
    expect(result.total).toBe(30);
    expect(result.satisfied).toHaveLength(0);
    expect(result.gaps).toHaveLength(4);
    expect(result.insufficient).toHaveLength(0);
  });

  it("uses two-decimal dimension scores and rounds the unrounded total", () => {
    const result = matchJobResume(
      makeJob({
        requiredSkills: ["JS", "TS", "RAG"],
        minYears: 3,
        salaryMinK: null,
        salaryMaxK: null,
      }),
      makeProfile({
        skills: ["JavaScript"],
        yearsExperience: 1,
        expectedSalaryMinK: 40,
        expectedSalaryMaxK: 60,
        preferredLocations: ["上海"],
      }),
    );

    // 1/3 * 50 = 16.666..., 1/3 * 20 = 6.666...; total rounds from 23.333....
    expect(result.dimensions.skills.score).toBe(16.67);
    expect(result.dimensions.experience.score).toBe(6.67);
    expect(result.dimensions.salary.score).toBe(0);
    expect(result.dimensions.location.score).toBe(0);
    expect(result.total).toBe(23);
    expect(result.dimensions.skills.evidence[0]).toContain("1/3");
    expect(result.dimensions.skills.evidence[0]).toContain("16.67");
  });

  it("caps experience at 20 and returns a legal full match", () => {
    const result = matchJobResume(makeJob({ minYears: 2 }), makeProfile({ yearsExperience: 30 }));
    expect(result.dimensions.experience).toMatchObject({ score: 20, status: "met", weight: 20 });
    expect(result.total).toBe(100);
    expect(result.satisfied).toHaveLength(4);
    expect(result.gaps).toEqual([]);
    expect(result.insufficient).toEqual([]);
    expectLegalScores(result);
  });

  it("is deterministic and does not mutate either input", () => {
    const job = makeJob({ requiredSkills: ["JS", "AI", "RAG"] });
    const profile = makeProfile({ skills: ["JavaScript", "人工智能"], yearsExperience: 2 });
    const jobBefore = structuredClone(job);
    const profileBefore = structuredClone(profile);
    const first = matchJobResume(job, profile);
    const second = matchJobResume(job, profile);
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(job).toEqual(jobBefore);
    expect(profile).toEqual(profileBefore);
  });
});

describe("skill canonicalization", () => {
  it("normalizes punctuation and separators for unregistered domain terms", () => {
    const result = matchJobResume(
      makeJob({ requiredSkills: ["A/B实验", " A／B实验 ", "内容平台"] }),
      makeProfile({ skills: ["ab实验", "内容平台"] }),
    );
    expect(result.dimensions.skills.score).toBe(50);
    expect(result.dimensions.skills.evidence[0]).toContain("共 2 项");
  });

  it("deduplicates case, whitespace, and clear Chinese/English aliases", () => {
    const result = matchJobResume(
      makeJob({
        requiredSkills: [
          " js ",
          "JavaScript",
          "JAVASCRIPT",
          "人工智能",
          "AI",
          "大模型",
          "LLM",
          "NodeJS",
          "Node.js",
          "检索增强生成",
          "RAG",
          "TypeScript",
          "ts",
        ],
      }),
      makeProfile({
        skills: [
          "Javascript",
          "A.I.",
          "large language model",
          "NODE.JS",
          "rag",
          "TS",
          "typescript",
        ],
      }),
    );

    // Six canonical requirements: JS, AI, LLM, Node.js, RAG, and TS.
    expect(result.dimensions.skills.score).toBe(50);
    expect(result.dimensions.skills.status).toBe("met");
    expect(result.dimensions.skills.evidence[0]).toContain("共 6 项");
    expect(result.total).toBe(100);
  });

  it("gives proportional partial credit after deduplication", () => {
    const result = matchJobResume(
      makeJob({ requiredSkills: ["JS", "JavaScript", "TS", "AI"] }),
      makeProfile({ skills: ["javascript", " js "] }),
    );
    // Three unique requirements and one matched skill: 1/3 * 50.
    expect(result.dimensions.skills.score).toBe(16.67);
    expect(result.dimensions.skills.status).toBe("unmet");
    expect(result.gaps[0]).toContain("TS");
    expect(result.gaps[0]).toContain("AI");
  });

  it("treats missing, blank, or empty resume skills as insufficient rather than full", () => {
    for (const skills of [[], ["", "   "]]) {
      const result = matchJobResume(makeJob(), makeProfile({ skills }));
      expect(result.dimensions.skills).toMatchObject({ score: 0, status: "insufficient" });
      // Other complete dimensions still contribute 50; their weights never grow.
      expect(result.total).toBe(50);
      expect(result.insufficient).toHaveLength(1);
    }

    const noJobSkills = matchJobResume(makeJob({ requiredSkills: ["", " "] }), makeProfile());
    expect(noJobSkills.dimensions.skills).toMatchObject({ score: 0, status: "insufficient" });
    expect(noJobSkills.total).toBe(50);

    const noOverlap = matchJobResume(makeJob(), makeProfile({ skills: ["Python", "Go"] }));
    expect(noOverlap.dimensions.skills).toMatchObject({ score: 0, status: "unmet" });
  });
});

describe("missing and invalid experience/salary data", () => {
  it("keeps missing minimum years and missing resume years at zero", () => {
    for (const minYears of [null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = matchJobResume(makeJob({ minYears }), makeProfile());
      expect(result.dimensions.experience).toMatchObject({ score: 0, status: "insufficient" });
      expect(result.total).toBe(80);
      expectLegalScores(result);
    }

    for (const yearsExperience of [null, -2, Number.NaN, Number.NEGATIVE_INFINITY]) {
      const result = matchJobResume(makeJob(), makeProfile({ yearsExperience }));
      expect(result.dimensions.experience).toMatchObject({ score: 0, status: "insufficient" });
      expect(result.total).toBe(80);
      expectLegalScores(result);
    }

    const zeroYears = matchJobResume(makeJob(), makeProfile({ yearsExperience: 0 }));
    expect(zeroYears.dimensions.experience).toMatchObject({ score: 0, status: "unmet" });
  });

  it("requires two valid salary endpoints on both sides", () => {
    const cases: Array<[EvaluationJob, ResumeEvaluationProfile]> = [
      [makeJob({ salaryMinK: null }), makeProfile()],
      [makeJob({ salaryMaxK: null }), makeProfile()],
      [makeJob(), makeProfile({ expectedSalaryMinK: null })],
      [makeJob(), makeProfile({ expectedSalaryMaxK: null })],
      [makeJob({ salaryMinK: -1 }), makeProfile()],
      [makeJob({ salaryMinK: 60, salaryMaxK: 50 }), makeProfile()],
      [makeJob(), makeProfile({ expectedSalaryMinK: Number.NaN })],
      [makeJob(), makeProfile({ expectedSalaryMinK: 70, expectedSalaryMaxK: 60 })],
    ];
    for (const [job, profile] of cases) {
      const result = matchJobResume(job, profile);
      expect(result.dimensions.salary).toMatchObject({ score: 0, status: "insufficient" });
      expect(result.total).toBe(85);
      expectLegalScores(result);
    }
  });

  it("awards salary only for inclusive interval overlap", () => {
    const touching = matchJobResume(
      makeJob({ salaryMinK: 30, salaryMaxK: 40 }),
      makeProfile({ expectedSalaryMinK: 40, expectedSalaryMaxK: 60 }),
    );
    expect(touching.dimensions.salary).toMatchObject({ score: 15, status: "met" });

    const disjoint = matchJobResume(
      makeJob({ salaryMinK: 30, salaryMaxK: 39 }),
      makeProfile({ expectedSalaryMinK: 40, expectedSalaryMaxK: 60 }),
    );
    expect(disjoint.dimensions.salary).toMatchObject({ score: 0, status: "unmet" });
  });
});

describe("location matching", () => {
  it("normalizes city suffixes, districts, whitespace, and case", () => {
    const beijing = matchJobResume(
      atLocation(" 北京市海淀区 "),
      makeProfile({ preferredLocations: ["北京"] }),
    );
    expect(beijing.dimensions.location).toMatchObject({ score: 15, status: "met" });

    const shanghai = matchJobResume(
      atLocation("Shanghai"),
      makeProfile({ preferredLocations: [" shanghai "] }),
    );
    expect(shanghai.dimensions.location).toMatchObject({ score: 15, status: "met" });
  });

  it("recognizes explicit remote arrangements and rejects negated remote text", () => {
    const remoteJob = matchJobResume(
      atLocation("北京 / 支持远程"),
      makeProfile({ preferredLocations: ["上海"] }),
    );
    expect(remoteJob.dimensions.location).toMatchObject({ score: 15, status: "met" });

    const remotePreference = matchJobResume(
      atLocation("北京"),
      makeProfile({ preferredLocations: ["上海", "Remote"] }),
    );
    expect(remotePreference.dimensions.location).toMatchObject({ score: 15, status: "met" });

    const notRemote = matchJobResume(
      atLocation("北京，不支持远程"),
      makeProfile({ preferredLocations: ["上海"] }),
    );
    expect(notRemote.dimensions.location).toMatchObject({ score: 0, status: "unmet" });
  });

  it("returns insufficient for a missing job location or empty preferences", () => {
    const noJobLocation = matchJobResume(atLocation("   "), makeProfile());
    expect(noJobLocation.dimensions.location).toMatchObject({ score: 0, status: "insufficient" });
    expect(noJobLocation.total).toBe(85);

    for (const preferredLocations of [[], ["", "  "]]) {
      const result = matchJobResume(makeJob(), makeProfile({ preferredLocations }));
      expect(result.dimensions.location).toMatchObject({ score: 0, status: "insufficient" });
      expect(result.total).toBe(85);
      expectLegalScores(result);
    }
  });

  it("uses Chinese, specific evidence in every dimension", () => {
    const result = matchJobResume(makeJob(), makeProfile());
    for (const dimension of Object.values(result.dimensions)) {
      expect(dimension.evidence.length).toBeGreaterThan(0);
      expect(dimension.evidence.join("")).toMatch(/[一-龥]/);
    }
  });
});
