import {
  markTargetSearchStarted,
  validateCustomCompany,
  validateTargetRecord,
} from "./companies";
import {
  readCollection,
  writeCollection,
  type StorageLike,
} from "./storage";
import type { CompanyDirectoryEntry, TargetCompanyRecord } from "./types";

export interface TargetListFilters {
  industry?: string;
  priority?: string;
  status?: string;
}

export function filterTargetRecords(
  targets: TargetCompanyRecord[],
  companies: Map<string, CompanyDirectoryEntry>,
  filters: TargetListFilters,
): TargetCompanyRecord[] {
  return targets.filter(target => {
    const company = companies.get(target.companyId);
    if (filters.industry && company?.industry !== filters.industry) return false;
    if (filters.priority && target.priority !== filters.priority) return false;
    if (filters.status && target.status !== filters.status) return false;
    return true;
  });
}

export const TARGET_STORAGE_KEY = "career-target-companies-v1";
export const CUSTOM_COMPANY_STORAGE_KEY = "career-custom-companies-v1";

export function loadTargets(storage?: StorageLike | null) {
  return readCollection(
    TARGET_STORAGE_KEY,
    "targets",
    validateTargetRecord,
    storage,
  );
}

export function loadCustomCompanies(storage?: StorageLike | null) {
  return readCollection(
    CUSTOM_COMPANY_STORAGE_KEY,
    "companies",
    validateCustomCompany,
    storage,
  );
}

export function saveTargets(
  targets: TargetCompanyRecord[],
  storage?: StorageLike | null,
) {
  return writeCollection(TARGET_STORAGE_KEY, "targets", targets, storage);
}

export function saveCustomCompanies(
  companies: CompanyDirectoryEntry[],
  storage?: StorageLike | null,
) {
  return writeCollection(CUSTOM_COMPANY_STORAGE_KEY, "companies", companies, storage);
}

/**
 * 只有真实发起检索时才更新时间；点击“去职位检索”只负责带入公司和上下文。
 * 损坏/版本不兼容的存储不会被这次后台更新静默覆盖。
 */
export function recordTargetSearchStarted(
  targetId: string,
  now = new Date().toISOString(),
  storage?: StorageLike | null,
): TargetCompanyRecord | null {
  if (!targetId) return null;
  const loaded = loadTargets(storage);
  if (loaded.status !== "ok" || !loaded.items.some(item => item.id === targetId)) {
    return null;
  }
  let updated: TargetCompanyRecord | null = null;
  const next = loaded.items.map(item => {
    if (item.id !== targetId) return item;
    updated = markTargetSearchStarted(item, now);
    return updated;
  });
  const result = saveTargets(next, storage);
  return result.ok ? updated : null;
}
