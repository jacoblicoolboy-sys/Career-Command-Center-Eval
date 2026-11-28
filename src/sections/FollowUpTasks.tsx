import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Link2,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tag } from "@/components/chrome";
import type { FollowUpTask, MatchReport } from "@contracts/careerFlow";
import {
  createFollowUpTask,
  defaultFollowUpDate,
  followUpDraft,
  isValidDueDate,
  loadFollowUps,
  loadReports,
  saveFollowUps,
} from "@/lib/careerFlowStore";
import type { SectionProps } from "./types";

interface TaskEditorProps {
  task: FollowUpTask;
  report?: MatchReport;
  highlighted: boolean;
  onToggle: (task: FollowUpTask, completed: boolean) => void;
  onSave: (task: FollowUpTask, patch: { title: string; notes: string; dueDate: string }) => string | null;
  onGoJob: (jobId: string) => void;
  onGoReport: (reportId: string) => void;
}

function TaskEditor({ task, report, highlighted, onToggle, onSave, onGoJob, onGoReport }: TaskEditorProps) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [dueDate, setDueDate] = useState(isValidDueDate(task.dueDate) ? task.dueDate : "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const detailsRef = useRef<HTMLDetailsElement | null>(null);

  useEffect(() => {
    if (highlighted && detailsRef.current) detailsRef.current.open = true;
  }, [highlighted]);

  function save() {
    const message = onSave(task, { title, notes, dueDate });
    if (message) {
      setError(message);
      setSaved("");
    } else {
      setError("");
      setSaved("任务修改已保存到当前浏览器。");
    }
  }

  return (
    <article
      id={`followup-${task.id}`}
      className={`rounded-lg border p-4 transition-colors ${highlighted ? "border-live/60 bg-live/5" : "border-line bg-panel2/40"}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <input
            type="checkbox"
            checked={task.completed}
            onChange={event => onToggle(task, event.target.checked)}
            aria-label={`完成任务：${task.title}`}
            className="mt-1 size-4 shrink-0 accent-cyan-600"
          />
          <div className="min-w-0">
            <h4 className={`break-all text-sm font-semibold leading-6 ${task.completed ? "text-dim line-through" : "text-slate-100"}`}>{task.title}</h4>
            <p className="mt-1 text-xs leading-5 text-dim">
              {report ? `${report.job.company} · ${report.job.title}` : `岗位 ID：${task.jobId}`}
              {" · "}下次跟进：{isValidDueDate(task.dueDate) ? task.dueDate : "日期无效，请编辑"}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="link" size="sm" className="h-auto min-h-7 px-0 text-xs" onClick={() => onGoJob(task.jobId)}><Link2 className="size-3" />岗位详情</Button>
              <Button variant="link" size="sm" className="h-auto min-h-7 px-0 text-xs" onClick={() => onGoReport(task.reportId)}><ClipboardCheck className="size-3" />匹配报告</Button>
            </div>
          </div>
        </div>
        <Tag tone={task.completed ? "safe" : "warn"}>{task.completed ? "已完成" : "待跟进"}</Tag>
      </div>

      <details ref={detailsRef} className="mt-3 border-t border-line/60 pt-3">
        <summary className="cursor-pointer text-xs font-medium text-live">查看详情、备注与提醒设置</summary>
        <div className="mt-4 grid gap-3">
          <label className="text-xs text-dim">
            事项内容（必填）
            <Input value={title} onChange={event => { setTitle(event.target.value); setSaved(""); }} className="mt-1 h-10 bg-white" aria-label={`编辑跟进事项 ${task.id}`} />
          </label>
          <label className="text-xs text-dim">
            下次跟进／提醒日期（必填）
            <Input type="date" value={dueDate} onChange={event => { setDueDate(event.target.value); setSaved(""); }} className="mt-1 h-10 bg-white" aria-label={`编辑跟进日期 ${task.id}`} />
          </label>
          <label className="text-xs text-dim">
            备注
            <textarea value={notes} onChange={event => { setNotes(event.target.value); setSaved(""); }} rows={3} className="mt-1 w-full resize-y rounded-md border border-line bg-white px-3 py-2 text-sm leading-6 text-slate-800" aria-label={`编辑跟进备注 ${task.id}`} />
          </label>
          {error && <p role="alert" className="text-xs text-crit">{error}</p>}
          {saved && <p role="status" className="text-xs text-safe">{saved}</p>}
          <div>
            <Button size="sm" variant="outline" onClick={save}><Save className="size-4" />保存任务修改</Button>
          </div>
          <p className="text-[11px] leading-5 text-dim">任务只保存跟进内容、完成状态和提醒日期。投递状态仍由“机会检索 → 我的岗位库”维护，这里不会复制或修改它。</p>
        </div>
      </details>
    </article>
  );
}

export default function FollowUpTasks({ go, params }: SectionProps) {
  const initial = useState(() => ({ reports: loadReports(), tasks: loadFollowUps() }))[0];
  const [reports] = useState<MatchReport[]>(initial.reports.items);
  const [tasks, setTasks] = useState<FollowUpTask[]>(initial.tasks.items);
  const [storageWarning, setStorageWarning] = useState([initial.reports.warning, initial.tasks.warning].filter(Boolean).join(" "));
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [highlightTaskId, setHighlightTaskId] = useState(params.get("taskId") || "");
  const highlightRef = useRef(false);

  const reportId = params.get("reportId");
  const jobId = params.get("jobId");
  const resumeId = params.get("resumeId");
  const hasCreateContext = ["reportId", "jobId", "resumeId"].some(key => params.has(key));
  const report = reports.find(item => item.id === reportId);
  const duplicate = tasks.find(task => task.reportId === reportId);
  const initialDraft = useMemo(() => report ? followUpDraft(report) : {
    title: "",
    notes: "",
    dueDate: defaultFollowUpDate(),
  }, [report]);
  const [draftTitle, setDraftTitle] = useState(initialDraft.title);
  const [draftNotes, setDraftNotes] = useState(initialDraft.notes);
  const [draftDueDate, setDraftDueDate] = useState(initialDraft.dueDate);

  const contextError = (() => {
    if (!hasCreateContext || (!reportId && !jobId && !resumeId)) return "";
    if (!reportId) return "创建跟进缺少 reportId。请从匹配报告重新进入；现有待办仍可在下方查看。";
    if (!report) return "找不到 reportId 对应的匹配报告，不能创建新的关联待办。请返回求职助手查看历史报告，或重新生成报告。";
    if (!jobId || !resumeId) return "创建跟进需要同时携带 jobId、resumeId 和 reportId；当前参数不完整，未创建任务。";
    if (jobId !== report.jobId || resumeId !== report.resumeId) return "链接中的岗位或简历与报告快照不一致，未创建任务。请从该报告的“创建投递跟进”入口重新进入。";
    return "";
  })();

  useEffect(() => {
    if (!highlightTaskId || highlightRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`followup-${highlightTaskId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      highlightRef.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [highlightTaskId, tasks]);

  function persist(next: FollowUpTask[]) {
    setTasks(next);
    const result = saveFollowUps(next);
    if (!result.ok) setStorageWarning(result.warning || "待办保存失败，请检查浏览器存储权限。");
    else setStorageWarning("");
  }

  function submit() {
    if (!report) {
      setError("关联报告不存在，无法创建跟进。");
      return;
    }
    const result = createFollowUpTask(tasks, report, {
      title: draftTitle,
      notes: draftNotes,
      dueDate: draftDueDate,
    });
    if (!result.ok) {
      if (result.code === "duplicate") {
        highlightRef.current = false;
        setError("该报告已经创建过跟进任务，本次未重复创建。已为你定位现有任务。");
        setHighlightTaskId(result.existing.id);
        window.setTimeout(() => document.getElementById(`followup-${result.existing.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
      } else {
        setError(result.message);
      }
      setNotice("");
      return;
    }
    setError("");
    setNotice("跟进待办已创建并保存在当前浏览器。可继续设置提醒日期、备注和完成状态。");
    highlightRef.current = false;
    setHighlightTaskId(result.task.id);
    persist(result.tasks);
  }

  function toggle(task: FollowUpTask, completed: boolean) {
    const next = tasks.map(item => item.id === task.id
      ? { ...item, completed, updatedAt: new Date().toISOString() }
      : item);
    persist(next);
  }

  function saveTask(task: FollowUpTask, patch: { title: string; notes: string; dueDate: string }): string | null {
    const title = patch.title.trim();
    if (!title) return "跟进事项不能为空。";
    if (!patch.dueDate) return "请选择下次跟进日期。";
    if (!isValidDueDate(patch.dueDate)) return "日期无效，请选择真实存在的 YYYY-MM-DD 日期。";
    const next = tasks.map(item => item.id === task.id ? {
      ...item,
      title,
      notes: patch.notes.trim(),
      dueDate: patch.dueDate,
      updatedAt: new Date().toISOString(),
    } : item);
    persist(next);
    setNotice(`「${title}」已更新。`);
    return null;
  }

  return (
    <section className="panel-card mb-6 p-4 sm:p-5" aria-label="投递与匹配跟进">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-100"><ClipboardCheck className="size-4 text-live" />投递与匹配跟进</h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-dim">由匹配报告创建，保留 jobId、resumeId、reportId 关联。任务和提醒仅存本机；岗位投递阶段请回到机会检索维护。</p>
        </div>
        <Button variant="link" size="sm" onClick={() => go("jobs", report ? { jobId: report.jobId } : undefined)}>查看岗位与投递状态<ArrowRight className="size-4" /></Button>
      </div>

      {storageWarning && <div role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-crit/30 bg-crit/10 px-3 py-2 text-xs leading-5 text-crit"><AlertCircle className="mt-0.5 size-4 shrink-0" />{storageWarning}</div>}
      {notice && <div role="status" className="mb-4 flex items-start gap-2 rounded-md border border-safe/30 bg-safe/10 px-3 py-2 text-sm text-safe"><CheckCircle2 className="mt-0.5 size-4 shrink-0" />{notice}</div>}
      {contextError && <div role="alert" className="mb-4 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-sm leading-6 text-warn">{contextError}</div>}

      {report && !contextError && (
        duplicate ? (
          <div role="alert" className="mb-5 flex flex-col gap-2 rounded-lg border border-warn/30 bg-warn/10 p-4 text-sm text-warn sm:flex-row sm:items-center sm:justify-between">
            <span>这份报告已有跟进任务，不能重复创建。现有任务 ID：{duplicate.id}</span>
            <Button size="sm" variant="outline" onClick={() => {
              setHighlightTaskId(duplicate.id);
              document.getElementById(`followup-${duplicate.id}`)?.scrollIntoView({ block: "center" });
            }}>查看已有任务</Button>
          </div>
        ) : (
          <div className="mb-6 rounded-lg border border-live/30 bg-live/5 p-4">
            <h4 className="text-sm font-bold text-slate-100">从报告预填跟进事项</h4>
            <p className="mt-1 text-xs break-all leading-5 text-dim">{report.job.company} · {report.job.title} · 报告 {report.id} · {report.score}/100</p>
            <div className="mt-4 grid gap-3 lg:grid-cols-[1.4fr_0.8fr]">
              <label className="text-xs text-dim">
                跟进事项（必填）
                <Input value={draftTitle} onChange={event => setDraftTitle(event.target.value)} className="mt-1 h-10 bg-white" aria-label="新跟进事项内容" />
              </label>
              <label className="text-xs text-dim">
                下次跟进日期（必填）
                <Input type="date" value={draftDueDate} onChange={event => setDraftDueDate(event.target.value)} className="mt-1 h-10 bg-white" aria-label="新跟进日期" />
              </label>
            </div>
            <label className="mt-3 block text-xs text-dim">
              备注
              <textarea value={draftNotes} onChange={event => setDraftNotes(event.target.value)} rows={3} className="mt-1 w-full resize-y rounded-md border border-line bg-white px-3 py-2 text-sm leading-6 text-slate-800" aria-label="新跟进备注" />
            </label>
            {error && <p role="alert" className="mt-3 text-sm text-crit">{error}</p>}
            <Button className="mt-4" onClick={submit}><ClipboardCheck className="size-4" />创建跟进待办</Button>
          </div>
        )
      )}

      <div className="mb-3 flex items-center justify-between border-b border-line pb-2">
        <h4 className="text-sm font-semibold text-slate-200">全部关联任务</h4>
        <span className="font-mono text-xs text-dim">{tasks.length} 条 · 本机持久化</span>
      </div>
      {tasks.length ? (
        <div className="space-y-3">
          {tasks.map(task => (
            <TaskEditor
              key={task.id}
              task={task}
              report={reports.find(item => item.id === task.reportId)}
              highlighted={highlightTaskId === task.id}
              onToggle={toggle}
              onSave={saveTask}
              onGoJob={id => go("jobs", { jobId: id })}
              onGoReport={id => go("careerCopilot", { reportId: id })}
            />
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-xs text-dim">还没有投递跟进任务。打开匹配报告，使用“创建投递跟进”即可预填。</p>
      )}
    </section>
  );
}
