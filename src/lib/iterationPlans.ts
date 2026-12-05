export const ITERATION_STORAGE_KEY = "career-ops-iteration-plans-v1";
export const ITERATION_SOURCE_URL_KEY = "career-ops-iteration-source-url-v1";

export const ITERATION_PRIORITIES = ["P0", "P1", "P2"] as const;
export const ITERATION_STATUSES = ["想法", "待评估", "待开发", "进行中", "已完成", "已发布"] as const;

export type IterationPriority = (typeof ITERATION_PRIORITIES)[number];
export type IterationStatus = (typeof ITERATION_STATUSES)[number];

export interface IterationItem {
  id: string;
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  externalUrl: string;
  note: string;
  releaseVersion: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IterationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface IterationLoadResult {
  items: IterationItem[];
  error: string;
  available: boolean;
}

const INITIAL_TIME = "2026-12-03T00:00:00.000Z";
const prioritySet = new Set<string>(ITERATION_PRIORITIES);
const statusSet = new Set<string>(ITERATION_STATUSES);

const initialItems: Array<Pick<IterationItem, "id" | "title" | "module" | "priority" | "status" | "description" | "note">> = [
  { id: "iteration-001", title: "增加版本迭代计划页面", module: "整体", priority: "P2", status: "待开发", description: "在主平台原生记录迭代项目、模块、优先级、详细说明、状态和备注，支持筛选、排序、持久化及石墨原文新标签跳转；不做自动同步或第三方登录态托管。", note: "首批需求之一" },
  { id: "iteration-002", title: "记事本增加本地缓存", module: "记事本", priority: "P2", status: "待开发", description: "缓存最近一次成功加载的数据，再次进入时先展示缓存并后台刷新；处理损坏缓存、请求乱序和刷新失败，不扩展离线编辑。", note: "首批需求之一" },
  { id: "iteration-003", title: "按住防误触功能优化", module: "记事本", priority: "P1", status: "待开发", description: "完善长按阈值、松手结束、滑出取消和状态反馈，处理页面切换、录音中断、重复触发以及触屏和鼠标兼容。", note: "首批需求之一" },
  { id: "iteration-004", title: "记事本待办和记录区域自动 AI 评估", module: "记事本", priority: "P1", status: "待开发", description: "待办和记录区域每日首次进入自动评估，事项变化后按新数据更新；输出简短总结、重点关注和最多三条建议，只读且不修改原事项。", note: "使用当日缓存、指纹、请求去重和乱序保护" },
  { id: "iteration-005", title: "手动输入使用 AI 直接保存待办或记录", module: "记事本", priority: "P1", status: "待开发", description: "手动输入与语音转写共用结构化能力；成功后直接保存，保存后可普通编辑；未知字段留空，失败保留原文，重复请求幂等。", note: "不再使用草稿预览确认流程" },
  { id: "iteration-006", title: "职引求职助手更名为求职助手", module: "求职助手", priority: "P1", status: "待开发", description: "统一更新导航、页面标题、入口和相关文案，保持内部模块 ID、旧深链、存储键及历史数据兼容。", note: "首批需求之一" },
  { id: "iteration-007", title: "语音转写增加 FunASR 自托管方案", module: "记事本", priority: "P1", status: "待开发", description: "采用 FunASR 官方 SenseVoiceSmall 和 HTTP 服务，增加 siliconflow／funasr-local 双提供方；本地失败不静默上云，保留手动回退，不修改 AI 语音对话腾讯云 ASR。", note: "固定技术方案，不自行换模型" },
];

export function createInitialIterationItems(): IterationItem[] {
  return initialItems.map(item => ({
    ...item,
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: INITIAL_TIME,
    updatedAt: INITIAL_TIME,
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 5000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function safeExternalUrl(value: unknown): string {
  const raw = text(value, 1000);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const allowedProtocol = url.protocol === "https:" || url.protocol === "http:";
    return allowedProtocol && !url.username && !url.password ? url.toString() : "";
  } catch {
    return "";
  }
}

function parseItem(value: unknown): IterationItem | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 100);
  const title = text(value.title, 120);
  const module = text(value.module, 80);
  const priority = text(value.priority, 2);
  const status = text(value.status, 10);
  if (!id || !title || !module || !prioritySet.has(priority) || !statusSet.has(status)) return null;
  const createdAt = Date.parse(text(value.createdAt)) ? new Date(text(value.createdAt)).toISOString() : INITIAL_TIME;
  const updatedAt = Date.parse(text(value.updatedAt)) ? new Date(text(value.updatedAt)).toISOString() : createdAt;
  return {
    id,
    title,
    module,
    priority: priority as IterationPriority,
    status: status as IterationStatus,
    description: text(value.description),
    externalUrl: safeExternalUrl(value.externalUrl),
    note: text(value.note, 2000),
    releaseVersion: text(value.releaseVersion, 40),
    archived: value.archived === true,
    createdAt,
    updatedAt,
  };
}

export function loadIterationPlans(storage: IterationStorage | null): IterationLoadResult {
  const fallback = createInitialIterationItems();
  if (!storage) return { items: fallback, error: "浏览器存储不可用，修改仅在当前页面保留。", available: false };
  let raw: string | null;
  try {
    raw = storage.getItem(ITERATION_STORAGE_KEY);
  } catch {
    return { items: fallback, error: "读取迭代计划失败，已载入首批需求；修改仅在当前页面保留。", available: false };
  }
  if (!raw) return { items: fallback, error: "", available: true };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.items)) throw new Error("invalid");
    const items = parsed.items.map(parseItem).filter((item): item is IterationItem => item !== null);
    const dropped = parsed.items.length - items.length;
    return {
      items,
      error: dropped ? `已忽略 ${dropped} 条损坏记录，其余计划可继续使用。` : "",
      available: true,
    };
  } catch {
    try { storage.removeItem(ITERATION_STORAGE_KEY); } catch {
      return { items: fallback, error: "本地迭代计划已损坏且无法清除，已临时恢复首批需求。", available: false };
    }
    return { items: fallback, error: "本地迭代计划已损坏或版本不兼容，已恢复首批需求。", available: true };
  }
}

export function saveIterationPlans(items: IterationItem[], storage: IterationStorage | null): string {
  if (!storage) return "浏览器存储不可用，修改仅在当前页面保留。";
  try {
    storage.setItem(ITERATION_STORAGE_KEY, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), items }));
    return "";
  } catch {
    return "保存失败，浏览器存储可能已满或被禁用；修改仅在当前页面保留。";
  }
}

export function filterAndSortIterations(
  items: IterationItem[],
  options: { module: string; priority: string; status: string; archived: boolean; sort: string },
): IterationItem[] {
  const priorityRank = { P0: 0, P1: 1, P2: 2 };
  return items
    .filter(item => item.archived === options.archived)
    .filter(item => !options.module || item.module === options.module)
    .filter(item => !options.priority || item.priority === options.priority)
    .filter(item => !options.status || item.status === options.status)
    .sort((left, right) => {
      if (options.sort === "updated-asc") return left.updatedAt.localeCompare(right.updatedAt);
      if (options.sort === "priority-asc") return priorityRank[left.priority] - priorityRank[right.priority] || right.updatedAt.localeCompare(left.updatedAt);
      if (options.sort === "priority-desc") return priorityRank[right.priority] - priorityRank[left.priority] || right.updatedAt.localeCompare(left.updatedAt);
      return right.updatedAt.localeCompare(left.updatedAt);
    });
}
