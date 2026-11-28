import type { OfficialJob } from "@contracts/jobs";
import type { ResumeFile } from "@contracts/resumes";

export type Industry = "人工智能" | "游戏互动娱乐" | "智能汽车" | "内容平台" | "企业服务" | "未知";
export type CareerDirection = "AI/大模型" | "游戏互动娱乐" | "智能汽车" | "内容平台" | "企业服务";
export type CompanyKind = "mature" | "growth" | "unknown";

export interface CompanyDirectoryEntry {
  id: string;
  name: string;
  industry: Industry;
  directions: CareerDirection[];
  kind: CompanyKind;
  officialUrl: string | null;
  careersUrl: string | null;
  sourceLabel: string;
  sourceUrl: string | null;
  updatedAt: string;
  observationReason: string | null;
}

export type TargetPriority = "high" | "medium" | "low";
export type TargetSearchStatus = "pending" | "started" | "interested" | "paused";

export interface TargetCompany {
  id: string;
  companyId: string;
  priority: TargetPriority;
  status: TargetSearchStatus;
  note: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  lastSearchAt: string | null;
}

export interface CompanyState {
  version: 1;
  customCompanies: CompanyDirectoryEntry[];
  targets: TargetCompany[];
}

export interface EvaluationJob {
  job: OfficialJob;
  requiredSkills: string[];
  minYears: number | null;
  salaryMinK: number | null;
  salaryMaxK: number | null;
  source: "fixture" | "live";
}

export interface ResumeEvaluationProfile {
  resumeId: string;
  skills: string[];
  yearsExperience: number | null;
  expectedSalaryMinK: number | null;
  expectedSalaryMaxK: number | null;
  preferredLocations: string[];
  summary: string;
  evidence: string[];
}

export type MatchDimension = "skills" | "experience" | "salary" | "location";
export type MatchStatus = "met" | "unmet" | "insufficient";

export interface DimensionResult {
  key: MatchDimension;
  label: string;
  weight: number;
  score: number;
  status: MatchStatus;
  evidence: string[];
}

export interface MatchResult {
  total: number;
  dimensions: Record<MatchDimension, DimensionResult>;
  satisfied: string[];
  gaps: string[];
  insufficient: string[];
}

export interface MatchReport {
  version: 1;
  id: string;
  jobId: string;
  resumeId: string;
  targetId: string | null;
  createdAt: string;
  algorithmVersion: "weighted-v1";
  jobSnapshot: EvaluationJob;
  resumeSnapshot: {
    file: ResumeFile;
    profile: ResumeEvaluationProfile;
  };
  result: MatchResult;
}

export interface CustomizationItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface ReportCustomization {
  reportId: string;
  summary: string;
  items: CustomizationItem[];
  notes: string;
  updatedAt: string;
}

export interface ReportState {
  version: 1;
  reports: MatchReport[];
  customizations: Record<string, ReportCustomization>;
}

export interface FollowUpTask {
  id: string;
  jobId: string;
  resumeId: string;
  reportId: string;
  title: string;
  dueDate: string;
  notes: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FollowUpState {
  version: 1;
  tasks: FollowUpTask[];
}

export interface SectionRoute {
  section: string;
  params: URLSearchParams;
  raw: string;
}
