import {
  TARGET_PRIORITIES,
  TARGET_STATUSES,
  type Company,
  type CustomizationItem,
  type FollowUpTask,
  type MatchEvidence,
  type MatchReport,
  type ResumeProfile,
  type TargetCompany,
  type TargetPriority,
  type TargetStatus,
  type CareerJob,
} from "@contracts/careerFlow";
import { COMPANY_TYPES, COMPANY_DIRECTIONS } from "@contracts/careerFlow";
import { parseSalaryRange } from "./careerMatch";

export const CAREER_FLOW_STORAGE_VERSION = 1;

export const CAREER_FLOW_KEYS = {
  targets: "career-flow:targets:v1",
  customCompanies: "career-flow:custom-companies:v1",
  jobCache: "career-flow:job-cache:v1",
  reports: "career-flow:reports:v1",
  followUps: "career-flow:follow-ups:v1",
} as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type StoreStatus = "ok" | "empty" | "corrupt" | "version" | "unavailable" | "invalid";

export interface CollectionLoad<T> {
  items: T[];
  status: StoreStatus;
  warning: string;
  discarded: number;
}

export interface SaveResult {
  ok: boolean;
  warning?: string;
}

export function browserStorage(): StorageLike | null {
  try {
    if (typeof globalThis.localStorage === "undefined") return null;
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function unavailableWarning(action: "读取" | "保存"): string {
  return `浏览器本地存储不可用，${action}失败；当前页面仍可操作，但刷新后可能丢失。请检查隐私模式或存储权限。`;
}

function readVersioned(
  key: string,
  storage: StorageLike | undefined,
): { status: StoreStatus; value: unknown; warning: string } {
  const store = storage === undefined ? browserStorage() : storage;
  if (!store) return { status: "unavailable", value: null, warning: unavailableWarning("读取") };

  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return { status: "unavailable", value: null, warning: unavailableWarning("读取") };
  }
  if (raw === null) return { status: "empty", value: null, warning: "" };

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return {
        status: "ok",
        value: parsed,
        warning: "检测到无版本号的旧版本地列表，已尝试恢复；下次保存时会写入 v1 格式。",
      };
    }
    if (!parsed || typeof parsed !== "object") {
      return { status: "corrupt", value: null, warning: "本地数据格式损坏，已使用空列表；损坏内容未被主动删除。" };
    }
    const envelope = parsed as { version?: unknown; data?: unknown };
    if (envelope.version === 0) {
      return {
        status: "ok",
        value: envelope.data,
        warning: "已读取 v0 本地数据并补齐可用字段；下次保存时会迁移为 v1。",
      };
    }
    if (envelope.version !== CAREER_FLOW_STORAGE_VERSION) {
      return {
        status: "version",
        value: null,
        warning: `本地数据版本不受支持（${String(envelope.version)}），未覆盖原数据；当前使用空列表。`,
      };
    }
    return { status: "ok", value: envelope.data, warning: "" };
  } catch {
    return { status: "corrupt", value: null, warning: "本地数据无法解析，已使用空列表；损坏内容未被主动删除。" };
  }
}

export function readCollection<T>(
  key: string,
  sanitizeItem: (value: unknown) => T | null,
  storage?: StorageLike,
): CollectionLoad<T> {
  const raw = readVersioned(key, storage);
  if (raw.status === "empty") return { items: [], status: "empty", warning: "", discarded: 0 };
  if (raw.status !== "ok") {
    return { items: [], status: raw.status, warning: raw.warning, discarded: 0 };
  }
  if (!Array.isArray(raw.value)) {
    return { items: [], status: "corrupt", warning: "本地列表数据不是数组，已使用空列表。", discarded: 0 };
  }

  const items: T[] = [];
  let discarded = 0;
  for (const candidate of raw.value) {
    try {
      const item = sanitizeItem(candidate);
      if (item) items.push(item);
      else discarded += 1;
    } catch {
      discarded += 1;
    }
  }
  const discardWarning = discarded ? `已忽略 ${discarded} 条损坏或缺少关联 ID 的记录，其余有效记录仍可使用。` : "";
  return {
    items,
    status: discarded ? "invalid" : "ok",
    warning: [raw.warning, discardWarning].filter(Boolean).join(" "),
    discarded,
  };
}

export function writeCollection<T>(
  key: string,
  items: T[],
  storage?: StorageLike,
): SaveResult {
  const store = storage === undefined ? browserStorage() : storage;
  if (!store) return { ok: false, warning: unavailableWarning("保存") };
  try {
    const payload = JSON.stringify({ version: CAREER_FLOW_STORAGE_VERSION, data: items });
    store.setItem(key, payload);
    return { ok: true };
  } catch {
    return { ok: false, warning: unavailableWarning("保存") };
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function validDateOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  return Number.isNaN(new Date(value).getTime()) ? undefined : value;
}

export function sanitizeCompany(value: unknown): Company | null {
  const item = record(value);
  if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string" || !item.name) {
    return null;
  }
  if (!COMPANY_TYPES.includes(item.type as Company["type"])) return null;
  const directions = stringList(item.directions).filter(direction =>
    COMPANY_DIRECTIONS.includes(direction as Company["directions"][number]),
  ) as Company["directions"];
  return {
    id: item.id,
    name: item.name,
    aliases: stringList(item.aliases),
    industry: text(item.industry, "行业未知"),
    directions,
    type: item.type as Company["type"],
    website: safeHttpUrl(item.website),
    careersUrl: safeHttpUrl(item.careersUrl),
    source: text(item.source, "来源未知"),
    sourceUrl: safeHttpUrl(item.sourceUrl),
    updatedAt: text(item.updatedAt, "更新日期未知"),
    growthReason: typeof item.growthReason === "string" ? item.growthReason : undefined,
    isCustom: item.isCustom === true,
  };
}

export function sanitizeTarget(value: unknown): TargetCompany | null {
  const item = record(value);
  if (!item || typeof item.id !== "string" || !item.id || typeof item.companyId !== "string" || !item.companyId) {
    return null;
  }
  const priority = TARGET_PRIORITIES.includes(item.priority as TargetPriority)
    ? item.priority as TargetPriority
    : "medium";
  const status = TARGET_STATUSES.includes(item.status as TargetStatus)
    ? item.status as TargetStatus
    : "pending";
  return {
    id: item.id,
    companyId: item.companyId,
    priority,
    status,
    notes: text(item.notes),
    tags: stringList(item.tags),
    addedAt: text(item.addedAt),
    lastSearchedAt: validDateOrUndefined(item.lastSearchedAt),
  };
}

export function sanitizeJob(value: unknown): CareerJob | null {
  const item = record(value);
  if (
    !item ||
    typeof item.id !== "string" || !item.id ||
    typeof item.company !== "string" || !item.company ||
    typeof item.title !== "string" || !item.title
  ) return null;
  const salary = parseSalaryRange(item.salary);
  const experience = typeof item.experienceYears === "number" && Number.isFinite(item.experienceYears) && item.experienceYears >= 0
    ? item.experienceYears
    : null;
  return {
    id: item.id,
    companyId: item.companyId === "custom" || typeof item.companyId === "string"
      ? item.companyId as CareerJob["companyId"]
      : "custom",
    company: item.company,
    title: item.title,
    location: text(item.location, "地点未知"),
    category: text(item.category, "社会招聘"),
    department: typeof item.department === "string" ? item.department : undefined,
    updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : undefined,
    description: text(item.description),
    requirement: text(item.requirement),
    url: safeHttpUrl(item.url) || "",
    skills: stringList(item.skills),
    experienceYears: experience,
    salary,
    salaryText: typeof item.salaryText === "string" ? item.salaryText : undefined,
    locations: stringList(item.locations),
    source: item.source === "fixture" ? "fixture" : "official",
  };
}

function sanitizeResume(value: unknown): ResumeProfile | null {
  const item = record(value);
  if (
    !item ||
    typeof item.id !== "string" || !item.id ||
    typeof item.name !== "string" ||
    typeof item.path !== "string" ||
    typeof item.sha256 !== "string"
  ) return null;
  const experience = typeof item.experienceYears === "number" && Number.isFinite(item.experienceYears) && item.experienceYears >= 0
    ? item.experienceYears
    : null;
  return {
    id: item.id,
    name: item.name,
    path: item.path,
    sha256: item.sha256,
    title: text(item.title, "简历摘要"),
    summary: text(item.summary),
    skills: stringList(item.skills),
    experienceYears: experience,
    expectedSalary: parseSalaryRange(item.expectedSalary),
    preferredLocations: stringList(item.preferredLocations),
    education: text(item.education, "教育信息未知"),
    highlights: stringList(item.highlights),
    source: "curated-eval-profile",
  };
}

const DIMENSION_KEYS = ["skills", "experience", "salary", "location"] as const;
const EVIDENCE_STATUSES = ["met", "missing", "unknown"] as const;

function sanitizeEvidence(value: unknown): MatchEvidence | null {
  const item = record(value);
  if (
    !item || typeof item.id !== "string" ||
    !DIMENSION_KEYS.includes(item.dimension as MatchEvidence["dimension"]) ||
    !EVIDENCE_STATUSES.includes(item.status as MatchEvidence["status"]) ||
    typeof item.text !== "string"
  ) return null;
  return {
    id: item.id,
    dimension: item.dimension as MatchEvidence["dimension"],
    status: item.status as MatchEvidence["status"],
    text: item.text,
  };
}

function sanitizeCustomization(value: unknown): CustomizationItem | null {
  const item = record(value);
  if (!item || typeof item.id !== "string" || typeof item.text !== "string") return null;
  return { id: item.id, text: item.text, checked: item.checked === true };
}

export function sanitizeReport(value: unknown): MatchReport | null {
  const item = record(value);
  if (
    !item || (item.schemaVersion !== 1 && item.schemaVersion !== undefined) ||
    typeof item.id !== "string" || !item.id ||
    typeof item.jobId !== "string" || !item.jobId ||
    typeof item.resumeId !== "string" || !item.resumeId ||
    typeof item.generatedAt !== "string"
  ) return null;
  const job = sanitizeJob(item.job);
  const resume = sanitizeResume(item.resume);
  if (!job || !resume) return null;

  const dimensions = Array.isArray(item.dimensions)
    ? item.dimensions.flatMap(candidate => {
        const dimension = record(candidate);
        if (
          !dimension || typeof dimension.key !== "string" ||
          !DIMENSION_KEYS.includes(dimension.key as MatchReport["dimensions"][number]["key"]) ||
          typeof dimension.label !== "string" ||
          typeof dimension.weight !== "number" || !Number.isFinite(dimension.weight) ||
          typeof dimension.score !== "number" || !Number.isFinite(dimension.score)
        ) return [];
        const key = dimension.key as MatchReport["dimensions"][number]["key"];
        const score = Math.max(0, Math.min(100, Math.round(dimension.score)));
        const weight = [50, 20, 15, 15].includes(dimension.weight) ? dimension.weight : 0;
        const status = ["good", "partial", "missing", "unknown"].includes(text(dimension.status))
          ? dimension.status as MatchReport["dimensions"][number]["status"]
          : "unknown";
        return [{
          key,
          label: dimension.label,
          weight,
          score,
          weightedScore: Math.round(score * weight) / 100,
          status,
          summary: text(dimension.summary, "历史维度摘要缺失"),
        }];
      })
    : [];
  const evidence = Array.isArray(item.evidence)
    ? item.evidence.map(sanitizeEvidence).filter((entry): entry is MatchEvidence => Boolean(entry))
    : [];
  const customizations = Array.isArray(item.customizations)
    ? item.customizations.map(sanitizeCustomization).filter((entry): entry is CustomizationItem => Boolean(entry))
    : [];
  const rawScore = typeof item.score === "number" && Number.isFinite(item.score) ? item.score : 0;

  return {
    schemaVersion: 1,
    id: item.id,
    jobId: item.jobId,
    resumeId: item.resumeId,
    generatedAt: item.generatedAt,
    job,
    resume,
    score: Math.max(0, Math.min(100, Math.round(rawScore))),
    dimensions,
    evidence,
    summary: text(item.summary, "历史报告摘要缺失"),
    customizations,
    customSummary: text(item.customSummary),
    supplement: text(item.supplement),
  };
}

export function sanitizeFollowUp(value: unknown): FollowUpTask | null {
  const item = record(value);
  if (
    !item ||
    typeof item.id !== "string" || !item.id ||
    typeof item.reportId !== "string" || !item.reportId ||
    typeof item.jobId !== "string" || !item.jobId ||
    typeof item.resumeId !== "string" || !item.resumeId ||
    typeof item.title !== "string" || !item.title.trim()
  ) return null;
  return {
    id: item.id,
    reportId: item.reportId,
    jobId: item.jobId,
    resumeId: item.resumeId,
    title: item.title,
    notes: text(item.notes),
    dueDate: text(item.dueDate),
    completed: item.completed === true,
    createdAt: text(item.createdAt),
    updatedAt: text(item.updatedAt),
  };
}

export function loadTargets(storage?: StorageLike) {
  return readCollection(CAREER_FLOW_KEYS.targets, sanitizeTarget, storage);
}

export function saveTargets(targets: TargetCompany[], storage?: StorageLike) {
  return writeCollection(CAREER_FLOW_KEYS.targets, targets, storage);
}

export function loadCustomCompanies(storage?: StorageLike) {
  return readCollection(CAREER_FLOW_KEYS.customCompanies, sanitizeCompany, storage);
}

export function saveCustomCompanies(companies: Company[], storage?: StorageLike) {
  return writeCollection(CAREER_FLOW_KEYS.customCompanies, companies, storage);
}

export function loadJobCache(storage?: StorageLike) {
  return readCollection(CAREER_FLOW_KEYS.jobCache, sanitizeJob, storage);
}

export function saveJobCache(jobs: CareerJob[], storage?: StorageLike) {
  return writeCollection(CAREER_FLOW_KEYS.jobCache, jobs, storage);
}

export function loadReports(storage?: StorageLike) {
  return readCollection(CAREER_FLOW_KEYS.reports, sanitizeReport, storage);
}

export function saveReports(reports: MatchReport[], storage?: StorageLike) {
  return writeCollection(CAREER_FLOW_KEYS.reports, reports, storage);
}

export function loadFollowUps(storage?: StorageLike) {
  return readCollection(CAREER_FLOW_KEYS.followUps, sanitizeFollowUp, storage);
}

export function saveFollowUps(tasks: FollowUpTask[], storage?: StorageLike) {
  return writeCollection(CAREER_FLOW_KEYS.followUps, tasks, storage);
}

export function createEntityId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createTarget(companyId: string, now = new Date().toISOString()): TargetCompany {
  return {
    id: createEntityId("target"),
    companyId,
    priority: "medium",
    status: "pending",
    notes: "",
    tags: [],
    addedAt: now,
  };
}

export function addTargetToList(
  targets: TargetCompany[],
  companyId: string,
  now?: string,
): { targets: TargetCompany[]; target: TargetCompany; duplicate: boolean } {
  const existing = targets.find(target => target.companyId === companyId);
  if (existing) return { targets, target: existing, duplicate: true };
  const target = createTarget(companyId, now);
  return { targets: [target, ...targets], target, duplicate: false };
}

export function updateTargetInList(
  targets: TargetCompany[],
  targetId: string,
  patch: Partial<Pick<TargetCompany, "priority" | "status" | "notes" | "tags" | "lastSearchedAt">>,
): TargetCompany[] {
  return targets.map(target => target.id === targetId ? { ...target, ...patch } : target);
}

export function markTargetSearchStarted(
  targets: TargetCompany[],
  targetId: string,
  at = new Date().toISOString(),
): { targets: TargetCompany[]; target?: TargetCompany; found: boolean } {
  let target: TargetCompany | undefined;
  const next = targets.map(item => {
    if (item.id !== targetId) return item;
    target = {
      ...item,
      // 有意向是更强的人工阶段，不因一次新检索被自动降级。
      status: item.status === "interested" ? "interested" : "searched",
      lastSearchedAt: at,
    };
    return target;
  });
  return { targets: next, target, found: Boolean(target) };
}

export function upsertReportInList(reports: MatchReport[], report: MatchReport): MatchReport[] {
  const exists = reports.some(item => item.id === report.id);
  return exists
    ? reports.map(item => item.id === report.id ? report : item)
    : [report, ...reports];
}

export function updateReportInList(
  reports: MatchReport[],
  reportId: string,
  patch: Partial<Pick<MatchReport, "customizations" | "customSummary" | "supplement">>,
): MatchReport[] {
  return reports.map(report => report.id === reportId ? { ...report, ...patch } : report);
}

export function isValidDueDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function localDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function defaultFollowUpDate(now = new Date()): string {
  const date = new Date(now);
  date.setDate(date.getDate() + 7);
  return localDateString(date);
}

export function followUpDraft(report: MatchReport): { title: string; notes: string; dueDate: string } {
  return {
    title: `跟进投递：${report.job.company} · ${report.job.title}`,
    notes: `来自匹配报告 ${report.id}（${report.score}/100）。下一步：核对定制事项、确认投递材料并记录 HR 反馈。`,
    dueDate: defaultFollowUpDate(),
  };
}

export type FollowUpCreationResult =
  | { ok: true; task: FollowUpTask; tasks: FollowUpTask[] }
  | { ok: false; code: "duplicate"; existing: FollowUpTask }
  | { ok: false; code: "validation"; message: string };

export function createFollowUpTask(
  tasks: FollowUpTask[],
  report: MatchReport,
  input: { title: string; notes: string; dueDate: string },
  options: { id?: string; now?: string } = {},
): FollowUpCreationResult {
  const existing = tasks.find(task => task.reportId === report.id);
  if (existing) return { ok: false, code: "duplicate", existing };

  const title = input.title.trim();
  if (!title) return { ok: false, code: "validation", message: "跟进事项不能为空。" };
  if (!input.dueDate) return { ok: false, code: "validation", message: "请选择下次跟进日期。" };
  if (!isValidDueDate(input.dueDate)) {
    return { ok: false, code: "validation", message: "跟进日期无效，请选择真实存在的日期（YYYY-MM-DD）。" };
  }

  const now = options.now || new Date().toISOString();
  const task: FollowUpTask = {
    id: options.id || createEntityId("followup"),
    reportId: report.id,
    jobId: report.jobId,
    resumeId: report.resumeId,
    title,
    notes: input.notes.trim(),
    dueDate: input.dueDate,
    completed: false,
    createdAt: now,
    updatedAt: now,
  };
  return { ok: true, task, tasks: [task, ...tasks] };
}
