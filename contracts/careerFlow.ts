/**
 * 求职流程共享契约（评测专用）。
 *
 * 这里只放前端跨模块共享的 TypeScript 类型与稳定 ID 约定：
 * 目标公司名单、岗位/简历匹配报告、定制事项和投递跟进任务。
 * 所有个人数据均为浏览器本地评测数据，不声明跨设备同步。
 */

export const CAREER_DIRECTIONS = [
  "AI/大模型",
  "游戏互动娱乐",
  "智能汽车",
  "内容平台",
  "企业服务",
] as const;

export type CareerDirection = (typeof CAREER_DIRECTIONS)[number];

export type CompanyType = "head" | "growth";

export const COMPANY_TYPE_LABEL: Record<CompanyType, string> = {
  head: "头部／成熟公司",
  growth: "成长／潜力观察公司",
};

/** 本地公司目录条目：公共基础信息，不包含任何个人优先级或备注。 */
export interface CompanyDirectoryEntry {
  id: string;
  name: string;
  aliases: string[];
  industry: string;
  direction: CareerDirection;
  companyType: CompanyType;
  /** 公司官网；缺失时明确为 null，界面显示“未知”。 */
  website: string | null;
  /** 招聘页；缺失时明确为 null，不猜测地址。 */
  careersUrl: string | null;
  /** 公开可核查的总部城市；缺失时为 null。 */
  city: string | null;
  /** 公司规模；没有可核查来源时为 null。 */
  size: string | null;
  /** 融资/上市信息；没有可核查来源时为 null。 */
  funding: string | null;
  sourceLabel: string;
  sourceUrl: string | null;
  /** 目录快照更新日期（YYYY-MM-DD）。 */
  updatedAt: string;
  /** 成长／潜力观察公司必须填写收录理由，且不得包装成投资或发展结论。 */
  inclusionReason?: string;
  /** 公开资料中的一句话说明；缺失时为空字符串。 */
  note: string;
}

export type TargetPriority = "high" | "medium" | "low";
export type TargetSearchStatus = "pending" | "searched" | "interested" | "paused";

export const TARGET_PRIORITY_LABEL: Record<TargetPriority, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

export const TARGET_STATUS_LABEL: Record<TargetSearchStatus, string> = {
  pending: "待检索",
  searched: "已发起检索",
  interested: "有意向",
  paused: "暂缓",
};

/**
 * “我的名单”条目：只保存个人判断与关联 ID。
 * 公共公司信息通过 companyId 从公司目录读取，备注/标签不会写回目录。
 */
export interface TargetListItem {
  id: string;
  companyId: string;
  companyName: string;
  isCustom: boolean;
  priority: TargetPriority;
  status: TargetSearchStatus;
  note: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  lastSearchedAt?: string;
  lastSearchKeyword?: string;
  /** 自定义公司才使用的补充字段；不进入公共目录。 */
  customIndustry?: string;
  customDirection?: string;
  customWebsite?: string;
}

export type MatchDimensionKey = "skills" | "experience" | "salary" | "location";

export type MatchDimensionStatus =
  | "matched"
  | "partial"
  | "unmatched"
  | "insufficient";

export interface MatchDimensionResult {
  key: MatchDimensionKey;
  label: string;
  /** 百分比权重：技能 50、经验 20、薪资 15、地点 15。 */
  weight: number;
  /** 0～100，永远经过范围约束。 */
  score: number;
  status: MatchDimensionStatus;
  /** 具体依据，直接展示给用户。 */
  evidence: string;
  /** 维度级的缺失信息提示。 */
  missing: string[];
}

export interface JobSnapshot {
  jobId: string;
  company: string;
  title: string;
  location: string;
  description: string;
  requirement: string;
  skills: string[];
  salaryRange: string | null;
  experienceYears: number | null;
  url: string;
  source: "official" | "local-fixture" | "unknown";
}

export interface ResumeSnapshot {
  resumeId: string;
  name: string;
  skills: string[];
  experienceYears: number | null;
  expectedSalary: string | null;
  preferredLocations: string[];
  summary: string;
  source: "eval-simulation" | "unknown";
}

/**
 * 评测简历库的本地档案：用于匹配计算，不读取、不修改 PDF／DOCX 原件。
 * 8 份种子简历与 contracts/resumes.ts 的 resumeId 一一对应。
 */
export interface ResumeProfile extends ResumeSnapshot {
  resumeId: string;
  fileName: string;
  year: string;
  highlights: string[];
  source: "eval-simulation";
}

export interface CustomizationItem {
  id: string;
  text: string;
  done: boolean;
  source: "gap" | "manual";
}

export interface MatchCustomization {
  summary: string;
  items: CustomizationItem[];
  updatedAt: string;
}

export interface MatchReport {
  id: string;
  jobId: string;
  resumeId: string;
  createdAt: string;
  /** 0～100 的确定性总分。 */
  score: number;
  dimensions: MatchDimensionResult[];
  satisfied: string[];
  unmet: string[];
  insufficient: string[];
  /** 生成时快照；后续编辑岗位、名单或报告定制项都不会改写这里。 */
  jobSnapshot: JobSnapshot;
  resumeSnapshot: ResumeSnapshot;
  customization: MatchCustomization;
  engine: "deterministic-local-rules-v1";
  persistenceLabel: string;
}

export interface FollowUpDraft {
  title: string;
  dueDate: string;
  note: string;
}

/** 行动待办中的投递跟进任务；投递状态仍由岗位模块维护。 */
export interface FollowUpTask extends FollowUpDraft {
  id: string;
  jobId: string;
  resumeId: string;
  reportId: string;
  done: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CareerStorageEnvelope<T> {
  version: number;
  updatedAt: string;
  items: T[];
}

export const CAREER_STORAGE = {
  targetList: "ops-target-companies-v1",
  targetView: "ops-target-view-v1",
  matchReports: "ops-match-reports-v1",
  followUps: "ops-followups-v1",
  jobCache: "ops-job-cache-v1",
  jobSearch: "ops-job-search-v1",
  /** 兼容岗位库原有收藏键，不改动其数据结构。 */
  savedJobs: "ops-jobs-v2",
} as const;

export const CAREER_STORAGE_VERSION = 1;

export const LOCAL_PERSISTENCE_LABEL =
  "本地评测数据 · 仅保存在当前浏览器 · 不跨设备同步";

export const MATCH_WEIGHTS: Record<MatchDimensionKey, number> = {
  skills: 50,
  experience: 20,
  salary: 15,
  location: 15,
};
