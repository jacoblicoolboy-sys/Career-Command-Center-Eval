import type { OfficialJob } from "@contracts/jobs";
import type { ResumeFile } from "@contracts/resumes";
import { jobEvaluationId } from "./jobs";
import { matchJobResume } from "./matching";
import type {
  CustomizationItem,
  DimensionResult,
  EvaluationJob,
  MatchDimension,
  MatchReport,
  MatchResult,
  ReportCustomization,
  ReportState,
  ResumeEvaluationProfile,
} from "./types";

export const REPORT_STORAGE_KEY = "career-flow-reports-v1";
export const EMPTY_REPORT_STATE: ReportState = {
  version: 1,
  reports: [],
  customizations: {},
};

const DIMENSION_WEIGHTS: Record<MatchDimension, number> = {
  skills: 50,
  experience: 20,
  salary: 15,
  location: 15,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNullableFiniteNumber(value: unknown): boolean {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isOfficialJob(value: unknown): value is OfficialJob {
  if (!isRecord(value)) return false;
  const requiredStrings = [
    "id",
    "companyId",
    "company",
    "title",
    "location",
    "category",
    "description",
    "requirement",
    "url",
  ];
  if (!requiredStrings.every(key => typeof value[key] === "string")) return false;
  if (value.department !== undefined && typeof value.department !== "string") return false;
  if (value.updatedAt !== undefined && typeof value.updatedAt !== "string") return false;
  return true;
}

function isEvaluationJob(value: unknown): value is EvaluationJob {
  if (!isRecord(value) || !isOfficialJob(value.job)) return false;
  return (
    isStringArray(value.requiredSkills) &&
    isNullableFiniteNumber(value.minYears) &&
    isNullableFiniteNumber(value.salaryMinK) &&
    isNullableFiniteNumber(value.salaryMaxK) &&
    (value.source === "fixture" || value.source === "live")
  );
}

function isResumeFile(value: unknown): value is ResumeFile {
  if (!isRecord(value)) return false;
  const requiredStrings = [
    "id",
    "name",
    "path",
    "year",
    "kind",
    "sha256",
    "key",
    "contentType",
  ];
  if (!requiredStrings.every(key => typeof value[key] === "string")) return false;
  if (typeof value.size !== "number" || !Number.isFinite(value.size)) return false;
  if (value.uploadedAt !== undefined && typeof value.uploadedAt !== "string") return false;
  if (value.source !== undefined && value.source !== "seed" && value.source !== "upload") {
    return false;
  }
  return true;
}

function isResumeProfile(value: unknown): value is ResumeEvaluationProfile {
  if (!isRecord(value)) return false;
  return (
    typeof value.resumeId === "string" &&
    isStringArray(value.skills) &&
    isNullableFiniteNumber(value.yearsExperience) &&
    isNullableFiniteNumber(value.expectedSalaryMinK) &&
    isNullableFiniteNumber(value.expectedSalaryMaxK) &&
    isStringArray(value.preferredLocations) &&
    typeof value.summary === "string" &&
    isStringArray(value.evidence)
  );
}

function normalizeDimension(
  value: unknown,
  expectedKey: MatchDimension,
): DimensionResult | null {
  if (!isRecord(value)) return null;
  if (
    value.key !== expectedKey ||
    typeof value.label !== "string" ||
    value.weight !== DIMENSION_WEIGHTS[expectedKey] ||
    typeof value.score !== "number" ||
    !Number.isFinite(value.score) ||
    value.score < 0 ||
    value.score > DIMENSION_WEIGHTS[expectedKey] ||
    (value.status !== "met" && value.status !== "unmet" && value.status !== "insufficient") ||
    !isStringArray(value.evidence)
  ) {
    return null;
  }
  return {
    key: expectedKey,
    label: value.label,
    weight: DIMENSION_WEIGHTS[expectedKey],
    score: value.score,
    status: value.status,
    evidence: [...value.evidence],
  };
}

function normalizeMatchResult(value: unknown): MatchResult | null {
  if (!isRecord(value) || !isRecord(value.dimensions)) return null;
  const skills = normalizeDimension(value.dimensions.skills, "skills");
  const experience = normalizeDimension(value.dimensions.experience, "experience");
  const salary = normalizeDimension(value.dimensions.salary, "salary");
  const location = normalizeDimension(value.dimensions.location, "location");
  if (!skills || !experience || !salary || !location) return null;
  if (
    typeof value.total !== "number" ||
    !Number.isInteger(value.total) ||
    value.total < 0 ||
    value.total > 100 ||
    !isStringArray(value.satisfied) ||
    !isStringArray(value.gaps) ||
    !isStringArray(value.insufficient)
  ) {
    return null;
  }
  return {
    total: value.total,
    dimensions: { skills, experience, salary, location },
    satisfied: [...value.satisfied],
    gaps: [...value.gaps],
    insufficient: [...value.insufficient],
  };
}

function normalizeReport(value: unknown): MatchReport | null {
  if (!isRecord(value) || value.version !== 1) return null;
  if (
    !isNonemptyString(value.id) ||
    !isNonemptyString(value.jobId) ||
    !isNonemptyString(value.resumeId) ||
    (value.targetId !== null && typeof value.targetId !== "string") ||
    typeof value.createdAt !== "string" ||
    value.algorithmVersion !== "weighted-v1" ||
    !isEvaluationJob(value.jobSnapshot) ||
    !isRecord(value.resumeSnapshot) ||
    !isResumeFile(value.resumeSnapshot.file) ||
    !isResumeProfile(value.resumeSnapshot.profile)
  ) {
    return null;
  }
  const result = normalizeMatchResult(value.result);
  if (!result) return null;
  if (
    value.jobId !== jobEvaluationId(value.jobSnapshot.job) ||
    value.resumeId !== value.resumeSnapshot.file.id ||
    value.resumeSnapshot.file.id !== value.resumeSnapshot.profile.resumeId
  ) {
    return null;
  }

  const jobSnapshot = clone(value.jobSnapshot);
  const profileSnapshot = clone(value.resumeSnapshot.profile);
  const expectedResult = matchJobResume(jobSnapshot, profileSnapshot);
  if (JSON.stringify(result) !== JSON.stringify(expectedResult)) return null;

  // All nested values are cloned so normalization never aliases persisted input.
  return {
    version: 1,
    id: value.id,
    jobId: value.jobId,
    resumeId: value.resumeId,
    targetId: value.targetId,
    createdAt: value.createdAt,
    algorithmVersion: "weighted-v1",
    jobSnapshot,
    resumeSnapshot: {
      file: clone(value.resumeSnapshot.file),
      profile: profileSnapshot,
    },
    result,
  };
}

function normalizeCustomizationItem(value: unknown): CustomizationItem | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.text !== "string" ||
    typeof value.checked !== "boolean"
  ) {
    return null;
  }
  return { id: value.id, text: value.text, checked: value.checked };
}

function normalizeCustomization(value: unknown, key: string): ReportCustomization | null {
  if (
    !isRecord(value) ||
    value.reportId !== key ||
    typeof value.summary !== "string" ||
    !Array.isArray(value.items) ||
    typeof value.notes !== "string" ||
    typeof value.updatedAt !== "string"
  ) {
    return null;
  }
  const items: CustomizationItem[] = [];
  for (const item of value.items) {
    const normalized = normalizeCustomizationItem(item);
    if (!normalized) return null;
    items.push(normalized);
  }
  return {
    reportId: key,
    summary: value.summary,
    items,
    notes: value.notes,
    updatedAt: value.updatedAt,
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** Normalize each record independently instead of rejecting the whole saved state. */
export function normalizeReportState(value: unknown): ReportState {
  if (!isRecord(value) || value.version !== 1) {
    return { version: 1, reports: [], customizations: {} };
  }

  const reports: MatchReport[] = [];
  const reportIds = new Set<string>();
  if (Array.isArray(value.reports)) {
    for (const candidate of value.reports) {
      const report = normalizeReport(candidate);
      if (!report || reportIds.has(report.id)) continue;
      reportIds.add(report.id);
      reports.push(report);
    }
  }

  const customizations: Array<[string, ReportCustomization]> = [];
  if (isRecord(value.customizations)) {
    for (const [key, candidate] of Object.entries(value.customizations)) {
      const customization = normalizeCustomization(candidate, key);
      if (customization) customizations.push([key, customization]);
    }
  }

  return {
    version: 1,
    reports,
    customizations: Object.fromEntries(customizations),
  };
}

/** Create an immutable-by-convention snapshot; later input mutations cannot leak in. */
export function createMatchReport(
  job: EvaluationJob,
  jobId: string,
  file: ResumeFile,
  profile: ResumeEvaluationProfile,
  targetId: string | null,
  nowISO: string,
  id: string,
): MatchReport {
  const jobSnapshot = clone(job);
  const fileSnapshot = clone(file);
  const profileSnapshot = clone(profile);
  return {
    version: 1,
    id,
    jobId,
    resumeId: fileSnapshot.id,
    targetId,
    createdAt: nowISO,
    algorithmVersion: "weighted-v1",
    jobSnapshot,
    resumeSnapshot: { file: fileSnapshot, profile: profileSnapshot },
    result: matchJobResume(jobSnapshot, profileSnapshot),
  };
}

export function getReport(state: ReportState, reportId: string): MatchReport | null {
  return state.reports.find(report => report.id === reportId) ?? null;
}

export function upsertReport(state: ReportState, report: MatchReport): ReportState {
  if (state.reports.some(item => item.id === report.id)) return state;
  const snapshot = clone(report);
  return {
    ...state,
    reports: [snapshot, ...state.reports],
  };
}

export function upsertCustomization(
  state: ReportState,
  customization: ReportCustomization,
): ReportState {
  return {
    ...state,
    customizations: {
      ...state.customizations,
      [customization.reportId]: clone(customization),
    },
  };
}

/**
 * Generate editable local suggestions. Only the caller-supplied identity and
 * timestamp vary; no random IDs, clocks, network calls, or AI are used.
 */
export function generateCustomization(
  result: MatchResult,
  reportId = "",
  updatedAt = "",
): ReportCustomization {
  const actions = [
    ...result.insufficient.map(text => `补齐评估信息：${text}`),
    ...result.gaps.map(text => `针对性调整：${text}`),
  ];
  if (!actions.length) {
    actions.push("投递前逐项核对岗位要求和简历证据，确保信息真实、最新，并针对岗位调整表述。");
  }

  const dimensions = Object.values(result.dimensions);
  const met = dimensions.filter(item => item.status === "met").length;
  const unmet = dimensions.filter(item => item.status === "unmet").length;
  const insufficient = dimensions.filter(item => item.status === "insufficient").length;

  return {
    reportId,
    summary: `本地确定性规则评估为 ${result.total}/100 分：已满足 ${met} 个维度，待补足 ${unmet} 个维度，信息不足 ${insufficient} 个维度。请依据真实经历人工核对和编辑，未使用 AI 生成或改写简历。`,
    items: actions.map((text, index) => ({
      id: `item-${String(index + 1).padStart(2, "0")}`,
      text,
      checked: false,
    })),
    notes: "",
    updatedAt,
  };
}
