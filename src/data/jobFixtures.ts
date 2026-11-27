import type { CareerDirection, CompanyDirectoryEntry } from "@contracts/careerFlow";
import {
  jobKeywordGroups,
  type JobCompany,
  type JobSearchResult,
  type OfficialJob,
} from "@contracts/jobs";
import {
  COMPANY_DIRECTORY,
  customCompanyId,
  findDirectoryCompany,
} from "@/data/companyDirectory";

/**
 * 本地评测岗位样例。
 *
 * 官网站点抓取依赖服务端、Chromium 与网络；评测环境没有这些条件时，
 * 岗位检索会降级到这份明确的本地样例数据，界面会标注“非官网实时数据”。
 * 这里的岗位、薪资区间均为评测样例，不冒充企业官方发布信息。
 */
export const LOCAL_JOB_SOURCE_LABEL = "本地评测岗位样例（非官网实时数据）";

type RoleTemplate = {
  title: string;
  category: string;
  department: string;
  skills: string[];
  salaryRange: string;
  experienceYears: number;
  description: string;
  requirement: string;
};

const TEMPLATES: Record<CareerDirection, RoleTemplate[]> = {
  "AI/大模型": [
    {
      title: "AI 产品经理（大模型应用）",
      category: "产品",
      department: "AI 应用产品",
      skills: ["AI", "大模型", "产品经理", "RAG", "Prompt", "Agent 编排", "数据分析"],
      salaryRange: "25-45K",
      experienceYears: 3,
      description:
        "负责大模型应用产品的需求分析、方案设计与落地推进，协调算法、工程与设计团队交付可用的 AI 能力。",
      requirement:
        "3 年以上产品经理经验；理解大模型、RAG 与 Prompt 调优；有数据分析和跨团队项目推进能力。",
    },
    {
      title: "大模型平台产品经理",
      category: "产品",
      department: "大模型平台",
      skills: ["AI", "大模型", "产品经理", "平台产品", "API", "SDK", "企业服务"],
      salaryRange: "28-50K",
      experienceYears: 4,
      description:
        "面向开发者和企业客户设计大模型平台能力，包括 API、SDK、评测与运营工具。",
      requirement:
        "4 年以上平台或 B 端产品经验；熟悉 API/SDK 产品形态；有企业服务或开发者产品经验优先。",
    },
  ],
  "游戏互动娱乐": [
    {
      title: "游戏 AI 产品经理",
      category: "产品",
      department: "AI 游戏中台",
      skills: ["游戏", "AI", "产品经理", "Agent 编排", "知识库", "大模型评测", "RAG"],
      salaryRange: "22-40K",
      experienceYears: 3,
      description:
        "负责游戏内 AI 助手、知识库与 Agent 能力建设，推动多款游戏接入并建立效果评测闭环。",
      requirement:
        "3 年以上产品经验；理解大模型评测、RAG 与 Agent 编排；有游戏行业经验优先。",
    },
    {
      title: "AI NPC / 智能交互策划",
      category: "策划",
      department: "智能交互",
      skills: ["游戏", "AI", "Agent 编排", "Prompt", "内容生态", "大模型"],
      salaryRange: "20-35K",
      experienceYears: 3,
      description:
        "设计游戏内 AI NPC 与智能交互体验，编写 Prompt 与对话策略，并跟进上线效果。",
      requirement:
        "3 年以上游戏策划或 AI 交互经验；熟悉 Prompt 与 Agent 编排；对玩家体验有判断。",
    },
  ],
  "智能汽车": [
    {
      title: "智能座舱产品经理",
      category: "产品",
      department: "智能座舱",
      skills: ["汽车", "智能座舱", "产品经理", "语音交互", "AI", "数据分析"],
      salaryRange: "22-38K",
      experienceYears: 3,
      description:
        "负责智能座舱语音交互与车载应用产品规划，协同车机、算法与设计团队交付。",
      requirement:
        "3 年以上产品经验；理解语音交互与智能座舱场景；有汽车或 AI 产品背景优先。",
    },
    {
      title: "智驾数据产品经理",
      category: "数据",
      department: "智能驾驶数据",
      skills: ["汽车", "智驾", "数据产品", "SQL", "AB实验", "数据驱动"],
      salaryRange: "25-45K",
      experienceYears: 4,
      description:
        "建设智能驾驶数据平台与指标体系，支撑模型迭代、效果评估与运营决策。",
      requirement:
        "4 年以上数据或平台产品经验；熟悉 SQL 与 AB 实验；有自动驾驶或汽车数据经验优先。",
    },
  ],
  "内容平台": [
    {
      title: "内容策略产品经理",
      category: "产品",
      department: "内容策略",
      skills: ["内容生态", "产品经理", "数据驱动", "AB实验", "搜索", "推荐"],
      salaryRange: "18-32K",
      experienceYears: 3,
      description:
        "负责内容分发与搜索策略的产品设计，围绕创作者与消费者指标设计实验并复盘。",
      requirement:
        "3 年以上内容或策略产品经验；熟悉 AB 实验与数据分析；对内容生态有理解。",
    },
    {
      title: "创作者生态运营",
      category: "运营",
      department: "创作者运营",
      skills: ["内容运营", "创作者增长", "数据监控", "活动运营", "内容生态"],
      salaryRange: "15-28K",
      experienceYears: 2,
      description:
        "负责创作者分层、成长激励与活动运营，建设创作者数据监控与反馈机制。",
      requirement:
        "2 年以上内容运营经验；有创作者增长或活动运营案例；具备数据监控能力。",
    },
  ],
  企业服务: [
    {
      title: "企业服务产品经理",
      category: "产品",
      department: "企业应用",
      skills: ["企业服务", "SaaS", "B端", "产品经理", "数据分析", "需求分析"],
      salaryRange: "18-35K",
      experienceYears: 3,
      description:
        "负责企业协作或管理软件的产品规划与需求落地，服务中大型企业客户。",
      requirement:
        "3 年以上 B 端或 SaaS 产品经验；具备需求分析与客户沟通能力；有企业服务经验优先。",
    },
    {
      title: "AI 平台产品经理（企业服务）",
      category: "产品",
      department: "企业 AI 平台",
      skills: ["企业服务", "AI", "大模型", "平台产品", "Agent 编排", "SDK"],
      salaryRange: "22-40K",
      experienceYears: 4,
      description:
        "面向企业客户建设 AI 平台能力，覆盖知识库、Agent 编排、SDK 接入与效果评测。",
      requirement:
        "4 年以上平台产品经验；理解大模型与 Agent 编排；有企业服务或 SDK 产品经验优先。",
    },
  ],
};

function buildCompanyJobs(entry: CompanyDirectoryEntry): OfficialJob[] {
  const templates = TEMPLATES[entry.direction];
  const url = entry.careersUrl ?? entry.website ?? "";
  return templates.map((template, index) => ({
    id: `job-${entry.id}-${String(index + 1).padStart(2, "0")}`,
    companyId: "custom",
    company: entry.name,
    title: template.title,
    location: entry.city ?? "未知（待补充）",
    category: template.category,
    department: template.department,
    description: template.description,
    requirement: template.requirement,
    url,
    skills: template.skills,
    salaryRange: template.salaryRange,
    experienceYears: template.experienceYears,
    source: "local-fixture",
    sourceLabel: LOCAL_JOB_SOURCE_LABEL,
  }));
}

export const LOCAL_JOB_FIXTURES: OfficialJob[] = COMPANY_DIRECTORY.flatMap(
  buildCompanyJobs,
);

const FIXTURE_BY_ID = new Map(LOCAL_JOB_FIXTURES.map(job => [job.id, job]));

export function findFixtureJobById(jobId: string): OfficialJob | null {
  return FIXTURE_BY_ID.get(jobId) ?? null;
}

export function jobsForDirectoryCompany(
  companyId: string,
): OfficialJob[] {
  return LOCAL_JOB_FIXTURES.filter(
    job => job.id.startsWith(`job-${companyId}-`),
  );
}

function normalizeKeyword(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

function jobMatchesKeyword(job: OfficialJob, term: string): boolean {
  const normalized = normalizeKeyword(term);
  if (!normalized) return true;
  const haystack = normalizeKeyword(
    [
      job.title,
      job.description,
      job.requirement,
      job.category,
      job.department ?? "",
      ...(job.skills ?? []),
    ].join(" "),
  );
  return haystack.includes(normalized);
}

function jobCompany(name: string, home = ""): JobCompany {
  return {
    id: "custom",
    name,
    aliases: [name],
    home,
  };
}

function baseResult(
  company: JobCompany,
  keyword: string,
  jobs: OfficialJob[],
  now: Date,
  notice: string,
): JobSearchResult {
  const trimmed = keyword.trim();
  const groups = jobKeywordGroups(trimmed);
  if (groups.length) {
    groups[0] = {
      ...groups[0],
      total: jobs.length,
      jobs,
    };
  }
  return {
    company,
    keyword: trimmed,
    total: jobs.length,
    jobs,
    keywordGroups: groups,
    status: jobs.length ? "ok" : "no-jobs",
    parser: "本地评测样例",
    fetchedAt: now.toISOString(),
    cacheExpiresAt: new Date(now.getTime() + 10 * 60_000).toISOString(),
    fromCache: false,
    notice,
    warnings: [
      "岗位与薪资均为本地评测样例，不代表企业官方实时发布信息；恢复官网检索能力后以官网结果为准。",
    ],
    source: "local-fixture",
  };
}

/** 本地样例检索：找不到公司或关键词无结果时返回明确的 no-jobs，而不是伪造岗位。 */
export function searchLocalJobFixtures(
  companyName: string,
  keyword: string,
  now = new Date(),
): JobSearchResult {
  const entry = findDirectoryCompany(companyName);
  const noticeBase = `${LOCAL_JOB_SOURCE_LABEL}。`;
  if (!entry) {
    return baseResult(
      jobCompany(companyName.trim()),
      keyword,
      [],
      now,
      `${noticeBase}公司目录中未找到「${companyName.trim()}」的本地样例岗位；公司名单与备注不受影响，可继续手工准备匹配测试数据。`,
    );
  }

  const all = jobsForDirectoryCompany(entry.id);
  const terms = keyword.trim() ? keyword.trim().split(/[\s,，、/]+/).filter(Boolean) : [];
  const jobs = terms.length
    ? all.filter(job => terms.some(term => jobMatchesKeyword(job, term)))
    : all;
  const notice = jobs.length
    ? `${noticeBase}共 ${jobs.length} 条样例岗位，可直接选择岗位进入简历匹配流程。`
    : `${noticeBase}「${entry.name}」在当前关键词下没有本地样例岗位，可清空关键词或加载通用评测岗位继续准备匹配数据。`;
  return baseResult(
    jobCompany(entry.name, entry.careersUrl ?? entry.website ?? ""),
    keyword,
    jobs,
    now,
    notice,
  );
}

/**
 * 无结果时的“继续准备测试数据”入口：生成 2 条明确标注的通用评测岗位。
 * 薪资/经验/地点故意留空，用于验证信息不足规则。
 */
export function buildGenericLocalJobResult(
  companyName: string,
  keyword: string,
  now = new Date(),
): JobSearchResult {
  const name = companyName.trim() || "自定义公司";
  const companyKey = customCompanyId(name);
  const templates = TEMPLATES["AI/大模型"];
  const jobs: OfficialJob[] = templates.map((template, index) => ({
    id: `job-${companyKey}-generic-${index + 1}`,
    companyId: "custom",
    company: name,
    title: template.title,
    location: "未知（待补充）",
    category: template.category,
    department: template.department,
    description: template.description,
    requirement: template.requirement,
    url: "",
    skills: template.skills,
    salaryRange: undefined,
    experienceYears: undefined,
    source: "local-fixture",
    sourceLabel: LOCAL_JOB_SOURCE_LABEL,
  }));
  return baseResult(
    jobCompany(name),
    keyword,
    jobs,
    now,
    `${LOCAL_JOB_SOURCE_LABEL}。已为「${name}」加载通用评测岗位；地点与薪资为未知，匹配报告会标记信息不足。`,
  );
}

export function allLocalJobs(): OfficialJob[] {
  return [...LOCAL_JOB_FIXTURES];
}
