import { useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Download,
  FileText,
  Plus,
  Sparkles,
  Target,
  Trash2,
} from "lucide-react";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import {
  LOCAL_PERSISTENCE_LABEL,
  type FollowUpTask,
  type MatchDimensionStatus,
  type MatchReport,
  type ResumeProfile,
} from "@contracts/careerFlow";
import { findFixtureJobById } from "@/data/jobFixtures";
import {
  fallbackResumeProfile,
  findResumeProfile,
  unknownResumeProfile,
} from "@/data/resumeProfiles";
import {
  findCachedJob,
  loadFollowUpTasks,
  loadMatchReports,
  saveMatchReports,
} from "@/lib/careerStorage";
import {
  buildMatchReportMarkdown,
  createMatchReport,
  customizationItemId,
  markdownFileName,
  matchLabel,
} from "@/lib/matching";
import { useHashRoute, type GoFn } from "@/lib/navigation";
import { cn } from "@/lib/utils";

function resolveJob(jobId: string) {
  if (!jobId) return null;
  return findCachedJob(jobId) ?? findFixtureJobById(jobId);
}

function resolveResume(resumeId: string): {
  profile: ResumeProfile | null;
  hasLocalProfile: boolean;
} {
  if (!resumeId) return { profile: null, hasLocalProfile: false };
  const known = findResumeProfile(resumeId);
  if (known) return { profile: known, hasLocalProfile: true };
  const fallback = fallbackResumeProfile(resumeId);
  if (fallback) return { profile: fallback, hasLocalProfile: true };
  return { profile: unknownResumeProfile(resumeId), hasLocalProfile: false };
}

const STATUS_TONE: Record<
  MatchDimensionStatus,
  { label: string; tone: "safe" | "warn" | "crit" | "dim"; bar: string }
> = {
  matched: { label: "已满足", tone: "safe", bar: "bg-safe" },
  partial: { label: "部分满足", tone: "warn", bar: "bg-warn" },
  unmatched: { label: "未满足", tone: "crit", bar: "bg-crit" },
  insufficient: { label: "信息不足", tone: "dim", bar: "bg-dim" },
};

function downloadMarkdown(name: string, content: string) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function MatchReportView({
  report,
  existingFollowUp,
  onUpdate,
  go,
}: {
  report: MatchReport;
  existingFollowUp: FollowUpTask | null;
  onUpdate: (next: MatchReport) => void;
  go: GoFn;
}) {
  const [summary, setSummary] = useState(report.customization.summary);
  const [items, setItems] = useState(report.customization.items);
  const [newItem, setNewItem] = useState("");
  const [saveState, setSaveState] = useState("");

  function currentReport(): MatchReport {
    const cleanedItems = items
      .map(item => ({ ...item, text: item.text.trim() }))
      .filter(item => item.text.length > 0);
    return {
      ...report,
      customization: {
        summary: summary.trim(),
        items: cleanedItems,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  function saveCustomization() {
    const next = currentReport();
    setItems(next.customization.items);
    onUpdate(next);
    setSaveState("定制修改已保存到当前浏览器。评分与岗位/简历快照不会被改写。");
  }

  function exportMarkdown() {
    const next = currentReport();
    downloadMarkdown(markdownFileName(next), buildMatchReportMarkdown(next));
  }

  function addItem() {
    const text = newItem.trim();
    if (!text) return;
    setItems(prev => [
      ...prev,
      { id: customizationItemId(), text, done: false, source: "manual" },
    ]);
    setNewItem("");
  }

  return (
    <div className="space-y-4">
      <section className="panel-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="label-tech flex items-center gap-2">
              <StatusDot tone="live" />
              MATCH REPORT · 本地确定性规则
            </div>
            <h2 className="mt-1 break-all text-xl font-bold text-slate-100">
              {report.jobSnapshot.title}
            </h2>
            <p className="mt-1 text-sm text-dim">
              {report.jobSnapshot.company} · {report.jobSnapshot.location || "地点未知"} · 简历 {report.resumeSnapshot.name}
            </p>
            <p className="mt-1 font-mono text-[11px] leading-5 text-dim">
              报告 {report.id} · 生成于 {new Date(report.createdAt).toLocaleString("zh-CN")}
            </p>
          </div>
          <div className="shrink-0 text-center">
            <div className="font-mono text-5xl font-bold tabular-nums text-live">{report.score}</div>
            <div className="mt-1 text-xs text-dim">/ 100 · {matchLabel(report.score)}</div>
          </div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-live" style={{ width: `${report.score}%` }} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Tag tone="safe">本地评测数据</Tag>
          <Tag tone="dim">非大模型生成</Tag>
          <Tag tone="dim">生成时快照已保存</Tag>
          <span className="text-xs text-dim">{LOCAL_PERSISTENCE_LABEL}</span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" onClick={exportMarkdown}>
            <Download className="size-4" />
            导出 Markdown 定制说明
          </Button>
          {existingFollowUp ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => go("actions", { taskId: existingFollowUp.id })}
            >
              <CalendarPlus className="size-4" />
              查看已有跟进任务
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                go("actions", {
                  reportId: report.id,
                  jobId: report.jobId,
                  resumeId: report.resumeId,
                  prefill: "1",
                })
              }
            >
              <CalendarPlus className="size-4" />
              创建投递跟进
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => go("jobs", { jobId: report.jobId, returnTo: "careerCopilot" })}>
            返回岗位
          </Button>
          <Button size="sm" variant="ghost" onClick={() => go("resumes", { jobId: report.jobId })}>
            重新选择简历
          </Button>
          <Button size="sm" variant="ghost" onClick={() => go("careerCopilot", { view: "match" })}>
            匹配报告列表
          </Button>
        </div>
        {saveState && <p className="mt-2 text-xs text-safe">{saveState}</p>}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="panel-card p-4">
          <h3 className="text-sm font-bold text-slate-100">岗位快照（生成时）</h3>
          <dl className="mt-2 space-y-1 text-xs leading-5">
            <div><dt className="label-tech inline">jobId</dt> <dd className="inline text-slate-300">{report.jobSnapshot.jobId}</dd></div>
            <div><dt className="label-tech inline">地点</dt> <dd className="inline text-slate-300">{report.jobSnapshot.location || "未知"}</dd></div>
            <div><dt className="label-tech inline">薪资</dt> <dd className="inline text-slate-300">{report.jobSnapshot.salaryRange ?? "未知"}</dd></div>
            <div><dt className="label-tech inline">经验</dt> <dd className="inline text-slate-300">{report.jobSnapshot.experienceYears ?? "未知"}{report.jobSnapshot.experienceYears !== null ? " 年" : ""}</dd></div>
            <div><dt className="label-tech inline">来源</dt> <dd className="inline text-slate-300">{report.jobSnapshot.source === "local-fixture" ? "本地评测样例" : report.jobSnapshot.source === "official" ? "官网岗位" : "未知"}</dd></div>
          </dl>
          {report.jobSnapshot.skills.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {report.jobSnapshot.skills.map(skill => <Tag key={skill} tone="dim">{skill}</Tag>)}
            </div>
          )}
        </div>
        <div className="panel-card p-4">
          <h3 className="text-sm font-bold text-slate-100">简历快照（生成时）</h3>
          <dl className="mt-2 space-y-1 text-xs leading-5">
            <div><dt className="label-tech inline">resumeId</dt> <dd className="inline text-slate-300">{report.resumeSnapshot.resumeId}</dd></div>
            <div><dt className="label-tech inline">经验</dt> <dd className="inline text-slate-300">{report.resumeSnapshot.experienceYears ?? "未知"}{report.resumeSnapshot.experienceYears !== null ? " 年" : ""}</dd></div>
            <div><dt className="label-tech inline">期望薪资</dt> <dd className="inline text-slate-300">{report.resumeSnapshot.expectedSalary ?? "未知"}</dd></div>
            <div><dt className="label-tech inline">期望城市</dt> <dd className="inline text-slate-300">{report.resumeSnapshot.preferredLocations.join("、") || "未知"}</dd></div>
          </dl>
          {report.resumeSnapshot.skills.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {report.resumeSnapshot.skills.map(skill => <Tag key={skill} tone="dim">{skill}</Tag>)}
            </div>
          )}
          <p className="mt-2 text-[11px] leading-4 text-dim">{report.resumeSnapshot.summary}</p>
        </div>
      </section>

      <section className="panel-card p-4 sm:p-5">
        <h3 className="text-sm font-bold text-slate-100">四维匹配结果</h3>
        <p className="mt-1 text-xs text-dim">权重固定：技能 50%、经验 20%、薪资 15%、地点 15%。信息不足不会被当作完全匹配。</p>
        <div className="mt-3 space-y-3">
          {report.dimensions.map(item => {
            const meta = STATUS_TONE[item.status];
            return (
              <article key={item.key} className="rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-slate-100">{item.label}</h4>
                    <Tag tone="dim">权重 {item.weight}%</Tag>
                    <Tag tone={meta.tone}>{meta.label}</Tag>
                  </div>
                  <span className="font-mono text-sm font-bold tabular-nums text-slate-100">{item.score}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                  <div className={cn("h-full rounded-full", meta.bar)} style={{ width: `${item.score}%` }} />
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-300">{item.evidence}</p>
                {item.missing.length > 0 && (
                  <p className="mt-1 text-[11px] leading-4 text-warn">缺失：{item.missing.join("、")}</p>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="grid gap-3 lg:grid-cols-3">
        <div className="panel-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-safe">
            <CheckCircle2 className="size-4" />已满足项
          </h3>
          <ul className="mt-2 space-y-2 text-xs leading-5 text-slate-300">
            {report.satisfied.length ? report.satisfied.map(item => <li key={item}>• {item}</li>) : <li className="text-dim">暂无可确认项。</li>}
          </ul>
        </div>
        <div className="panel-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-crit">
            <AlertCircle className="size-4" />未满足项
          </h3>
          <ul className="mt-2 space-y-2 text-xs leading-5 text-slate-300">
            {report.unmet.length ? report.unmet.map(item => <li key={item}>• {item}</li>) : <li className="text-dim">暂无明确未满足项。</li>}
          </ul>
        </div>
        <div className="panel-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-warn">
            <AlertCircle className="size-4" />信息不足项
          </h3>
          <ul className="mt-2 space-y-2 text-xs leading-5 text-slate-300">
            {report.insufficient.length ? report.insufficient.map(item => <li key={item}>• {item}</li>) : <li className="text-dim">暂无信息不足项。</li>}
          </ul>
        </div>
      </section>

      <section className="panel-card p-4 sm:p-5">
        <h3 className="text-sm font-bold text-slate-100">定制事项与摘要</h3>
        <p className="mt-1 text-xs text-dim">
          可勾选、编辑和补充事项；保存只会更新本报告的定制内容，不会改写岗位、名单或历史评分。
        </p>
        <div className="mt-3 space-y-2">
          {items.map(item => (
            <div key={item.id} className="flex items-start gap-2 rounded-md border border-line p-2.5">
              <input
                type="checkbox"
                checked={item.done}
                onChange={event =>
                  setItems(prev => prev.map(current => current.id === item.id ? { ...current, done: event.target.checked } : current))
                }
                aria-label={`标记完成：${item.text}`}
                className="mt-1 size-4"
              />
              <textarea
                value={item.text}
                onChange={event =>
                  setItems(prev => prev.map(current => current.id === item.id ? { ...current, text: event.target.value } : current))
                }
                rows={2}
                aria-label="定制事项内容"
                className="min-w-0 flex-1 resize-y rounded border border-line bg-panel px-2 py-1 text-xs leading-5 text-slate-200"
              />
              <button
                type="button"
                onClick={() => setItems(prev => prev.filter(current => current.id !== item.id))}
                aria-label="删除定制事项"
                className="mt-1 text-dim hover:text-crit"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            value={newItem}
            onChange={event => setNewItem(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter") {
                event.preventDefault();
                addItem();
              }
            }}
            placeholder="补充一条自定义定制事项"
            aria-label="新增定制事项"
            className="h-10 min-w-0 flex-1 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
          />
          <Button size="sm" variant="outline" className="h-10" onClick={addItem}>
            <Plus className="size-4" />添加事项
          </Button>
        </div>
        <label className="mt-3 block text-xs text-dim">
          定制摘要
          <textarea
            value={summary}
            onChange={event => setSummary(event.target.value)}
            rows={4}
            className="mt-1 w-full rounded-md border border-line bg-panel px-3 py-2 text-sm leading-6 text-slate-200"
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={saveCustomization}>保存定制修改</Button>
          <Button size="sm" variant="outline" onClick={exportMarkdown}>
            <Download className="size-4" />导出 Markdown
          </Button>
        </div>
      </section>
    </div>
  );
}

export default function CareerCopilot({ go }: { go: GoFn }) {
  const { params } = useHashRoute();
  const reportId = (params.get("reportId") ?? "").trim();
  const jobId = (params.get("jobId") ?? "").trim();
  const resumeId = (params.get("resumeId") ?? "").trim();
  const requestedView = params.get("view");
  const tab: "assistant" | "match" =
    requestedView === "assistant"
      ? "assistant"
      : requestedView === "match" || reportId || jobId || resumeId
        ? "match"
        : "assistant";

  const initialReports = useMemo(() => loadMatchReports(), []);
  const initialFollowUps = useMemo(() => loadFollowUpTasks(), []);
  const [reports, setReports] = useState<MatchReport[]>(initialReports.items);
  const [followUps, setFollowUps] = useState<FollowUpTask[]>(initialFollowUps.items);
  const [storageWarning, setStorageWarning] = useState(
    initialReports.error || initialFollowUps.error,
  );
  const [actionNotice, setActionNotice] = useState("");

  const job = useMemo(() => resolveJob(jobId), [jobId]);
  const resumeState = useMemo(() => resolveResume(resumeId), [resumeId]);
  const report = useMemo(
    () => (reportId ? reports.find(item => item.id === reportId) ?? null : null),
    [reportId, reports],
  );
  const existingFollowUp = useMemo(
    () => (report ? followUps.find(task => task.reportId === report.id) ?? null : null),
    [report, followUps],
  );

  function openReport(nextReport: MatchReport) {
    go("careerCopilot", {
      view: "match",
      reportId: nextReport.id,
      jobId: nextReport.jobId,
      resumeId: nextReport.resumeId,
    });
  }

  function persistReports(next: MatchReport[]) {
    setReports(next);
    const result = saveMatchReports(next);
    if (!result.ok) setStorageWarning(result.error);
  }

  function updateReport(next: MatchReport) {
    persistReports(reports.map(item => item.id === next.id ? next : item));
    setActionNotice("定制修改已保存。");
    window.setTimeout(() => setActionNotice(""), 3500);
  }

  function generateReport() {
    if (!job || !resumeState.profile) return;
    const nextReport = createMatchReport(job, resumeState.profile);
    persistReports([nextReport, ...reports].slice(0, 100));
    setActionNotice("匹配报告已生成；岗位与简历快照已保存。");
    openReport(nextReport);
  }

  function refreshFollowUps() {
    const next = loadFollowUpTasks();
    setFollowUps(next.items);
    if (next.error) setStorageWarning(next.error);
  }

  function switchTab(next: "assistant" | "match") {
    const context: Record<string, string> = {};
    if (jobId) context.jobId = jobId;
    if (resumeId) context.resumeId = resumeId;
    if (reportId) context.reportId = reportId;
    go("careerCopilot", { view: next, ...context });
    if (next === "match") refreshFollowUps();
  }

  const sortedReports = [...reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="min-h-[calc(100dvh-104px)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-2.5 md:px-8">
        <div className="flex rounded-md border border-line bg-panel2 p-1" role="tablist" aria-label="求职助手视图">
          <button
            role="tab"
            aria-selected={tab === "assistant"}
            onClick={() => switchTab("assistant")}
            className={cn(
              "rounded px-3 py-1.5 text-sm font-medium",
              tab === "assistant" ? "bg-panel text-slate-100 shadow-sm" : "text-dim",
            )}
          >
            职引求职助手
          </button>
          <button
            role="tab"
            aria-selected={tab === "match"}
            onClick={() => switchTab("match")}
            className={cn(
              "rounded px-3 py-1.5 text-sm font-medium",
              tab === "match" ? "bg-panel text-slate-100 shadow-sm" : "text-dim",
            )}
          >
            匹配报告 <span className="ml-1 text-xs">{reports.length}</span>
          </button>
        </div>
        <span className="font-mono text-[10px] text-dim">
          匹配报告：{LOCAL_PERSISTENCE_LABEL}
        </span>
      </div>

      {tab === "assistant" ? (
        <iframe
          title="职引 Career Copilot 求职助手"
          src="/projects/career-copilot/index.html?v=20261126-flagship-resume"
          className="block h-[calc(100dvh-160px)] w-full border-0 bg-white"
          allow="clipboard-read; clipboard-write"
        />
      ) : (
        <div className="mx-auto max-w-4xl px-4 py-6 md:px-8 md:py-8">
          <SectionHeader
            code="COPILOT // 匹配报告"
            title="匹配报告与定制建议"
            desc="根据 jobId 与 resumeId 读取前端岗位和简历档案，按固定权重的本地规则计算。相同输入得到相同结果，不调用大模型。"
          />

          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-live/30 bg-live/5 px-3 py-2 text-xs text-dim">
            <StatusDot tone="live" />
            <span>{LOCAL_PERSISTENCE_LABEL}</span>
            <span>· 评分引擎 deterministic-local-rules-v1</span>
          </div>

          {storageWarning && (
            <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-md border border-warn/30 bg-warn/5 p-3 text-xs leading-5 text-warn">
              <span className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {storageWarning}
              </span>
              <button type="button" onClick={() => setStorageWarning("")} aria-label="关闭存储提示">
                ✕
              </button>
            </div>
          )}
          {actionNotice && (
            <div role="status" className="mb-4 rounded-md border border-safe/30 bg-safe/5 p-3 text-xs leading-5 text-safe">
              {actionNotice}
            </div>
          )}

          {report ? (
            <MatchReportView
              key={report.id}
              report={report}
              existingFollowUp={existingFollowUp}
              onUpdate={updateReport}
              go={go}
            />
          ) : (
            <>
              {reportId && (
                <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
                  未找到 reportId「{reportId}」对应的匹配报告。可能已被清理或来自其他浏览器。可基于当前 jobId/resumeId 重新生成一份新报告。
                </div>
              )}

              {jobId && !job && (
                <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
                  未找到 jobId「{jobId}」对应的岗位记录。请从机会检索重新选择岗位。
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => go("jobs")}>去机会检索</Button>
                  </div>
                </div>
              )}
              {jobId && job && (
                <section className="panel-card mb-4 p-4">
                  <p className="label-tech">JOB · 待匹配岗位</p>
                  <h3 className="mt-1 break-all text-base font-bold text-slate-100">{job.company} · {job.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-dim">
                    {job.location} · {job.salaryRange ?? "薪资未知"} · {job.source === "local-fixture" ? "本地评测样例" : "官网岗位"}
                  </p>
                  {job.skills?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {job.skills.map(skill => <Tag key={skill} tone="dim">{skill}</Tag>)}
                    </div>
                  ) : null}
                </section>
              )}
              {!jobId && (
                <div className="mb-4 rounded-md border border-line bg-panel2 p-4 text-xs leading-5 text-dim">
                  <Target className="mb-2 size-5 text-live" />
                  还没有选择岗位。请从「机会检索」的岗位详情点击“选择简历评估”，或从「简历库」带岗位进入。
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => go("jobs")}>去机会检索</Button>
                    <Button size="sm" variant="ghost" onClick={() => go("targetCompanies", { view: "list" })}>去目标公司</Button>
                  </div>
                </div>
              )}

              {resumeId && resumeState.profile && (
                <section className="panel-card mb-4 p-4">
                  <p className="label-tech">RESUME · 待匹配简历</p>
                  <h3 className="mt-1 break-all text-base font-bold text-slate-100">{resumeState.profile.name}</h3>
                  <p className="mt-1 text-xs leading-5 text-dim">
                    {resumeState.profile.fileName} · {resumeState.profile.experienceYears ?? "经验未知"} 年 · 期望 {resumeState.profile.expectedSalary ?? "未知"}
                  </p>
                  {!resumeState.hasLocalProfile && (
                    <p className="mt-2 rounded border border-warn/30 bg-warn/5 p-2 text-xs leading-5 text-warn">
                      当前浏览器没有这份简历的本地评测档案，未读取原文件。报告会把技能、经验、薪资、地点标为信息不足。
                    </p>
                  )}
                </section>
              )}
              {!resumeId && (
                <div className="mb-4 rounded-md border border-line bg-panel2 p-4 text-xs leading-5 text-dim">
                  <FileText className="mb-2 size-5 text-live" />
                  还没有选择简历。请从「简历库」选择一份简历并点击“用于此岗位匹配”。
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => go("resumes", jobId ? { jobId } : undefined)}>去简历库</Button>
                  </div>
                </div>
              )}

              <div className="mb-4 flex flex-wrap gap-2">
                <Button onClick={generateReport} disabled={!job || !resumeState.profile}>
                  <Sparkles className="size-4" />
                  生成匹配报告
                </Button>
                {reports.length > 0 && (
                  <Button variant="outline" onClick={() => go("careerCopilot", { view: "match" })}>
                    查看已有报告
                  </Button>
                )}
              </div>

              <section className="panel-card p-4 sm:p-5">
                <h3 className="text-sm font-bold text-slate-100">最近匹配报告</h3>
                <p className="mt-1 text-xs text-dim">
                  报告保存生成时的岗位与简历快照；之后修改名单、岗位状态或定制事项都不会静默改写历史评分。
                </p>
                {sortedReports.length ? (
                  <div className="mt-3 space-y-2">
                    {sortedReports.slice(0, 8).map(item => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openReport(item)}
                        className="flex w-full flex-col gap-1 rounded-md border border-line p-3 text-left transition-colors hover:border-live/40"
                      >
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-100">
                            {item.jobSnapshot.company} · {item.jobSnapshot.title}
                          </span>
                          <span className="font-mono text-sm font-bold text-live">{item.score}</span>
                        </span>
                        <span className="text-[11px] text-dim">
                          {item.resumeSnapshot.name} · {new Date(item.createdAt).toLocaleString("zh-CN")} · {matchLabel(item.score)}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-dim">还没有报告。完成岗位与简历选择后生成第一份。</p>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
