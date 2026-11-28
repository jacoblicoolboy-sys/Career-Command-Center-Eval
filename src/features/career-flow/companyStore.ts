import { COMPANY_SEEDS } from "./companySeeds";
export { COMPANY_SEEDS } from "./companySeeds";
import {
  createLocalId,
  isRecord,
  optionalText,
  stringArray,
  text,
} from "./storage";
import type {
  CareerDirection,
  CompanyDirectoryEntry,
  CompanyKind,
  CompanyState,
  Industry,
  TargetCompany,
  TargetPriority,
  TargetSearchStatus,
} from "./types";

export const COMPANY_STORAGE_KEY = "career-flow-company-state-v1";
export const STORAGE_KEY = COMPANY_STORAGE_KEY;

const emptyCustomCompanies: CompanyDirectoryEntry[] = [];
const emptyTargets: TargetCompany[] = [];
Object.freeze(emptyCustomCompanies);
Object.freeze(emptyTargets);

export const EMPTY_COMPANY_STATE: CompanyState = Object.freeze({
  version: 1,
  customCompanies: emptyCustomCompanies,
  targets: emptyTargets,
});
export const EMPTY = EMPTY_COMPANY_STATE;

const INDUSTRIES: readonly Industry[] = [
  "人工智能",
  "游戏互动娱乐",
  "智能汽车",
  "内容平台",
  "企业服务",
  "未知",
];
const DIRECTIONS: readonly CareerDirection[] = [
  "AI/大模型",
  "游戏互动娱乐",
  "智能汽车",
  "内容平台",
  "企业服务",
];
const COMPANY_KINDS: readonly CompanyKind[] = ["mature", "growth", "unknown"];
const TARGET_PRIORITIES: readonly TargetPriority[] = ["high", "medium", "low"];
const TARGET_STATUSES: readonly TargetSearchStatus[] = [
  "pending",
  "started",
  "interested",
  "paused",
];

function isAllowedValue<T extends string>(
  value: unknown,
  allowed: readonly T[]
): value is T {
  return typeof value === "string" && allowed.some(option => option === value);
}

function isIndustry(value: unknown): value is Industry {
  return isAllowedValue(value, INDUSTRIES);
}

function isDirection(value: unknown): value is CareerDirection {
  return isAllowedValue(value, DIRECTIONS);
}

function requiredText(value: unknown): string | null {
  const normalized = text(value).trim();
  return normalized || null;
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function normalizedOptionalText(value: string | null): string | null {
  return optionalText(value)?.trim() ?? null;
}

function normalizeCompany(value: unknown): CompanyDirectoryEntry | null {
  if (!isRecord(value)) return null;

  const id = requiredText(value.id);
  const name = requiredText(value.name);
  const sourceLabel = requiredText(value.sourceLabel);
  const updatedAt = requiredText(value.updatedAt);
  const rawDirections = value.directions;

  if (
    !id ||
    !name ||
    !sourceLabel ||
    !updatedAt ||
    !isIndustry(value.industry) ||
    !isAllowedValue(value.kind, COMPANY_KINDS) ||
    !Array.isArray(rawDirections) ||
    !rawDirections.every(isDirection) ||
    !isNullableText(value.officialUrl) ||
    !isNullableText(value.careersUrl) ||
    !isNullableText(value.sourceUrl) ||
    !isNullableText(value.observationReason)
  ) {
    return null;
  }

  const observationReason = normalizedOptionalText(value.observationReason);
  if (value.kind === "growth" && !observationReason) return null;

  return {
    id,
    name,
    industry: value.industry,
    directions: [...new Set(rawDirections)],
    kind: value.kind,
    officialUrl: normalizedOptionalText(value.officialUrl),
    careersUrl: normalizedOptionalText(value.careersUrl),
    sourceLabel,
    sourceUrl: normalizedOptionalText(value.sourceUrl),
    updatedAt,
    observationReason,
  };
}

function normalizeTarget(value: unknown): TargetCompany | null {
  if (!isRecord(value)) return null;

  const id = requiredText(value.id);
  const companyId = requiredText(value.companyId);
  const createdAt = requiredText(value.createdAt);
  const updatedAt = requiredText(value.updatedAt);
  const rawTags = value.tags;

  if (
    !id ||
    !companyId ||
    !createdAt ||
    !updatedAt ||
    !isAllowedValue(value.priority, TARGET_PRIORITIES) ||
    !isAllowedValue(value.status, TARGET_STATUSES) ||
    typeof value.note !== "string" ||
    !Array.isArray(rawTags) ||
    !isNullableText(value.lastSearchAt)
  ) {
    return null;
  }

  const tags = stringArray(rawTags);
  if (tags.length !== rawTags.length) return null;

  return {
    id,
    companyId,
    priority: value.priority,
    status: value.status,
    note: value.note,
    tags,
    createdAt,
    updatedAt,
    lastSearchAt: normalizedOptionalText(value.lastSearchAt),
  };
}

/** Normalize each record independently so one damaged entry does not erase valid data. */
export function normalizeCompanyState(value: unknown): CompanyState {
  if (!isRecord(value)) return { version: 1, customCompanies: [], targets: [] };

  const customCompanies: CompanyDirectoryEntry[] = [];
  const companyIds = new Set(COMPANY_SEEDS.map(company => company.id));
  const rawCompanies = Array.isArray(value.customCompanies)
    ? value.customCompanies
    : [];
  for (const rawCompany of rawCompanies) {
    const company = normalizeCompany(rawCompany);
    if (!company || companyIds.has(company.id)) continue;
    companyIds.add(company.id);
    customCompanies.push(company);
  }

  const targets: TargetCompany[] = [];
  const targetIds = new Set<string>();
  const targetCompanyIds = new Set<string>();
  const rawTargets = Array.isArray(value.targets) ? value.targets : [];
  for (const rawTarget of rawTargets) {
    const target = normalizeTarget(rawTarget);
    if (
      !target ||
      targetIds.has(target.id) ||
      targetCompanyIds.has(target.companyId)
    )
      continue;
    targetIds.add(target.id);
    targetCompanyIds.add(target.companyId);
    targets.push(target);
  }

  return { version: 1, customCompanies, targets };
}

/** Validate all identity links before a Jobs search marks a target as started. */
export function targetAssociation(
  state: CompanyState,
  targetId: string,
  companyId: string
): { target: TargetCompany | null; error: string } {
  if (!companyId.trim()) {
    return { target: null, error: "目标公司 ID 不能为空。" };
  }
  const target = state.targets.find(item => item.id === targetId);
  if (!target) {
    return { target: null, error: "找不到目标名单记录。" };
  }
  if (!companyCatalog(state.customCompanies).some(company => company.id === companyId)) {
    return { target: null, error: "目标关联的公司不在目录中。" };
  }
  if (target.companyId !== companyId) {
    return { target: null, error: "目标与公司 ID 不匹配。" };
  }
  return { target, error: "" };
}

export interface CompanyFilters {
  query?: string;
  industry?: Industry | "all";
  direction?: CareerDirection | "all";
  kind?: CompanyKind | "all";
}

export interface TargetFilters {
  industry?: Industry | "all";
  priority?: TargetPriority | "all";
  status?: TargetSearchStatus | "all";
}

export function filterCompanies(
  companies: readonly CompanyDirectoryEntry[],
  filters: CompanyFilters = {}
): CompanyDirectoryEntry[] {
  const query = filters.query?.trim().toLowerCase() ?? "";

  return companies.filter(company => {
    if (
      filters.industry &&
      filters.industry !== "all" &&
      company.industry !== filters.industry
    )
      return false;
    if (
      filters.direction &&
      filters.direction !== "all" &&
      !company.directions.includes(filters.direction)
    )
      return false;
    if (filters.kind && filters.kind !== "all" && company.kind !== filters.kind)
      return false;
    if (!query) return true;

    const searchable = [
      company.id,
      company.name,
      company.industry,
      ...company.directions,
    ]
      .join(" ")
      .toLowerCase();
    return searchable.includes(query);
  });
}

export function filterTargets(
  targets: readonly TargetCompany[],
  companies: readonly CompanyDirectoryEntry[],
  filters: TargetFilters = {}
): TargetCompany[] {
  const companiesById = new Map(
    companies.map(company => [company.id, company])
  );

  return targets.filter(target => {
    if (
      filters.priority &&
      filters.priority !== "all" &&
      target.priority !== filters.priority
    )
      return false;
    if (
      filters.status &&
      filters.status !== "all" &&
      target.status !== filters.status
    )
      return false;
    if (!filters.industry || filters.industry === "all") return true;
    return companiesById.get(target.companyId)?.industry === filters.industry;
  });
}

export interface AddTargetResult {
  state: CompanyState;
  target: TargetCompany;
  created: boolean;
}

export function addTarget(
  state: CompanyState,
  companyId: string,
  nowISO = new Date().toISOString()
): AddTargetResult {
  const normalizedCompanyId = companyId.trim();
  if (!normalizedCompanyId) throw new Error("目标公司 ID 不能为空。");

  const existing = state.targets.find(
    target => target.companyId === normalizedCompanyId
  );
  if (existing) return { state, target: existing, created: false };

  const target: TargetCompany = {
    id: createLocalId("target"),
    companyId: normalizedCompanyId,
    priority: "medium",
    status: "pending",
    note: "",
    tags: [],
    createdAt: nowISO,
    updatedAt: nowISO,
    lastSearchAt: null,
  };
  return {
    state: { ...state, targets: [...state.targets, target] },
    target,
    created: true,
  };
}

export function createCustomCompany(
  name: string,
  nowISO = new Date().toISOString()
): CompanyDirectoryEntry {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error("公司名称不能为空。");

  return {
    id: createLocalId("custom-company"),
    name: normalizedName,
    industry: "未知",
    directions: [],
    kind: "unknown",
    officialUrl: null,
    careersUrl: null,
    sourceLabel: "用户手动添加（未核实）",
    sourceUrl: null,
    updatedAt: nowISO,
    observationReason: null,
  };
}

export type TargetUpdate = Partial<
  Pick<TargetCompany, "priority" | "status" | "note" | "tags">
>;

export function updateTarget(
  state: CompanyState,
  targetId: string,
  patch: TargetUpdate,
  nowISO = new Date().toISOString()
): CompanyState {
  if (!state.targets.some(target => target.id === targetId)) return state;

  return {
    ...state,
    targets: state.targets.map(target =>
      target.id === targetId
        ? {
            ...target,
            priority: patch.priority ?? target.priority,
            status: patch.status ?? target.status,
            note: patch.note ?? target.note,
            tags: patch.tags === undefined ? target.tags : [...patch.tags],
            updatedAt: nowISO,
          }
        : target
    ),
  };
}

export function removeTarget(
  state: CompanyState,
  targetId: string
): CompanyState {
  if (!state.targets.some(target => target.id === targetId)) return state;
  return {
    ...state,
    targets: state.targets.filter(target => target.id !== targetId),
  };
}

export function markTargetSearchStarted(
  state: CompanyState,
  targetId: string,
  nowISO = new Date().toISOString()
): CompanyState {
  if (!state.targets.some(target => target.id === targetId)) return state;

  return {
    ...state,
    targets: state.targets.map(target =>
      target.id === targetId
        ? {
            ...target,
            status: "started",
            note: target.note,
            tags: [...target.tags],
            updatedAt: nowISO,
            lastSearchAt: nowISO,
          }
        : target
    ),
  };
}

/** Convenience catalog for views that include user-created companies. */
export function companyCatalog(
  customCompanies: readonly CompanyDirectoryEntry[] = []
): CompanyDirectoryEntry[] {
  return [...COMPANY_SEEDS, ...customCompanies];
}
