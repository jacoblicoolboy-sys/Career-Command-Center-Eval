import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BriefcaseBusiness, Check, Download, FileCheck2, FileText, Save } from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { buildHash, safeReturnTo } from "@/features/career-flow/hashRoute";
import { lookupEvaluationJob } from "@/features/career-flow/jobs";
import { customizationMarkdown } from "@/features/career-flow/markdown";
import {
  createMatchReport,
  EMPTY_REPORT_STATE,
  generateCustomization,
  normalizeReportState,
  REPORT_STORAGE_KEY,
  upsertCustomization,
  upsertReport,
} from "@/features/career-flow/reports";
import { resolveResume } from "@/features/career-flow/resumeProfiles";
import { createLocalId, usePersistentState } from "@/features/career-flow/storage";
import type { MatchDimension, MatchReport, ReportCustomization, SectionRoute } from "@/features/career-flow/types";

const DIMENSIONS: MatchDimension[] = ["skills", "experience", "salary", "location"];
const STATUS_NAMES = { met: "已满足", unmet: "未满足", insufficient: "信息不足" } as const;

export default function CareerFlowReport({ go, route }: { go: (id: string) => void; route: SectionRoute }) {
  const [reportState, setReportState, storageWarning] = usePersistentState(REPORT_STORAGE_KEY, 1, EMPTY_REPORT_STATE, normalizeReportState);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"success" | "warning">("success");
  const reportId = route.params.get("reportId");
  const jobId = route.params.get("jobId");
  const resumeId = route.params.get("resumeId");
  const savedReport = reportId ? reportState.reports.find(report => report.id === reportId) ?? null : null;
  const currentJobLookup = lookupEvaluationJob(jobId);
  const currentJob = currentJobLookup.job;
  const currentResume = resolveResume(resumeId);
  const returnTo = safeReturnTo(route.params.get("returnTo"), jobId ? buildHash("resumes", { jobId }) : "#jobs");

  const initialCustomization = useMemo(() => {
    if (!savedReport) return null;
    return reportState.customizations[savedReport.id] ?? generateCustomization(savedReport.result, savedReport.id, savedReport.createdAt);
  }, [savedReport, reportState.customizations]);
  const [draft, setDraft] = useState<ReportCustomization | null>(initialCustomization);

  const problem = useMemo(() => {
    if (reportId && (route.params.has("jobId") || route.params.has("resumeId"))) return "reportId 不能与 jobId／resumeId 混用；请打开单一报告链接，或重新选择岗位和简历。";
    if (reportId && !savedReport) return `找不到 reportId 为 ${reportId} 的匹配报告。它可能属于另一浏览器，或本地记录已损坏。`;
    if (!reportId && (!jobId || !resumeId)) return `生成报告需要完整的 jobId 和 resumeId；当前${!jobId ? "缺少岗位 jobId" : "缺少简历 resumeId"}。`;
    if (!reportId && !currentJob) return currentJobLookup.warning
      ? `岗位快照无法读取：${currentJobLookup.warning} 可返回岗位检索，改用明确标识的内置 fixture。`
      : `找不到 jobId 为 ${jobId} 的岗位。动态岗位快照仅存在于原浏览器，本地 fixture ID 也需要有效。`;
    if (!reportId && !currentResume) return `找不到 resumeId 为 ${resumeId} 的评测简历。请从现有 8 份简历中选择，上传文件需先建立离线评测画像。`;
    return "";
  }, [reportId, savedReport, jobId, resumeId, currentJob, currentJobLookup.warning, currentResume, route.params]);

  const history = useMemo(() => {
    const jobKey = savedReport?.jobId ?? jobId;
    const resumeKey = savedReport?.resumeId ?? resumeId;
    return reportState.reports.filter(report => report.jobId === jobKey && report.resumeId === resumeKey);
  }, [reportState.reports, savedReport, jobId, resumeId]);

  function generate() {
    if (!currentJob || !currentResume || !jobId || !resumeId) return;
    const now = new Date().toISOString();
    const report = createMatchReport(currentJob, jobId, currentResume.file, currentResume.profile, route.params.get("targetId"), now, createLocalId("report"));
    const customization = generateCustomization(report.result, report.id, now);
    const write = setReportState(upsertCustomization(upsertReport(reportState, report), customization));
    setNoticeTone(write.warning ? "warning" : "success");
    setNotice(write.warning
      ? "报告已生成，但仅在当前会话保留；刷新或关闭后会丢失。"
      : "已按固定规则生成并持久保存报告快照；未调用模型。");
    go(buildHash("careerCopilot", { reportId: report.id, returnTo }));
  }

  function saveCustomization(showNotice = true): { customization: ReportCustomization; warning: string } | null {
    if (!savedReport || !draft) return null;
    const next = { ...draft, reportId: savedReport.id, updatedAt: new Date().toISOString() };
    const write = setReportState(upsertCustomization(reportState, next));
    setDraft(next);
    setNoticeTone(write.warning ? "warning" : "success");
    setNotice(write.warning
      ? "定制内容已更新到当前会话，但未能持久保存；刷新或关闭后会丢失。"
      : showNotice ? "定制摘要、勾选和补充说明已保存在当前浏览器；报告分数与快照未改变。" : "");
    return { customization: next, warning: write.warning };
  }

  function updateDraft(next: ReportCustomization) {
    setDraft(next);
    setNotice("");
  }

  function exportMarkdown() {
    if (!savedReport || !draft) return;
    const saved = saveCustomization(false);
    if (!saved) return;
    const markdown = customizationMarkdown(savedReport, saved.customization);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${savedReport.jobSnapshot.job.company}-${savedReport.jobSnapshot.job.title}-${savedReport.resumeId}.md`.replace(/[\\/:*?"<>|]/g, "-");
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNoticeTone(saved.warning ? "warning" : "success");
    setNotice(saved.warning
      ? "Markdown 已按当前会话内容导出，但定制尚未持久保存；刷新后会丢失未保存修改。"
      : "Markdown 定制说明已导出，内容来自已保存的本地规则报告与当前定制事项。");
  }

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="COPILOT // 本地规则匹配"
        title="岗位匹配报告与定制建议"
        desc="只通过 jobId 和 resumeId 读取前端数据。技能 50%、经验 20%、薪资 15%、地点 15%；不调用模型，不宣称 AI 分析成功。"
      />
      {(storageWarning || currentJobLookup.warning) && <p role="alert" className="mb-4 rounded-md border border-warn/40 bg-warn/10 p-3 text-sm text-warn">{storageWarning || currentJobLookup.warning}</p>}
      {notice && <p role="status" data-testid="report-notice" className={`mb-4 rounded-md border p-3 text-sm ${noticeTone === "warning" ? "border-warn/40 bg-warn/10 text-warn" : "border-safe/30 bg-safe/10 text-safe"}`}>{notice}</p>}
      <div className="mb-5 flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => go(returnTo)} className="min-h-10"><ArrowLeft />返回上一步</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => go("#careerCopilot")} className="min-h-10">打开原独立求职助手<ArrowRight /></Button>
      </div>

      {problem ? (
        <section role="alert" data-testid="report-error" className="panel-card border-crit/30 p-5">
          <h3 className="font-bold text-crit">无法打开匹配报告</h3>
          <p className="mt-2 break-all text-sm leading-6 text-slate-200">{problem}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => go("#jobs")}><BriefcaseBusiness />去岗位检索</Button>
            {jobId && <Button type="button" variant="outline" onClick={() => go(buildHash("resumes", { jobId }))}><FileText />重新选择简历</Button>}
            {reportId && <Button type="button" variant="outline" onClick={() => go("#careerCopilot")}>使用原求职助手</Button>}
          </div>
        </section>
      ) : savedReport && draft ? (
        <ReportView report={savedReport} draft={draft} setDraft={updateDraft} onSave={() => saveCustomization()} onExport={exportMarkdown} go={go} />
      ) : currentJob && currentResume ? (
        <section data-testid="report-confirmation" className="panel-card p-5 sm:p-6">
          <Tag tone="live">确认本地评测输入</Tag>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-md border border-line bg-white p-4 text-slate-700"><div className="text-xs text-slate-500">岗位 · {currentJob.source === "fixture" ? "本地 fixture" : "岗位快照"}</div><h3 className="mt-1 break-all font-bold text-slate-900">{currentJob.job.company} · {currentJob.job.title}</h3><p className="mt-2 text-sm">地点：{currentJob.job.location || "未知"}</p><p className="mt-1 text-sm">技能依据：{currentJob.requiredSkills.join("、") || "未提供，将标记信息不足"}</p><p className="mt-1 break-all text-xs text-slate-500">jobId：{jobId}</p></div>
            <div className="rounded-md border border-line bg-white p-4 text-slate-700"><div className="text-xs text-slate-500">简历 · 原文件不修改</div><h3 className="mt-1 break-all font-bold text-slate-900">{currentResume.file.name}</h3><p className="mt-2 text-sm">{currentResume.profile.summary}</p><p className="mt-1 break-all text-xs text-slate-500">resumeId：{currentResume.file.id}<br />SHA-256：{currentResume.file.sha256}</p></div>
          </div>
          <p className="mt-4 rounded-md border border-warn/30 bg-warn/10 p-3 text-xs leading-5 text-warn">匹配读取的是仓库内与该原件 ID 对应的结构化仿真画像，不是实时 PDF/DOCX 内容解析。缺失信息按信息不足计 0 分，请结合原件人工核对。</p>
          <Button type="button" data-testid="generate-report" onClick={generate} className="mt-5 min-h-11 w-full sm:w-auto"><FileCheck2 />生成确定性匹配报告</Button>
        </section>
      ) : null}

      {!problem && history.length > 0 && (
        <section className="mt-7 border-t border-line pt-5" aria-label="当前岗位与简历的历史报告">
          <h3 className="text-sm font-bold text-slate-100">当前岗位与简历的历史报告（{history.length}）</h3>
          <div className="mt-3 space-y-2">{history.map(report => <button type="button" key={report.id} onClick={() => go(buildHash("careerCopilot", { reportId: report.id, returnTo }))} className="flex min-h-11 w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-panel px-3 py-2 text-left text-xs hover:border-live/40"><span className="break-all font-mono text-dim">{report.createdAt} · {report.id}</span><Tag tone={report.id === savedReport?.id ? "safe" : "dim"}>{report.result.total} 分</Tag></button>)}</div>
        </section>
      )}
    </div>
  );
}

function ReportView({ report, draft, setDraft, onSave, onExport, go }: {
  report: MatchReport;
  draft: ReportCustomization;
  setDraft: (draft: ReportCustomization) => void;
  onSave: () => void;
  onExport: () => void;
  go: (id: string) => void;
}) {
  return (
    <>
      <section data-testid="match-report" className="panel-card overflow-hidden">
        <div className="border-b border-line bg-panel2/50 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0"><Tag tone={report.jobSnapshot.source === "fixture" ? "warn" : "dim"}>{report.jobSnapshot.source === "fixture" ? "本地 fixture" : "岗位快照"} · 生成时快照</Tag><h3 className="mt-3 break-all text-lg font-bold text-slate-100">{report.jobSnapshot.job.company} · {report.jobSnapshot.job.title}</h3><p className="mt-1 break-all text-sm text-dim">{report.resumeSnapshot.file.name}</p><p className="mt-2 break-all font-mono text-[11px] text-dim">报告 {report.id}<br />生成时间 {report.createdAt}</p></div>
            <div className="text-left sm:text-right"><div data-testid="match-score" className="font-mono text-5xl font-bold tabular-nums text-live">{report.result.total}</div><div className="label-tech mt-1">总分 / 100</div></div>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-live" style={{ width: `${Math.max(0, Math.min(100, report.result.total))}%` }} /></div>
        </div>
        <div className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
          {DIMENSIONS.map(key => {
            const dimension = report.result.dimensions[key];
            return <section key={key} data-testid={`dimension-${key}`} className="bg-panel p-4"><div className="flex items-center justify-between gap-2"><h4 className="font-bold text-slate-100">{dimension.label}</h4><Tag tone={dimension.status === "met" ? "safe" : dimension.status === "insufficient" ? "dim" : "warn"}>{STATUS_NAMES[dimension.status]}</Tag></div><div className="mt-2 font-mono text-2xl text-slate-100">{dimension.score}<span className="text-sm text-dim"> / {dimension.weight}</span></div><ul className="mt-3 space-y-2 text-xs leading-5 text-dim">{dimension.evidence.map(item => <li key={item}>· {item}</li>)}</ul></section>;
          })}
        </div>
      </section>

      <section className="mt-5 grid gap-4 md:grid-cols-3" aria-label="匹配证据汇总">
        <EvidenceList title="已满足项" items={report.result.satisfied} tone="safe" />
        <EvidenceList title="未满足项" items={report.result.gaps} tone="warn" />
        <EvidenceList title="信息不足项" items={report.result.insufficient} tone="dim" />
      </section>

      <section className="panel-card mt-5 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold text-slate-100">定制建议</h3><p className="mt-1 text-xs text-dim">事项可勾选和编辑；保存只修改定制草稿，不改历史报告。</p></div><Tag tone="dim">本地可编辑草稿</Tag></div>
        <label className="mt-4 block text-xs text-dim">定制摘要<Textarea aria-label="定制摘要" data-testid="custom-summary" value={draft.summary} onChange={event => setDraft({ ...draft, summary: event.target.value })} className="mt-1 min-h-24 bg-white text-sm" /></label>
        <div className="mt-4 space-y-3">
          {draft.items.map((item, index) => <div key={item.id} className="rounded-md border border-line bg-white p-3"><label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600"><input type="checkbox" data-testid={`custom-check-${item.id}`} checked={item.checked} onChange={event => setDraft({ ...draft, items: draft.items.map(current => current.id === item.id ? { ...current, checked: event.target.checked } : current) })} className="size-4 shrink-0" />事项 {index + 1} · {item.checked ? "已勾选" : "待处理"}</label><Textarea aria-label={`定制事项 ${index + 1}`} data-testid={`custom-item-${item.id}`} value={item.text} onChange={event => setDraft({ ...draft, items: draft.items.map(current => current.id === item.id ? { ...current, text: event.target.value } : current) })} className="mt-2 min-h-20 bg-white text-sm text-slate-700" /></div>)}
        </div>
        <label className="mt-4 block text-xs text-dim">补充说明<Textarea aria-label="定制补充说明" data-testid="custom-notes" value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} placeholder="记录需人工确认的信息、投递口径等…" className="mt-1 min-h-24 bg-white text-sm" /></label>
        <div className="mt-4 flex flex-wrap gap-2"><Button type="button" data-testid="save-customization" onClick={onSave} className="min-h-11"><Save />保存定制</Button><Button type="button" variant="outline" data-testid="export-markdown" onClick={onExport} className="min-h-11"><Download />导出 Markdown 定制说明</Button></div>
      </section>

      <section className="mt-5 rounded-lg border border-live/30 bg-live/10 p-4 sm:p-5"><h3 className="font-bold text-slate-100">下一步：投递跟进</h3><p className="mt-1 text-xs leading-5 text-dim">跳转到原行动待办，预填岗位、简历和报告关联；提醒日期、事项和备注可在待办中修改。</p><div className="mt-3 flex flex-wrap gap-2"><Button type="button" data-testid="create-followup" onClick={() => go(buildHash("actions", { create: "followup", jobId: report.jobId, resumeId: report.resumeId, reportId: report.id }))} className="min-h-11"><Check />创建投递跟进</Button><Button type="button" variant="outline" onClick={() => go(buildHash("jobs", { jobId: report.jobId }))} className="min-h-11"><BriefcaseBusiness />查看对应岗位</Button><Button type="button" variant="outline" onClick={() => go(buildHash("resumes", { jobId: report.jobId }))} className="min-h-11"><FileText />更换简历</Button></div></section>
    </>
  );
}

function EvidenceList({ title, items, tone }: { title: string; items: string[]; tone: "safe" | "warn" | "dim" }) {
  return <div className="panel-card p-4"><Tag tone={tone}>{title}</Tag>{items.length ? <ul className="mt-3 space-y-2 text-xs leading-5 text-slate-200">{items.map(item => <li key={item}>· {item}</li>)}</ul> : <p className="mt-3 text-xs text-dim">无</p>}</div>;
}
