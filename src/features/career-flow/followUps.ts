import type { FollowUpState, FollowUpTask, MatchReport } from "./types";
import { createLocalId, isRecord, text } from "./storage";

export const FOLLOW_UPS_KEY = "career-follow-ups-v1";
export const EMPTY_FOLLOW_UP_STATE: FollowUpState = { version: 1, tasks: [] };

export type FollowUpDraft = Pick<FollowUpTask, "jobId" | "resumeId" | "reportId" | "title" | "dueDate" | "notes">;

export function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function validateFollowUp(draft: FollowUpDraft): string[] {
  const errors: string[] = [];
  if (!draft.title.trim()) errors.push("请填写跟进事项内容。");
  if (!draft.jobId) errors.push("缺少岗位关联 jobId。");
  if (!draft.resumeId) errors.push("缺少简历关联 resumeId。");
  if (!draft.reportId) errors.push("缺少匹配报告 reportId。");
  if (!draft.dueDate) errors.push("请选择下次跟进日期。");
  else if (!isValidCalendarDate(draft.dueDate)) errors.push("跟进日期不是有效的日历日期，请使用 YYYY-MM-DD。");
  return errors;
}

export function normalizeFollowUpState(value: unknown): FollowUpState {
  if (!isRecord(value) || !Array.isArray(value.tasks)) return { ...EMPTY_FOLLOW_UP_STATE };
  const tasks = value.tasks.flatMap((item): FollowUpTask[] => {
    if (!isRecord(item)) return [];
    const task: FollowUpTask = {
      id: text(item.id), jobId: text(item.jobId), resumeId: text(item.resumeId), reportId: text(item.reportId),
      title: text(item.title), dueDate: text(item.dueDate), notes: text(item.notes), completed: item.completed === true,
      createdAt: text(item.createdAt), updatedAt: text(item.updatedAt),
    };
    return task.id && !validateFollowUp(task).length ? [task] : [];
  });
  return { version: 1, tasks };
}

export function findDuplicateFollowUp(tasks: FollowUpTask[], draft: Pick<FollowUpDraft, "jobId" | "resumeId" | "reportId">): FollowUpTask | undefined {
  return tasks.find(task => !task.completed && task.jobId === draft.jobId && task.resumeId === draft.resumeId && task.reportId === draft.reportId);
}

export function createFollowUp(state: FollowUpState, draft: FollowUpDraft, nowISO: string): { state: FollowUpState; task: FollowUpTask | null; error: string } {
  const errors = validateFollowUp(draft);
  if (errors.length) return { state, task: null, error: errors.join(" ") };
  const duplicate = findDuplicateFollowUp(state.tasks, draft);
  if (duplicate) return { state, task: duplicate, error: `已存在同一岗位、简历和报告的未完成任务（${duplicate.dueDate}），请在原任务中编辑。` };
  const task: FollowUpTask = {
    ...draft,
    title: draft.title.trim(),
    notes: draft.notes.trim(),
    id: createLocalId("followup"),
    completed: false,
    createdAt: nowISO,
    updatedAt: nowISO,
  };
  return { state: { version: 1, tasks: [task, ...state.tasks] }, task, error: "" };
}

export function updateFollowUp(state: FollowUpState, taskId: string, patch: Partial<Pick<FollowUpTask, "title" | "dueDate" | "notes" | "completed">>, nowISO: string): { state: FollowUpState; error: string } {
  const existing = state.tasks.find(task => task.id === taskId);
  if (!existing) return { state, error: "跟进任务不存在，可能已被移除。" };
  const next = { ...existing, ...patch, updatedAt: nowISO };
  if (existing.completed && next.completed === false && findDuplicateFollowUp(state.tasks.filter(task => task.id !== taskId), next)) {
    return { state, error: "同一岗位、简历和报告已有未完成任务，不能同时恢复这条任务。" };
  }
  const errors = validateFollowUp(next);
  if (errors.length) return { state, error: errors.join(" ") };
  return { state: { version: 1, tasks: state.tasks.map(task => task.id === taskId ? next : task) }, error: "" };
}

export function defaultFollowUpDate(now = new Date()): string {
  const next = new Date(now);
  next.setUTCDate(next.getUTCDate() + 3);
  return next.toISOString().slice(0, 10);
}

export function followUpDraftFromReport(report: MatchReport, now = new Date()): FollowUpDraft {
  return {
    jobId: report.jobId,
    resumeId: report.resumeId,
    reportId: report.id,
    title: `跟进 ${report.jobSnapshot.job.company}「${report.jobSnapshot.job.title}」：确认投递材料与下次沟通`,
    dueDate: defaultFollowUpDate(now),
    notes: `使用 ${report.resumeSnapshot.file.name}；本地规则匹配 ${report.result.total} 分。请在真实投递后更新实际沟通情况。`,
  };
}
