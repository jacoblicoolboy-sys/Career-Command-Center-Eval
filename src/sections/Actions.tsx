import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  Check,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { RadarCheckbox } from "@/components/RadarCheckbox";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { ACTION_PHASES } from "@/data/content";
import { findFixtureJobById } from "@/data/jobFixtures";
import {
  LOCAL_PERSISTENCE_LABEL,
  type FollowUpDraft,
  type FollowUpTask,
  type MatchReport,
} from "@contracts/careerFlow";
import { findCachedJob, loadFollowUpTasks, loadMatchReports, saveFollowUpTasks } from "@/lib/careerStorage";
import {
  createFollowUpDraftFromReport,
  validateFollowUpDraft,
} from "@/lib/matching";
import { useHashRoute, type GoFn } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "ops-checklist-v1";

function loadChecked(): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, boolean>
      : {};
  } catch {
    return {};
  }
}

function todayPlus(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function emptyForm(): FollowUpDraft {
  return { title: "", dueDate: todayPlus(7), note: "" };
}

function resolveJob(jobId: string) {
  if (!jobId) return null;
  return findCachedJob(jobId) ?? findFixtureJobById(jobId);
}

const phaseTone = { live: "live", warn: "warn", safe: "safe" } as const;

function taskDateState(task: FollowUpTask): "done" | "overdue" | "normal" {
  if (task.done) return "done";
  return task.dueDate < todayPlus(0) ? "overdue" : "normal";
}

export default function Actions({ go }: { go: GoFn }) {
  const { params } = useHashRoute();
  const reportIdParam = (params.get("reportId") ?? "").trim();
  const jobIdParam = (params.get("jobId") ?? "").trim();
  const resumeIdParam = (params.get("resumeId") ?? "").trim();
  const taskIdParam = (params.get("taskId") ?? "").trim();

  const loadedReports = useMemo(() => loadMatchReports(), []);
  const loadedTasks = useMemo(() => loadFollowUpTasks(), []);
  const reports: MatchReport[] = loadedReports.items;
  const linkedReport = reportIdParam
    ? reports.find(report => report.id === reportIdParam) ?? null
    : null;
  const initialExistingTask = linkedReport
    ? loadedTasks.items.find(task => task.reportId === linkedReport.id) ?? null
    : null;
  const initialTask = taskIdParam
    ? loadedTasks.items.find(task => task.id === taskIdParam) ?? null
    : null;
  const initialReportError = [
    reportIdParam && !linkedReport
      ? `未找到 reportId「${reportIdParam}」对应的匹配报告。可能已被清理或来自其他浏览器；你仍可在下方手动创建跟进任务。`
      : "",
    taskIdParam && !initialTask
      ? `未找到 taskId「${taskIdParam}」对应的跟进任务，可能已被删除。`
      : "",
  ].filter(Boolean).join(" ");

  const [tasks, setTasks] = useState<FollowUpTask[]>(loadedTasks.items);
  const [checked, setChecked] = useState<Record<string, boolean>>(loadChecked);
  const [warning, setWarning] = useState(loadedReports.error || loadedTasks.error);
  const [pageNotice, setPageNotice] = useState(() =>
    initialExistingTask
      ? "这份匹配报告已经创建过跟进任务，继续提交会被判为重复。"
      : initialTask
        ? "已定位到关联跟进任务。"
        : "",
  );
  const reportError = initialReportError;
  // 从匹配报告进入时预填跟进事项；不自动创建，必须由用户确认。
  const [form, setForm] = useState<FollowUpDraft>(() =>
    linkedReport && !initialExistingTask
      ? createFollowUpDraftFromReport(linkedReport)
      : emptyForm(),
  );
  const [formError, setFormError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<FollowUpDraft>(emptyForm);
  const [editError, setEditError] = useState("");
  const [highlightTaskId, setHighlightTaskId] = useState(
    () => initialExistingTask?.id ?? initialTask?.id ?? "",
  );

  const existingForReport = linkedReport
    ? tasks.find(task => task.reportId === linkedReport.id) ?? null
    : null;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(checked));
    } catch {
      // 本地存储不可用时，勾选仍在当前页面内生效。
    }
  }, [checked]);

  const linkedJobInvalid = Boolean(jobIdParam && !linkedReport && !resolveJob(jobIdParam));

  function persist(next: FollowUpTask[]) {
    setTasks(next);
    const result = saveFollowUpTasks(next);
    if (!result.ok) setWarning(result.error);
  }

  function flash(message: string) {
    setPageNotice(message);
    window.setTimeout(() => setPageNotice(""), 4500);
  }

  function submitNew(event: React.FormEvent) {
    event.preventDefault();
    const draft: FollowUpDraft = {
      title: form.title.trim(),
      dueDate: form.dueDate,
      note: form.note.trim(),
    };
    const associatedJobId =
      linkedReport?.jobId ?? (jobIdParam && resolveJob(jobIdParam) ? jobIdParam : "");
    const associatedResumeId = linkedReport?.resumeId ?? resumeIdParam;
    const error = validateFollowUpDraft(draft, {
      reportId: linkedReport?.id,
      jobId: associatedJobId,
      resumeId: associatedResumeId,
      existing: tasks,
    });
    if (error) {
      setFormError(error);
      return;
    }
    const now = new Date().toISOString();
    const task: FollowUpTask = {
      id: `fu-${Date.now()}-${tasks.length + 1}`,
      ...draft,
      jobId: associatedJobId,
      resumeId: associatedResumeId,
      reportId: linkedReport?.id ?? "",
      done: false,
      createdAt: now,
      updatedAt: now,
    };
    persist([task, ...tasks]);
    setForm(emptyForm());
    setFormError("");
    setHighlightTaskId(task.id);
    flash("投递跟进任务已创建，并保存到当前浏览器。");
  }

  function startEdit(task: FollowUpTask) {
    setEditingId(task.id);
    setEditDraft({ title: task.title, dueDate: task.dueDate, note: task.note });
    setEditError("");
  }

  function saveEdit(task: FollowUpTask) {
    const draft: FollowUpDraft = {
      title: editDraft.title.trim(),
      dueDate: editDraft.dueDate,
      note: editDraft.note.trim(),
    };
    const error = validateFollowUpDraft(draft, {
      reportId: task.reportId,
      jobId: task.jobId,
      resumeId: task.resumeId,
      existing: tasks,
      editingId: task.id,
    });
    if (error) {
      setEditError(error);
      return;
    }
    const next = tasks.map(item =>
      item.id === task.id
        ? { ...item, ...draft, updatedAt: new Date().toISOString() }
        : item,
    );
    persist(next);
    setEditingId(null);
    setEditError("");
    flash("跟进任务已更新。");
  }

  function toggleDone(task: FollowUpTask) {
    const next = tasks.map(item =>
      item.id === task.id
        ? { ...item, done: !item.done, updatedAt: new Date().toISOString() }
        : item,
    );
    persist(next);
  }

  function removeTask(task: FollowUpTask) {
    persist(tasks.filter(item => item.id !== task.id));
    if (editingId === task.id) setEditingId(null);
    flash("跟进任务已删除。");
  }

  function focusExistingTask(task: FollowUpTask) {
    setHighlightTaskId(task.id);
    startEdit(task);
    window.setTimeout(() => {
      document.getElementById(`followup-${task.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 30);
  }

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return a.dueDate.localeCompare(b.dueDate);
    }),
    [tasks],
  );

  const total = useMemo(() => ACTION_PHASES.reduce((n, p) => n + p.items.length, 0), []);
  const doneCount = useMemo(
    () => ACTION_PHASES.reduce((n, p) => n + p.items.filter((i) => checked[i.id]).length, 0),
    [checked]
  );
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="OPS // 作战序列"
        title="行动待办"
        desc="上半部分是投递跟进任务（本地评测数据），下半部分是原有阶段待办。投递状态仍由岗位模块维护，这里不复制一套状态。"
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-live/30 bg-live/5 px-3 py-2 text-xs leading-5 text-dim">
        <StatusDot tone="live" />
        <span className="font-semibold text-live">{LOCAL_PERSISTENCE_LABEL}</span>
        <span>· 清缓存会丢失，不会跨设备同步</span>
      </div>

      {warning && (
        <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-md border border-warn/30 bg-warn/5 p-3 text-xs leading-5 text-warn">
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {warning}
          </span>
          <button type="button" onClick={() => setWarning("")} aria-label="关闭本地数据提示">✕</button>
        </div>
      )}
      {pageNotice && (
        <div role="status" className="mb-4 rounded-md border border-safe/30 bg-safe/5 p-3 text-xs leading-5 text-safe">
          {pageNotice}
        </div>
      )}
      {reportError && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
          {reportError}
        </div>
      )}
      {linkedJobInvalid && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
          关联岗位记录不存在（jobId「{jobIdParam}」），本次任务不会写入无效岗位关联；你仍可手动创建任务。
        </div>
      )}

      <section className="panel-card mb-5 p-4 sm:p-5" aria-label="投递跟进">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-100">投递跟进</h2>
            <p className="mt-1 text-xs leading-5 text-dim">
              从匹配报告创建时会预填事项；也可以手动新增。任务只负责内容、完成状态和提醒日期。
            </p>
          </div>
          <Tag tone={existingForReport ? "warn" : "live"}>
            {tasks.filter(task => !task.done).length} 项未完成
          </Tag>
        </div>

        {linkedReport && (
          <div className="mt-4 rounded-md border border-live/30 bg-live/5 p-3 text-xs leading-5">
            <p className="font-semibold text-slate-100">
              来自匹配报告：{linkedReport.jobSnapshot.company} · {linkedReport.jobSnapshot.title}
            </p>
            <p className="mt-1 text-dim">
              匹配分 {linkedReport.score}/100 · 简历 {linkedReport.resumeSnapshot.name} · reportId {linkedReport.id}
            </p>
            {existingForReport && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-warn">
                <AlertCircle className="size-4" />
                这份报告已有跟进任务，请直接编辑已有任务，避免重复创建。
                <Button size="sm" variant="outline" onClick={() => focusExistingTask(existingForReport)}>
                  编辑已有任务
                </Button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={submitNew} className="mt-4 grid gap-3 border-t border-line pt-4">
          <label className="flex flex-col gap-1 text-xs text-dim">
            <span>事项内容（必填）</span>
            <input
              value={form.title}
              onChange={event => {
                setForm(prev => ({ ...prev, title: event.target.value }));
                setFormError("");
              }}
              placeholder="如：跟进「AI 产品经理」@腾讯 的投递进度"
              className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-dim">
              <span>下次跟进日期（必填）</span>
              <input
                type="date"
                value={form.dueDate}
                onChange={event => {
                  setForm(prev => ({ ...prev, dueDate: event.target.value }));
                  setFormError("");
                }}
                className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-dim">
              <span>备注</span>
              <input
                value={form.note}
                onChange={event => setForm(prev => ({ ...prev, note: event.target.value }))}
                placeholder="联系人、材料、下一步动作"
                className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
              />
            </label>
          </div>
          {formError && <p role="alert" className="text-xs text-crit">{formError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm">
              <Plus className="size-4" />
              创建跟进任务
            </Button>
            {linkedReport && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  go("careerCopilot", {
                    view: "match",
                    reportId: linkedReport.id,
                    jobId: linkedReport.jobId,
                    resumeId: linkedReport.resumeId,
                  })
                }
              >
                返回匹配报告
              </Button>
            )}
          </div>
        </form>

        <div className="mt-5 space-y-3 border-t border-line pt-4">
          {!sortedTasks.length && (
            <p className="rounded-md border border-dashed border-line py-8 text-center text-sm text-dim">
              还没有投递跟进任务。可从匹配报告创建，或使用上方表单手动新增。
            </p>
          )}
          {sortedTasks.map(task => {
            const job = resolveJob(task.jobId);
            const report = task.reportId
              ? reports.find(item => item.id === task.reportId) ?? null
              : null;
            const dateState = taskDateState(task);
            const isEditing = editingId === task.id;
            return (
              <article
                key={task.id}
                id={`followup-${task.id}`}
                className={cn(
                  "rounded-md border p-3 transition-colors",
                  highlightTaskId === task.id ? "border-live/50 bg-live/5" : "border-line",
                  task.done && "opacity-65",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className={cn("break-all text-sm font-bold text-slate-100", task.done && "line-through")}>
                        {task.title}
                      </h3>
                      <Tag tone={task.done ? "safe" : dateState === "overdue" ? "crit" : "live"}>
                        {task.done ? "已完成" : dateState === "overdue" ? "已逾期" : "待跟进"}
                      </Tag>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-dim">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="size-3.5" />
                        下次跟进 {task.dueDate || "未设置"}
                      </span>
                      {task.reportId && <span>reportId {task.reportId}</span>}
                      {task.jobId && <span>jobId {task.jobId}</span>}
                    </p>
                    {task.note && <p className="mt-1 text-xs leading-5 text-slate-300">{task.note}</p>}
                    {(task.jobId || task.reportId) && (
                      <p className="mt-1 text-[11px] leading-4 text-dim">
                        {task.jobId && !job && "岗位记录不在本地缓存中。"}
                        {task.reportId && !report && "匹配报告记录不存在。"}
                        {task.jobId && job && `岗位：${job.company} · ${job.title}。`}
                        {task.reportId && report && `报告：${report.jobSnapshot.company} · ${report.jobSnapshot.title}。`}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button size="sm" variant={task.done ? "secondary" : "outline"} onClick={() => toggleDone(task)}>
                      <Check className="size-4" />
                      {task.done ? "已完成" : "标记完成"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => startEdit(task)} aria-label={`编辑 ${task.title}`}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => removeTask(task)} aria-label={`删除 ${task.title}`}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>

                {(job || report) && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {job && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => go("jobs", { jobId: task.jobId, returnTo: "actions" })}
                      >
                        查看岗位 <ArrowUpRight className="size-3.5" />
                      </Button>
                    )}
                    {report && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          go("careerCopilot", {
                            view: "match",
                            reportId: report.id,
                            jobId: report.jobId,
                            resumeId: report.resumeId,
                          })
                        }
                      >
                        查看匹配报告 <ArrowUpRight className="size-3.5" />
                      </Button>
                    )}
                  </div>
                )}

                {isEditing && (
                  <div className="mt-3 grid gap-2 border-t border-line pt-3">
                    <label className="flex flex-col gap-1 text-xs text-dim">
                      <span>事项内容</span>
                      <input
                        value={editDraft.title}
                        onChange={event => setEditDraft(prev => ({ ...prev, title: event.target.value }))}
                        className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
                      />
                    </label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 text-xs text-dim">
                        <span>下次跟进日期</span>
                        <input
                          type="date"
                          value={editDraft.dueDate}
                          onChange={event => setEditDraft(prev => ({ ...prev, dueDate: event.target.value }))}
                          className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-dim">
                        <span>备注</span>
                        <input
                          value={editDraft.note}
                          onChange={event => setEditDraft(prev => ({ ...prev, note: event.target.value }))}
                          className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
                        />
                      </label>
                    </div>
                    {editError && <p role="alert" className="text-xs text-crit">{editError}</p>}
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => saveEdit(task)}>保存修改</Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>取消</Button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <div className="mb-3 flex items-center gap-2">
        <StatusDot tone="live" />
        <h2 className="text-lg font-bold text-slate-100">阶段待办</h2>
        <Tag tone="dim">原有功能保留</Tag>
      </div>

      {/* 进度条 */}
      <div className="panel-card mb-5 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="label-tech flex items-center gap-2">
            <StatusDot tone="live" />
            PROGRESS · 完成度
          </div>
          <div className="font-mono text-sm tabular-nums text-live">
            {doneCount}/{total} · {pct}%
          </div>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
          <div
            className="h-full rounded-full bg-live transition-[width] duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        {doneCount > 0 && (
          <button
            type="button"
            onClick={() => setChecked({})}
            className="mt-3 cursor-pointer font-mono text-[11px] tracking-wider text-dim underline-offset-4 transition-colors hover:text-crit hover:underline"
          >
            重置全部勾选
          </button>
        )}
      </div>

      <div className="space-y-4">
        {ACTION_PHASES.map((phase) => {
          const phaseDone = phase.items.filter((i) => checked[i.id]).length;
          return (
            <section key={phase.phase} className="panel-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel2/60 px-4 py-3">
                <div className="flex items-center gap-3">
                  <StatusDot tone={phaseTone[phase.tone]} />
                  <span className="text-[15px] font-bold text-slate-100">{phase.phase}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Tag tone={phaseTone[phase.tone]}>{phase.range}</Tag>
                  <Tag tone="dim">
                    {phaseDone}/{phase.items.length}
                  </Tag>
                </div>
              </div>
              <div className="divide-y divide-line/60 px-1">
                {phase.items.map((item) => (
                  <RadarCheckbox
                    key={item.id}
                    checked={!!checked[item.id]}
                    onChange={(v) => setChecked((prev) => ({ ...prev, [item.id]: v }))}
                    label={item.text}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
