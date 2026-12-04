export const ITERATION_STORAGE_KEY = "ops-iteration-plan-v1";
export const ITERATION_GRAPHITE_URL_KEY = "ops-iteration-graphite-url-v1";
export const ITERATION_SCHEMA_VERSION = 1;

export const ITERATION_MODULES = [
  "整体",
  "记事本",
  "职引助手",
  "版本记录",
  "语音转写",
] as const;

export const ITERATION_PRIORITIES = ["P0", "P1", "P2"] as const;
export const ITERATION_STATUSES = [
  "想法",
  "待评估",
  "待开发",
  "进行中",
  "已完成",
  "已发布",
] as const;

export type IterationPriority = (typeof ITERATION_PRIORITIES)[number];
export type IterationStatus = (typeof ITERATION_STATUSES)[number];
export type IterationSortKey = "priority" | "updatedDesc" | "updatedAsc";

export interface IterationItem {
  id: string;
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  createdAt: string;
  updatedAt: string;
  note: string;
  externalUrl: string;
  linkedVersion: string;
  archived: boolean;
}

export interface IterationPlanEnvelope {
  schemaVersion: number;
  source: "eval-requirements";
  updatedAt: string;
  items: IterationItem[];
}

export interface IterationFilters {
  module: string;
  priority: string;
  status: string;
  includeArchived: boolean;
  query: string;
}

export interface PlanReadResult {
  items: IterationItem[];
  exists: boolean;
  corrupted: boolean;
  available: boolean;
  updatedAt: string;
}

export interface BrowserStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const SEED_TIMESTAMP = "2026-12-03T23:53:00+08:00";

export const ITERATION_SEED_ITEMS: IterationItem[] = [
  {
    id: "iteration-001",
    title: "增加版本迭代计划页面",
    module: "整体",
    priority: "P2",
    status: "待开发",
    description:
      "在主平台原生记录迭代项目、模块、优先级、详细说明、状态和备注，支持筛选、排序、持久化及石墨原文新标签跳转；不做自动同步或第三方登录态托管。",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    note: "首批需求之一",
    externalUrl: "",
    linkedVersion: "",
    archived: false,
  },
  {
    id: "iteration-002",
    title: "记事本增加本地缓存",
    module: "记事本",
    priority: "P2",
    status: "待开发",
    description:
      "缓存最近一次成功加载的记事本待办、记录及列表必要状态，再次进入时先展示缓存并后台刷新；处理损坏缓存、请求乱序和刷新失败，不扩展离线编辑。",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    note: "首批需求之一",
    externalUrl: "",
    linkedVersion: "",
    archived: false,
  },
  {
    id: "iteration-003",
    title: "按住防误触功能优化",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "完善长按阈值、松手结束、滑出取消和状态反馈，处理页面切换、录音中断、重复触发以及触屏和鼠标兼容。",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    note: "首批需求之一",
    externalUrl: "",
    linkedVersion: "",
    archived: false,
  },
  {
    id: "iteration-004",
    title: "记事本增加两个位置的 AI 评估结论",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "在记事本总览及待办／记录区域，根据已有事项生成简短总结、重点关注和最多三条行动建议；只读，不自动修改原数据。",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    note: "本期不扩展其他板块",
    externalUrl: "",
    linkedVersion: "",
    archived: false,
  },
  {
    id: "iteration-005",
    title: "手动输入也使用 AI 转化为待办或记录",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "手动输入与语音转写共用结构化能力；待办生成标题、简介、详情、时间和健康等标签，记录生成标题；预览可编辑，确认后保存，失败保留原文。",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    note: "首批需求之一",
    externalUrl: "",
    linkedVersion: "",
    archived: false,
  },
  {
    id: "iteration-006",
    title: "职引求职助手更名为职引助手",
    module: "职引助手",
    priority: "P1",
    status: "待开发",
    description:
      "统一更新导航、页面标题、入口和相关文案，保持内部模块 ID、旧深链、存储键及历史数据兼容。",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    note: "首批需求之一；内部 careerCopilot ID 不变",
    externalUrl: "",
    linkedVersion: "",
    archived: false,
  },
  {
    id: "iteration-007",
    title: "语音转写增加 FunASR 自托管方案",
    module: "语音转写",
    priority: "P1",
    status: "待开发",
    description:
      "采用 FunASR 官方 SenseVoiceSmall 和 HTTP 服务，增加 siliconflow／funasr-local 双提供方；本地失败不静默上云，保留手动回退，不修改 AI 语音对话腾讯云 ASR。",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    note: "固定技术方案，不自行换模型",
    externalUrl: "",
    linkedVersion: "",
    archived: false,
  },
];

export function getBrowserStorage(): BrowserStorageLike | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const probeKey = `${ITERATION_STORAGE_KEY}:probe`;
    window.localStorage.setItem(probeKey, "1");
    window.localStorage.removeItem(probeKey);
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeExternalUrl(value: unknown): string {
  const text = String(value ?? "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

const LEGACY_DISPLAY_NAME = "职引求职助手";

/**
 * R1 初始化数据保留附件中的需求原文；所有页面展示和进入编辑的表单初值
 * 都经过此函数，确保 R6 更名后的用户可见界面不继续混用旧名称。
 */
export function displayIterationText(value: unknown): string {
  const text = String(value ?? "");
  if (text.includes("职引求职助手更名为职引助手")) {
    return text.replace("职引求职助手更名为职引助手", "统一更名为「职引助手」");
  }
  return text.split(LEGACY_DISPLAY_NAME).join("职引助手");
}

function asString(value: unknown, max = 4000): string {
  return String(value ?? "").trim().slice(0, max);
}

function normalizePriority(value: unknown): IterationPriority {
  return ITERATION_PRIORITIES.includes(value as IterationPriority)
    ? (value as IterationPriority)
    : "P2";
}

function normalizeStatus(value: unknown): IterationStatus {
  return ITERATION_STATUSES.includes(value as IterationStatus)
    ? (value as IterationStatus)
    : "想法";
}

export function sanitizeIterationItem(raw: unknown, index = 0): IterationItem | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const title = asString(record.title, 120);
  if (!title) return null;
  const createdAt = asString(record.createdAt, 40) || new Date(0).toISOString();
  const updatedAt = asString(record.updatedAt, 40) || createdAt;
  return {
    id: asString(record.id, 80) || `iteration-local-${Date.now()}-${index}`,
    title,
    module: asString(record.module, 40) || "整体",
    priority: normalizePriority(record.priority),
    status: normalizeStatus(record.status),
    description: asString(record.description, 4000),
    createdAt,
    updatedAt,
    note: asString(record.note, 1000),
    externalUrl: normalizeExternalUrl(record.externalUrl),
    linkedVersion: asString(record.linkedVersion, 80),
    archived: Boolean(record.archived),
  };
}

export function cloneSeedItems(): IterationItem[] {
  return ITERATION_SEED_ITEMS.map(item => ({ ...item }));
}

export function readIterationPlan(storage: BrowserStorageLike | null | undefined): PlanReadResult {
  const fallback: PlanReadResult = {
    items: cloneSeedItems(),
    exists: false,
    corrupted: false,
    available: Boolean(storage),
    updatedAt: SEED_TIMESTAMP,
  };
  if (!storage) return { ...fallback, available: false };

  let raw: string | null = null;
  try {
    raw = storage.getItem(ITERATION_STORAGE_KEY);
  } catch {
    return { ...fallback, available: false };
  }
  if (!raw) return fallback;

  try {
    const parsed = JSON.parse(raw) as Partial<IterationPlanEnvelope> | IterationItem[];
    const envelope = Array.isArray(parsed)
      ? { schemaVersion: ITERATION_SCHEMA_VERSION, items: parsed, updatedAt: "" }
      : parsed;
    if (
      !envelope ||
      envelope.schemaVersion !== ITERATION_SCHEMA_VERSION ||
      !Array.isArray(envelope.items)
    ) {
      return { ...fallback, exists: true, corrupted: true };
    }
    const items = envelope.items
      .map((item, index) => sanitizeIterationItem(item, index))
      .filter((item): item is IterationItem => item !== null);
    if (items.length === 0 && envelope.items.length > 0) {
      return { ...fallback, exists: true, corrupted: true };
    }
    return {
      items,
      exists: true,
      corrupted: false,
      available: true,
      updatedAt: asString(envelope.updatedAt, 40),
    };
  } catch {
    return { ...fallback, exists: true, corrupted: true };
  }
}

export function writeIterationPlan(
  storage: BrowserStorageLike | null | undefined,
  items: IterationItem[],
  now = new Date().toISOString(),
): boolean {
  if (!storage) return false;
  const envelope: IterationPlanEnvelope = {
    schemaVersion: ITERATION_SCHEMA_VERSION,
    source: "eval-requirements",
    updatedAt: now,
    items,
  };
  try {
    storage.setItem(ITERATION_STORAGE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function readGraphiteUrl(storage: BrowserStorageLike | null | undefined): string {
  if (!storage) return "";
  try {
    return normalizeExternalUrl(storage.getItem(ITERATION_GRAPHITE_URL_KEY));
  } catch {
    return "";
  }
}

export function writeGraphiteUrl(
  storage: BrowserStorageLike | null | undefined,
  url: string,
): { ok: boolean; url: string; error?: string } {
  const normalized = normalizeExternalUrl(url);
  if (url.trim() && !normalized) {
    return { ok: false, url: "", error: "链接需为 http(s) 开头的完整地址" };
  }
  if (!storage) return { ok: false, url: normalized, error: "浏览器存储不可用" };
  try {
    if (normalized) storage.setItem(ITERATION_GRAPHITE_URL_KEY, normalized);
    else storage.removeItem?.(ITERATION_GRAPHITE_URL_KEY);
    return { ok: true, url: normalized };
  } catch {
    return { ok: false, url: normalized, error: "浏览器存储不可用，链接未能持久化" };
  }
}

const PRIORITY_RANK: Record<IterationPriority, number> = { P0: 0, P1: 1, P2: 2 };

export function filterAndSortIterations(
  items: IterationItem[],
  filters: IterationFilters,
  sortKey: IterationSortKey,
): IterationItem[] {
  const query = filters.query.trim().toLowerCase();
  const filtered = items.filter(item => {
    if (!filters.includeArchived && item.archived) return false;
    if (filters.module !== "all" && item.module !== filters.module) return false;
    if (filters.priority !== "all" && item.priority !== filters.priority) return false;
    if (filters.status !== "all" && item.status !== filters.status) return false;
    if (!query) return true;
    return [item.title, item.description, item.note, item.module, item.status, item.linkedVersion]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });

  const byUpdatedDesc = (a: IterationItem, b: IterationItem) =>
    b.updatedAt.localeCompare(a.updatedAt);
  return filtered.sort((a, b) => {
    if (sortKey === "updatedDesc") return byUpdatedDesc(a, b);
    if (sortKey === "updatedAsc") return a.updatedAt.localeCompare(b.updatedAt);
    const priorityDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    return priorityDiff !== 0 ? priorityDiff : byUpdatedDesc(a, b);
  });
}

export type IterationDraftInput = Pick<
  IterationItem,
  "title" | "module" | "priority" | "status" | "description" | "note" | "externalUrl" | "linkedVersion"
>;

export function createIterationItem(input: IterationDraftInput, now = new Date().toISOString()): IterationItem {
  return {
    id: `iteration-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: input.title.trim(),
    module: input.module,
    priority: input.priority,
    status: input.status,
    description: input.description.trim(),
    createdAt: now,
    updatedAt: now,
    note: input.note.trim(),
    externalUrl: normalizeExternalUrl(input.externalUrl),
    linkedVersion: input.linkedVersion.trim(),
    archived: false,
  };
}

export function updateIterationItem(
  item: IterationItem,
  input: IterationDraftInput,
  now = new Date().toISOString(),
): IterationItem {
  return {
    ...item,
    title: input.title.trim(),
    module: input.module,
    priority: input.priority,
    status: input.status,
    description: input.description.trim(),
    note: input.note.trim(),
    externalUrl: normalizeExternalUrl(input.externalUrl),
    linkedVersion: input.linkedVersion.trim(),
    updatedAt: now,
  };
}

export function archiveIterationItem(item: IterationItem, now = new Date().toISOString()): IterationItem {
  return { ...item, archived: !item.archived, updatedAt: now };
}
