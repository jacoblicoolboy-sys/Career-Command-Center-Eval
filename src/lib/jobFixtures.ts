import type { JobSearchResult, OfficialJob } from "@contracts/jobs";
import { JOB_COMPANIES } from "@contracts/jobs";
import type { CareerJob, MatchReport, SalaryRange } from "@contracts/careerFlow";
import { extractKnownSkills, parseExperienceYears, parseSalaryRange } from "./careerMatch";

export function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function careerJobId(job: OfficialJob): string {
  const rawId = typeof job.id === "string" && job.id.trim()
    ? job.id.trim()
    : stableHash(`${job.url}|${job.company}|${job.title}`);
  if (rawId.startsWith("fixture:") || rawId.startsWith("official:")) return rawId;
  return `official:${job.companyId}:${rawId}`;
}

export function normalizeJob(job: OfficialJob | CareerJob): CareerJob {
  const candidate = job as Partial<CareerJob>;
  const explicitSkills = Array.isArray(candidate.skills)
    ? candidate.skills.filter((skill): skill is string => typeof skill === "string")
    : [];
  const skills = explicitSkills.length
    ? explicitSkills
    : extractKnownSkills(`${job.title}\n${job.description}\n${job.requirement}`);
  const salary = parseSalaryRange(candidate.salary ?? candidate.salaryText);
  const experienceYears = parseExperienceYears(candidate.experienceYears);
  return {
    ...job,
    id: careerJobId(job),
    skills: [...new Set(skills.map(skill => skill.trim()).filter(Boolean))],
    experienceYears,
    salary,
    salaryText: typeof candidate.salaryText === "string"
      ? candidate.salaryText
      : salary?.raw,
    locations: Array.isArray(candidate.locations)
      ? candidate.locations.filter((location): location is string => typeof location === "string")
      : undefined,
    source: candidate.source === "fixture" || String(job.id).startsWith("fixture:")
      ? "fixture"
      : "official",
  };
}

export function mergeJobCache(existing: CareerJob[], incoming: CareerJob[]): CareerJob[] {
  const merged = new Map(existing.map(job => [job.id, job]));
  for (const job of incoming) merged.set(job.id, job);
  return [...merged.values()].slice(-100).reverse();
}

export function findJobById(
  jobId: string | null,
  cache: CareerJob[],
  reports: MatchReport[] = [],
): CareerJob | undefined {
  if (!jobId) return undefined;
  return cache.find(job => job.id === jobId) || reports.find(report => report.jobId === jobId)?.job;
}

interface FixtureBlueprint {
  key: string;
  title: string;
  category: string;
  location: string;
  skills: string[];
  experienceYears: number;
  salary: SalaryRange;
  description: string;
  requirement: string;
}

const FIXTURE_BLUEPRINTS: FixtureBlueprint[] = [
  {
    key: "ai-product",
    title: "AI 产品经理（评测 fixture）",
    category: "产品／AI",
    location: "上海 / 北京",
    skills: ["AI产品", "大模型", "RAG", "Agent编排", "大模型评测", "Prompt", "SQL"],
    experienceYears: 5,
    salary: { min: 20, max: 30, currency: "CNY", period: "month", raw: "20–30K／月（虚构）" },
    description: "【本地评测 fixture】负责 AI 产品需求、知识库与 Agent 能力建设，协同研发、测试和业务团队完成交付。该职责为虚构流程数据，不是任何公司的真实招聘描述。",
    requirement: "【本地评测 fixture】要求产品经理或 AI 产品经验，理解 RAG、大模型评测和 Prompt 调优，能使用 SQL 分析效果；经验要求 5 年，薪资 20–30K，均为测试设定。",
  },
  {
    key: "platform-product",
    title: "平台产品经理（评测 fixture）",
    category: "产品／平台",
    location: "北京 / 广州",
    skills: ["产品经理", "平台产品", "B端产品", "需求分析", "项目管理", "SQL", "AB实验"],
    experienceYears: 5,
    salary: { min: 18, max: 28, currency: "CNY", period: "month", raw: "18–28K／月（虚构）" },
    description: "【本地评测 fixture】负责中后台与平台需求分析、能力抽象和跨团队交付，建立产品质量与数据反馈机制。该岗位仅用于验证跨模块流程。",
    requirement: "【本地评测 fixture】要求 5 年以上产品经验，具备 B 端或平台产品、项目管理、SQL 与 AB 实验能力；薪资和地点均为虚构测试信息。",
  },
  {
    key: "content-operations",
    title: "内容运营（评测 fixture）",
    category: "运营／内容",
    location: "广州 / 深圳",
    skills: ["内容运营", "创作者增长", "用户运营", "数据分析", "SQL", "英语"],
    experienceYears: 3,
    salary: { min: 15, max: 25, currency: "CNY", period: "month", raw: "15–25K／月（虚构）" },
    description: "【本地评测 fixture】负责内容生态、创作者分层和活动运营，通过数据监控调整内容策略。该职责不代表目标公司的实际业务或空缺。",
    requirement: "【本地评测 fixture】要求 3 年以上内容或用户运营经验，具备创作者增长、数据分析和 SQL 能力，英语可作为工作语言；所有字段均为测试设定。",
  },
];

function companyForInput(companyName: string): JobSearchResult["company"] {
  const normalized = companyName.trim().toLocaleLowerCase("zh-CN").replace(/\s/g, "");
  const known = JOB_COMPANIES.find(company =>
    [company.id, company.name, ...company.aliases].some(alias =>
      alias.toLocaleLowerCase("zh-CN").replace(/\s/g, "") === normalized,
    ),
  );
  if (known) return known;
  return {
    id: "custom",
    name: companyName.trim() || "评测公司",
    aliases: [companyName.trim()],
    home: "",
  };
}

export function buildFixtureJobs(companyName: string): CareerJob[] {
  const company = companyForInput(companyName);
  const companyHash = stableHash(company.name);
  return FIXTURE_BLUEPRINTS.map(blueprint => {
    const id = `fixture:${companyHash}:${blueprint.key}`;
    const job: CareerJob = {
      id,
      companyId: company.id,
      company: company.name,
      title: blueprint.title,
      location: blueprint.location,
      category: blueprint.category,
      department: "本地评测数据（非真实部门）",
      description: blueprint.description,
      requirement: blueprint.requirement,
      url: `https://example.invalid/eval-fixture/${companyHash}/${blueprint.key}`,
      skills: [...blueprint.skills],
      experienceYears: blueprint.experienceYears,
      salary: { ...blueprint.salary },
      salaryText: blueprint.salary.raw,
      locations: blueprint.location.split("/").map(location => location.trim()),
      source: "fixture",
    };
    return job;
  });
}

export function buildFixtureSearchResult(companyName: string, keyword: string): JobSearchResult {
  const jobs = buildFixtureJobs(companyName);
  const now = new Date().toISOString();
  return {
    company: companyForInput(companyName),
    keyword,
    total: jobs.length,
    jobs,
    keywordGroups: [{ label: "本地评测岗位", terms: [], total: jobs.length, jobs }],
    status: "ok",
    parser: "本地评测 fixture",
    source: "fixture",
    fetchedAt: now,
    cacheExpiresAt: now,
    fromCache: false,
    notice: "以下 3 个岗位是可维护的虚构 fixture，仅用于验证选择简历、评分和待办流程；不代表该公司正在招聘，也不按官网关键词过滤。",
  };
}
