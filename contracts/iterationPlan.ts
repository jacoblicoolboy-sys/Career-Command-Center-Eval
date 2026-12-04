/**
 * 原生版本迭代计划协议。
 *
 * 只服务于计划页本身；现有版本记录（src/data/changelog.ts）与自动 changelog
 * （src/data/changelog-auto.json）保持独立，不因本协议改写。
 */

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

export const ITERATION_PLAN_STORAGE_KEY = "ops-iteration-plan-v1";
export const ITERATION_PLAN_STORAGE_VERSION = 1;

export interface IterationPlanItem {
  id: string;
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  note: string;
  externalUrl: string;
  releaseVersion: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IterationPlanDraft {
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  note: string;
  externalUrl: string;
  releaseVersion: string;
}

export const PRIORITY_ORDER: Record<IterationPriority, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
};

export const PRIORITY_LABEL: Record<IterationPriority, string> = {
  P0: "P0 · 最高",
  P1: "P1 · 高",
  P2: "P2 · 普通",
};

export const STATUS_TONE: Record<
  IterationStatus,
  "live" | "safe" | "warn" | "crit" | "dim"
> = {
  想法: "dim",
  待评估: "warn",
  待开发: "live",
  进行中: "live",
  已完成: "safe",
  已发布: "safe",
};

const PRIORITY_TONE: Record<
  IterationPriority,
  "live" | "safe" | "warn" | "crit" | "dim"
> = {
  P0: "crit",
  P1: "warn",
  P2: "dim",
};

export function priorityTone(priority: IterationPriority) {
  return PRIORITY_TONE[priority];
}

export function isIterationPriority(value: unknown): value is IterationPriority {
  return typeof value === "string" && (ITERATION_PRIORITIES as readonly string[]).includes(value);
}

export function isIterationStatus(value: unknown): value is IterationStatus {
  return typeof value === "string" && (ITERATION_STATUSES as readonly string[]).includes(value);
}
