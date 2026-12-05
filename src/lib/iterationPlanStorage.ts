import {
  INITIAL_ITERATION_ITEMS,
  normalizeIterationItem,
  safeHttpUrl,
  type IterationPlanItem,
} from "@/data/iterationPlan";
import { getBrowserStorage, type StorageLike } from "@/lib/careerStorage";

export const ITERATION_PLAN_STORAGE_KEY = "career-command-iteration-plan-v1";
export const ITERATION_PLAN_STORAGE_VERSION = 1;

export interface IterationPlanEnvelope {
  version: typeof ITERATION_PLAN_STORAGE_VERSION;
  updatedAt: string;
  graphiteUrl: string;
  items: IterationPlanItem[];
}

export interface LoadedIterationPlan {
  items: IterationPlanItem[];
  graphiteUrl: string;
  warning: string;
  available: boolean;
  updatedAt: string | null;
}

export interface SaveIterationPlanResult {
  ok: boolean;
  warning: string;
}

function seedPlan(): LoadedIterationPlan {
  const env = import.meta.env as Record<string, string | undefined>;
  const configuredGraphiteUrl =
    env.VITE_ITERATION_GRAPHITE_URL || env.VITE_GRAPHITE_DOC_URL || env.VITE_GRAPHITE_URL || "";
  return {
    items: INITIAL_ITERATION_ITEMS.map(item => ({ ...item })),
    graphiteUrl: safeHttpUrl(configuredGraphiteUrl) || "",
    warning: "",
    available: true,
    updatedAt: null,
  };
}

export function loadIterationPlan(storage: StorageLike | null = getBrowserStorage()): LoadedIterationPlan {
  const seeded = seedPlan();
  if (!storage) {
    return {
      ...seeded,
      available: false,
      warning: "浏览器本地存储不可用，本次页面内修改仍可操作，刷新后不会保留。",
    };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(ITERATION_PLAN_STORAGE_KEY);
  } catch {
    return {
      ...seeded,
      available: false,
      warning: "读取本地存储被浏览器阻止，已显示评测初始计划；修改仅在当前页面有效。",
    };
  }

  if (!raw || !raw.trim()) return seeded;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ...seeded,
      warning: "本地迭代计划缓存已损坏（JSON 无法解析），已恢复为七项评测初始计划；下次保存会修复缓存。",
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ...seeded,
      warning: "本地迭代计划结构不符合预期，已恢复为七项评测初始计划。",
    };
  }

  const envelope = parsed as Partial<IterationPlanEnvelope>;
  if (envelope.version !== ITERATION_PLAN_STORAGE_VERSION) {
    return {
      ...seeded,
      warning: "迭代计划存储版本不兼容，已使用当前版本的七项评测初始计划；旧缓存不会被直接覆盖。",
    };
  }

  if (!Array.isArray(envelope.items)) {
    return {
      ...seeded,
      warning: "本地迭代计划缺少 items 数组，已恢复为七项评测初始计划。",
    };
  }

  const items: IterationPlanItem[] = [];
  let dropped = 0;
  envelope.items.forEach((rawItem, index) => {
    const item = normalizeIterationItem(rawItem, index);
    if (item) items.push(item);
    else dropped += 1;
  });

  if (items.length === 0 && dropped > 0) {
    return {
      ...seeded,
      graphiteUrl: safeHttpUrl(envelope.graphiteUrl) || seeded.graphiteUrl,
      warning: `本地计划中的 ${dropped} 条记录均不完整，已恢复为评测初始计划。`,
      updatedAt: typeof envelope.updatedAt === "string" ? envelope.updatedAt : null,
    };
  }

  return {
    items,
    graphiteUrl: safeHttpUrl(envelope.graphiteUrl) || seeded.graphiteUrl,
    warning: dropped ? `已忽略 ${dropped} 条损坏或不完整的迭代记录，其余计划正常显示。` : "",
    available: true,
    updatedAt: typeof envelope.updatedAt === "string" ? envelope.updatedAt : null,
  };
}

export function saveIterationPlan(
  items: IterationPlanItem[],
  graphiteUrl: string,
  storage: StorageLike | null = getBrowserStorage(),
): SaveIterationPlanResult {
  const url = safeHttpUrl(graphiteUrl);
  if (graphiteUrl.trim() && !url) {
    return { ok: false, warning: "石墨链接必须是 http(s) 开头的合法网址。" };
  }
  if (!storage) {
    return { ok: false, warning: "浏览器本地存储不可用，修改无法在刷新后保留。" };
  }

  const envelope: IterationPlanEnvelope = {
    version: ITERATION_PLAN_STORAGE_VERSION,
    updatedAt: new Date().toISOString(),
    graphiteUrl: url,
    items,
  };

  try {
    storage.setItem(ITERATION_PLAN_STORAGE_KEY, JSON.stringify(envelope));
    return { ok: true, warning: "" };
  } catch {
    return { ok: false, warning: "写入本地存储失败（可能空间不足或被隐私模式阻止），修改仅在当前页面有效。" };
  }
}
