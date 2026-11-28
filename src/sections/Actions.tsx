import { useMemo, useState } from "react";
import { ArrowLeft, BriefcaseBusiness, CalendarDays, FileText, Plus, Save } from "lucide-react";
import { RadarCheckbox } from "@/components/RadarCheckbox";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ACTION_PHASES } from "@/data/content";
import { buildHash } from "@/features/career-flow/hashRoute";
import {
  createFollowUp,
  EMPTY_FOLLOW_UP_STATE,
  findDuplicateFollowUp,
  FOLLOW_UPS_KEY,
  followUpDraftFromReport,
  normalizeFollowUpState,
  updateFollowUp,
  type FollowUpDraft,
} from "@/features/career-flow/followUps";
import { EMPTY_REPORT_STATE, normalizeReportState, REPORT_STORAGE_KEY } from "@/features/career-flow/reports";
import { readVersioned, usePersistentState } from "@/features/career-flow/storage";
import type { FollowUpTask, SectionRoute } from "@/features/career-flow/types";

const STORAGE_KEY = "ops-checklist-v1";

function loadChecked(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  } catch {
    return {};
  }
}

const phaseTone = { live: "live", warn: "warn", safe: "safe" } as const;

export default function Actions(props: { go: (id: string) => void; route: SectionRoute }) {
  // 路由变化重建预填上下文；原清单已同步持久化，不会因重建丢失。
  return <ActionsContent key={props.route.raw} {...props} />;
}

function ActionsContent({ go, route }: { go: (id: string) => void; route: SectionRoute }) {
  const [checked, setChecked] = useState<Record<string, boolean>>(loadChecked);
  const [followUps, setFollowUps, storageWarning] = usePersistentState(FOLLOW_UPS_KEY, 1, EMPTY_FOLLOW_UP_STATE, normalizeFollowUpState);
  const [checklistWarning, setChecklistWarning] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"success" | "warning">("success");
  const reportRead = readVersioned(REPORT_STORAGE_KEY, 1, EMPTY_REPORT_STATE, normalizeReportState);
  const reports = reportRead.value.reports;
  const linkedReportId = route.params.get("reportId");
  const wantsFollowUp = route.params.get("create") === "followup" || route.params.has("reportId");
  const linkedReport = reports.find(report => report.id === linkedReportId);
  const routeJobId = route.params.get("jobId");
  const routeResumeId = route.params.get("resumeId");
  const associationError = linkedReport && ((routeJobId !== null && routeJobId !== linkedReport.jobId) || (routeResumeId !== null && routeResumeId !== linkedReport.resumeId))
    ? "URL 中的 jobId／resumeId 与报告快照不一致。为避免创建错误关联，请返回报告重新创建跟进。"
    : "";
  const [draft, setDraft] = useState<FollowUpDraft | null>(() => linkedReport && !associationError ? followUpDraftFromReport(linkedReport) : null);
  const duplicate = draft ? findDuplicateFollowUp(followUps.tasks, draft) : undefined;

  function persistChecked(next: Record<string, boolean>) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setChecklistWarning("");
    } catch {
      setChecklistWarning("原清单勾选状态无法写入浏览器存储。");
    }
    setChecked(next);
  }

  const total = useMemo(() => ACTION_PHASES.reduce((n, p) => n + p.items.length, 0), []);
  const doneCount = useMemo(
    () => ACTION_PHASES.reduce((n, p) => n + p.items.filter(i => checked[i.id]).length, 0),
    [checked],
  );
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  function saveNewFollowUp() {
    if (!draft) return;
    const result = createFollowUp(followUps, draft, new Date().toISOString());
    if (result.error) {
      setFormError(result.error);
      return;
    }
    if (!result.task) return;
    const write = setFollowUps(result.state);
    setNoticeTone(write.warning ? "warning" : "success");
    setNotice(write.warning
      ? "跟进任务已创建到当前会话，但未能持久保存；刷新或关闭后会丢失。"
      : "投递跟进已保存在当前浏览器。可继续编辑内容、日期、备注或完成状态。");
    go(buildHash("actions", { taskId: result.task.id }));
  }

  function saveTask(taskId: string, patch: Partial<Pick<FollowUpTask, "title" | "dueDate" | "notes" | "completed">>): string {
    const result = updateFollowUp(followUps, taskId, patch, new Date().toISOString());
    if (result.error) return result.error;
    return setFollowUps(result.state).warning;
  }

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="OPS // 作战序列"
        title="行动待办"
        desc="静态作战清单与岗位跟进均只保存在这台设备的浏览器里，不跨设备同步。岗位投递状态仍由岗位模块维护。"
      />

      {(storageWarning || checklistWarning || reportRead.warning) && <p role="alert" className="mb-4 rounded-md border border-warn/40 bg-warn/10 p-3 text-sm text-warn">{storageWarning || checklistWarning || reportRead.warning}</p>}
      {notice && <p role="status" className={`mb-4 rounded-md border p-3 text-sm ${noticeTone === "warning" ? "border-warn/40 bg-warn/10 text-warn" : "border-safe/30 bg-safe/10 text-safe"}`}>{notice}</p>}

      {wantsFollowUp && (!linkedReport || associationError) && (
        <div role="alert" data-testid="followup-association-error" className="panel-card mb-5 border-crit/30 p-4 text-sm text-crit">
          <strong>{associationError || `无法预填跟进：${linkedReportId ? `找不到或已隔离损坏报告 ${linkedReportId}` : "缺少 reportId"}。`}</strong>
          <p className="mt-1 text-xs leading-5">请返回匹配报告重新创建，或从岗位检索重新开始。已有任务和原清单不受影响。</p>
          <div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={() => go("#careerCopilot")}>去求职助手</Button><Button type="button" variant="outline" size="sm" onClick={() => go("#jobs")}>去岗位检索</Button></div>
        </div>
      )}

      {linkedReport && draft && (
        <section data-testid="followup-create-form" className="panel-card mb-6 border-live/30 p-4 sm:p-5">
          <Tag tone="live">从匹配报告创建</Tag>
          <h3 className="mt-2 text-lg font-bold text-slate-100">创建投递跟进</h3>
          <p className="mt-1 break-all text-xs leading-5 text-dim">{linkedReport.jobSnapshot.job.company} · {linkedReport.jobSnapshot.job.title}<br />报告 {linkedReport.id} · 简历 {linkedReport.resumeId}</p>
          {duplicate && <p role="alert" className="mt-3 rounded-md border border-warn/30 bg-warn/10 p-3 text-xs leading-5 text-warn">已存在同一岗位、简历和报告的未完成任务（{duplicate.dueDate}）。再次保存不会重复创建；请在下方原任务中编辑。</p>}
          {formError && <p role="alert" className="mt-3 rounded-md border border-crit/30 bg-crit/10 p-3 text-xs leading-5 text-crit">{formError}</p>}
          <label className="mt-4 block text-xs text-dim">跟进事项（必填）<Textarea aria-label="新跟进事项" data-testid="followup-title" value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} className="mt-1 min-h-20 bg-white text-sm" /></label>
          <label className="mt-3 block text-xs text-dim">下次跟进日期（必填）<Input type="date" aria-label="新跟进日期" data-testid="followup-due-date" value={draft.dueDate} onChange={event => setDraft({ ...draft, dueDate: event.target.value })} className="mt-1 bg-white" /></label>
          <label className="mt-3 block text-xs text-dim">备注<Textarea aria-label="新跟进备注" data-testid="followup-notes" value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} className="mt-1 min-h-24 bg-white text-sm" /></label>
          <div className="mt-4 flex flex-wrap gap-2"><Button type="button" data-testid="save-followup" onClick={saveNewFollowUp} className="min-h-11"><Plus />保存跟进任务</Button><Button type="button" variant="outline" onClick={() => go(buildHash("careerCopilot", { reportId: linkedReport.id }))} className="min-h-11"><ArrowLeft />返回报告</Button></div>
        </section>
      )}

      <section className="mb-7" aria-labelledby="followup-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><div className="label-tech">FOLLOW UP · 岗位跟进</div><h3 id="followup-heading" className="mt-1 text-lg font-bold text-slate-100">下次行动与提醒日期</h3></div><Tag tone="dim">{followUps.tasks.length} 条本地任务</Tag></div>
        <div className="space-y-3">
          {followUps.tasks.map(task => <FollowUpCard key={task.id} task={task} highlighted={route.params.get("taskId") === task.id} reportExists={reports.some(report => report.id === task.reportId)} onSave={patch => saveTask(task.id, patch)} go={go} />)}
        </div>
        {!followUps.tasks.length && !linkedReport && <div className="panel-card border-dashed px-5 py-10 text-center text-sm text-dim">还没有岗位跟进。请在匹配报告中选择“创建投递跟进”。<br /><Button type="button" variant="link" onClick={() => go("#jobs")}>先去岗位检索</Button></div>}
      </section>

      <div className="panel-card mb-5 p-4">
        <div className="flex items-center justify-between gap-3"><div className="label-tech flex items-center gap-2"><StatusDot tone="live" />原作战清单 · 完成度</div><div className="font-mono text-sm tabular-nums text-live">{doneCount}/{total} · {pct}%</div></div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-live transition-[width] duration-500" style={{ width: `${pct}%` }} /></div>
        {doneCount > 0 && <button type="button" onClick={() => persistChecked({})} className="mt-3 min-h-9 cursor-pointer font-mono text-[11px] tracking-wider text-dim underline-offset-4 transition-colors hover:text-crit hover:underline">重置全部勾选</button>}
      </div>

      <div className="space-y-4">
        {ACTION_PHASES.map(phase => {
          const phaseDone = phase.items.filter(i => checked[i.id]).length;
          return (
            <section key={phase.phase} className="panel-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel2/60 px-4 py-3"><div className="flex items-center gap-3"><StatusDot tone={phaseTone[phase.tone]} /><span className="text-[15px] font-bold text-slate-100">{phase.phase}</span></div><div className="flex items-center gap-2"><Tag tone={phaseTone[phase.tone]}>{phase.range}</Tag><Tag tone="dim">{phaseDone}/{phase.items.length}</Tag></div></div>
              <div className="divide-y divide-line/60 px-1">{phase.items.map(item => <RadarCheckbox key={item.id} checked={!!checked[item.id]} onChange={value => persistChecked({ ...checked, [item.id]: value })} label={item.text} />)}</div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function FollowUpCard({ task, highlighted, reportExists, onSave, go }: {
  task: FollowUpTask;
  highlighted: boolean;
  reportExists: boolean;
  onSave: (patch: Partial<Pick<FollowUpTask, "title" | "dueDate" | "notes" | "completed">>) => string;
  go: (id: string) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [dueDate, setDueDate] = useState(task.dueDate);
  const [notes, setNotes] = useState(task.notes);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const actionHash = buildHash("actions", { taskId: task.id });

  function save() {
    const message = onSave({ title, dueDate, notes });
    setError(message);
    setSaved(!message);
  }

  function toggleCompleted() {
    const message = onSave({ completed: !task.completed });
    setError(message);
    setSaved(!message);
  }

  return (
    <article id={`task-${task.id}`} data-testid={`followup-task-${task.id}`} className={`panel-card p-4 sm:p-5 ${highlighted ? "border-live" : ""} ${task.completed ? "opacity-65" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><Tag tone={task.completed ? "safe" : "live"}>{task.completed ? "已完成" : "待跟进"}</Tag><span className="break-all font-mono text-[10px] text-dim">{task.reportId}</span></div>
      <label className="mt-3 block text-xs text-dim">事项内容<Input aria-label={`跟进事项 ${task.id}`} value={title} onChange={event => { setTitle(event.target.value); setSaved(false); }} className="mt-1 h-auto min-h-11 bg-white py-2" /></label>
      <label className="mt-3 block text-xs text-dim">下次跟进日期<Input type="date" aria-label={`跟进日期 ${task.id}`} value={dueDate} onChange={event => { setDueDate(event.target.value); setSaved(false); }} className="mt-1 bg-white" /></label>
      <label className="mt-3 block text-xs text-dim">备注<Textarea aria-label={`跟进备注 ${task.id}`} value={notes} onChange={event => { setNotes(event.target.value); setSaved(false); }} className="mt-1 min-h-20 bg-white text-sm" /></label>
      {error && <p role="alert" className="mt-2 text-xs text-crit">{error}</p>}
      {saved && <p role="status" className="mt-2 text-xs text-safe">已保存到当前浏览器。</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" size="sm" data-testid={`save-followup-${task.id}`} onClick={save} className="min-h-10"><Save />保存修改</Button>
        <Button type="button" size="sm" variant="outline" data-testid={`complete-followup-${task.id}`} onClick={toggleCompleted} className="min-h-10"><CalendarDays />{task.completed ? "恢复待跟进" : "标记完成"}</Button>
        <Button type="button" size="sm" variant="outline" data-testid={`task-job-${task.id}`} onClick={() => go(buildHash("jobs", { jobId: task.jobId, returnTo: actionHash }))} className="min-h-10"><BriefcaseBusiness />对应岗位</Button>
        <Button type="button" size="sm" variant="outline" data-testid={`task-report-${task.id}`} onClick={() => go(buildHash("careerCopilot", { reportId: task.reportId, returnTo: actionHash }))} className="min-h-10"><FileText />匹配报告</Button>
      </div>
      {!reportExists && <p role="alert" className="mt-3 rounded-md border border-warn/30 bg-warn/10 p-2 text-xs text-warn">关联报告在此浏览器中不存在或已损坏；任务内容仍可编辑，回跳报告时会提供返回路径。</p>}
    </article>
  );
}
