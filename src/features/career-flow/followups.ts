import { hashText, isRecord, readCollection, stringValue, writeCollection, type StorageLike } from "./storage";
import type { FollowUpTask, MatchReport } from "./types";

export const FOLLOWUP_STORAGE_KEY = "career-follow-up-tasks-v1";
const MAX_TASKS = 200;

export interface FollowUpInput {
  jobId: string;
  resumeId: string;
  reportId: string;
  title: string;
  notes: string;
  dueDate: string;
}

export type FollowUpErrorCode =
  | "required"
  | "invalid-date"
  | "past-date"
  | "report-not-found"
  | "reference-mismatch"
  | "duplicate";

export interface FollowUpValidationResult {
  ok: boolean;
  code?: FollowUpErrorCode;
  message?: string;
  field?: "title" | "dueDate" | "reportId";
  existingTaskId?: string;
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function defaultFollowUpDate(now = new Date()): string {
  const date = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

export function buildFollowUpPrefill(report: MatchReport, now = new Date()): FollowUpInput {
  const topGap = report.result.gaps[0]?.text || report.result.insufficient[0]?.text || "";
  return {
    jobId: report.jobId,
    resumeId: report.resumeId,
    reportId: report.reportId,
    title: `投递跟进：${report.jobSnapshot.company} · ${report.jobSnapshot.title.replace(/（本地评测准备数据）|（评测 fixture）/g, "").trim()}`,
    notes: topGap
      ? `依据报告 ${report.reportId}：${topGap}`
      : `依据匹配报告 ${report.reportId}，确认投递、反馈和下一次沟通。`,
    dueDate: defaultFollowUpDate(now),
  };
}

export function validateFollowUpInput(
  input: FollowUpInput,
  context: {
    reports: MatchReport[];
    tasks: FollowUpTask[];
    today?: string;
  },
): FollowUpValidationResult {
  if (!input.reportId.trim()) {
    return { ok: false, code: "required", field: "reportId", message: "缺少匹配报告 ID，无法创建关联跟进。" };
  }
  if (!input.jobId.trim() || !input.resumeId.trim()) {
    return { ok: false, code: "required", message: "缺少 jobId 或 resumeId，请从匹配报告重新进入。" };
  }
  if (!input.title.trim()) {
    return { ok: false, code: "required", field: "title", message: "跟进事项不能为空。" };
  }
  if (input.title.trim().length > 160) {
    return { ok: false, code: "required", field: "title", message: "跟进事项请控制在 160 字以内。" };
  }
  if (!input.dueDate) {
    return { ok: false, code: "required", field: "dueDate", message: "请选择下次跟进日期。" };
  }
  if (!isValidDateString(input.dueDate)) {
    return {
      ok: false,
      code: "invalid-date",
      field: "dueDate",
      message: "跟进日期无效，请选择真实存在的日期（YYYY-MM-DD）。",
    };
  }
  if (context.today && isValidDateString(context.today) && input.dueDate < context.today) {
    return {
      ok: false,
      code: "past-date",
      field: "dueDate",
      message: "下次跟进日期不能早于今天；如需补记历史事项，请先创建后在备注中说明。",
    };
  }

  const report = context.reports.find(item => item.reportId === input.reportId);
  if (!report) {
    return {
      ok: false,
      code: "report-not-found",
      field: "reportId",
      message: "对应匹配报告不存在或已被清理，无法创建关联跟进；请重新生成报告。",
    };
  }
  if (report.jobId !== input.jobId || report.resumeId !== input.resumeId) {
    return {
      ok: false,
      code: "reference-mismatch",
      message: "岗位、简历与报告快照不一致，请从报告页重新创建跟进。",
    };
  }

  const duplicate = context.tasks.find(task => task.reportId === input.reportId);
  if (duplicate) {
    return {
      ok: false,
      code: "duplicate",
      message: "这份报告已经创建过跟进任务，不能重复创建。",
      existingTaskId: duplicate.id,
    };
  }
  return { ok: true };
}

export function createFollowUpTask(
  input: FollowUpInput,
  now = new Date().toISOString(),
): FollowUpTask {
  return {
    id: `task_${hashText(input.reportId)}`,
    jobId: input.jobId.trim(),
    resumeId: input.resumeId.trim(),
    reportId: input.reportId.trim(),
    title: input.title.trim(),
    notes: input.notes.trim(),
    dueDate: input.dueDate,
    done: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function validateFollowUpTask(value: unknown): FollowUpTask | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id);
  const jobId = stringValue(value.jobId);
  const resumeId = stringValue(value.resumeId);
  const reportId = stringValue(value.reportId);
  const title = stringValue(value.title);
  const dueDate = stringValue(value.dueDate);
  if (!id || !jobId || !resumeId || !reportId || !title || !isValidDateString(dueDate)) {
    return null;
  }
  return {
    id,
    jobId,
    resumeId,
    reportId,
    title,
    notes: stringValue(value.notes),
    dueDate,
    done: Boolean(value.done),
    createdAt: stringValue(value.createdAt) || new Date(0).toISOString(),
    updatedAt: stringValue(value.updatedAt) || new Date(0).toISOString(),
    completedAt: stringValue(value.completedAt) || undefined,
  };
}

export function loadFollowUpTasks(storage?: StorageLike | null) {
  return readCollection(FOLLOWUP_STORAGE_KEY, "tasks", validateFollowUpTask, storage);
}

export function saveFollowUpTasks(tasks: FollowUpTask[], storage?: StorageLike | null) {
  return writeCollection(FOLLOWUP_STORAGE_KEY, "tasks", tasks.slice(0, MAX_TASKS), storage);
}

export function addFollowUpTask(
  task: FollowUpTask,
  storage?: StorageLike | null,
): { task: FollowUpTask; saved: boolean } {
  const loaded = loadFollowUpTasks(storage);
  if (loaded.status === "corrupt" || loaded.status === "unsupported-version") {
    return { task, saved: false };
  }
  const next = [task, ...loaded.items.filter(item => item.id !== task.id)].slice(0, MAX_TASKS);
  const saved = saveFollowUpTasks(next, storage).ok;
  return { task, saved };
}

export function updateFollowUpTask(
  task: FollowUpTask,
  patch: Partial<Pick<FollowUpTask, "title" | "notes" | "dueDate" | "done">>,
  now = new Date().toISOString(),
): FollowUpTask {
  const done = patch.done ?? task.done;
  return {
    ...task,
    ...patch,
    // 关联 ID 不允许通过编辑改变，避免待办指向另一份报告。
    jobId: task.jobId,
    resumeId: task.resumeId,
    reportId: task.reportId,
    updatedAt: now,
    completedAt: done
      ? task.completedAt || now
      : undefined,
  };
}
