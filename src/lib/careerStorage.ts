import type {
  CareerStorageEnvelope,
  CustomizationItem,
  FollowUpTask,
  JobSnapshot,
  MatchDimensionResult,
  MatchReport,
  ResumeSnapshot,
  TargetListItem,
} from "@contracts/careerFlow";
import {
  CAREER_STORAGE,
  CAREER_STORAGE_VERSION,
  MATCH_WEIGHTS,
} from "@contracts/careerFlow";
import type { OfficialJob, JobSearchResult, JobSearchStatus } from "@contracts/jobs";

/**
 * 浏览器本地持久化工具。
 *
 * 原则：
 * - 所有数据带 version，读取时校验；版本不符时忽略而不是崩溃。
 * - JSON 损坏、单条记录损坏、Storage 不可用都返回可展示的错误。
 * - 单条异常只丢单条，不影响其他记录。
 * - 数据只保存在当前浏览器，不代表跨设备同步。
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type EnvelopeReadResult<T> = {
  items: T[];
  error: string;
  dropped: number;
  available: boolean;
  versionMismatch: boolean;
  updatedAt: string | null;
};

export type WriteResult = { ok: boolean; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean))]
    : [];
}

function asFiniteNumber(value: unknown, fallback: number | null = null): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asIsoString(value: unknown, fallback: string): string {
  const text = asString(value);
  return text && !Number.isNaN(Date.parse(text)) ? text : fallback;
}

export function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const probe = "__ops_storage_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

function unavailable<T>(): EnvelopeReadResult<T> {
  return {
    items: [],
    error: "当前浏览器不可用本地存储，数据只在页面内临时保留。",
    dropped: 0,
    available: false,
    versionMismatch: false,
    updatedAt: null,
  };
}

export function readEnvelope<T>(
  key: string,
  parseItem: (raw: unknown) => T | null,
  storage: StorageLike | null = getBrowserStorage(),
): EnvelopeReadResult<T> {
  if (!storage) return unavailable<T>();
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { ...unavailable<T>(), error: "读取本地存储失败，已按空数据处理。" };
  }
  if (raw === null || raw.trim() === "") {
    return {
      items: [],
      error: "",
      dropped: 0,
      available: true,
      versionMismatch: false,
      updatedAt: null,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      items: [],
      error: "本地数据格式损坏（JSON 无法解析），已忽略这些记录，可继续使用并重新保存。",
      dropped: 0,
      available: true,
      versionMismatch: false,
      updatedAt: null,
    };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.items)) {
    return {
      items: [],
      error: "本地数据结构不符合预期，已忽略这些记录，可继续使用并重新保存。",
      dropped: 0,
      available: true,
      versionMismatch: false,
      updatedAt: null,
    };
  }
  const version = asFiniteNumber(parsed.version);
  if (version !== CAREER_STORAGE_VERSION) {
    return {
      items: [],
      error: `本地数据版本不匹配（期望 v${CAREER_STORAGE_VERSION}），已忽略旧数据；重新保存后会写入当前版本。`,
      dropped: 0,
      available: true,
      versionMismatch: true,
      updatedAt: asString(parsed.updatedAt) || null,
    };
  }
  const items: T[] = [];
  let dropped = 0;
  for (const rawItem of parsed.items) {
    const item = parseItem(rawItem);
    if (item === null) dropped += 1;
    else items.push(item);
  }
  return {
    items,
    error: dropped
      ? `已忽略 ${dropped} 条损坏或不完整的本地记录，其余记录可正常使用。`
      : "",
    dropped,
    available: true,
    versionMismatch: false,
    updatedAt: asString(parsed.updatedAt) || null,
  };
}

export function writeEnvelope<T>(
  key: string,
  items: T[],
  storage: StorageLike | null = getBrowserStorage(),
): WriteResult {
  if (!storage) {
    return { ok: false, error: "当前浏览器不可用本地存储，本次修改只在页面内生效。" };
  }
  const envelope: CareerStorageEnvelope<T> = {
    version: CAREER_STORAGE_VERSION,
    updatedAt: new Date().toISOString(),
    items,
  };
  try {
    storage.setItem(key, JSON.stringify(envelope));
    return { ok: true, error: "" };
  } catch {
    return {
      ok: false,
      error: "本地保存失败（可能是存储空间已满或浏览器禁用了存储），本次修改只在页面内生效。",
    };
  }
}

// ---------------- 目标公司名单 ----------------

const PRIORITIES = new Set(["high", "medium", "low"]);
const STATUSES = new Set(["pending", "searched", "interested", "paused"]);

export function parseTargetListItem(raw: unknown): TargetListItem | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  const companyId = asString(raw.companyId).trim();
  const companyName = asString(raw.companyName).trim();
  if (!id || !companyId || !companyName) return null;
  if (!PRIORITIES.has(asString(raw.priority))) return null;
  if (!STATUSES.has(asString(raw.status))) return null;
  const createdAt = asIsoString(raw.createdAt, new Date(0).toISOString());
  return {
    id,
    companyId,
    companyName,
    isCustom: raw.isCustom === true || companyId.startsWith("custom-"),
    priority: raw.priority as TargetListItem["priority"],
    status: raw.status as TargetListItem["status"],
    note: asString(raw.note),
    tags: asStringArray(raw.tags),
    createdAt,
    updatedAt: asIsoString(raw.updatedAt, createdAt),
    lastSearchedAt: asString(raw.lastSearchedAt) || undefined,
    lastSearchKeyword: asString(raw.lastSearchKeyword) || undefined,
    customIndustry: asString(raw.customIndustry) || undefined,
    customDirection: asString(raw.customDirection) || undefined,
    customWebsite: asString(raw.customWebsite) || undefined,
  };
}

export function loadTargetList(
  storage: StorageLike | null = getBrowserStorage(),
): EnvelopeReadResult<TargetListItem> {
  return readEnvelope(CAREER_STORAGE.targetList, parseTargetListItem, storage);
}

export function saveTargetList(
  items: TargetListItem[],
  storage: StorageLike | null = getBrowserStorage(),
): WriteResult {
  return writeEnvelope(CAREER_STORAGE.targetList, items, storage);
}

export interface TargetViewState {
  view: "discover" | "list";
  direction: string;
  industry: string;
  companyType: string;
  priority: string;
  status: string;
  query: string;
  noteQuery?: string;
  tag?: string;
  searchRange?: "all" | "never" | "today" | "7d" | "30d";
}

export const DEFAULT_TARGET_VIEW: TargetViewState = {
  view: "discover",
  direction: "",
  industry: "",
  companyType: "",
  priority: "",
  status: "",
  query: "",
};

export function loadTargetView(
  storage: StorageLike | null = getBrowserStorage(),
): TargetViewState {
  if (!storage) return { ...DEFAULT_TARGET_VIEW };
  try {
    const raw = storage.getItem(CAREER_STORAGE.targetView);
    if (!raw) return { ...DEFAULT_TARGET_VIEW };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || asFiniteNumber(parsed.version) !== CAREER_STORAGE_VERSION) {
      return { ...DEFAULT_TARGET_VIEW };
    }
    return {
      view: parsed.view === "list" ? "list" : "discover",
      direction: asString(parsed.direction),
      industry: asString(parsed.industry),
      companyType: asString(parsed.companyType),
      priority: asString(parsed.priority),
      status: asString(parsed.status),
      query: asString(parsed.query),
      ...(typeof parsed.noteQuery === "string" ? { noteQuery: parsed.noteQuery } : {}),
      ...(typeof parsed.tag === "string" ? { tag: parsed.tag } : {}),
      ...(["all", "never", "today", "7d", "30d"].includes(asString(parsed.searchRange))
        ? { searchRange: asString(parsed.searchRange) as TargetViewState["searchRange"] }
        : {}),
    };
  } catch {
    return { ...DEFAULT_TARGET_VIEW };
  }
}

export function saveTargetView(
  view: TargetViewState,
  storage: StorageLike | null = getBrowserStorage(),
): WriteResult {
  if (!storage) return { ok: false, error: "本地浏览上下文无法保存。" };
  try {
    storage.setItem(
      CAREER_STORAGE.targetView,
      JSON.stringify({
        version: CAREER_STORAGE_VERSION,
        updatedAt: new Date().toISOString(),
        ...view,
      }),
    );
    return { ok: true, error: "" };
  } catch {
    return { ok: false, error: "本地浏览上下文保存失败。" };
  }
}

// ---------------- 匹配报告 ----------------

const DIMENSION_KEYS = new Set(["skills", "experience", "salary", "location"]);
const DIMENSION_STATUSES = new Set(["matched", "partial", "unmatched", "insufficient"]);

function parseDimension(raw: unknown): MatchDimensionResult | null {
  if (!isRecord(raw)) return null;
  const key = asString(raw.key);
  if (!DIMENSION_KEYS.has(key)) return null;
  const status = asString(raw.status);
  if (!DIMENSION_STATUSES.has(status)) return null;
  const score = asFiniteNumber(raw.score);
  if (score === null) return null;
  const weight = asFiniteNumber(raw.weight, MATCH_WEIGHTS[key as keyof typeof MATCH_WEIGHTS]);
  if (weight === null) return null;
  return {
    key: key as MatchDimensionResult["key"],
    label: asString(raw.label, key),
    weight,
    score: Math.min(100, Math.max(0, score)),
    status: status as MatchDimensionResult["status"],
    evidence: asString(raw.evidence),
    missing: asStringArray(raw.missing),
  };
}

function parseJobSnapshot(raw: unknown): JobSnapshot | null {
  if (!isRecord(raw)) return null;
  const jobId = asString(raw.jobId).trim();
  const company = asString(raw.company).trim();
  const title = asString(raw.title).trim();
  if (!jobId || !company || !title) return null;
  const source = asString(raw.source);
  return {
    jobId,
    company,
    title,
    location: asString(raw.location),
    description: asString(raw.description),
    requirement: asString(raw.requirement),
    skills: asStringArray(raw.skills),
    salaryRange: asString(raw.salaryRange) || null,
    experienceYears: asFiniteNumber(raw.experienceYears),
    url: asString(raw.url),
    source:
      source === "official" || source === "local-fixture"
        ? source
        : "unknown",
  };
}

function parseResumeSnapshot(raw: unknown): ResumeSnapshot | null {
  if (!isRecord(raw)) return null;
  const resumeId = asString(raw.resumeId).trim();
  if (!resumeId) return null;
  const source = asString(raw.source);
  return {
    resumeId,
    name: asString(raw.name, resumeId),
    skills: asStringArray(raw.skills),
    experienceYears: asFiniteNumber(raw.experienceYears),
    expectedSalary: asString(raw.expectedSalary) || null,
    preferredLocations: asStringArray(raw.preferredLocations),
    summary: asString(raw.summary),
    source: source === "eval-simulation" ? "eval-simulation" : "unknown",
  };
}

function parseCustomizationItem(raw: unknown): CustomizationItem | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  const text = asString(raw.text).trim();
  if (!id || !text) return null;
  return {
    id,
    text,
    done: raw.done === true,
    source: raw.source === "manual" ? "manual" : "gap",
  };
}

export function parseMatchReport(raw: unknown): MatchReport | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  const jobId = asString(raw.jobId).trim();
  const resumeId = asString(raw.resumeId).trim();
  const createdAt = asString(raw.createdAt);
  if (!id || !jobId || !resumeId || !createdAt) return null;
  if (!Array.isArray(raw.dimensions)) return null;
  const dimensions = raw.dimensions
    .map(parseDimension)
    .filter((item): item is MatchDimensionResult => item !== null);
  if (dimensions.length !== 4) return null;
  const jobSnapshot = parseJobSnapshot(raw.jobSnapshot);
  const resumeSnapshot = parseResumeSnapshot(raw.resumeSnapshot);
  if (!jobSnapshot || !resumeSnapshot) return null;
  const customizationRaw = isRecord(raw.customization) ? raw.customization : {};
  const itemsRaw = Array.isArray(customizationRaw.items) ? customizationRaw.items : [];
  const customizationItems = itemsRaw
    .map(parseCustomizationItem)
    .filter((item): item is CustomizationItem => item !== null);
  const score = asFiniteNumber(raw.score);
  if (score === null) return null;
  return {
    id,
    jobId,
    resumeId,
    createdAt,
    score: Math.min(100, Math.max(0, score)),
    dimensions,
    satisfied: asStringArray(raw.satisfied),
    unmet: asStringArray(raw.unmet),
    insufficient: asStringArray(raw.insufficient),
    jobSnapshot,
    resumeSnapshot,
    customization: {
      summary: asString(customizationRaw.summary),
      items: customizationItems,
      updatedAt: asString(customizationRaw.updatedAt, createdAt),
    },
    engine: "deterministic-local-rules-v1",
    persistenceLabel: asString(raw.persistenceLabel),
  };
}

export function loadMatchReports(
  storage: StorageLike | null = getBrowserStorage(),
): EnvelopeReadResult<MatchReport> {
  return readEnvelope(CAREER_STORAGE.matchReports, parseMatchReport, storage);
}

export function saveMatchReports(
  reports: MatchReport[],
  storage: StorageLike | null = getBrowserStorage(),
): WriteResult {
  return writeEnvelope(CAREER_STORAGE.matchReports, reports.slice(0, 100), storage);
}

// ---------------- 投递跟进 ----------------

function isRealDateInput(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function parseFollowUpTask(raw: unknown): FollowUpTask | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  const title = asString(raw.title).trim();
  const dueDate = asString(raw.dueDate).trim();
  if (!id || !title || !isRealDateInput(dueDate)) return null;
  const createdAt = asIsoString(raw.createdAt, new Date(0).toISOString());
  return {
    id,
    title,
    dueDate,
    note: asString(raw.note),
    jobId: asString(raw.jobId),
    resumeId: asString(raw.resumeId),
    reportId: asString(raw.reportId),
    done: raw.done === true,
    createdAt,
    updatedAt: asIsoString(raw.updatedAt, createdAt),
  };
}

export function loadFollowUpTasks(
  storage: StorageLike | null = getBrowserStorage(),
): EnvelopeReadResult<FollowUpTask> {
  return readEnvelope(CAREER_STORAGE.followUps, parseFollowUpTask, storage);
}

export function saveFollowUpTasks(
  tasks: FollowUpTask[],
  storage: StorageLike | null = getBrowserStorage(),
): WriteResult {
  return writeEnvelope(CAREER_STORAGE.followUps, tasks.slice(0, 200), storage);
}

// ---------------- 岗位缓存（只用于跨模块按 ID 关联） ----------------

export function parseCachedJob(raw: unknown): OfficialJob | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  const company = asString(raw.company).trim();
  const title = asString(raw.title).trim();
  if (!id || !company || !title) return null;
  const source = asString(raw.source);
  return {
    id,
    companyId: "custom",
    company,
    title,
    location: asString(raw.location),
    category: asString(raw.category, "社会招聘"),
    department: asString(raw.department) || undefined,
    updatedAt: asString(raw.updatedAt) || undefined,
    description: asString(raw.description),
    requirement: asString(raw.requirement),
    url: asString(raw.url),
    skills: asStringArray(raw.skills),
    salaryRange: asString(raw.salaryRange) || undefined,
    experienceYears: asFiniteNumber(raw.experienceYears) ?? undefined,
    source:
      source === "official" || source === "local-fixture"
        ? source
        : "official",
    sourceLabel: asString(raw.sourceLabel) || undefined,
  };
}

export function loadCachedJobs(
  storage: StorageLike | null = getBrowserStorage(),
): EnvelopeReadResult<OfficialJob> {
  return readEnvelope(CAREER_STORAGE.jobCache, parseCachedJob, storage);
}

export function cacheJobs(
  jobs: OfficialJob[],
  storage: StorageLike | null = getBrowserStorage(),
): WriteResult {
  if (!storage) return { ok: false, error: "本地岗位缓存不可用。" };
  const existing = loadCachedJobs(storage).items;
  const byId = new Map(existing.map(job => [job.id, job]));
  for (const job of jobs) {
    if (job?.id) byId.set(job.id, job);
  }
  const merged = [...byId.values()].slice(-200);
  return writeEnvelope(CAREER_STORAGE.jobCache, merged, storage);
}

export function findCachedJob(
  jobId: string,
  storage: StorageLike | null = getBrowserStorage(),
): OfficialJob | null {
  return loadCachedJobs(storage).items.find(job => job.id === jobId) ?? null;
}

// ---------------- 最近一次岗位检索结果（刷新/返回恢复上下文） ----------------

const JOB_SEARCH_STATUSES = new Set([
  "ok",
  "not-confirmed",
  "no-jobs",
  "no-exact-matches",
  "dynamic-unreadable",
]);

export interface JobSearchCacheEntry {
  key: string;
  companyName: string;
  keyword: string;
  targetId: string;
  savedAt: string;
  result: JobSearchResult;
}

export function jobSearchCacheKey(
  companyName: string,
  keyword: string,
  targetId = "",
): string {
  const normalize = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, "");
  return `${normalize(companyName)}|${normalize(keyword)}|${targetId.trim()}`;
}

function parseJobSearchResult(raw: unknown): JobSearchResult | null {
  if (!isRecord(raw) || !isRecord(raw.company)) return null;
  const companyName = asString(raw.company.name).trim();
  if (!companyName) return null;
  const jobs = Array.isArray(raw.jobs)
    ? raw.jobs
        .map(parseCachedJob)
        .filter((job): job is OfficialJob => job !== null)
    : [];
  const keyword = asString(raw.keyword);
  const rawGroups = Array.isArray(raw.keywordGroups) ? raw.keywordGroups : [];
  const keywordGroups = rawGroups
    .map(group => {
      if (!isRecord(group)) return null;
      const groupJobs = Array.isArray(group.jobs)
        ? group.jobs
            .map(parseCachedJob)
            .filter((job): job is OfficialJob => job !== null)
        : [];
      return {
        label: asString(group.label, keyword || "全部岗位"),
        terms: asStringArray(group.terms),
        total: asFiniteNumber(group.total, groupJobs.length) ?? groupJobs.length,
        jobs: groupJobs,
      };
    })
    .filter((group): group is NonNullable<typeof group> => group !== null);
  const groups = keywordGroups.length
    ? keywordGroups
    : [{
        label: keyword || "全部岗位",
        terms: [] as string[],
        total: jobs.length,
        jobs,
      }];
  const rawStatus = asString(raw.status);
  const status: JobSearchStatus = JOB_SEARCH_STATUSES.has(rawStatus)
    ? rawStatus as JobSearchStatus
    : jobs.length
      ? "ok"
      : "no-jobs";
  const rawSource = asString(raw.source);
  const fetchedAt = asString(raw.fetchedAt) || new Date(0).toISOString();
  return {
    company: {
      id: "custom",
      name: companyName,
      aliases: asStringArray(raw.company.aliases),
      home: asString(raw.company.home),
    },
    keyword,
    total: asFiniteNumber(raw.total, jobs.length) ?? jobs.length,
    jobs,
    keywordGroups: groups,
    status,
    parser: asString(raw.parser) || "本地缓存",
    fetchedAt,
    cacheExpiresAt: asString(raw.cacheExpiresAt) || fetchedAt,
    fromCache: raw.fromCache === true,
    selectedOfficialUrl: asString(raw.selectedOfficialUrl) || undefined,
    notice: asString(raw.notice) || undefined,
    warnings: asStringArray(raw.warnings),
    source:
      rawSource === "official" || rawSource === "local-fixture"
        ? rawSource
        : undefined,
  };
}

function parseJobSearchEntry(raw: unknown): JobSearchCacheEntry | null {
  if (!isRecord(raw)) return null;
  const key = asString(raw.key).trim();
  const companyName = asString(raw.companyName).trim();
  const savedAt = asString(raw.savedAt).trim();
  if (!key || !companyName || !savedAt) return null;
  const result = parseJobSearchResult(raw.result);
  if (!result) return null;
  return {
    key,
    companyName,
    keyword: asString(raw.keyword),
    targetId: asString(raw.targetId),
    savedAt,
    result,
  };
}

export function loadJobSearchResult(
  companyName: string,
  keyword: string,
  targetId = "",
  storage: StorageLike | null = getBrowserStorage(),
): JobSearchCacheEntry | null {
  const key = jobSearchCacheKey(companyName, keyword, targetId);
  return readEnvelope(CAREER_STORAGE.jobSearch, parseJobSearchEntry, storage)
    .items.find(item => item.key === key) ?? null;
}

export function saveJobSearchResult(
  result: JobSearchResult,
  meta: { companyName: string; keyword: string; targetId?: string },
  storage: StorageLike | null = getBrowserStorage(),
): WriteResult {
  const entry: JobSearchCacheEntry = {
    key: jobSearchCacheKey(meta.companyName, meta.keyword, meta.targetId),
    companyName: meta.companyName.trim(),
    keyword: meta.keyword.trim(),
    targetId: (meta.targetId ?? "").trim(),
    savedAt: new Date().toISOString(),
    result,
  };
  const existing = readEnvelope(CAREER_STORAGE.jobSearch, parseJobSearchEntry, storage).items;
  const next = [entry, ...existing.filter(item => item.key !== entry.key)].slice(0, 5);
  return writeEnvelope(CAREER_STORAGE.jobSearch, next, storage);
}
