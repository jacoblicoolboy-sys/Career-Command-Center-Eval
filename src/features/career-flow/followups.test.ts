import { describe, expect, it } from "vitest";
import { RESUME_FILES } from "@contracts/resumes";
import { EVAL_JOB_FIXTURES } from "./jobs";
import { buildMatchReport } from "./reports";
import {
  FOLLOWUP_STORAGE_KEY,
  buildFollowUpPrefill,
  createFollowUpTask,
  isValidDateString,
  loadFollowUpTasks,
  saveFollowUpTasks,
  updateFollowUpTask,
  validateFollowUpInput,
  validateFollowUpTask,
  type FollowUpInput,
} from "./followups";
import { MemoryStorage } from "@/test/memoryStorage";

const report = buildMatchReport({
  job: EVAL_JOB_FIXTURES[0],
  resumeFile: RESUME_FILES[2],
  now: "2026-11-28T08:00:00.000Z",
  reportId: "report-followup-1",
});

const input: FollowUpInput = {
  jobId: report.jobId,
  resumeId: report.resumeId,
  reportId: report.reportId,
  title: "确认投递反馈",
  notes: "联系内推人",
  dueDate: "2026-11-29",
};

function context(overrides: { tasks?: ReturnType<typeof createFollowUpTask>[]; reports?: typeof report[] } = {}) {
  return {
    reports: overrides.reports || [report],
    tasks: overrides.tasks || [],
    today: "2026-11-28",
  };
}

describe("follow-up validation", () => {
  it("accepts a valid prefilled task", () => {
    const prefill = buildFollowUpPrefill(report, new Date("2026-11-28T08:00:00.000Z"));
    expect(prefill.jobId).toBe(report.jobId);
    expect(prefill.resumeId).toBe(report.resumeId);
    expect(prefill.reportId).toBe(report.reportId);
    expect(prefill.title).toContain("腾讯");
    expect(validateFollowUpInput(input, context()).ok).toBe(true);
  });

  it("rejects missing required fields and invalid or impossible dates", () => {
    expect(validateFollowUpInput({ ...input, title: "  " }, context())).toMatchObject({ ok: false, code: "required", field: "title" });
    expect(validateFollowUpInput({ ...input, dueDate: "" }, context())).toMatchObject({ ok: false, code: "required", field: "dueDate" });
    expect(validateFollowUpInput({ ...input, dueDate: "2026-02-30" }, context())).toMatchObject({ ok: false, code: "invalid-date" });
    expect(validateFollowUpInput({ ...input, dueDate: "2026-13-01" }, context())).toMatchObject({ ok: false, code: "invalid-date" });
    expect(validateFollowUpInput({ ...input, dueDate: "29/11/2026" }, context())).toMatchObject({ ok: false, code: "invalid-date" });
    expect(validateFollowUpInput({ ...input, dueDate: "2026-11-27" }, context())).toMatchObject({ ok: false, code: "past-date" });
    expect(isValidDateString("2028-02-29")).toBe(true);
    expect(isValidDateString("2026-02-29")).toBe(false);
  });

  it("rejects missing reports, mismatched references and duplicate creation", () => {
    expect(validateFollowUpInput(input, context({ reports: [] }))).toMatchObject({ ok: false, code: "report-not-found" });
    expect(validateFollowUpInput({ ...input, jobId: "other-job" }, context())).toMatchObject({ ok: false, code: "reference-mismatch" });

    const existing = createFollowUpTask(input, "2026-11-28T08:30:00.000Z");
    const duplicate = validateFollowUpInput(input, context({ tasks: [existing] }));
    expect(duplicate).toMatchObject({ ok: false, code: "duplicate", existingTaskId: existing.id });
  });
});

describe("follow-up persistence", () => {
  it("restores tasks after reload and keeps association IDs immutable during edits", () => {
    const storage = new MemoryStorage();
    const task = createFollowUpTask(input, "2026-11-28T08:30:00.000Z");
    saveFollowUpTasks([task], storage);
    const loaded = loadFollowUpTasks(storage);
    expect(loaded.items).toHaveLength(1);

    const updated = updateFollowUpTask(loaded.items[0], {
      title: "更新后的事项",
      notes: "新备注",
      dueDate: "2026-12-01",
      done: true,
    }, "2026-11-28T09:00:00.000Z");
    expect(updated.jobId).toBe(task.jobId);
    expect(updated.resumeId).toBe(task.resumeId);
    expect(updated.reportId).toBe(task.reportId);
    expect(updated.completedAt).toBe("2026-11-28T09:00:00.000Z");

    const reopened = updateFollowUpTask(updated, { done: false }, "2026-11-28T10:00:00.000Z");
    expect(reopened.completedAt).toBeUndefined();
  });

  it("skips malformed tasks and handles corrupt storage without throwing", () => {
    const valid = createFollowUpTask(input);
    expect(validateFollowUpTask(valid)).not.toBeNull();
    expect(validateFollowUpTask({ ...valid, dueDate: "bad" })).toBeNull();
    expect(validateFollowUpTask({ id: "x" })).toBeNull();

    const storage = new MemoryStorage({
      [FOLLOWUP_STORAGE_KEY]: JSON.stringify({ version: 1, tasks: [valid, { id: "broken" }] }),
    });
    const result = loadFollowUpTasks(storage);
    expect(result.status).toBe("partial");
    expect(result.items).toHaveLength(1);
    expect(loadFollowUpTasks(new MemoryStorage({ [FOLLOWUP_STORAGE_KEY]: "{" })).status).toBe("corrupt");
  });
});
