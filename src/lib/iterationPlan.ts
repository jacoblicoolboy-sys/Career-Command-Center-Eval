export const ITERATION_PLAN_STORAGE_KEY = "career-command-center:iteration-plan:v1";
export const ITERATION_PLAN_VERSION = 1;

export const ITERATION_PRIORITIES = ["P0", "P1", "P2"] as const;
export const ITERATION_STATUSES = ["想法", "待评估", "待开发", "进行中", "已完成", "已发布"] as const;

export type IterationPriority = (typeof ITERATION_PRIORITIES)[number];
export type IterationStatus = (typeof ITERATION_STATUSES)[number];

export interface IterationPlanItem {
  id: string;
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  note: string;
  externalUrl: string | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IterationPlanFilter {
  module: string;
  priority: "全部" | IterationPriority;
  status: "全部" | IterationStatus;
  query: string;
  sort: "priority" | "updated";
  includeArchived: boolean;
  archiveOnly: boolean;
}

export const DEFAULT_ITERATION_FILTER: IterationPlanFilter = {
  module: "全部",
  priority: "全部",
  status: "全部",
  query: "",
  sort: "priority",
  includeArchived: false,
  archiveOnly: false,
};

const SEED_TIMESTAMP = "2026-12-03T00:00:00.000Z";

export const ITERATION_PLAN_SEED: IterationPlanItem[] = [
  {
    id: "iteration-001",
    title: "增加版本迭代计划页面",
    module: "整体",
    priority: "P2",
    status: "待开发",
    description: "在主平台原生记录迭代项目、模块、优先级、详细说明、状态和备注，支持筛选、排序、持久化及石墨原文新标签跳转；不做自动同步或第三方登录态托管。",
    note: "首批需求之一",
    externalUrl: null,
    archived: false,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: "iteration-002",
    title: "记事本增加本地缓存",
    module: "记事本",
    priority: "P2",
    status: "待开发",
    description: "缓存最近一次成功加载的数据，再次进入时先展示缓存并后台刷新；处理损坏缓存、请求乱序和刷新失败，不扩展离线编辑。",
    note: "首批需求之一",
    externalUrl: null,
    archived: false,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: "iteration-003",
    title: "按住防误触功能优化",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description: "完善长按阈值、松手结束、滑出取消和状态反馈，处理页面切换、录音中断、重复触发以及触屏和鼠标兼容。",
    note: "首批需求之一",
    externalUrl: null,
    archived: false,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: "iteration-004",
    title: "记事本增加两个位置的 AI 评估结论",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description: "在记事本总览及待办／记录区域，根据已有事项生成简短总结、重点关注和最多三条行动建议；只读，不自动修改原数据。",
    note: "本期不扩展其他板块",
    externalUrl: null,
    archived: false,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: "iteration-005",
    title: "手动输入也使用 AI 转化为待办或记录",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description: "手动输入与语音转写共用结构化能力；待办生成标题、简介、详情、时间和健康等标签，记录生成标题；预览可编辑，确认后保存，失败保留原文。",
    note: "首批需求之一",
    externalUrl: null,
    archived: false,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: "iteration-006",
    title: "职引求职助手更名为求职助手",
    module: "求职助手",
    priority: "P1",
    status: "待开发",
    description: "统一更新导航、页面标题、入口和相关文案，保持内部模块 ID、旧深链、存储键及历史数据兼容。",
    note: "首批需求之一",
    externalUrl: null,
    archived: false,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: "iteration-007",
    title: "语音转写增加 FunASR 自托管方案",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description: "采用 FunASR 官方 SenseVoiceSmall 和 HTTP 服务，增加 siliconflow／funasr-local 双提供方；本地失败不静默上云，保留手动回退，不修改 AI 语音对话腾讯云 ASR。",
    note: "固定技术方案，不自行换模型",
    externalUrl: null,
    archived: false,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

export class IterationPlanValidationError extends Error {
  field: string;

  constructor(message: string, field = "form") {
    super(message);
    this.name = "IterationPlanValidationError";
    this.field = field;
  }
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function sanitizeExternalUrl(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new IterationPlanValidationError("外部链接必须是有效 URL", "externalUrl");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new IterationPlanValidationError("外部链接仅支持 http 或 https", "externalUrl");
  }
  return url.toString();
}

export function normalizeIterationItem(raw: unknown, options: { partial?: boolean; existing?: IterationPlanItem; now?: string } = {}): IterationPlanItem {
  const now = options.now ?? new Date().toISOString();
  const source = isRecord(raw) ? raw : {};
  const existing = options.existing;
  const partial = options.partial ?? false;

  const title = source.title !== undefined ? text(source.title) : existing?.title ?? "";
  const moduleName = source.module !== undefined ? text(source.module) : existing?.module ?? "";
  const description = source.description !== undefined ? text(source.description) : existing?.description ?? "";
  const priority = (source.priority !== undefined ? text(source.priority) : existing?.priority ?? "") as IterationPriority;
  const status = (source.status !== undefined ? text(source.status) : existing?.status ?? "") as IterationStatus;

  if (!partial || source.title !== undefined) {
    if (!title) throw new IterationPlanValidationError("迭代项目不能为空", "title");
    if (title.length > 120) throw new IterationPlanValidationError("迭代项目名称不能超过 120 字", "title");
  }
  if (!partial || source.module !== undefined) {
    if (!moduleName) throw new IterationPlanValidationError("所属模块不能为空", "module");
  }
  if (!partial || source.description !== undefined) {
    if (!description) throw new IterationPlanValidationError("详细说明不能为空", "description");
  }
  if (!ITERATION_PRIORITIES.includes(priority)) throw new IterationPlanValidationError("优先级必须是 P0、P1 或 P2", "priority");
  if (!ITERATION_STATUSES.includes(status)) throw new IterationPlanValidationError("状态不在允许范围内", "status");

  const externalUrl = source.externalUrl !== undefined
    ? sanitizeExternalUrl(source.externalUrl)
    : existing?.externalUrl ?? null;
  const archived = source.archived !== undefined ? source.archived === true : existing?.archived ?? false;
  const note = source.note !== undefined ? text(source.note) : existing?.note ?? "";
  const id = text(source.id) || existing?.id || `iteration-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    id,
    title,
    module: moduleName,
    priority,
    status,
    description,
    note,
    externalUrl,
    archived,
    createdAt: existing?.createdAt ?? (typeof source.createdAt === "string" ? source.createdAt : now),
    updatedAt: now,
  };
}

export function validateStoredIterations(raw: unknown): { ok: boolean; items: IterationPlanItem[]; reason?: string } {
  if (!Array.isArray(raw)) return { ok: false, items: [], reason: "not-array" };
  const ids = new Set<string>();
  const items: IterationPlanItem[] = [];
  try {
    for (const candidate of raw) {
      const item = normalizeIterationItem(candidate);
      if (ids.has(item.id)) return { ok: false, items: [], reason: "duplicate-id" };
      ids.add(item.id);
      items.push(item);
    }
    return { ok: true, items };
  } catch {
    return { ok: false, items: [], reason: "invalid-item" };
  }
}

function browserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const probe = "__iteration_plan_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface IterationPlanState {
  items: IterationPlanItem[];
  available: boolean;
  warning: string;
}

export function loadIterationPlan(storage: StorageLike | null = browserStorage()): IterationPlanState {
  if (!storage) return { items: ITERATION_PLAN_SEED, available: false, warning: "浏览器存储不可用，本次修改仅在当前页面生效。" };
  let raw: string | null;
  try {
    raw = storage.getItem(ITERATION_PLAN_STORAGE_KEY);
  } catch {
    return { items: ITERATION_PLAN_SEED, available: false, warning: "读取本地存储失败，已展示评测初始化数据。" };
  }
  if (!raw) return { items: ITERATION_PLAN_SEED, available: true, warning: "" };
  try {
    const envelope = JSON.parse(raw) as unknown;
    const candidate = isRecord(envelope) && envelope.version === ITERATION_PLAN_VERSION ? envelope.items : envelope;
    const result = validateStoredIterations(candidate);
    if (!result.ok) return { items: ITERATION_PLAN_SEED, available: true, warning: "迭代计划本地数据已损坏或版本不兼容，已回退到评测初始化数据。" };
    return { items: result.items, available: true, warning: "" };
  } catch {
    return { items: ITERATION_PLAN_SEED, available: true, warning: "迭代计划本地 JSON 无法解析，已回退到评测初始化数据。" };
  }
}

export function saveIterationPlan(items: IterationPlanItem[], storage: StorageLike | null = browserStorage()): { ok: boolean; error: string } {
  if (!storage) return { ok: false, error: "浏览器存储不可用，本次修改仅在当前页面生效。" };
  try {
    storage.setItem(ITERATION_PLAN_STORAGE_KEY, JSON.stringify({ version: ITERATION_PLAN_VERSION, updatedAt: new Date().toISOString(), items }));
    return { ok: true, error: "" };
  } catch {
    return { ok: false, error: "保存失败：浏览器存储空间不足或禁用了写入。" };
  }
}

const PRIORITY_RANK: Record<IterationPriority, number> = { P0: 0, P1: 1, P2: 2 };

export function filterIterationItems(items: IterationPlanItem[], filter: Partial<IterationPlanFilter> = {}): IterationPlanItem[] {
  const resolved: IterationPlanFilter = { ...DEFAULT_ITERATION_FILTER, ...filter };
  const keyword = resolved.query.trim().toLocaleLowerCase();
  const filtered = items.filter((item) => {
    if (resolved.archiveOnly) return item.archived;
    if (!resolved.includeArchived && item.archived) return false;
    if (resolved.module !== "全部" && item.module !== resolved.module) return false;
    if (resolved.priority !== "全部" && item.priority !== resolved.priority) return false;
    if (resolved.status !== "全部" && item.status !== resolved.status) return false;
    if (keyword) {
      const haystack = [item.title, item.module, item.priority, item.status, item.description, item.note]
        .join(" ")
        .replace(/职引求职助手/g, "求职助手")
        .toLocaleLowerCase();
      if (!haystack.includes(keyword)) return false;
    }
    return true;
  });
  return filtered.sort((a, b) => {
    if (resolved.sort === "updated") {
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    }
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

export function iterationModules(items: IterationPlanItem[]): string[] {
  return ["全部", ...new Set(items.map((item) => item.module))];
}

export function resolveShimoLink(config: { shimoUrl?: string; env?: Record<string, string | undefined> } = {}): { configured: boolean; href: string | null; reason: string } {
  const raw = config.shimoUrl ?? config.env?.VITE_SHIMO_DOC_URL ?? "";
  if (!raw.trim()) return { configured: false, href: null, reason: "评测环境未配置真实石墨地址；部署时通过 VITE_SHIMO_DOC_URL 注入。" };
  try {
    const href = sanitizeExternalUrl(raw);
    return { configured: true, href, reason: "" };
  } catch (error) {
    return { configured: false, href: null, reason: error instanceof Error ? error.message : "石墨地址无效" };
  }
}
