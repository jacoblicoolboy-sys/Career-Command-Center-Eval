import type { OfficialJob } from "@contracts/jobs";
import type { ResumeFile } from "@contracts/resumes";

export const CAREER_FLOW_DATA_VERSION = 1;
export const MATCH_RULE_VERSION = "deterministic-match-v1";

export const TARGET_PRIORITIES = ["high", "medium", "low"] as const;
export type TargetPriority = (typeof TARGET_PRIORITIES)[number];

export const TARGET_STATUSES = ["pending", "searched", "interested", "paused"] as const;
export type TargetStatus = (typeof TARGET_STATUSES)[number];

export const COMPANY_TYPES = ["established", "growth", "unknown"] as const;
export type CompanyType = (typeof COMPANY_TYPES)[number];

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

export const COMPANY_TYPE_LABELS: Record<CompanyType, string> = {
  established: "头部／成熟公司",
  growth: "成长／潜力观察",
  unknown: "未分类（自定义）",
};

/** 公共公司目录：只放可核查的公开基础信息，不放个人优先级或备注。 */
export interface CompanyDirectoryEntry {
  id: string;
  name: string;
  aliases: string[];
  industry: string;
  directions: string[];
  companyType: CompanyType;
  website?: string;
  careersUrl?: string;
  size?: string;
  financing?: string;
  growthReason?: string;
  sourceLabel: string;
  sourceUrl?: string;
  dataUpdatedAt: string;
  verificationNote?: string;
}

/** 我的名单：只保存个人关系数据，通过 companyId 关联公共目录。 */
export interface TargetCompanyRecord {
  id: string;
  companyId: string;
  priority: TargetPriority;
  status: TargetStatus;
  notes: string;
  tags: string[];
  addedAt: string;
  updatedAt: string;
  lastSearchAt?: string;
}

export interface TargetCompanyState {
  version: typeof CAREER_FLOW_DATA_VERSION;
  targets: TargetCompanyRecord[];
}

export interface CustomCompanyState {
  version: typeof CAREER_FLOW_DATA_VERSION;
  companies: CompanyDirectoryEntry[];
}

export interface SalaryRangeK {
  min: number;
  max: number;
  raw?: string;
}

/** 前端岗位引用。live 岗位在用户选择后缓存，供跨模块深链和快照使用。 */
export interface CareerJobSnapshot extends OfficialJob {
  jobId: string;
  salary?: string;
  salaryRangeK?: SalaryRangeK;
  experience?: string;
  minYears?: number;
  skills?: string[];
  fixture?: boolean;
  capturedAt: string;
}

export interface JobCacheState {
  version: typeof CAREER_FLOW_DATA_VERSION;
  jobs: CareerJobSnapshot[];
}

export interface ResumeAssessmentProfile {
  resumeId: string;
  skills: string[];
  yearsExperience?: number;
  expectedSalaryRangeK?: SalaryRangeK;
  locations: string[];
  summary: string;
  /** 结构化摘要所依据的评测简历文本；上传简历没有该摘要时为空。 */
  evidenceText?: string;
  sourceNote: string;
}

export interface ResumeSnapshot {
  resumeId: string;
  name: string;
  year: string;
  kind: string;
  sha256: string;
  profile: ResumeAssessmentProfile;
}

export interface ResumeCacheState {
  version: typeof CAREER_FLOW_DATA_VERSION;
  resumes: ResumeFile[];
}

export type MatchDimensionKey = "skills" | "experience" | "salary" | "location";
export type EvidenceStatus = "matched" | "partial" | "unmet" | "insufficient";

export interface MatchEvidenceItem {
  id: string;
  dimension: MatchDimensionKey;
  kind: "satisfied" | "gap" | "insufficient";
  text: string;
}

export interface MatchDimension {
  key: MatchDimensionKey;
  label: string;
  weight: number;
  score: number;
  status: EvidenceStatus;
  evidence: string[];
  matched: string[];
  missing: string[];
}

export interface MatchResult {
  ruleVersion: typeof MATCH_RULE_VERSION;
  total: number;
  dimensions: MatchDimension[];
  satisfied: MatchEvidenceItem[];
  gaps: MatchEvidenceItem[];
  insufficient: MatchEvidenceItem[];
  summary: string;
  completeness: "high" | "medium" | "low";
}

export interface CustomizationItem {
  id: string;
  text: string;
  detail: string;
  done: boolean;
}

export interface MatchReport {
  reportId: string;
  createdAt: string;
  updatedAt: string;
  jobId: string;
  resumeId: string;
  jobSnapshot: CareerJobSnapshot;
  resumeSnapshot: ResumeSnapshot;
  result: MatchResult;
  customSummary: string;
  customizationItems: CustomizationItem[];
  notes: string;
  source: "deterministic-local";
}

export interface ReportState {
  version: typeof CAREER_FLOW_DATA_VERSION;
  reports: MatchReport[];
}

export interface FollowUpTask {
  id: string;
  jobId: string;
  resumeId: string;
  reportId: string;
  title: string;
  notes: string;
  dueDate: string;
  done: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface FollowUpState {
  version: typeof CAREER_FLOW_DATA_VERSION;
  tasks: FollowUpTask[];
}

export type RouteParams = Record<string, string | undefined>;
export type GoToSection = (sectionId: string, params?: RouteParams) => void;
