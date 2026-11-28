import type { CompanyId, OfficialJob } from "@contracts/jobs";
import { jobEvaluationId } from "./jobs";
import { isRecord, text, type StorageLike } from "./storage";

export const SAVED_JOBS_KEY = "ops-jobs-v2";
export type SavedJob = OfficialJob & { active: boolean; savedAt: string };

export interface SavedJobsRead {
  jobs: SavedJob[];
  warning: string;
  readError: boolean;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function normalizeSavedJob(value: unknown): SavedJob | null {
  if (!isRecord(value) || !text(value.id).trim() || !text(value.title).trim() || !text(value.company).trim()) return null;
  return {
    id: text(value.id),
    companyId: text(value.companyId, "custom") as CompanyId | "custom",
    company: text(value.company),
    title: text(value.title),
    location: text(value.location),
    category: text(value.category),
    department: text(value.department) || undefined,
    updatedAt: text(value.updatedAt) || undefined,
    description: text(value.description),
    requirement: text(value.requirement),
    url: text(value.url),
    active: value.active !== false,
    savedAt: text(value.savedAt),
  };
}

export function readSavedJobs(storage: StorageLike | null = defaultStorage()): SavedJobsRead {
  if (!storage) return { jobs: [], warning: "岗位收藏存储不可用；可继续检索和评估，收藏修改将仅在当前页面保留。", readError: false };
  let raw: string | null;
  try {
    raw = storage.getItem(SAVED_JOBS_KEY);
  } catch {
    return { jobs: [], warning: "岗位收藏暂时无法读取；为避免覆盖已有数据，收藏修改已暂停。", readError: true };
  }
  if (!raw) return { jobs: [], warning: "", readError: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("invalid saved jobs");
    const jobs: SavedJob[] = [];
    const ids = new Set<string>();
    let isolated = 0;
    for (const value of parsed) {
      const job = normalizeSavedJob(value);
      const id = job ? jobEvaluationId(job) : "";
      if (!job || ids.has(id)) {
        isolated += 1;
        continue;
      }
      ids.add(id);
      jobs.push(job);
    }
    return {
      jobs,
      warning: isolated ? `已隔离 ${isolated} 条损坏或重复的岗位收藏；其他记录仍可读取，未自动改写原存储。` : "",
      readError: false,
    };
  } catch {
    return { jobs: [], warning: "岗位收藏 JSON 或版本结构损坏；已隔离且未覆盖原数据。仍可继续检索、使用 fixture 和生成报告。", readError: true };
  }
}

export function writeSavedJobs(jobs: SavedJob[], storage: StorageLike | null = defaultStorage()): { warning: string } {
  if (!storage) return { warning: "岗位收藏未能持久保存；当前列表仅在本次页面有效，刷新或路由变化会丢失未保存修改。" };
  try {
    storage.setItem(SAVED_JOBS_KEY, JSON.stringify(jobs));
    return { warning: "" };
  } catch {
    return { warning: "岗位收藏未能持久保存；当前列表仅在本次页面有效，刷新或路由变化会丢失未保存修改。" };
  }
}
