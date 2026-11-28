import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Pencil,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocalDataBanner, StorageWarning } from "./FlowUi";
import { parseReturnTo, useRouteParams } from "@/features/career-flow/navigation";
import { usePersistentCollection } from "@/features/career-flow/storage";
import { validateReport, REPORT_STORAGE_KEY } from "@/features/career-flow/reports";
import {
  FOLLOWUP_STORAGE_KEY,
  buildFollowUpPrefill,
  createFollowUpTask,
  isValidDateString,
  updateFollowUpTask,
  validateFollowUpInput,
  validateFollowUpTask,
} from "@/features/career-flow/followups";
import type { FollowUpTask, GoToSection } from "@/features/career-flow/types";
import { cn } from "@/lib/utils";

function localToday(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function TaskCard({
  task,
  highlighted,
  today,
  onToggle,
  onSave,
  onDelete,
  go,
  returnTo,
}: {
  task: FollowUpTask;
  highlighted: boolean;
  today: string;
  onToggle: () => void;
  onSave: (patch: Pick<FollowUpTask, "title" | "notes" | "dueDate">) => boolean;
  onDelete: () => void;
  go: GoToSection;
  returnTo: string;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [dueDate, setDueDate] = useState(task.dueDate);
  const [error, setError] = useState("");
  const overdue = !task.done && task.dueDate < today;

  function save() {
    if (!title.trim()) {
      setError("跟进事项不能为空。");
      return;
    }
    if (!isValidDateString(dueDate)) {
      setError("日期无效，请选择真实存在的日期。");
      return;
    }
    const ok = onSave({ title: title.trim(), notes: notes.trim(), dueDate });
    if (ok) {
      setError("");
      setEditing(false);
    } else {
      setError("修改仅保留在当前页面，未能写入浏览器本地存储。");
    }
  }

  return (
    <article
      id={`follow-up-${task.id}`}
      data-task-id={task.id}
      className={cn(
        "rounded-lg border bg-white/55 p-3 sm:p-4",
        highlighted ? "border-live ring-1 ring-live/30" : "border-line",
        task.done && "opacity-70",
      )}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={task.done}
          onChange={onToggle}
          aria-label={`完成跟进：${task.title}`}
          className="mt-1.5 size-4 shrink-0 accent-emerald-600"
        />
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="space-y-2">
              <Input value={title} onChange={event => setTitle(event.target.value)} aria-label="编辑跟进事项" className="h-10 bg-white" />
              <label className="block text-xs text-dim">
                下次跟进日期
                <input type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900" />
              </label>
              <textarea value={notes} onChange={event => setNotes(event.target.value)} aria-label="编辑跟进备注" rows={3} className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm text-slate-900" />
              {error && <p role="alert" className="text-xs text-crit">{error}</p>}
              <div className="flex gap-2">
                <Button type="button" size="sm" onClick={save}>保存</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => { setEditing(false); setError(""); }}>取消</Button>
              </div>
            </div>
          ) : (
            <>
              <h3 className={cn("break-words text-sm font-semibold text-slate-100", task.done && "line-through")}>{task.title}</h3>
              <p className="mt-1 whitespace-pre-line break-words text-xs leading-5 text-dim">{task.notes || "无备注"}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className={cn("inline-flex items-center gap-1 rounded px-2 py-1", overdue ? "bg-red-50 text-crit" : "bg-white/70 text-dim")}>
                  <CalendarDays className="size-3.5" />
                  {overdue ? "已逾期 · " : "下次跟进 · "}{task.dueDate}
                </span>
                <span className="font-mono text-[10px] text-dim">reportId: {task.reportId}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => go("jobs", { jobId: task.jobId, returnTo: returnTo || undefined })} className="min-h-9">
                  <ExternalLink className="size-3.5" />查看岗位
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => go("careerCopilot", { reportId: task.reportId, returnTo: returnTo || undefined })} className="min-h-9">
                  <ClipboardList className="size-3.5" />匹配报告
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)} className="min-h-9">
                  <Pencil className="size-3.5" />编辑
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={onDelete} className="min-h-9 text-crit hover:text-crit">
                  <Trash2 className="size-3.5" />删除
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export default function FollowUpTasks({ go }: { go: GoToSection }) {
  const params = useRouteParams();
  const jobId = params.get("jobId") || "";
  const resumeId = params.get("resumeId") || "";
  const reportId = params.get("reportId") || "";
  const returnTo = params.get("returnTo") || "";
  const returnRoute = parseReturnTo(returnTo, ["targetCompanies"]);
  const hasDeepLink = Boolean(jobId || resumeId || reportId);
  const today = localToday();

  const reportStore = usePersistentCollection(REPORT_STORAGE_KEY, "reports", validateReport);
  const taskStore = usePersistentCollection(FOLLOWUP_STORAGE_KEY, "tasks", validateFollowUpTask);

  const report = reportId ? reportStore.items.find(item => item.reportId === reportId) || null : null;
  const existingTask = reportId ? taskStore.items.find(task => task.reportId === reportId) : undefined;
  const prefill = useMemo(() => report ? buildFollowUpPrefill(report) : null, [report]);

  const [title, setTitle] = useState(prefill?.title || "");
  const [notes, setNotes] = useState(prefill?.notes || "");
  const [dueDate, setDueDate] = useState(prefill?.dueDate || "");
  const [formError, setFormError] = useState("");
  const [createdTaskId, setCreatedTaskId] = useState("");
  const [createdPersisted, setCreatedPersisted] = useState(false);
  const [showForm, setShowForm] = useState(Boolean(prefill && !existingTask));

  const missing: string[] = [];
  if (hasDeepLink) {
    if (!jobId) missing.push("jobId");
    if (!resumeId) missing.push("resumeId");
    if (!reportId) missing.push("reportId");
  }
  const mismatch = report && (report.jobId !== jobId || report.resumeId !== resumeId);
  const reportMissing = Boolean(reportId) && !report;

  const sortedTasks = useMemo(() => [...taskStore.items].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt);
  }), [taskStore.items]);

  function submit() {
    if (!report || !prefill) return;
    const input = { jobId, resumeId, reportId, title, notes, dueDate };
    const validation = validateFollowUpInput(input, {
      reports: reportStore.items,
      tasks: taskStore.items,
      today,
    });
    if (!validation.ok) {
      setFormError(validation.message || "无法创建跟进任务。");
      return;
    }
    const task = createFollowUpTask(input);
    const saved = taskStore.update(current => current.some(item => item.reportId === reportId)
      ? current
      : [task, ...current]);
    setCreatedTaskId(task.id);
    setCreatedPersisted(saved);
    setShowForm(false);
    setFormError(saved ? "" : "任务仅保留在当前页面，未能写入浏览器本地存储，刷新后可能丢失。");
    window.setTimeout(() => {
      document.getElementById(`follow-up-${task.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  function toggle(task: FollowUpTask) {
    const now = new Date().toISOString();
    taskStore.update(current => current.map(item =>
      item.id === task.id ? updateFollowUpTask(item, { done: !item.done }, now) : item,
    ));
  }

  function saveTask(task: FollowUpTask, patch: Pick<FollowUpTask, "title" | "notes" | "dueDate">): boolean {
    if (!task.reportId) return false;
    const now = new Date().toISOString();
    const updated = updateFollowUpTask(task, patch, now);
    return taskStore.update(current => current.map(item => item.id === task.id ? updated : item));
  }

  function remove(task: FollowUpTask) {
    taskStore.update(current => current.filter(item => item.id !== task.id));
    if (createdTaskId === task.id) setCreatedTaskId("");
  }

  return (
    <section className="mb-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-100"><CheckCircle2 className="size-5 text-live" />投递跟进任务</h2>
          <p className="mt-1 text-xs leading-5 text-dim">
            这里只管理跟进事项、完成状态、备注和提醒日期；投递状态仍在机会检索的岗位库中维护。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => go("careerCopilot", reportId ? { reportId, returnTo: returnTo || undefined } : { view: "match" })}>
            查看匹配报告<ArrowRight className="size-4" />
          </Button>
          {returnRoute && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => go(returnRoute.section, Object.fromEntries(returnRoute.params.entries()))}
            >
              返回目标名单
            </Button>
          )}
        </div>
      </div>

      <LocalDataBanner />
      <StorageWarning status={reportStore.status} dropped={reportStore.dropped} onRepair={reportStore.repair} onReset={reportStore.reset} />
      <StorageWarning status={taskStore.status} dropped={taskStore.dropped} writeError={taskStore.writeError} onRepair={taskStore.repair} onReset={taskStore.reset} />

      {hasDeepLink && (missing.length > 0 || reportMissing || mismatch) && (
        <div role="alert" className="mb-4 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          <p className="flex items-center gap-2 font-bold"><AlertCircle className="size-4" />无法创建关联跟进</p>
          {missing.length > 0 && <p className="mt-1 text-xs">缺少关联参数：{missing.join("、")}。</p>}
          {reportMissing && <p className="mt-1 text-xs">reportId 对应的报告不存在或已被清理，不能用其他报告替代。</p>}
          {mismatch && <p className="mt-1 text-xs">jobId、resumeId 与报告快照不一致，请从报告页重新进入。</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => go("careerCopilot", { view: "match" })}>返回匹配报告</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => go("jobs")}>返回机会检索</Button>
          </div>
        </div>
      )}

      {report && !mismatch && missing.length === 0 && existingTask && !showForm && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">这份报告已经创建过跟进任务，不能重复创建。</p>
          <p className="mt-1 text-xs">可在下方查看、编辑或勾选完成；如需新的跟进节奏，请直接修改原任务的日期和备注。</p>
          <Button type="button" size="sm" variant="outline" className="mt-2 border-amber-300 bg-white" onClick={() => document.getElementById(`follow-up-${existingTask.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
            定位已有任务
          </Button>
        </div>
      )}

      {report && !mismatch && missing.length === 0 && showForm && !existingTask && (
        <section className="mb-5 rounded-xl border border-live/30 bg-panel2/50 p-4 sm:p-5" aria-label="创建投递跟进表单">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-100">预填跟进事项</h3>
              <p className="mt-1 text-xs text-dim">
                {report.jobSnapshot.company} · {report.jobSnapshot.title} / {report.resumeSnapshot.name}
              </p>
            </div>
            <span className="font-mono text-[11px] text-dim">{reportId}</span>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_220px]">
            <label className="text-xs text-dim">
              跟进事项（必填）
              <Input value={title} onChange={event => setTitle(event.target.value)} aria-label="跟进事项内容" className="mt-1 h-11 bg-white" />
            </label>
            <label className="text-xs text-dim">
              下次跟进日期（必填）
              <input
                type="date"
                value={dueDate}
                onChange={event => setDueDate(event.target.value)}
                aria-label="下次跟进日期"
                className="mt-1 h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900"
              />
            </label>
          </div>
          <label className="mt-3 block text-xs text-dim">
            备注
            <textarea value={notes} onChange={event => setNotes(event.target.value)} aria-label="跟进备注" rows={3} className="mt-1 w-full resize-y rounded-md border border-input bg-white px-3 py-2 text-sm leading-6 text-slate-900" />
          </label>
          {formError && <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-xs text-crit">{formError}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" onClick={submit} className="min-h-11">创建跟进任务</Button>
            <Button type="button" variant="ghost" onClick={() => go("careerCopilot", { reportId, returnTo: returnTo || undefined })} className="min-h-11">返回报告</Button>
          </div>
        </section>
      )}

      {createdTaskId && (
        <p role={createdPersisted ? "status" : "alert"} className={cn(
          "mb-4 rounded-md border px-3 py-2 text-sm",
          createdPersisted ? "border-safe/30 bg-safe/10 text-safe" : "border-amber-300 bg-amber-50 text-amber-900",
        )}>
          {createdPersisted
            ? "跟进任务已创建并保存在当前浏览器。可在下方继续编辑日期、内容和备注。"
            : "跟进任务仅在当前页面创建，未能写入浏览器本地存储；刷新后可能丢失。请检查存储权限或空间后重试。"}
        </p>
      )}

      <div className="space-y-3">
        {sortedTasks.map(task => (
          <TaskCard
            key={task.id}
            task={task}
            highlighted={task.id === createdTaskId || task.id === existingTask?.id}
            today={today}
            onToggle={() => toggle(task)}
            onSave={patch => saveTask(task, patch)}
            onDelete={() => remove(task)}
            go={go}
            returnTo={returnTo}
          />
        ))}
      </div>

      {!sortedTasks.length && (
        <div className="rounded-xl border border-dashed border-line py-10 text-center">
          <ClipboardList className="mx-auto mb-2 size-7 text-dim" />
          <p className="text-sm text-slate-300">还没有关联报告的跟进任务</p>
          <p className="mt-1 text-xs text-dim">从匹配报告点击“创建投递跟进”，即可携带 jobId、resumeId 和 reportId 预填。</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => go("careerCopilot", { view: "match" })}>
            前往匹配报告
          </Button>
        </div>
      )}
    </section>
  );
}
