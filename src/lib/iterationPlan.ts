import { ITERATION_PLAN_SEED } from "@/data/iterationPlanSeed";
import {
  getBrowserStorage,
  readEnvelope,
  writeEnvelope,
  type StorageLike,
} from "@/lib/careerStorage";
import {
  ITERATION_PLAN_STORAGE_KEY,
  PRIORITY_ORDER,
  isIterationPriority,
  isIterationStatus,
  type IterationPlanDraft,
  type IterationPlanItem,
  type IterationPriority,
  type IterationStatus,
} from "@contracts/iterationPlan";

export interface IterationPlanFilters {
  module: string;
  priority: string;
  status: string;
  keyword: string;
  includeArchived: boolean;
}

export type IterationPlanSort = "priority" | "updatedAt";
export type SortDirection = "asc" | "desc";

export type DraftErrors = Partial<Record<keyof IterationPlanDraft, string>>;

export const EMPTY_ITERATION_DRAFT: IterationPlanDraft = {
  title: "",
  module: "",
  priority: "P1",
  status: "待评估",
  description: "",
  note: "",
  externalUrl: "",
  releaseVersion: "",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canParseDate(value: string): boolean {
  return Boolean(value) && !Number.isNaN(Date.parse(value));
}

/** 用户可见模块名统一；内部 ID 与历史数据不因 R6 改名而改写。 */
export function normalizeModuleName(value: string): string {
  const normalized = value.trim();
  return normalized === "职引求职助手" || normalized === "职引助手" ? "求职助手" : normalized;
}

/**
 * 外部链接只允许 http(s)，并拒绝用户名/密码等凭证。返回 null 表示输入非法；
 * 空字符串表示用户没有填写链接。
 */
export function normalizeExternalUrl(value: string): string | null {
  const raw = value.trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function parseIterationPlanItem(raw: unknown): IterationPlanItem | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const title = text(raw.title);
  const module = normalizeModuleName(text(raw.module));
  const priority = raw.priority;
  const status = raw.status;
  const createdAt = text(raw.createdAt);
  const updatedAt = text(raw.updatedAt);
  if (!id || !title || !module) return null;
  if (!isIterationPriority(priority) || !isIterationStatus(status)) return null;
  if (!canParseDate(createdAt) || !canParseDate(updatedAt)) return null;
  const normalizedExternalUrl = normalizeExternalUrl(text(raw.externalUrl));
  // 单条旧数据的链接非法时只清空该字段，不丢弃整条迭代记录。
  const externalUrl = normalizedExternalUrl === null ? "" : normalizedExternalUrl;
  return {
    id,
    title: title.slice(0, 100),
    module: module.slice(0, 40),
    priority,
    status,
    description: text(raw.description).slice(0, 2000),
    note: text(raw.note).slice(0, 500),
    externalUrl,
    releaseVersion: text(raw.releaseVersion).slice(0, 40),
    archived: raw.archived === true,
    createdAt,
    updatedAt,
  };
}

export function validateIterationDraft(
  draft: IterationPlanDraft,
): { errors: DraftErrors; value: IterationPlanDraft | null } {
  const errors: DraftErrors = {};
  const title = text(draft.title);
  const module = normalizeModuleName(text(draft.module));
  const description = text(draft.description).slice(0, 2000);
  const note = text(draft.note).slice(0, 500);
  const releaseVersion = text(draft.releaseVersion).slice(0, 40);
  if (!title) errors.title = "请填写迭代项目名称。";
  else if (title.length > 100) errors.title = "迭代项目名称最多 100 个字符。";
  if (!module) errors.module = "请填写所属模块。";
  else if (module.length > 40) errors.module = "所属模块最多 40 个字符。";
  if (!isIterationPriority(draft.priority)) errors.priority = "优先级必须是 P0、P1 或 P2。";
  if (!isIterationStatus(draft.status)) errors.status = "请选择有效的状态。";
  if (description.length > 2000) errors.description = "详细说明最多 2000 个字符。";
  if (note.length > 500) errors.note = "备注最多 500 个字符。";
  const externalUrl = normalizeExternalUrl(draft.externalUrl);
  if (externalUrl === null) {
    errors.externalUrl = "外部链接必须是 http(s) 地址，且不能包含用户名或密码。";
  }
  if (releaseVersion.length > 40) errors.releaseVersion = "关联版本号过长。";
  if (Object.keys(errors).length > 0) return { errors, value: null };
  return {
    errors,
    value: {
      title: title.slice(0, 100),
      module: module.slice(0, 40),
      priority: draft.priority,
      status: draft.status,
      description,
      note,
      externalUrl: externalUrl ?? "",
      releaseVersion,
    },
  };
}

function newId(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") {
    return `iteration-${cryptoObject.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `iteration-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createIterationPlanItem(
  draft: IterationPlanDraft,
  nowISO: string,
  id = newId(),
): IterationPlanItem {
  return {
    ...draft,
    id,
    archived: false,
    createdAt: nowISO,
    updatedAt: nowISO,
  };
}

export function updateIterationPlanItem(
  items: IterationPlanItem[],
  id: string,
  draft: IterationPlanDraft,
  nowISO: string,
): IterationPlanItem[] {
  return items.map((item) =>
    item.id === id ? { ...item, ...draft, updatedAt: nowISO } : item,
  );
}

export function setIterationArchived(
  items: IterationPlanItem[],
  id: string,
  archived: boolean,
  nowISO: string,
): IterationPlanItem[] {
  return items.map((item) =>
    item.id === id ? { ...item, archived, updatedAt: nowISO } : item,
  );
}

export function removeIterationPlanItem(
  items: IterationPlanItem[],
  id: string,
): IterationPlanItem[] {
  return items.filter((item) => item.id !== id);
}

export function filterIterationPlanItems(
  items: IterationPlanItem[],
  filters: IterationPlanFilters,
): IterationPlanItem[] {
  const keyword = filters.keyword.trim().toLowerCase();
  return items.filter((item) => {
    if (!filters.includeArchived && item.archived) return false;
    if (filters.module && item.module !== filters.module) return false;
    if (filters.priority && item.priority !== filters.priority) return false;
    if (filters.status && item.status !== filters.status) return false;
    if (keyword) {
      const haystack = [
        item.title,
        item.module,
        item.description,
        item.note,
        item.releaseVersion,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(keyword)) return false;
    }
    return true;
  });
}

export function sortIterationPlanItems(
  items: IterationPlanItem[],
  sort: IterationPlanSort,
  direction: SortDirection,
): IterationPlanItem[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...items].sort((left, right) => {
    if (sort === "priority") {
      const delta = PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority];
      if (delta !== 0) return delta * factor;
      return right.updatedAt.localeCompare(left.updatedAt) * factor;
    }
    const delta = left.updatedAt.localeCompare(right.updatedAt);
    if (delta !== 0) return delta * factor;
    return PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority];
  });
}

export function iterationPlanStats(items: IterationPlanItem[]) {
  return {
    total: items.length,
    active: items.filter((item) => !item.archived && ["待开发", "进行中"].includes(item.status)).length,
    done: items.filter((item) => !item.archived && ["已完成", "已发布"].includes(item.status)).length,
    archived: items.filter((item) => item.archived).length,
  };
}

export function moduleOptions(items: IterationPlanItem[]): string[] {
  return [...new Set(items.map((item) => item.module))].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

export function isKnownReleaseVersion(value: string, versions: string[]): boolean {
  return !value || versions.includes(value);
}

export function priorityLabelText(priority: IterationPriority): string {
  return priority;
}

export function statusLabelText(status: IterationStatus): string {
  return status;
}


export interface IterationPlanInitialState {
  items: IterationPlanItem[];
  lastSavedAt: string;
  warning: string;
}

/** R1 读取入口：无数据/损坏/旧版本/存储不可用都给出明确状态，页面上可测试。 */
export function loadIterationPlanInitialState(
  storage: StorageLike | null = getBrowserStorage(),
  nowISO = new Date().toISOString(),
): IterationPlanInitialState {
  if (!storage) {
    return {
      items: ITERATION_PLAN_SEED,
      lastSavedAt: nowISO,
      warning: "当前浏览器不可用本地存储，本轮修改只在页面内生效，刷新后不保留；不会冒充云端保存成功。",
    };
  }
  const result = readEnvelope(ITERATION_PLAN_STORAGE_KEY, parseIterationPlanItem, storage);
  if (result.updatedAt !== null && !result.versionMismatch) {
    return { items: result.items, lastSavedAt: result.updatedAt, warning: result.error };
  }
  const written = writeEnvelope(ITERATION_PLAN_STORAGE_KEY, ITERATION_PLAN_SEED, storage);
  return {
    items: ITERATION_PLAN_SEED,
    lastSavedAt: written.ok ? nowISO : "",
    warning: result.error || written.error,
  };
}
