import { describe, expect, it } from "vitest";
import { createFollowUp, EMPTY_FOLLOW_UP_STATE, findDuplicateFollowUp, followUpDraftFromReport, isValidCalendarDate, normalizeFollowUpState, updateFollowUp, validateFollowUp, type FollowUpDraft } from "./followUps";
import { readVersioned } from "./storage";
import { FOLLOW_UPS_KEY } from "./followUps";
import { createMatchReport } from "./reports";
import { fixtureForCompany } from "./jobs";
import { resolveResume } from "./resumeProfiles";

const draft: FollowUpDraft = { jobId: "fixture-tencent-ai-product", resumeId: "resume-005", reportId: "report-1", title: "确认投递反馈", dueDate: "2026-12-01", notes: "本地评测" };

describe("follow-up validation and persistence", () => {
  it("validates actual calendar dates and required fields", () => {
    expect(isValidCalendarDate("2028-02-29")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("2026-13-01")).toBe(false);
    expect(isValidCalendarDate("2026-1-01")).toBe(false);
    expect(validateFollowUp({ ...draft, title: " ", dueDate: "2026-02-30" }).join(" ")).toContain("跟进事项");
    expect(validateFollowUp({ ...draft, reportId: "" }).join(" ")).toContain("reportId");
  });

  it("rejects duplicate unfinished associations but allows a new task after completion", () => {
    const first = createFollowUp(EMPTY_FOLLOW_UP_STATE, draft, "2026-11-28T00:00:00.000Z");
    expect(first.error).toBe("");
    expect(first.state.tasks).toHaveLength(1);
    const duplicate = createFollowUp(first.state, { ...draft, title: "重复" }, "2026-11-28T01:00:00.000Z");
    expect(duplicate.state).toBe(first.state);
    expect(duplicate.error).toContain("已存在");
    expect(findDuplicateFollowUp(first.state.tasks, draft)?.id).toBe(first.task?.id);
    const completed = updateFollowUp(first.state, first.task!.id, { completed: true }, "2026-11-29T00:00:00.000Z");
    expect(completed.error).toBe("");
    expect(createFollowUp(completed.state, draft, "2026-11-30T00:00:00.000Z").error).toBe("");
  });

  it("keeps valid tasks when one stored record is malformed", () => {
    const state = createFollowUp(EMPTY_FOLLOW_UP_STATE, draft, "2026-11-28T00:00:00.000Z").state;
    const normalized = normalizeFollowUpState({ version: 1, tasks: [state.tasks[0], null, { id: "bad", title: "缺关联" }] });
    expect(normalized.tasks).toHaveLength(1);
    expect(normalized.tasks[0].title).toBe(draft.title);
    const restored = readVersioned(FOLLOW_UPS_KEY, 1, EMPTY_FOLLOW_UP_STATE, normalizeFollowUpState, { getItem: () => JSON.stringify({ version: 1, tasks: [state.tasks[0], { broken: true }] }), setItem: () => undefined });
    expect(restored.value.tasks).toHaveLength(1);
  });

  it("does not restore a completed task when another unfinished duplicate exists", () => {
    const first = createFollowUp(EMPTY_FOLLOW_UP_STATE, draft, "2026-11-28T00:00:00.000Z");
    const completed = updateFollowUp(first.state, first.task!.id, { completed: true }, "2026-11-28T01:00:00.000Z").state;
    const second = createFollowUp(completed, { ...draft, title: "新的跟进" }, "2026-11-29T00:00:00.000Z");
    const restored = updateFollowUp(second.state, first.task!.id, { completed: false }, "2026-11-30T00:00:00.000Z");
    expect(restored.error).toContain("不能同时恢复");
    expect(restored.state).toBe(second.state);
    expect(second.state.tasks.filter(task => !task.completed)).toHaveLength(1);
  });

  it("prefills real report associations and rejects updates to missing tasks", () => {
    const job = fixtureForCompany("腾讯");
    const resume = resolveResume("resume-005")!;
    const report = createMatchReport(job, job.job.id, resume.file, resume.profile, "target-1", "2026-11-28T00:00:00.000Z", "report-real");
    const value = followUpDraftFromReport(report, new Date("2026-11-28T08:00:00.000Z"));
    expect(value).toMatchObject({ jobId: job.job.id, resumeId: "resume-005", reportId: "report-real", dueDate: "2026-12-01" });
    expect(value.title).toContain("腾讯");
    expect(updateFollowUp(EMPTY_FOLLOW_UP_STATE, "missing", { title: "无效" }, "2026-11-28T00:00:00.000Z").error).toContain("不存在");
  });
});
