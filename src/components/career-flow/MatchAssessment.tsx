import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DeterministicBadge,
  LocalDataBanner,
  StorageWarning,
} from "./FlowUi";
import { resolveJob } from "@/features/career-flow/jobs";
import { resolveResume } from "@/features/career-flow/resumes";
import { parseReturnTo, pushHashParams, useRouteParams } from "@/features/career-flow/navigation";
import { usePersistentCollection } from "@/features/career-flow/storage";
import {
  REPORT_STORAGE_KEY,
  buildMatchReport,
  downloadReportMarkdown,
  updateReportCustomization,
  validateReport,
} from "@/features/career-flow/reports";
import type {
  CustomizationItem,
  GoToSection,
  MatchDimension,
  MatchReport,
} from "@/features/career-flow/types";
import { cn } from "@/lib/utils";

const STATUS_LABELS: Record<MatchDimension["status"], string> = {
  matched: "已满足",
  partial: "部分满足",
  unmet: "未满足",
  insufficient: "信息不足",
};

function ScoreMeter({ dimension }: { dimension: MatchDimension }) {
  const tone =
    dimension.status === "matched"
      ? "bg-emerald-600"
      : dimension.status === "partial"
        ? "bg-amber-500"
        : dimension.status === "unmet"
          ? "bg-red-500"
          : "bg-slate-400";
  return (
    <div className="rounded-lg border border-line bg-white/55 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-slate-800">{dimension.label} <span className="text-xs font-normal text-dim">权重 {dimension.weight}%</span></span>
        <span className="font-mono text-sm font-bold text-slate-900">{dimension.score}</span>
      </div>
      <div
        role="progressbar"
        aria-label={`${dimension.label}得分`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={dimension.score}
        aria-valuetext={`${dimension.score} 分，${STATUS_LABELS[dimension.status]}`}
        className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"
      >
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${dimension.score}%` }} />
      </div>
      <p className="mt-2 text-xs font-medium text-slate-600">{STATUS_LABELS[dimension.status]}</p>
      <ul className="mt-1 space-y-1 text-xs leading-5 text-dim">
        {dimension.evidence.map((text, index) => <li key={`${index}-${text}`}>{text}</li>)}
      </ul>
    </div>
  );
}

function ReportView({
  report,
  onChange,
  onExport,
  onCreateFollowUp,
  onBackToJob,
  onBackToResume,
  onStartNew,
  onReturnTargets,
}: {
  report: MatchReport;
  onChange: (next: MatchReport) => void;
  onExport: () => void;
  onCreateFollowUp: () => void;
  onBackToJob: () => void;
  onBackToResume: () => void;
  onStartNew: () => void;
  onReturnTargets?: () => void;
}) {
  const { result, jobSnapshot: job, resumeSnapshot: resume } = report;

  function patchItems(customizationItems: CustomizationItem[]) {
    onChange(updateReportCustomization(report, {
      customSummary: report.customSummary,
      notes: report.notes,
      customizationItems,
    }));
  }

  function updateItem(id: string, patch: Partial<CustomizationItem>) {
    patchItems(report.customizationItems.map(item => item.id === id ? { ...item, ...patch } : item));
  }

  function addItem() {
    const item: CustomizationItem = {
      id: `custom-manual-${Date.now().toString(36)}`,
      text: "新的定制事项",
      detail: "补充具体修改位置、证据和完成标准。",
      done: false,
    };
    patchItems([...report.customizationItems, item]);
  }

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-xl border border-line bg-white/60">
        <div className="border-b border-line bg-panel2/60 p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DeterministicBadge />
                {job.fixture && <span className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">岗位为本地评测 fixture</span>}
              </div>
              <h2 className="mt-3 break-words text-xl font-bold text-slate-100">{job.company} · {job.title}</h2>
              <p className="mt-1 break-all text-xs text-dim">
                简历：{resume.name} · reportId: {report.reportId}
              </p>
              <p className="mt-1 text-xs text-dim">生成于 {new Date(report.createdAt).toLocaleString("zh-CN")}</p>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-center">
                <div data-testid="match-total" className="font-mono text-4xl font-bold tabular-nums text-live">{result.total}</div>
                <div className="mt-1 text-[11px] text-dim">/ 100 总分</div>
              </div>
            </div>
          </div>
          <p className="mt-4 rounded-md border border-line bg-white/60 p-3 text-xs leading-6 text-slate-600">{result.summary}</p>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
          {result.dimensions.map(dimension => <ScoreMeter key={dimension.key} dimension={dimension} />)}
        </div>

        <div className="grid gap-4 border-t border-line p-4 sm:p-5 lg:grid-cols-3">
          <EvidenceList title="已满足／部分满足" items={result.satisfied.map(item => item.text)} tone="safe" />
          <EvidenceList title="未满足项" items={result.gaps.map(item => item.text)} tone="crit" />
          <EvidenceList title="信息不足项" items={result.insufficient.map(item => item.text)} tone="warn" />
        </div>
      </section>

      <section className="panel-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-100"><FileText className="size-4 text-live" />可编辑定制摘要</h3>
            <p className="mt-1 text-xs text-dim">编辑只更新定制内容，不会改写岗位／简历快照和原始评分。</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onStartNew}>基于同一岗位简历生成新报告</Button>
        </div>
        <textarea
          aria-label="定制摘要"
          value={report.customSummary}
          onChange={event => onChange(updateReportCustomization(report, {
            customSummary: event.target.value,
            notes: report.notes,
            customizationItems: report.customizationItems,
          }))}
          rows={10}
          className="mt-4 w-full resize-y rounded-md border border-input bg-white px-3 py-2 text-sm leading-6 text-slate-900"
        />
      </section>

      <section className="panel-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-100"><ClipboardList className="size-4 text-live" />定制事项</h3>
            <p className="mt-1 text-xs text-dim">可勾选完成、直接修改事项与依据，也可新增或删除。</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={addItem}><Plus className="size-4" />新增事项</Button>
        </div>
        <div className="mt-4 space-y-3">
          {report.customizationItems.map((item, index) => (
            <article key={item.id} className="rounded-lg border border-line bg-white/55 p-3">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={item.done}
                  onChange={event => updateItem(item.id, { done: event.target.checked })}
                  aria-label={`完成事项 ${index + 1}`}
                  className="mt-2 size-4 shrink-0 accent-emerald-600"
                />
                <div className="min-w-0 flex-1">
                  <Input
                    value={item.text}
                    onChange={event => updateItem(item.id, { text: event.target.value })}
                    aria-label={`定制事项 ${index + 1} 标题`}
                    className={cn("h-9 bg-white text-sm font-medium", item.done && "text-slate-400 line-through")}
                  />
                  <textarea
                    value={item.detail}
                    onChange={event => updateItem(item.id, { detail: event.target.value })}
                    aria-label={`定制事项 ${index + 1} 依据`}
                    rows={2}
                    className="mt-2 w-full resize-y rounded-md border border-input bg-white px-3 py-2 text-xs leading-5 text-slate-600"
                  />
                </div>
                <Button type="button" size="sm" variant="ghost" onClick={() => patchItems(report.customizationItems.filter(candidate => candidate.id !== item.id))} aria-label={`删除事项 ${index + 1}`} className="shrink-0 text-crit">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </article>
          ))}
          {!report.customizationItems.length && <p className="py-6 text-center text-sm text-dim">暂无定制事项，可点击“新增事项”。</p>}
        </div>
      </section>

      <section className="panel-card p-4 sm:p-5">
        <h3 className="text-base font-bold text-slate-100">补充说明</h3>
        <p className="mt-1 text-xs text-dim">将随 Markdown 定制说明一起导出，例如内推人、待确认信息或投递策略。</p>
        <textarea
          aria-label="补充说明"
          value={report.notes}
          onChange={event => onChange(updateReportCustomization(report, {
            customSummary: report.customSummary,
            notes: event.target.value,
            customizationItems: report.customizationItems,
          }))}
          rows={4}
          placeholder="记录需要人工确认的内容；不要填写真实密钥或敏感个人信息。"
          className="mt-3 w-full resize-y rounded-md border border-input bg-white px-3 py-2 text-sm leading-6 text-slate-900"
        />
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="button" onClick={onCreateFollowUp} data-testid="create-followup" className="min-h-11"><CheckCircle2 className="size-4" />创建投递跟进</Button>
        <Button type="button" variant="outline" onClick={onExport} data-testid="export-report" className="min-h-11"><Download className="size-4" />导出 Markdown 定制说明</Button>
        <Button type="button" variant="ghost" onClick={onBackToJob} className="min-h-11"><ArrowLeft className="size-4" />返回岗位</Button>
        <Button type="button" variant="ghost" onClick={onBackToResume} className="min-h-11">返回简历库</Button>
        {onReturnTargets && (
          <Button type="button" variant="ghost" onClick={onReturnTargets} className="min-h-11">返回目标名单</Button>
        )}
      </div>
    </div>
  );
}

function EvidenceList({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone: "safe" | "crit" | "warn";
}) {
  const color = tone === "safe" ? "text-safe" : tone === "crit" ? "text-crit" : "text-warn";
  return (
    <div>
      <h4 className={cn("mb-2 text-xs font-bold", color)}>{title} · {items.length}</h4>
      {items.length ? (
        <ul className="space-y-2 text-xs leading-5 text-dim">
          {items.map((text, index) => <li key={`${index}-${text}`} className="break-words">{text}</li>)}
        </ul>
      ) : <p className="text-xs text-dim">无</p>}
    </div>
  );
}

export default function MatchAssessment({ go }: { go: GoToSection }) {
  const params = useRouteParams();
  const reportId = params.get("reportId") || "";
  const jobId = params.get("jobId") || "";
  const resumeId = params.get("resumeId") || "";
  const returnTo = params.get("returnTo") || "";
  const companyContext = params.get("company") || "";
  const keywordContext = params.get("keyword") || "";

  const reportStore = usePersistentCollection(REPORT_STORAGE_KEY, "reports", validateReport);
  const existingReport = reportId
    ? reportStore.items.find(item => item.reportId === reportId) || null
    : null;
  const [report, setReport] = useState<MatchReport | null>(existingReport);
  const [notice, setNotice] = useState("");

  const job = useMemo(() => jobId ? resolveJob(jobId) : null, [jobId]);
  const resumeFile = useMemo(() => resumeId ? resolveResume(resumeId) : null, [resumeId]);
  const returnRoute = parseReturnTo(returnTo, ["targetCompanies"]);

  function navigate(section: string, nextParams?: Record<string, string | undefined>) {
    go(section, nextParams);
  }

  function returnToTargetList() {
    if (returnRoute) navigate(returnRoute.section, Object.fromEntries(returnRoute.params.entries()));
    else navigate("targetCompanies", { view: "list" });
  }

  function persist(next: MatchReport) {
    setReport(next);
    reportStore.update(current => {
      const exists = current.some(item => item.reportId === next.reportId);
      return exists
        ? current.map(item => item.reportId === next.reportId ? next : item)
        : [next, ...current].slice(0, 50);
    });
  }

  function generate() {
    if (!job || !resumeFile) return;
    const now = new Date().toISOString();
    const candidate = buildMatchReport({ job, resumeFile, now });
    const ids = new Set(reportStore.items.map(item => item.reportId));
    let unique = candidate;
    let suffix = 2;
    while (ids.has(unique.reportId)) {
      unique = { ...candidate, reportId: `${candidate.reportId}-${suffix}` };
      suffix += 1;
    }
    const saved = reportStore.update(current => [unique, ...current].slice(0, 50));
    setReport(unique);
    setNotice(saved ? "报告已保存到当前浏览器。" : "报告已在当前页面生成，但浏览器存储不可用，刷新后可能丢失。");
    if (saved) {
      // 新增历史记录：浏览器后退可回到岗位/简历确认，而不是直接跳过输入页。
      pushHashParams("careerCopilot", {
        reportId: unique.reportId,
        company: companyContext || unique.jobSnapshot.company,
        keyword: keywordContext || undefined,
        returnTo: returnTo || undefined,
      });
    }
  }

  function createFollowUp() {
    if (!report) return;
    navigate("actions", {
      jobId: report.jobId,
      resumeId: report.resumeId,
      reportId: report.reportId,
      returnTo: returnTo || undefined,
    });
  }

  function backToJob() {
    const id = report?.jobId || jobId;
    const company = report?.jobSnapshot.company || companyContext;
    navigate("jobs", {
      jobId: id || undefined,
      company: company || undefined,
      keyword: keywordContext || undefined,
      returnTo: returnTo || undefined,
    });
  }

  function backToResume() {
    const id = report?.jobId || jobId;
    const company = report?.jobSnapshot.company || companyContext;
    navigate("resumes", {
      jobId: id || undefined,
      company: company || undefined,
      keyword: keywordContext || undefined,
      returnTo: returnTo || undefined,
    });
  }

  if (report) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8">
        <LocalDataBanner />
        <StorageWarning status={reportStore.status} dropped={reportStore.dropped} writeError={reportStore.writeError} onRepair={reportStore.repair} onReset={reportStore.reset} />
        {notice && <p role="status" className="mb-4 rounded-md border border-safe/30 bg-safe/10 px-3 py-2 text-sm text-safe">{notice}</p>}
        <ReportView
          report={report}
          onChange={persist}
          onExport={() => downloadReportMarkdown(report)}
          onCreateFollowUp={createFollowUp}
          onBackToJob={backToJob}
          onBackToResume={backToResume}
          onReturnTargets={returnRoute ? returnToTargetList : undefined}
          onStartNew={() => navigate("careerCopilot", {
            jobId: report.jobId,
            resumeId: report.resumeId,
            returnTo: returnTo || undefined,
          })}
        />
      </div>
    );
  }

  const missingReferences: string[] = [];
  if (!reportId && !jobId) missingReferences.push("缺少 jobId");
  if (!reportId && !resumeId) missingReferences.push("缺少 resumeId");
  if (jobId && !job) missingReferences.push("jobId 对应的岗位不存在或本地缓存已清理");
  if (resumeId && !resumeFile) missingReferences.push("resumeId 对应的简历不存在");

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8">
      <LocalDataBanner />
      <StorageWarning status={reportStore.status} dropped={reportStore.dropped} writeError={reportStore.writeError} onRepair={reportStore.repair} onReset={reportStore.reset} />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">岗位匹配评估</h1>
          <p className="mt-1 text-sm leading-6 text-dim">读取岗位与简历的本地结构化数据，按固定权重生成可复核报告。</p>
        </div>
        <DeterministicBadge />
      </div>

      {reportId && !existingReport && (
        <div role="alert" className="mb-5 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          <p className="flex items-center gap-2 font-bold"><AlertCircle className="size-4" />找不到 reportId 对应的匹配报告</p>
          <p className="mt-1 text-xs leading-5">
            报告只保存在当前浏览器；直接打开其他设备、清理本地数据或 reportId 拼写错误都会导致无法读取。
            不会用其他报告冒充该报告。
          </p>
        </div>
      )}

      {missingReferences.length > 0 && (
        <div role="alert" className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-bold">无法开始匹配</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5">
            {missingReferences.map(item => <li key={item}>{item}</li>)}
          </ul>
          <p className="mt-2 text-xs leading-5">请从岗位详情选择简历，再由简历库确认进入；不要通过 URL 传递整份岗位或简历内容。</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => navigate("jobs")}>去机会检索</Button>
            {job && <Button type="button" size="sm" variant="outline" onClick={backToResume}>返回简历库选择简历</Button>}
            <Button type="button" size="sm" variant="ghost" onClick={returnToTargetList}>返回目标名单</Button>
          </div>
        </div>
      )}

      {job && resumeFile && (
        <section className="panel-card mb-5 p-5">
          <h2 className="text-lg font-bold text-slate-100">确认本次匹配输入</h2>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-white/55 p-3">
              <dt className="text-xs text-dim">岗位</dt>
              <dd className="mt-1 font-semibold text-slate-800">{job.company} · {job.title}</dd>
              <dd className="mt-1 break-all font-mono text-[11px] text-dim">{job.jobId}</dd>
            </div>
            <div className="rounded-lg border border-line bg-white/55 p-3">
              <dt className="text-xs text-dim">简历</dt>
              <dd className="mt-1 break-all font-semibold text-slate-800">{resumeFile.name}</dd>
              <dd className="mt-1 font-mono text-[11px] text-dim">{resumeFile.id}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-5 text-dim">
            评分权重：技能 50%、经验 20%、薪资 15%、地点 15%。信息不足维度按 50 分中性处理并单独标注，
            不会当作完全匹配。报告生成时保存岗位与简历快照。
          </p>
          <Button type="button" onClick={generate} data-testid="generate-report" className="mt-4 min-h-11">
            <Sparkles className="size-4" />生成确定性匹配报告
          </Button>
        </section>
      )}

      {!reportId && !jobId && !resumeId && (
        <section className="panel-card mb-5 p-5 text-center">
          <FileText className="mx-auto mb-3 size-8 text-dim" />
          <h2 className="text-base font-bold text-slate-100">从一个岗位和一份简历开始</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-dim">
            在机会检索中打开岗位详情并选择“选择简历评估”，然后在简历库点击“用于此岗位匹配”。
            原有 AI 求职助手仍可通过上方标签使用，模型未配置时不会伪造分析成功。
          </p>
          <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
            <Button type="button" onClick={() => navigate("jobs")}>去选择岗位<ArrowRight className="size-4" /></Button>
            <Button type="button" variant="outline" onClick={() => navigate("resumes")}>浏览简历库</Button>
          </div>
        </section>
      )}

      {reportStore.items.length > 0 && (
        <section className="panel-card p-4 sm:p-5">
          <h2 className="text-base font-bold text-slate-100">本机历史报告</h2>
          <p className="mt-1 text-xs text-dim">最多保留最近 50 份；打开历史报告读取的是生成时快照。</p>
          <div className="mt-3 divide-y divide-line">
            {reportStore.items.slice(0, 10).map(item => (
              <button
                key={item.reportId}
                type="button"
                onClick={() => navigate("careerCopilot", { reportId: item.reportId, returnTo: returnTo || undefined })}
                className="flex min-h-14 w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:text-live"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-200">{item.jobSnapshot.company} · {item.jobSnapshot.title}</span>
                  <span className="mt-0.5 block text-xs text-dim">{item.resumeSnapshot.name} · {new Date(item.createdAt).toLocaleString("zh-CN")}</span>
                </span>
                <span className="font-mono text-lg font-bold text-live">{item.result.total}</span>
                <ArrowRight className="size-4 text-dim" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
