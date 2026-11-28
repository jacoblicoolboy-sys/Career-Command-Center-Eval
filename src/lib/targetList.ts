import type {
  CompanyDirectoryEntry,
  TargetListItem,
  TargetPriority,
  TargetSearchStatus,
} from "@contracts/careerFlow";
import {
  TARGET_PRIORITY_LABEL,
  TARGET_STATUS_LABEL,
} from "@contracts/careerFlow";
import {
  customCompanyId,
  findDirectoryCompanyById,
} from "@/data/companyDirectory";

export type TargetDisplay = {
  industry: string;
  direction: string;
  companyType: string;
  website: string | null;
  careersUrl: string | null;
  city: string | null;
  inclusionReason: string | null;
  isDirectoryEntry: boolean;
};

export function createTargetItemFromDirectory(
  entry: CompanyDirectoryEntry,
  nowISO: string,
): TargetListItem {
  return {
    id: `tgt-${entry.id}`,
    companyId: entry.id,
    companyName: entry.name,
    isCustom: false,
    priority: "medium",
    status: "pending",
    note: "",
    tags: [],
    createdAt: nowISO,
    updatedAt: nowISO,
  };
}

export function createCustomTargetItem(
  name: string,
  nowISO: string,
): TargetListItem {
  const trimmed = name.trim();
  const companyId = customCompanyId(trimmed);
  return {
    id: `tgt-${companyId}`,
    companyId,
    companyName: trimmed,
    isCustom: true,
    priority: "medium",
    status: "pending",
    note: "",
    tags: [],
    createdAt: nowISO,
    updatedAt: nowISO,
  };
}

export function addTargetItem(
  items: TargetListItem[],
  item: TargetListItem,
): { items: TargetListItem[]; added: boolean; existing: TargetListItem | null } {
  const existing =
    items.find(current => current.companyId === item.companyId) ?? null;
  if (existing) return { items, added: false, existing };
  return { items: [item, ...items], added: true, existing: null };
}

const PERSONAL_FIELDS = [
  "priority",
  "status",
  "note",
  "tags",
  "customIndustry",
  "customDirection",
  "customWebsite",
  "lastSearchedAt",
] as const;

export function updateTargetItem(
  items: TargetListItem[],
  id: string,
  patch: Partial<
    Pick<
      TargetListItem,
      | "priority"
      | "status"
      | "note"
      | "tags"
      | "customIndustry"
      | "customDirection"
      | "customWebsite"
      | "lastSearchedAt"
    >
  >,
  nowISO: string,
): TargetListItem[] {
  return items.map(item => {
    if (item.id !== id) return item;
    const next = { ...item };
    for (const key of PERSONAL_FIELDS) {
      if (patch[key] !== undefined) {
        // 只更新个人字段；companyId / companyName 等公共关联保持不变。
        (next as Record<string, unknown>)[key] = patch[key];
      }
    }
    next.updatedAt = nowISO;
    return next;
  });
}

export function removeTargetItem(
  items: TargetListItem[],
  id: string,
): TargetListItem[] {
  return items.filter(item => item.id !== id);
}

/** 点击“去职位检索”时记录“已发起检索”和时间，不冒充已获得岗位结果。 */
export function markTargetSearchStarted(
  items: TargetListItem[],
  id: string,
  keyword: string,
  nowISO: string,
): TargetListItem[] {
  return items.map(item => {
    if (item.id !== id) return item;
    return {
      ...item,
      status: item.status === "interested" ? "interested" : "searched",
      lastSearchedAt: nowISO,
      lastSearchKeyword: keyword.trim(),
      updatedAt: nowISO,
    };
  });
}

export function targetDisplay(item: TargetListItem): TargetDisplay {
  const entry = item.isCustom ? null : findDirectoryCompanyById(item.companyId);
  if (!entry) {
    return {
      industry: item.customIndustry?.trim() || "未知",
      direction: item.customDirection?.trim() || "未知",
      companyType: item.isCustom ? "自定义条目" : "未知（目录已更新）",
      website: item.customWebsite?.trim() || null,
      careersUrl: null,
      city: null,
      inclusionReason: null,
      isDirectoryEntry: false,
    };
  }
  return {
    industry: entry.industry,
    direction: entry.direction,
    companyType:
      entry.companyType === "growth"
        ? "成长／潜力观察公司"
        : "头部／成熟公司",
    website: entry.website,
    careersUrl: entry.careersUrl,
    city: entry.city,
    inclusionReason: entry.inclusionReason ?? null,
    isDirectoryEntry: true,
  };
}

export type TargetSearchRange = "all" | "never" | "today" | "7d" | "30d";

export interface TargetListFilters {
  industry?: string;
  direction?: string;
  companyType?: string;
  priority?: string;
  status?: string;
  query?: string;
  tag?: string;
  searchRange?: TargetSearchRange;
  /** 测试可注入固定当前时间；默认使用真实当前时间。 */
  now?: number;
}

function searchTime(value: string | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

export function filterTargetItems(
  items: TargetListItem[],
  filters: TargetListFilters,
): TargetListItem[] {
  const query = filters.query?.trim().toLocaleLowerCase("zh-CN") || "";
  const tag = filters.tag?.trim().toLocaleLowerCase("zh-CN") || "";
  const now = filters.now ?? Date.now();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const cutoffs: Partial<Record<TargetSearchRange, number>> = {
    today: todayStart.getTime(),
    "7d": now - 7 * 24 * 60 * 60 * 1000,
    "30d": now - 30 * 24 * 60 * 60 * 1000,
  };

  return items.filter(item => {
    const display = targetDisplay(item);
    if (filters.industry && display.industry !== filters.industry) return false;
    if (filters.direction && display.direction !== filters.direction) return false;
    if (filters.companyType === "head" && display.companyType !== "头部／成熟公司") return false;
    if (filters.companyType === "growth" && display.companyType !== "成长／潜力观察公司") return false;
    if (filters.priority && item.priority !== filters.priority) return false;
    if (filters.status && item.status !== filters.status) return false;

    const haystack = `${item.companyName} ${item.note} ${item.tags.join(" ")}`.toLocaleLowerCase("zh-CN");
    if (query && !haystack.includes(query)) return false;
    if (tag && !item.tags.some(value => value.toLocaleLowerCase("zh-CN").includes(tag))) return false;

    const range = filters.searchRange ?? "all";
    const lastSearch = searchTime(item.lastSearchedAt);
    if (range === "never" && lastSearch !== null) return false;
    if (range !== "all" && range !== "never") {
      const cutoff = cutoffs[range];
      if (lastSearch === null || cutoff === undefined || lastSearch < cutoff) return false;
    }
    return true;
  });
}

export function dateTimeToLocalInput(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (input: number) => String(input).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function parseTags(text: string): string[] {
  return [...new Set(
    text
      .split(/[,，、\s]+/)
      .map(tag => tag.trim())
      .filter(Boolean),
  )].slice(0, 12);
}

export function priorityLabel(priority: TargetPriority): string {
  return TARGET_PRIORITY_LABEL[priority];
}

export function statusLabel(status: TargetSearchStatus): string {
  return TARGET_STATUS_LABEL[status];
}

/** 从目标名单进入岗位检索时使用的 URL 参数（只传 ID 与公司名）。 */
export function targetSearchParams(item: TargetListItem) {
  return {
    company: item.companyName,
    targetId: item.id,
    keyword: "",
    returnTo: "targetCompanies",
  };
}
