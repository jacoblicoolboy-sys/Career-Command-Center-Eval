import type { CareerJob, ResumeProfile } from "@contracts/careerFlow";

export function makeJob(overrides: Partial<CareerJob> = {}): CareerJob {
  return {
    id: "official:test:job-1",
    companyId: "custom",
    company: "评测公司",
    title: "AI 产品经理",
    location: "北京",
    category: "产品",
    description: "评测岗位职责",
    requirement: "评测岗位要求",
    url: "https://example.com/eval-job/1",
    skills: ["AI产品", "RAG", "SQL"],
    experienceYears: 5,
    salary: { min: 20, max: 30, currency: "CNY", period: "month" },
    source: "official",
    ...overrides,
  };
}

export function makeResume(overrides: Partial<ResumeProfile> = {}): ResumeProfile {
  return {
    id: "resume-test",
    name: "评测简历.pdf",
    path: "仿真简历库/评测简历.pdf",
    sha256: "eval-sha256",
    title: "AI 产品经理",
    summary: "仅用于测试的简历摘要",
    skills: ["AI 产品经理", "检索增强生成", "sql", "SQL", ""],
    experienceYears: 7,
    expectedSalary: { min: 15, max: 25, currency: "CNY", period: "month" },
    preferredLocations: ["北京市"],
    education: "本科（评测）",
    highlights: ["评测项目"],
    source: "curated-eval-profile",
    ...overrides,
  };
}
