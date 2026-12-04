export const ITERATION_PRIORITIES = ["P0", "P1", "P2"] as const;
export type IterationPriority = (typeof ITERATION_PRIORITIES)[number];

export const ITERATION_STATUSES = [
  "想法",
  "待评估",
  "待开发",
  "进行中",
  "已完成",
  "已发布",
] as const;
export type IterationStatus = (typeof ITERATION_STATUSES)[number];

export const ITERATION_MODULES = [
  "整体",
  "记事本",
  "职引助手",
  "语音对话",
  "版本记录",
  "模型与 API",
] as const;

export interface IterationPlanItem {
  id: string;
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  externalUrl: string | null;
  note: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
}

export type IterationSortKey = "updated" | "priority" | "created";

export interface IterationFilters {
  module: string;
  priority: string;
  status: string;
  query: string;
  archive: "active" | "archived" | "all";
}

const SEED_TIME = "2026-12-03T16:53:00.000Z";

export const INITIAL_ITERATION_ITEMS: IterationPlanItem[] = [
  {
    id: "iteration-001",
    title: "增加版本迭代计划页面",
    module: "整体",
    priority: "P2",
    status: "待开发",
    description:
      "在主平台原生记录迭代项目、模块、优先级、详细说明、状态和备注，支持筛选、排序、持久化及石墨原文新标签跳转；不做自动同步或第三方登录态托管。",
    externalUrl: null,
    note: "首批需求之一",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    archived: false,
  },
  {
    id: "iteration-002",
    title: "记事本增加本地缓存",
    module: "记事本",
    priority: "P2",
    status: "待开发",
    description:
      "缓存最近一次成功加载的待办、记录及列表所需状态，再次进入时先展示缓存并后台刷新；处理损坏缓存、请求乱序和刷新失败，不扩展离线编辑。",
    externalUrl: null,
    note: "首批需求之一",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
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
    externalUrl: null,
    note: "首批需求之一",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    archived: false,
  },
  {
    id: "iteration-004",
    title: "记事本增加两个位置的 AI 评估结论",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "在记事本总览及待办／记录区域，根据已有事项生成简短总结、重点关注和最多三条行动建议；只读展示，不自动修改原数据。",
    externalUrl: null,
    note: "本期不扩展其他板块",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    archived: false,
  },
  {
    id: "iteration-005",
    title: "手动输入也使用 AI 转化为待办或记录",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "手动输入与语音转写共用结构化能力；待办生成标题、简介、详情、时间和健康标签，记录生成标题；预览可编辑，确认后保存，失败保留原文。",
    externalUrl: null,
    note: "首批需求之一",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    archived: false,
  },
  {
    id: "iteration-006",
    title: "求职助手名称统一为职引助手",
    module: "职引助手",
    priority: "P1",
    status: "待开发",
    description:
      "统一更新导航、页面标题、入口和相关展示文案，保持内部模块 ID、旧深链参数、存储键及历史数据兼容。",
    externalUrl: null,
    note: "首批需求之一；内部 careerCopilot 标识保持不变",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    archived: false,
  },
  {
    id: "iteration-007",
    title: "语音转写增加 FunASR 自托管方案",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "采用 FunASR 官方 SenseVoiceSmall 和 HTTP 服务，增加 siliconflow／funasr-local 双提供方；本地失败不静默上云，保留手动回退，不修改语音对话腾讯云 ASR。",
    externalUrl: null,
    note: "固定技术方案，不自行换模型",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    archived: false,
  },
];

export const DEFAULT_ITERATION_FILTERS: IterationFilters = {
  module: "all",
  priority: "all",
  status: "all",
  query: "",
  archive: "active",
};

export function isIterationPriority(value: unknown): value is IterationPriority {
  return typeof value === "string" && (ITERATION_PRIORITIES as readonly string[]).includes(value);
}

export function isIterationStatus(value: unknown): value is IterationStatus {
  return typeof value === "string" && (ITERATION_STATUSES as readonly string[]).includes(value);
}

export function safeHttpUrl(value: unknown): string {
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

function validIsoOr(value: unknown, fallback: string): string {
  const text = String(value ?? "").trim();
  if (!text) return fallback;
  const date = new Date(text);
  return Number.isFinite(date.getTime()) ? date.toISOString() : fallback;
}

export function normalizeIterationItem(raw: unknown, index = 0): IterationPlanItem | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const title = String(record.title ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!title) return null;
  const now = new Date().toISOString();
  const createdAt = validIsoOr(record.createdAt ?? record.created_at, SEED_TIME);
  const updatedAt = validIsoOr(record.updatedAt ?? record.updated_at, createdAt || now);
  const priority = isIterationPriority(record.priority) ? record.priority : "P2";
  const status = isIterationStatus(record.status) ? record.status : "想法";
  return {
    id: String(record.id ?? `iteration-${Date.now().toString(36)}-${index}`).slice(0, 120),
    title,
    module: String(record.module ?? "整体").trim().slice(0, 60) || "整体",
    priority,
    status,
    description: String(record.description ?? "").trim().slice(0, 5000),
    externalUrl: safeHttpUrl(record.externalUrl ?? record.external_url) || null,
    note: String(record.note ?? "").trim().slice(0, 1000),
    createdAt,
    updatedAt,
    archived: Boolean(record.archived),
  };
}

export function filterIterationItems(
  items: IterationPlanItem[],
  filters: Partial<IterationFilters> = {},
): IterationPlanItem[] {
  const merged = { ...DEFAULT_ITERATION_FILTERS, ...filters };
  const query = merged.query.trim().toLocaleLowerCase("zh-CN");
  return items.filter((item) => {
    if (merged.archive === "active" && item.archived) return false;
    if (merged.archive === "archived" && !item.archived) return false;
    if (merged.module !== "all" && item.module !== merged.module) return false;
    if (merged.priority !== "all" && item.priority !== merged.priority) return false;
    if (merged.status !== "all" && item.status !== merged.status) return false;
    if (query) {
      const haystack = [item.title, item.module, item.status, item.description, item.note]
        .join(" ")
        .toLocaleLowerCase("zh-CN");
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

const PRIORITY_RANK: Record<IterationPriority, number> = { P0: 0, P1: 1, P2: 2 };

export function sortIterationItems(
  items: IterationPlanItem[],
  sortKey: IterationSortKey = "updated",
  direction: "asc" | "desc" = "desc",
): IterationPlanItem[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    let comparison = 0;
    if (sortKey === "priority") {
      comparison = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (comparison === 0) comparison = b.updatedAt.localeCompare(a.updatedAt);
    } else if (sortKey === "created") {
      comparison = a.createdAt.localeCompare(b.createdAt);
    } else {
      comparison = a.updatedAt.localeCompare(b.updatedAt);
    }
    if (comparison === 0) comparison = a.id.localeCompare(b.id);
    return comparison * factor;
  });
}
