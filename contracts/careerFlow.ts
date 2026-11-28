import type { OfficialJob } from "./jobs";

export const COMPANY_DIRECTIONS = [
  "AI／大模型",
  "游戏互动娱乐",
  "智能汽车",
  "内容平台",
  "企业服务",
] as const;

export type CompanyDirection = (typeof COMPANY_DIRECTIONS)[number];

export const COMPANY_TYPES = ["mature", "growth", "unknown"] as const;
export type CompanyType = (typeof COMPANY_TYPES)[number];

export const TARGET_PRIORITIES = ["high", "medium", "low"] as const;
export type TargetPriority = (typeof TARGET_PRIORITIES)[number];

export const TARGET_STATUSES = [
  "pending",
  "searched",
  "interested",
  "paused",
] as const;
export type TargetStatus = (typeof TARGET_STATUSES)[number];

export const TARGET_PRIORITY_LABELS: Record<TargetPriority, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

export const TARGET_STATUS_LABELS: Record<TargetStatus, string> = {
  pending: "待检索",
  searched: "已发起检索",
  interested: "有意向",
  paused: "暂缓",
};

/** 公共目录信息。个人优先级、备注等不要写在这里。 */
export interface Company {
  id: string;
  name: string;
  aliases?: string[];
  industry: string;
  directions: CompanyDirection[];
  type: CompanyType;
  website?: string;
  careersUrl?: string;
  source: string;
  sourceUrl?: string;
  updatedAt: string;
  growthReason?: string;
  isCustom?: boolean;
}

/** 我的名单只保存与公司目录关联的个人数据。 */
export interface TargetCompany {
  id: string;
  companyId: string;
  priority: TargetPriority;
  status: TargetStatus;
  notes: string;
  tags: string[];
  addedAt: string;
  lastSearchedAt?: string;
}

export interface SalaryRange {
  min: number;
  max: number;
  currency: "CNY";
  period: "month";
  raw?: string;
}

/** 统一后的前端岗位。id 是跨模块关联键，不通过 URL 传整份岗位。 */
export interface CareerJob extends OfficialJob {
  skills: string[];
  experienceYears?: number | null;
  salary?: SalaryRange | null;
  salaryText?: string;
  locations?: string[];
  source: "official" | "fixture";
}

/** 人工维护的评测简历结构化摘要，不是对原件的实时解析结果。 */
export interface ResumeProfile {
  id: string;
  name: string;
  path: string;
  sha256: string;
  title: string;
  summary: string;
  skills: string[];
  experienceYears: number | null;
  expectedSalary: SalaryRange | null;
  preferredLocations: string[];
  education: string;
  highlights: string[];
  source: "curated-eval-profile";
}

export type MatchDimensionKey = "skills" | "experience" | "salary" | "location";
export type EvidenceStatus = "met" | "missing" | "unknown";

export interface MatchEvidence {
  id: string;
  dimension: MatchDimensionKey;
  status: EvidenceStatus;
  text: string;
}

export interface MatchDimension {
  key: MatchDimensionKey;
  label: string;
  weight: number;
  score: number;
  weightedScore: number;
  status: "good" | "partial" | "missing" | "unknown";
  summary: string;
}

export interface CustomizationItem {
  id: string;
  text: string;
  checked: boolean;
}

/** 生成时固化岗位与简历；之后修改目录、名单或缓存不会改写历史报告。 */
export interface MatchReport {
  schemaVersion: 1;
  id: string;
  jobId: string;
  resumeId: string;
  generatedAt: string;
  job: CareerJob;
  resume: ResumeProfile;
  score: number;
  dimensions: MatchDimension[];
  evidence: MatchEvidence[];
  summary: string;
  customizations: CustomizationItem[];
  customSummary: string;
  supplement: string;
}

/** 行动待办只保存任务与关联 ID，不复制岗位投递状态。 */
export interface FollowUpTask {
  id: string;
  reportId: string;
  jobId: string;
  resumeId: string;
  title: string;
  notes: string;
  dueDate: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export const MATCH_DIMENSION_WEIGHTS: Record<MatchDimensionKey, number> = {
  skills: 50,
  experience: 20,
  salary: 15,
  location: 15,
};

/** 缺失信息不按完全匹配处理，也不直接当作零分；统一使用可解释的中性分。 */
export const UNKNOWN_DIMENSION_SCORE = 50;
