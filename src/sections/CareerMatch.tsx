import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  ClipboardCheck,
  Download,
  FileText,
  History,
  Link2,
  Search,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionHeader, Tag } from "@/components/chrome";
import {
  type MatchReport,
  type MatchEvidence,
} from "@contracts/careerFlow";
import { getResumeProfile } from "@/data/resumeProfiles";
import { findJobById } from "@/lib/jobFixtures";
import {
  createMatchReport,
  downloadReportMarkdown,
} from "@/lib/careerMatch";
import {
  loadJobCache,
  loadReports,
  saveReports,
  updateReportInList,
  upsertReportInList,
} from "@/lib/careerFlowStore";
import type { SectionProps } from "./types";

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value || "时间未知" : date.toLocaleString("zh-CN");
}

const DIMENSION_STATUS = {
  good: "满足／较好",
  partial: "部分差距",
  missing: "存在差距",
  unknown: "信息不足",
} as const;

function EvidenceList({ title, items, status }: { title: string; items: MatchEvidence[]; status: MatchEvidence["status"] }) {
  const Icon = status === "met" ? CheckCircle2 : status === "missing" ? XCircle : CircleHelp;
  return (
    <section className="rounded-lg border border-line bg-panel2/40 p-4">
      <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-200">
        <Icon className="size-4" aria-hidden />{title} <span className="text-xs font-normal text-dim">({items.length})</span>
      </h4>
      {items.length ? (
        <ul className="space-y-3">
          {items.map(item => (
            <li key={item.id} className="flex items-start gap-2 text-xs leading-6 text-dim">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-dim">无</p>}
    </section>
  );
}

function ReportView({
  report,
  onBack,
  onGoJobs,
  onGoResumes,
  onCreateFollowUp,
  onChange,
  onExport,
}: {
  report: MatchReport;
  onBack: () => void;
  onGoJobs: () => void;
  onGoResumes: () => void;
  onCreateFollowUp: () => void;
  onChange: (patch: Partial<Pick<MatchReport, "customizations" | "customSummary" | "supplement">>) => void;
  onExport: () => void;
}) {
  const met = report.evidence.filter(item => item.status === "met");
  const missing = report.evidence.filter(item => item.status === "missing");
  const unknown = report.evidence.filter(item => item.status === "unknown");

  return (
    <div className="animate-fade-up">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="size-4" />返回报告列表</Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={onGoJobs}><Link2 className="size-4" />查看关联岗位</Button>
          <Button variant="outline" size="sm" onClick={onGoResumes}><FileText className="size-4" />查看简历库</Button>
          <Button variant="outline" size="sm" onClick={onExport}><Download className="size-4" />导出 Markdown</Button>
          <Button size="sm" onClick={onCreateFollowUp}><ClipboardCheck className="size-4" />创建投递跟进</Button>
        </div>
      </div>

      <section className="panel-card mb-5 p-5 sm:p-6">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Tag tone="safe">已保存历史报告</Tag>
              {report.job.source === "fixture" && <Tag tone="warn">岗位为本地 fixture</Tag>}
              <Tag tone="dim">规则评分 · 非模型分析</Tag>
            </div>
            <h2 className="break-all text-xl font-bold leading-8 text-slate-100">{report.job.company} · {report.job.title}</h2>
            <p className="mt-2 break-all text-sm leading-6 text-dim">简历：{report.resume.name}</p>
            <p className="mt-1 text-xs leading-5 text-dim">生成时间：{formatTime(report.generatedAt)}<br />reportId: {report.id}</p>
          </div>
          <div className="shrink-0 border-l-0 border-line pl-0 sm:border-l sm:pl-6" aria-label={`匹配总分 ${report.score} 分，满分 100`}>
            <div className="text-5xl font-semibold leading-none text-slate-100">{report.score}</div>
            <div className="mt-2 font-mono text-xs text-dim">/ 100 确定性总分</div>
          </div>
        </div>
        <p className="mt-5 border-t border-line/70 pt-4 text-sm leading-7 text-slate-300">{report.summary}</p>
        <p className="mt-2 text-[11px] leading-5 text-dim">报告保存岗位与简历快照；后续修改名单、岗位缓存或定制内容，不会静默改变本次历史评分。分数不是录用概率。</p>
      </section>

      <section className="panel-card mb-5 overflow-hidden">
        <div className="border-b border-line px-5 py-4">
          <h3 className="text-base font-bold text-slate-100">四维计分依据</h3>
          <p className="mt-1 text-xs text-dim">权重：技能 50% · 经验 20% · 薪资 15% · 地点 15%。未知维度按 50 分中性值并列入信息不足；窄屏可在表格内横向滚动查看依据。</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead className="bg-panel2/60 text-xs text-dim">
              <tr><th className="px-5 py-3 font-medium">维度</th><th className="px-3 py-3 font-medium">权重</th><th className="px-3 py-3 font-medium">得分</th><th className="px-3 py-3 font-medium">加权贡献</th><th className="px-5 py-3 font-medium">状态与依据</th></tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {report.dimensions.map(item => (
                <tr key={item.key}>
                  <td className="px-5 py-4 font-semibold text-slate-200">{item.label}</td>
                  <td className="px-3 py-4 font-mono text-xs text-dim">{item.weight}%</td>
                  <td className="px-3 py-4 font-mono tabular-nums text-slate-100">{item.score}</td>
                  <td className="px-3 py-4 font-mono tabular-nums text-dim">{item.weightedScore}</td>
                  <td className="px-5 py-4 text-xs leading-6 text-dim"><span className="mr-2 text-slate-300">{DIMENSION_STATUS[item.status]}</span>{item.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <EvidenceList title="已满足项" items={met} status="met" />
        <EvidenceList title="未满足项" items={missing} status="missing" />
        <EvidenceList title="信息不足项" items={unknown} status="unknown" />
      </div>

      <section className="panel-card mb-5 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-100">定制事项</h3>
            <p className="mt-1 text-xs text-dim">根据差距生成，可勾选并直接编辑，修改自动保存到本机；请只保留真实经历，不虚构技能、年限或数字。</p>
          </div>
          <Tag tone="safe">{report.customizations.filter(item => item.checked).length}/{report.customizations.length} 已勾选</Tag>
        </div>
        <div className="space-y-3">
          {report.customizations.map((item, index) => (
            <div key={item.id} className="rounded-lg border border-line bg-panel2/40 p-3">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={event => onChange({
                    customizations: report.customizations.map(candidate => candidate.id === item.id
                      ? { ...candidate, checked: event.target.checked }
                      : candidate),
                  })}
                  aria-label={`勾选定制事项 ${index + 1}`}
                  className="mt-1.5 size-4 shrink-0 accent-cyan-600"
                />
                <textarea
                  value={item.text}
                  onChange={event => onChange({
                    customizations: report.customizations.map(candidate => candidate.id === item.id
                      ? { ...candidate, text: event.target.value }
                      : candidate),
                  })}
                  aria-label={`编辑定制事项 ${index + 1}`}
                  rows={2}
                  className="min-w-0 flex-1 resize-y rounded-md border border-line bg-white px-3 py-2 text-sm leading-6 text-slate-800"
                />
              </div>
            </div>
          ))}
          {!report.customizations.length && <p className="text-sm text-dim">暂无定制事项，可在下方补充说明中记录。</p>}
        </div>
        <label className="mt-5 block text-sm font-semibold text-slate-200">
          可编辑的定制摘要
          <textarea
            value={report.customSummary}
            onChange={event => onChange({ customSummary: event.target.value })}
            rows={5}
            className="mt-2 w-full resize-y rounded-md border border-line bg-white px-3 py-2 text-sm leading-7 text-slate-800"
            aria-label="定制摘要"
          />
        </label>
        <label className="mt-4 block text-sm font-semibold text-slate-200">
          补充说明
          <textarea
            value={report.supplement}
            onChange={event => onChange({ supplement: event.target.value })}
            rows={4}
            placeholder="记录需要核实的信息、投递口径或其他补充材料…"
            className="mt-2 w-full resize-y rounded-md border border-line bg-white px-3 py-2 text-sm leading-7 text-slate-800 placeholder:text-slate-400"
            aria-label="定制补充说明"
          />
        </label>
      </section>
    </div>
  );
}

export default function CareerMatch({ go, params }: SectionProps) {
  const initial = useState(() => ({ reports: loadReports(), jobs: loadJobCache() }))[0];
  const [reports, setReports] = useState<MatchReport[]>(initial.reports.items);
  const [storageWarning, setStorageWarning] = useState([initial.reports.warning, initial.jobs.warning].filter(Boolean).join(" "));
  const [actionNotice, setActionNotice] = useState(params.get("created") === "1" ? "匹配报告已生成并保存在当前浏览器。" : "");
  const reportContextRequested = params.has("reportId");
  const jobContextRequested = params.has("jobId");
  const resumeContextRequested = params.has("resumeId");
  const hasJobOrResumeContext = jobContextRequested || resumeContextRequested;
  const hasAnyFlowContext = reportContextRequested || hasJobOrResumeContext;
  const reportId = params.get("reportId") || null;
  const jobId = params.get("jobId") || null;
  const resumeId = params.get("resumeId") || null;
  const selectedReport = reports.find(report => report.id === reportId);
  const requestedJob = findJobById(jobId, initial.jobs.items, reports);
  const requestedResume = getResumeProfile(resumeId);
  const missingReport = reportContextRequested && !selectedReport;

  function persistReports(next: MatchReport[]) {
    setReports(next);
    const result = saveReports(next);
    if (!result.ok) setStorageWarning(result.warning || "报告保存失败，请检查浏览器存储权限。");
    else setStorageWarning("");
  }

  function generateReport() {
    if (!requestedJob || !requestedResume || !jobId || !resumeId) return;
    const report = createMatchReport(requestedJob, requestedResume);
    persistReports(upsertReportInList(reports, report));
    go("careerCopilot", { reportId: report.id, created: "1" });
  }

  function changeReport(patch: Partial<Pick<MatchReport, "customizations" | "customSummary" | "supplement">>) {
    if (!selectedReport) return;
    persistReports(updateReportInList(reports, selectedReport.id, patch));
  }

  const linkMismatch = selectedReport && (
    (jobId && selectedReport.jobId !== jobId) ||
    (resumeId && selectedReport.resumeId !== resumeId)
  );

  return (
    <div>
      <SectionHeader
        code="MATCH REPORT // 本地确定性匹配"
        title="岗位匹配与定制"
        desc="通过 jobId 与 resumeId 关联现有岗位和评测简历，生成可解释、可刷新恢复的历史报告；不把整份岗位或简历放进 URL。"
      />
      <div className="mb-5 rounded-lg border border-line bg-panel2/60 px-4 py-3 text-xs leading-6 text-dim">
        本地评测数据：报告、定制事项和补充说明仅存于当前浏览器，不跨设备同步。评分只依据结构化岗位与人工维护的简历摘要；未配置模型时不发起模型请求，也不返回“模型分析成功”。
      </div>
      {storageWarning && <div role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-crit/30 bg-crit/10 px-3 py-2 text-sm text-crit"><AlertCircle className="mt-0.5 size-4 shrink-0" />{storageWarning}</div>}
      {actionNotice && <div role="status" className="mb-4 rounded-md border border-safe/30 bg-safe/10 px-3 py-2 text-sm text-safe">{actionNotice}</div>}
      {linkMismatch && <div role="alert" className="mb-4 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-warn">链接中的 jobId／resumeId 与报告快照不一致。当前仍展示 reportId 对应的历史报告，请核对来源链接。</div>}

      {selectedReport ? (
        <ReportView
          report={selectedReport}
          onBack={() => go("careerCopilot")}
          onGoJobs={() => go("jobs", { jobId: selectedReport.jobId })}
          onGoResumes={() => go("resumes", { jobId: selectedReport.jobId })}
          onCreateFollowUp={() => go("actions", {
            jobId: selectedReport.jobId,
            resumeId: selectedReport.resumeId,
            reportId: selectedReport.id,
          })}
          onChange={changeReport}
          onExport={() => {
            downloadReportMarkdown(selectedReport);
            setActionNotice("已生成 Markdown 定制说明下载；内容来自当前已保存的报告与编辑内容。");
          }}
        />
      ) : (
        <>
          {missingReport && (
            <div role="alert" className="mb-5 rounded-lg border border-crit/30 bg-crit/10 p-4 text-sm leading-6 text-crit">
              找不到 reportId「{reportId}」对应的报告，可能已被清理或链接不完整。未创建新的报告来冒充该历史记录；请从下方报告列表选择，或重新生成。
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => go("careerCopilot")}>查看全部报告</Button>
                <Button size="sm" variant="outline" onClick={() => go("jobs")}>返回岗位检索</Button>
              </div>
            </div>
          )}

          {!reportContextRequested && hasJobOrResumeContext && (
            <section className="panel-card mb-5 p-5 sm:p-6">
              <h3 className="text-base font-bold text-slate-100">确认本次匹配输入</h3>
              {(!jobId || !resumeId) ? (
                <div role="alert" className="mt-3 rounded-md border border-warn/30 bg-warn/10 p-3 text-sm leading-6 text-warn">
                  匹配链接缺少 {!jobId ? "jobId" : "resumeId"}。请重新选择岗位和简历，URL 不会传递整份内容。
                  <div className="mt-3 flex gap-2"><Button size="sm" variant="outline" onClick={() => go(jobId ? "resumes" : "jobs", jobId ? { jobId } : undefined)}>返回{jobId ? "简历库" : "岗位检索"}</Button></div>
                </div>
              ) : !requestedJob ? (
                <div role="alert" className="mt-3 rounded-md border border-crit/30 bg-crit/10 p-3 text-sm leading-6 text-crit">
                  找不到 jobId「{jobId}」对应的岗位。请返回岗位页重新选择；历史报告快照仍可在下方列表读取。
                  <Button size="sm" variant="outline" className="ml-3" onClick={() => go("jobs")}>返回岗位检索</Button>
                </div>
              ) : !requestedResume ? (
                <div role="alert" className="mt-3 rounded-md border border-crit/30 bg-crit/10 p-3 text-sm leading-6 text-crit">
                  找不到 resumeId「{resumeId}」对应的评测简历。请返回简历库重新选择，原有 8 份简历文件未被修改。
                  <Button size="sm" variant="outline" className="ml-3" onClick={() => go("resumes", { jobId })}>重新选择简历</Button>
                </div>
              ) : (
                <>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="rounded-lg border border-line bg-panel2/50 p-4">
                      <p className="text-xs text-dim">岗位 · {requestedJob.source === "fixture" ? "本地 fixture" : "前端岗位数据"}</p>
                      <p className="mt-2 break-all font-semibold text-slate-100">{requestedJob.company} · {requestedJob.title}</p>
                      <p className="mt-2 break-all font-mono text-[11px] text-dim">{jobId}</p>
                    </div>
                    <div className="rounded-lg border border-line bg-panel2/50 p-4">
                      <p className="text-xs text-dim">简历 · 人工维护的结构化摘要</p>
                      <p className="mt-2 break-all font-semibold text-slate-100">{requestedResume.name}</p>
                      <p className="mt-2 text-xs text-dim">{requestedResume.title} · {requestedResume.experienceYears ?? "经验未知"} 年经验</p>
                    </div>
                  </div>
                  <div className="mt-4 rounded-md border border-warn/20 bg-warn/5 p-3 text-xs leading-6 text-warn">
                    缺失薪资、地点或经验时按信息不足处理，未知维度使用 50 分中性值；技能空值、重复词和同义表达会先规范化。生成后保存快照，可继续编辑定制事项并导出 Markdown。
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Button onClick={generateReport}><ClipboardCheck className="size-4" />生成确定性匹配报告</Button>
                    <Button variant="outline" onClick={() => go("resumes", { jobId })}><ArrowLeft className="size-4" />更换简历</Button>
                    <Button variant="ghost" onClick={() => go("jobs", { jobId })}>返回岗位</Button>
                  </div>
                </>
              )}
            </section>
          )}

          {!hasAnyFlowContext && (
            <section className="mb-5 grid gap-3 sm:grid-cols-3">
              <div className="panel-card p-4"><p className="text-xs text-dim">1 · 岗位</p><p className="mt-1 text-sm font-semibold text-slate-200">从机会检索选择</p><Button variant="link" size="sm" className="mt-2 px-0" onClick={() => go("jobs")}>去岗位检索<ArrowRight className="size-4" /></Button></div>
              <div className="panel-card p-4"><p className="text-xs text-dim">2 · 简历</p><p className="mt-1 text-sm font-semibold text-slate-200">在简历库确认匹配</p><Button variant="link" size="sm" className="mt-2 px-0" onClick={() => go("resumes")}>去简历库<ArrowRight className="size-4" /></Button></div>
              <div className="panel-card p-4"><p className="text-xs text-dim">3 · 行动</p><p className="mt-1 text-sm font-semibold text-slate-200">报告创建跟进待办</p><Button variant="link" size="sm" className="mt-2 px-0" onClick={() => go("actions")}>去行动待办<ArrowRight className="size-4" /></Button></div>
            </section>
          )}

          <section className="panel-card p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-100"><History className="size-4" />历史匹配报告</h3>
                <p className="mt-1 text-xs text-dim">每份报告保留生成时快照；定制编辑会更新该报告，但不会覆盖其他历史报告。</p>
              </div>
              <Tag tone="dim">{reports.length} 份 · 本机</Tag>
            </div>
            {reports.length ? (
              <div className="divide-y divide-line/70">
                {reports.map(report => (
                  <article key={report.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h4 className="break-all text-sm font-semibold text-slate-200">{report.job.company} · {report.job.title}</h4>
                      <p className="mt-1 break-all text-xs text-dim">{report.resume.name} · {formatTime(report.generatedAt)}</p>
                      <p className="mt-1 font-mono text-[11px] text-dim">{report.id}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="font-mono text-lg text-slate-100">{report.score}<span className="ml-1 text-[11px] text-dim">/100</span></span>
                      <Button size="sm" variant="outline" onClick={() => go("careerCopilot", { reportId: report.id })}>打开报告</Button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="py-10 text-center">
                <Search className="mx-auto mb-3 size-7 text-dim" />
                <p className="text-sm text-slate-300">还没有匹配报告</p>
                <p className="mt-2 text-xs text-dim">从岗位详情选择简历，确认 jobId 与 resumeId 后即可生成。</p>
                <Button className="mt-4" variant="outline" onClick={() => go("jobs")}>去选择岗位</Button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
