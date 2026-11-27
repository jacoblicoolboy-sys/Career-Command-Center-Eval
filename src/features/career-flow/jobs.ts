import { JOB_COMPANIES, type OfficialJob } from "@contracts/jobs";
import { findCompanyByName, normalizeCompanyName } from "./companies";
import {
  createLocalId,
  finiteNumber,
  isRecord,
  readCollection,
  stringArray,
  stringValue,
  writeCollection,
  type StorageLike,
} from "./storage";
import type { CareerJobSnapshot, SalaryRangeK } from "./types";

export const JOB_CACHE_STORAGE_KEY = "career-job-reference-cache-v1";
const SAVED_JOBS_STORAGE_KEY = "ops-jobs-v2";
const MAX_CACHED_JOBS = 80;

const memoryJobs = new Map<string, CareerJobSnapshot>();

type JobSeed = Omit<
  CareerJobSnapshot,
  "jobId" | "capturedAt" | "fixture" | "url" | "companyId"
> & {
  url?: string;
  companyId?: CareerJobSnapshot["companyId"];
};

function fixture(input: JobSeed): CareerJobSnapshot {
  const jobId = input.id;
  return {
    ...input,
    jobId,
    companyId: input.companyId || "custom",
    url: input.url || `https://eval.invalid/local-jobs/${jobId}`,
    fixture: true,
    capturedAt: "2026-11-28T00:00:00.000Z",
  };
}

/**
 * 与官网岗位结构一致的本地评测 fixture。全部为虚构岗位，不代表真实在招职位。
 * 它们只用于无网络/无结果时继续验证跨模块流程，不是平行岗位库。
 */
export const EVAL_JOB_FIXTURES: CareerJobSnapshot[] = [
  fixture({
    id: "eval-job-tencent-ai-pm",
    companyId: "tencent",
    company: "腾讯",
    title: "AI 产品经理（评测 fixture）",
    location: "深圳",
    category: "产品经理",
    department: "评测专用模拟岗位",
    description:
      "负责 AI 助手与知识库产品的需求分析、方案设计和上线评估；协同算法、研发与运营推进模型评测和 badcase 闭环。",
    requirement:
      "3 年以上产品经验；熟悉 RAG、Agent 编排与模型评测；掌握 SQL、A/B 实验和数据分析；具备跨团队沟通能力。",
    salary: "25-40K·14薪（评测数据）",
    salaryRangeK: { min: 25, max: 40, raw: "25-40K·14薪" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["产品经理", "AI", "RAG", "Agent", "模型评测", "SQL", "A/B 实验", "数据分析", "跨团队沟通"],
  }),
  fixture({
    id: "eval-job-tencent-game-ops",
    companyId: "tencent",
    company: "腾讯",
    title: "游戏内容运营（评测 fixture）",
    location: "深圳",
    category: "游戏运营",
    department: "评测专用模拟岗位",
    description:
      "负责游戏内容生态、创作者活动与版本节点运营，通过内容数据和用户反馈优化分发策略。",
    requirement:
      "2 年以上内容或游戏运营经验；熟悉内容平台和创作者生态；具备数据分析、活动策划和跨团队沟通能力。",
    salary: "18-30K（评测数据）",
    salaryRangeK: { min: 18, max: 30, raw: "18-30K" },
    experience: "2-4 年",
    minYears: 2,
    skills: ["游戏运营", "内容运营", "创作者生态", "活动策划", "数据分析", "跨团队沟通"],
  }),
  fixture({
    id: "eval-job-bytedance-content-pm",
    companyId: "bytedance",
    company: "字节跳动",
    title: "内容平台产品经理（评测 fixture）",
    location: "北京",
    category: "产品经理",
    department: "评测专用模拟岗位",
    description:
      "负责内容分发与创作者工具的产品设计，基于 query、漏斗和实验数据改进搜索与内容消费体验。",
    requirement:
      "3 年以上互联网产品经验；熟悉搜索、推荐或内容平台；掌握 SQL、A/B 实验和漏斗分析；能推进跨团队项目落地。",
    salary: "30-50K·15薪（评测数据）",
    salaryRangeK: { min: 30, max: 50, raw: "30-50K·15薪" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["产品经理", "内容平台", "搜索", "推荐", "SQL", "A/B 实验", "漏斗分析", "跨团队沟通"],
  }),
  fixture({
    id: "eval-job-mihoyo-game-designer",
    companyId: "mihoyo",
    company: "米哈游",
    title: "游戏系统策划（评测 fixture）",
    location: "上海",
    category: "游戏策划",
    department: "评测专用模拟岗位",
    description:
      "负责游戏系统与玩法规则设计，撰写策划文档并与研发、美术、测试协作完成版本交付。",
    requirement:
      "3 年以上游戏策划经验；熟悉系统设计、数值框架和版本管理；具备优秀的文档表达与跨团队沟通能力。",
    salary: "25-45K（评测数据）",
    salaryRangeK: { min: 25, max: 45, raw: "25-45K" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["游戏策划", "系统设计", "数值设计", "版本管理", "文档表达", "跨团队沟通"],
  }),
  fixture({
    id: "eval-job-netease-game-pm",
    companyId: "netease",
    company: "网易",
    title: "游戏产品运营（评测 fixture）",
    location: "杭州",
    category: "游戏运营",
    department: "评测专用模拟岗位",
    description:
      "负责版本活动、用户分层和社区反馈机制，结合留存、付费与舆情数据提出运营策略。",
    requirement:
      "2 年以上游戏运营经验；熟悉用户运营、活动运营和数据分析；具备 SQL 或 BI 工具能力优先。",
    salary: "18-32K（评测数据）",
    salaryRangeK: { min: 18, max: 32, raw: "18-32K" },
    experience: "2-4 年",
    minYears: 2,
    skills: ["游戏运营", "用户运营", "活动运营", "数据分析", "SQL", "社区运营"],
  }),
  fixture({
    id: "eval-job-lilith-overseas-ops",
    companyId: "lilith",
    company: "莉莉丝游戏",
    title: "海外游戏运营（评测 fixture）",
    location: "上海",
    category: "游戏运营",
    department: "评测专用模拟岗位",
    description:
      "负责海外市场版本活动、社区内容与用户反馈闭环，与本地化、市场和研发团队协作。",
    requirement:
      "2 年以上游戏或内容运营经验；英语可作为工作语言；熟悉海外社区，具备数据分析和项目推进能力。",
    salary: "20-35K（评测数据）",
    salaryRangeK: { min: 20, max: 35, raw: "20-35K" },
    experience: "2-4 年",
    minYears: 2,
    skills: ["海外游戏运营", "英语", "社区运营", "本地化", "数据分析", "项目推进"],
  }),
  fixture({
    id: "eval-job-37-game-growth",
    companyId: "37",
    company: "三七互娱",
    title: "游戏发行运营（评测 fixture）",
    location: "广州",
    category: "游戏运营",
    department: "评测专用模拟岗位",
    description:
      "负责发行节奏、素材协同与渠道数据复盘，围绕新增、转化和留存优化运营方案。",
    requirement:
      "1 年以上游戏发行或用户运营经验；具备基础数据分析和活动策划能力；执行力强，能跨团队推进。",
    salary: "12-22K（评测数据）",
    salaryRangeK: { min: 12, max: 22, raw: "12-22K" },
    experience: "1-3 年",
    minYears: 1,
    skills: ["游戏发行", "用户运营", "活动策划", "数据分析", "渠道运营", "跨团队沟通"],
  }),
  fixture({
    id: "eval-job-baidu-ai-pm",
    companyId: "custom",
    company: "百度",
    title: "大模型平台产品经理（评测 fixture）",
    location: "北京",
    category: "产品经理",
    department: "评测专用模拟岗位",
    description:
      "负责模型平台与开发者工具的需求规划，设计模型评测、Prompt 调试和权限管理能力。",
    requirement:
      "3 年以上平台产品经验；理解大模型、RAG、Agent 和模型评测；熟悉 SQL 与数据分析，具备技术沟通能力。",
    salary: "30-55K（评测数据）",
    salaryRangeK: { min: 30, max: 55, raw: "30-55K" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["产品经理", "大模型", "RAG", "Agent", "模型评测", "Prompt", "SQL", "数据分析"],
  }),
  fixture({
    id: "eval-job-xhs-community-pm",
    companyId: "custom",
    company: "小红书",
    title: "社区内容产品经理（评测 fixture）",
    location: "上海",
    category: "产品经理",
    department: "评测专用模拟岗位",
    description:
      "负责内容发布、创作者成长和社区治理相关产品，通过用户研究、实验和数据指标持续优化体验。",
    requirement:
      "3 年以上内容社区产品经验；熟悉创作者生态、内容审核和推荐策略；具备数据分析与跨团队推进能力。",
    salary: "28-45K（评测数据）",
    salaryRangeK: { min: 28, max: 45, raw: "28-45K" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["产品经理", "内容社区", "创作者生态", "内容审核", "推荐策略", "数据分析", "用户研究"],
  }),
  fixture({
    id: "eval-job-nio-cockpit-pm",
    companyId: "custom",
    company: "蔚来",
    title: "智能座舱产品经理（评测 fixture）",
    location: "上海",
    category: "智能汽车产品",
    department: "评测专用模拟岗位",
    description:
      "负责座舱交互、车载内容与语音助手需求，协同设计、研发和测试完成版本交付与体验评估。",
    requirement:
      "3 年以上产品经验，有智能硬件、车载或内容产品经验优先；熟悉用户研究、需求分析和项目管理。",
    salary: "25-42K（评测数据）",
    salaryRangeK: { min: 25, max: 42, raw: "25-42K" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["产品经理", "智能座舱", "语音助手", "用户研究", "需求分析", "项目管理", "跨团队沟通"],
  }),
  fixture({
    id: "eval-job-xpeng-data-pm",
    companyId: "custom",
    company: "小鹏汽车",
    title: "智驾数据产品经理（评测 fixture）",
    location: "广州",
    category: "智能汽车产品",
    department: "评测专用模拟岗位",
    description:
      "负责智能驾驶数据闭环工具，包括数据采集、标注、评测和问题追踪，提升算法迭代效率。",
    requirement:
      "3 年以上数据平台或 AI 产品经验；熟悉 SQL、数据分析和模型评测；了解自动驾驶数据流程优先。",
    salary: "28-48K（评测数据）",
    salaryRangeK: { min: 28, max: 48, raw: "28-48K" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["产品经理", "智能驾驶", "数据平台", "数据标注", "模型评测", "SQL", "数据分析"],
  }),
  fixture({
    id: "eval-job-yonyou-enterprise-pm",
    companyId: "custom",
    company: "用友网络",
    title: "企业服务产品经理（评测 fixture）",
    location: "北京",
    category: "企业服务产品",
    department: "评测专用模拟岗位",
    description:
      "负责财务与供应链相关 SaaS 产品需求，调研客户业务流程，输出原型、PRD 并推动交付。",
    requirement:
      "3 年以上 B 端产品经验；熟悉需求调研、业务流程建模和原型设计；具备 SQL 基础与客户沟通能力。",
    salary: "20-35K（评测数据）",
    salaryRangeK: { min: 20, max: 35, raw: "20-35K" },
    experience: "3-5 年",
    minYears: 3,
    skills: ["B端产品", "企业服务", "需求调研", "业务流程", "原型设计", "SQL", "客户沟通"],
  }),
  fixture({
    id: "eval-job-moonshot-ai-ops",
    companyId: "custom",
    company: "月之暗面",
    title: "AI 产品运营（评测 fixture）",
    location: "北京",
    category: "AI 产品运营",
    department: "评测专用模拟岗位",
    description:
      "负责 AI 助手用户反馈、评测集建设和增长活动，协同产品与算法完成问题归因和优化闭环。",
    requirement:
      "2 年以上产品运营或内容运营经验；熟悉 AI 产品与 Prompt 设计；具备数据分析、用户研究和跨团队沟通能力。",
    salary: "20-38K（评测数据）",
    salaryRangeK: { min: 20, max: 38, raw: "20-38K" },
    experience: "2-4 年",
    minYears: 2,
    skills: ["AI 产品运营", "Prompt", "模型评测", "用户反馈", "数据分析", "用户研究", "跨团队沟通"],
  }),
];

export function getJobId(job: OfficialJob): string {
  const existing = (job as Partial<CareerJobSnapshot>).jobId;
  if (typeof existing === "string" && existing) return existing;
  return createLocalId(
    "job",
    `${job.companyId}|${job.id || ""}|${job.url || ""}|${job.title || ""}`,
  );
}

export function toCareerJobSnapshot(
  job: OfficialJob | CareerJobSnapshot,
  now = new Date().toISOString(),
): CareerJobSnapshot {
  if ("jobId" in job && typeof job.jobId === "string" && job.jobId) {
    return { ...job, capturedAt: job.capturedAt || now };
  }
  return {
    ...job,
    jobId: getJobId(job),
    capturedAt: now,
  };
}

function companyMatches(jobCompany: string, input: string): boolean {
  const normalizedInput = normalizeCompanyName(input);
  if (!normalizedInput) return false;
  const directoryEntry = findCompanyByName(input);
  const names = [jobCompany, ...(directoryEntry?.aliases || []), directoryEntry?.name || ""];
  return names.some(name => {
    const normalized = normalizeCompanyName(name);
    return normalized === normalizedInput || normalized.includes(normalizedInput);
  });
}

export function findEvalJobs(companyInput: string, keyword: string): CareerJobSnapshot[] {
  const company = companyInput.trim();
  if (company.length < 2) return [];
  const normalizedKeyword = normalizeCompanyName(keyword);
  return EVAL_JOB_FIXTURES.filter(job => {
    if (!companyMatches(job.company, company)) return false;
    if (!normalizedKeyword) return true;
    const haystack = normalizeCompanyName(
      [job.title, job.category, job.description, job.requirement, ...(job.skills || [])].join(" "),
    );
    return haystack.includes(normalizedKeyword);
  });
}

/** 目录中没有预置 fixture 的公司也能生成明确标注的模拟岗位，保证无结果时流程可继续。 */
export function createPreparedEvalJob(
  companyInput: string,
  keyword: string,
): CareerJobSnapshot {
  const company = companyInput.trim();
  const requestedTitle = keyword.trim();
  const title = requestedTitle
    ? /经理|运营|策划|设计|工程师|分析师/.test(requestedTitle)
      ? requestedTitle
      : `${requestedTitle}相关岗位`
    : "产品经理";
  const directoryEntry = findCompanyByName(company);
  const id = `eval-custom-${createLocalId("company-job", `${company}|${title}`)}`;
  return fixture({
    id,
    companyId: "custom",
    company: directoryEntry?.name || company,
    title: `${title}（本地评测准备数据）`,
    location: "未知",
    category: "评测 fixture",
    department: "非真实招聘职位",
    description:
      "本岗位是本地评测准备数据，仅用于验证目标公司、简历选择、确定性匹配报告和待办关联，不代表该公司真实招聘。负责需求分析、方案设计、跨团队推进和效果复盘。",
    requirement:
      "3 年以上相关经验；具备需求分析、数据分析、SQL 或 A/B 实验基础；能够清晰表达并跨团队协作。薪资与地点未提供，应按信息不足处理。",
    experience: "3 年以上（评测数据）",
    minYears: 3,
    skills: ["产品经理", "需求分析", "数据分析", "SQL", "A/B 实验", "跨团队沟通"],
  });
}

export function validateJobSnapshot(value: unknown): CareerJobSnapshot | null {
  if (!isRecord(value)) return null;
  const jobId = stringValue(value.jobId);
  const id = stringValue(value.id);
  const company = stringValue(value.company);
  const title = stringValue(value.title);
  if (!jobId || !id || !company || !title) return null;
  const minYears = finiteNumber(value.minYears);
  const rawRange = isRecord(value.salaryRangeK) ? value.salaryRangeK : null;
  const rangeMin = rawRange ? finiteNumber(rawRange.min) : undefined;
  const rangeMax = rawRange ? finiteNumber(rawRange.max) : undefined;
  const rawCompanyId = stringValue(value.companyId);
  const companyId = JOB_COMPANIES.some(company => company.id === rawCompanyId && company.id !== "custom")
    ? rawCompanyId as CareerJobSnapshot["companyId"]
    : "custom";
  return {
    jobId,
    id,
    companyId,
    company,
    title,
    location: stringValue(value.location),
    category: stringValue(value.category),
    department: stringValue(value.department) || undefined,
    updatedAt: stringValue(value.updatedAt) || undefined,
    description: stringValue(value.description),
    requirement: stringValue(value.requirement),
    url: stringValue(value.url),
    salary: stringValue(value.salary) || undefined,
    salaryRangeK:
      rangeMin !== undefined && rangeMax !== undefined
        ? { min: rangeMin, max: rangeMax, raw: rawRange ? stringValue(rawRange.raw) || undefined : undefined }
        : undefined,
    experience: stringValue(value.experience) || undefined,
    minYears,
    skills: stringArray(value.skills),
    fixture: Boolean(value.fixture),
    capturedAt: stringValue(value.capturedAt) || new Date(0).toISOString(),
  };
}

export function loadJobCache(storage?: StorageLike | null) {
  return readCollection(JOB_CACHE_STORAGE_KEY, "jobs", validateJobSnapshot, storage);
}

export function cacheJobs(
  jobs: Array<OfficialJob | CareerJobSnapshot>,
  storage?: StorageLike | null,
): CareerJobSnapshot[] {
  const snapshots = jobs.map(job => toCareerJobSnapshot(job));
  for (const job of snapshots) memoryJobs.set(job.jobId, job);

  const loaded = loadJobCache(storage);
  // 损坏或版本不兼容时不覆盖原存储；内存缓存仍可支撑当前 SPA 会话。
  if (loaded.status === "corrupt" || loaded.status === "unsupported-version") {
    return snapshots;
  }
  const merged = new Map<string, CareerJobSnapshot>();
  for (const job of loaded.items) merged.set(job.jobId, job);
  for (const job of snapshots) merged.set(job.jobId, job);
  const next = [...merged.values()]
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
    .slice(0, MAX_CACHED_JOBS);
  writeCollection(JOB_CACHE_STORAGE_KEY, "jobs", next, storage);
  return snapshots;
}

export function cacheJob(
  job: OfficialJob | CareerJobSnapshot,
  storage?: StorageLike | null,
): CareerJobSnapshot {
  return cacheJobs([job], storage)[0];
}

function readSavedJobsAsFallback(storage?: StorageLike | null): CareerJobSnapshot[] {
  try {
    const raw = storage?.getItem(SAVED_JOBS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isRecord)
      .map(item => {
        const converted = validateJobSnapshot({
          ...item,
          jobId: stringValue(item.jobId) || getJobId(item as unknown as OfficialJob),
          capturedAt: stringValue(item.savedAt) || new Date(0).toISOString(),
        });
        return converted;
      })
      .filter((item): item is CareerJobSnapshot => Boolean(item));
  } catch {
    return [];
  }
}

export function resolveJob(
  jobId: string,
  storage?: StorageLike | null,
): CareerJobSnapshot | null {
  if (!jobId) return null;
  const fixture = EVAL_JOB_FIXTURES.find(job => job.jobId === jobId || job.id === jobId);
  if (fixture) return fixture;
  const memory = memoryJobs.get(jobId);
  if (memory) return memory;
  const cached = loadJobCache(storage).items.find(
    job => job.jobId === jobId || job.id === jobId,
  );
  if (cached) return cached;
  return readSavedJobsAsFallback(storage).find(
    job => job.jobId === jobId || job.id === jobId,
  ) || null;
}

export function rememberJobInMemory(job: CareerJobSnapshot): void {
  memoryJobs.set(job.jobId, job);
}

export type { SalaryRangeK };
