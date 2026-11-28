import { JOB_COMPANIES, type CompanyId, type OfficialJob } from "@contracts/jobs";
import type { EvaluationJob } from "./types";
import { isRecord, optionalText, readVersioned, stringArray, text, writeSessionVersioned, writeVersioned, type StorageLike } from "./storage";

export const EVALUATION_JOBS_KEY = "career-evaluation-jobs-v1";

const FIXTURE_NOTICE = "本地评测 fixture，用于离线验证匹配流程；不是实时或真实在招岗位。";

function fixture(
  id: string,
  companyId: CompanyId | "custom",
  company: string,
  title: string,
  location: string,
  requiredSkills: string[],
  minYears: number | null,
  salaryMinK: number | null,
  salaryMaxK: number | null,
): EvaluationJob {
  return {
    job: {
      id,
      companyId,
      company,
      title,
      location,
      category: "产品 / 本地评测",
      department: "评测专用虚构团队",
      updatedAt: "2026-11-27",
      description: `${FIXTURE_NOTICE}\n负责${title.replace("（本地评测）", "")}的需求分析、方案设计与跨团队交付。\n通过用户反馈和数据实验持续迭代产品。`,
      requirement: `具备 ${requiredSkills.join("、") || "待补充"} 相关能力。\n${minYears === null ? "经验年限未知。" : `建议 ${minYears} 年以上相关经验。`}\n薪资和地点均为 fixture 字段，不代表企业报价。`,
      url: "",
    },
    requiredSkills,
    minYears,
    salaryMinK,
    salaryMaxK,
    source: "fixture",
  };
}

export const JOB_FIXTURES: EvaluationJob[] = [
  fixture("fixture-tencent-ai-product", "tencent", "腾讯", "AI 产品经理（本地评测）", "北京", ["AI", "LLM", "RAG", "Agent", "SQL", "A/B实验"], 3, 20, 35),
  fixture("fixture-netease-game-product", "netease", "网易", "游戏 AI 产品经理（本地评测）", "杭州", ["游戏", "AI", "LLM", "Prompt", "SQL"], 3, 18, 30),
  fixture("fixture-mihoyo-game-product", "mihoyo", "米哈游", "游戏互动产品经理（本地评测）", "上海", ["游戏", "AI", "用户研究", "数据分析"], 3, 20, 35),
  fixture("fixture-lilith-global-product", "lilith", "莉莉丝", "海外游戏产品经理（本地评测）", "上海", ["游戏", "英语", "内容运营", "数据分析"], 3, 18, 32),
  fixture("fixture-bytedance-content-product", "bytedance", "字节跳动", "内容平台产品经理（本地评测）", "北京", ["内容平台", "SQL", "A/B实验", "用户研究"], 3, 20, 35),
  fixture("fixture-enterprise-product", "custom", "评测企业服务", "企业 AI 产品经理（本地评测）", "远程", ["AI", "LLM", "企业服务", "需求分析"], null, null, null),
];

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s/g, "");
}

function knownCompany(companyName: string) {
  const value = normalized(companyName);
  return JOB_COMPANIES.find(company => [company.id, company.name, ...company.aliases].some(alias => normalized(alias) === value));
}

function stableSlug(value: string): string {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function jobEvaluationId(job: OfficialJob): string {
  return job.id.startsWith("fixture-") ? job.id : `live:${job.companyId}:${job.id}:${job.url}`;
}

export function fixtureForCompany(companyName: string): EvaluationJob {
  const name = companyName.trim() || "未命名公司";
  const known = knownCompany(name);
  const exact = JOB_FIXTURES.find(item => normalized(item.job.company) === normalized(name) || (known && item.job.companyId === known.id));
  if (exact) return exact;
  return fixture(`fixture-custom-${stableSlug(normalized(name))}-ai-product`, known?.id ?? "custom", name, "AI 产品经理（本地评测）", "", ["AI", "LLM", "需求分析", "SQL"], null, null, null);
}

export function fixturesForCompany(companyName: string): EvaluationJob[] {
  const known = knownCompany(companyName);
  const matches = JOB_FIXTURES.filter(item => normalized(item.job.company) === normalized(companyName) || (known && item.job.companyId === known.id));
  return matches.length ? matches : [fixtureForCompany(companyName)];
}

const SKILL_PATTERNS = ["RAG", "Agent", "Prompt", "LLM", "大模型", "AI", "SQL", "JavaScript", "TypeScript", "Node.js", "A/B实验", "用户研究", "需求分析", "内容运营", "游戏", "企业服务", "英语"];

function containsSkill(source: string, skill: string): boolean {
  if (!/^[a-z0-9.+# /-]+$/i.test(skill)) return source.toLocaleLowerCase().includes(skill.toLocaleLowerCase());
  const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "i").test(source);
}

export function evaluationFromOfficialJob(job: OfficialJob): EvaluationJob {
  const source = `${job.title}\n${job.description}\n${job.requirement}`;
  const requiredSkills = SKILL_PATTERNS.filter(skill => containsSkill(source, skill));
  const years = source.match(/(\d+(?:\.\d+)?)\s*年/);
  const salary = source.match(/(\d+(?:\.\d+)?)\s*[-–~至]\s*(\d+(?:\.\d+)?)\s*[kK]/);
  return {
    job: { ...job },
    requiredSkills,
    minYears: years ? Number(years[1]) : null,
    salaryMinK: salary ? Number(salary[1]) : null,
    salaryMaxK: salary ? Number(salary[2]) : null,
    source: "live",
  };
}

function normalizeEvaluationJob(value: unknown): EvaluationJob | null {
  if (!isRecord(value) || !isRecord(value.job)) return null;
  const job = value.job;
  if (!text(job.id) || !text(job.company) || !text(job.title)) return null;
  const numberOrNull = (input: unknown) => typeof input === "number" && Number.isFinite(input) && input >= 0 ? input : null;
  return {
    job: {
      id: text(job.id), companyId: text(job.companyId, "custom") as CompanyId | "custom", company: text(job.company), title: text(job.title),
      location: text(job.location), category: text(job.category), department: text(job.department) || undefined, updatedAt: optionalText(job.updatedAt) ?? undefined,
      description: text(job.description), requirement: text(job.requirement), url: text(job.url),
    },
    requiredSkills: stringArray(value.requiredSkills), minYears: numberOrNull(value.minYears), salaryMinK: numberOrNull(value.salaryMinK), salaryMaxK: numberOrNull(value.salaryMaxK),
    source: value.source === "fixture" ? "fixture" : "live",
  };
}

function normalizeSnapshots(value: unknown): EvaluationJob[] {
  if (!isRecord(value) || !Array.isArray(value.snapshots)) return [];
  return value.snapshots.map(normalizeEvaluationJob).filter((item): item is EvaluationJob => Boolean(item));
}

export function lookupEvaluationJob(
  jobId: string | null,
  storage?: StorageLike | null,
): { job: EvaluationJob | null; warning: string; status: "ok" | "missing" | "storage-error" } {
  if (!jobId) return { job: null, warning: "", status: "missing" };
  const local = JOB_FIXTURES.find(item => jobEvaluationId(item.job) === jobId);
  if (local) return { job: local, warning: "", status: "ok" };

  const saved = readVersioned(EVALUATION_JOBS_KEY, 1, [] as EvaluationJob[], normalizeSnapshots, storage);
  const job = saved.value.find(item => jobEvaluationId(item.job) === jobId) ?? null;
  if (job) return { job, warning: saved.warning, status: "ok" };
  if (saved.status === "invalid" || saved.status === "unavailable") {
    return { job: null, warning: saved.warning, status: "storage-error" };
  }
  return { job: null, warning: saved.warning, status: "missing" };
}

export function resolveEvaluationJob(jobId: string | null, storage?: StorageLike | null): EvaluationJob | null {
  return lookupEvaluationJob(jobId, storage).job;
}

export function saveEvaluationJob(job: OfficialJob, storage?: StorageLike | null): { jobId: string; warning: string; canContinue: boolean } {
  const evaluation = job.id.startsWith("fixture-")
    ? { ...fixtureForCompany(job.company), job: { ...job }, source: "fixture" as const }
    : evaluationFromOfficialJob(job);
  const jobId = jobEvaluationId(job);
  const current = readVersioned(EVALUATION_JOBS_KEY, 1, [] as EvaluationJob[], normalizeSnapshots, storage);
  if (current.status === "invalid") {
    return {
      jobId,
      warning: "现有岗位数据版本不兼容或结构损坏；为避免覆盖旧数据，本次岗位快照未保存。请恢复或清理异常数据后重试。",
      canContinue: false,
    };
  }

  const snapshots = [evaluation, ...current.value.filter(item => jobEvaluationId(item.job) !== jobId)].slice(0, 100);
  const value = { version: 1, snapshots };
  const { warning } = current.status === "unavailable"
    ? writeSessionVersioned(EVALUATION_JOBS_KEY, value, storage)
    : writeVersioned(EVALUATION_JOBS_KEY, value, storage);
  return { jobId, warning, canContinue: true };
}
