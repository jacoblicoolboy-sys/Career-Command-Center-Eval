export type CompanyId =
  "tencent" | "netease" | "mihoyo" | "lilith" | "37" | "bytedance";

export type JobCompany = {
  id: CompanyId | "custom";
  name: string;
  aliases: string[];
  home: string;
};

export const JOB_COMPANIES: JobCompany[] = [
  {
    id: "tencent",
    name: "腾讯",
    aliases: ["腾讯", "tencent"],
    home: "https://careers.tencent.com/search.html",
  },
  {
    id: "netease",
    name: "网易",
    aliases: ["网易", "netease", "网易游戏"],
    home: "https://hr.163.com/job-list.html",
  },
  {
    id: "mihoyo",
    name: "米哈游",
    aliases: ["米哈游", "mihoyo", "hoyoverse"],
    home: "https://jobs.mihoyo.com/#/position",
  },
  {
    id: "lilith",
    name: "莉莉丝",
    aliases: ["莉莉丝", "lilith", "lilithgames"],
    home: "https://lilithgames.jobs.feishu.cn/career",
  },
  {
    id: "37",
    name: "三七互娱",
    aliases: ["三七互娱", "三七", "37", "37互娱"],
    home: "https://zhaopin.37.com/",
  },
  {
    id: "bytedance",
    name: "字节跳动",
    aliases: ["字节跳动", "字节", "bytedance", "抖音集团"],
    home: "https://jobs.bytedance.com/experienced/position",
  },
];

export type OfficialJob = {
  id: string;
  companyId: CompanyId | "custom";
  company: string;
  title: string;
  location: string;
  category: string;
  department?: string;
  updatedAt?: string;
  description: string;
  requirement: string;
  url: string;
  /**
   * 以下字段仅用于前端评测流程（本地样例或跨模块匹配），
   * 官网抓取结果可能没有这些字段；缺失时匹配报告会标记“信息不足”。
   */
  skills?: string[];
  salaryRange?: string;
  experienceYears?: number;
  source?: "official" | "local-fixture";
  sourceLabel?: string;
};

export type JobKeywordGroup = {
  label: string;
  terms: string[];
  total: number;
  jobs: OfficialJob[];
};

export type JobCandidate = {
  title: string;
  url: string;
  snippet: string;
  score: number;
  kind: "recommended" | "alternative";
};

export type JobSearchStatus =
  | "ok"
  | "not-confirmed"
  | "no-jobs"
  | "no-exact-matches"
  | "dynamic-unreadable";

export type JobSearchResult = {
  company: JobCompany;
  keyword: string;
  total: number;
  jobs: OfficialJob[];
  keywordGroups: JobKeywordGroup[];
  status: JobSearchStatus;
  parser?: string;
  candidates?: JobCandidate[];
  requiresSelection?: boolean;
  selectedOfficialUrl?: string;
  fetchedAt: string;
  cacheExpiresAt: string;
  fromCache?: boolean;
  notice?: string;
  warnings?: string[];
  /** 结果来源：官网实时检索或本地评测样例。 */
  source?: "official" | "local-fixture";
};

// 固定词表，不使用模型；相似岗位只从官网真实返回结果中筛选。
export const JOB_KEYWORD_EXPANSIONS: Record<string, string[]> = {
  产品经理: [
    "产品负责人",
    "产品",
    "Product Manager",
    "需求分析师",
    "业务分析师",
  ],
  项目经理: [
    "项目专员",
    "项目管理",
    "Program Manager",
    "Project Manager",
    "Delivery Manager",
  ],
  数据分析师: [
    "数据分析",
    "商业分析",
    "经营分析",
    "Data Analyst",
    "Business Analyst",
  ],
  设计师: [
    "UI设计师",
    "UX设计师",
    "交互设计师",
    "视觉设计师",
    "Product Designer",
  ],
  运营: ["运营专员", "运营经理", "用户运营", "内容运营", "增长运营"],
  工程师: [
    "开发工程师",
    "软件工程师",
    "算法工程师",
    "测试工程师",
    "Software Engineer",
  ],
  AI: ["算法", "机器学习", "深度学习", "AIGC", "大模型"],
  游戏: ["游戏策划", "游戏运营", "游戏开发", "Game Designer", "Game Producer"],
};

export function jobKeywordGroups(keyword: string): JobKeywordGroup[] {
  const base = keyword.trim();
  const primary = base || "全部岗位";
  const groups: JobKeywordGroup[] = [
    { label: primary, terms: base ? [base] : [], total: 0, jobs: [] },
  ];
  if (!base) return groups;

  const normalized = base.toLowerCase().replace(/\s/g, "");
  const expansionKey = normalized === "productmanager" ? "产品经理" : base;
  const direct =
    JOB_KEYWORD_EXPANSIONS[expansionKey] || JOB_KEYWORD_EXPANSIONS[normalized];
  const similar = (direct || []).filter(
    term => term.trim().toLowerCase().replace(/\s/g, "") !== normalized
  );
  if (similar.length) {
    groups.push({ label: "相近岗位", terms: similar, total: 0, jobs: [] });
  }
  return groups;
}
