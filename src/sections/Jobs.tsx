import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BookmarkPlus,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronDown,
  Clock3,
  ExternalLink,
  FileCheck2,
  FlaskConical,
  LoaderCircle,
  MapPin,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/chrome";
import { cn } from "@/lib/utils";
import { COMPANY_SEEDS } from "@/data/companies";
import {
  JOB_COMPANIES,
  type CompanyId,
  type JobCandidate,
  type JobSearchResult,
  type OfficialJob,
} from "@contracts/jobs";
import { TARGET_STATUS_LABELS, type CareerJob } from "@contracts/careerFlow";
import {
  buildFixtureSearchResult,
  findJobById,
  mergeJobCache,
  normalizeJob,
  stableHash,
} from "@/lib/jobFixtures";
import { buildSectionHash, safeReturnQuery } from "@/lib/careerNavigation";
import {
  loadCustomCompanies,
  loadJobCache,
  loadReports,
  loadTargets,
  markTargetSearchStarted,
  sanitizeJob,
  saveJobCache,
  saveTargets,
} from "@/lib/careerFlowStore";
import type { SectionProps } from "./types";

type SavedJob = CareerJob & { active: boolean; savedAt: string };

type CandidateSelection = {
  company: string;
  keyword: string;
  candidates: JobCandidate[];
  notice?: string;
};

function readSavedJobs(): SavedJob[] {
  try {
    const parsed = JSON.parse(localStorage.getItem("ops-jobs-v2") || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap(value => {
      if (!value || typeof value !== "object") return [];
      const raw = value as Record<string, unknown>;
      const withId = {
        ...raw,
        id: typeof raw.id === "string" && raw.id ? raw.id : `legacy:${stableHash(String(raw.url || raw.title || ""))}`,
      };
      const job = sanitizeJob(withId);
      if (!job) return [];
      const savedAt = typeof raw.savedAt === "string" && !Number.isNaN(new Date(raw.savedAt).getTime())
        ? raw.savedAt
        : new Date(0).toISOString();
      return [{ ...normalizeJob(job), active: raw.active !== false, savedAt }];
    });
  } catch {
    return [];
  }
}

function splitLines(text: string) {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function CompanyPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className="mb-2 block text-sm font-medium" htmlFor="job-company">
        公司
      </label>
      <div className="relative">
        <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <Input
          id="job-company"
          list="company-options"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder="输入任意企业，如：大疆创新"
          className="h-11 bg-white pl-9"
        />
        <datalist id="company-options">
          {JOB_COMPANIES.map(company => (
            <option key={company.id} value={company.name} />
          ))}
        </datalist>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {JOB_COMPANIES.map(company => (
          <button
            key={company.id}
            type="button"
            onClick={() => onChange(company.name)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              value === company.name
                ? "border-[#dd4b39] bg-[#fff3f0] text-[#b73827]"
                : "border-[#e1ddd5] bg-white text-slate-600 hover:border-[#c8c1b5]"
            )}
          >
            {company.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function JobDetail({ job }: { job: OfficialJob }) {
  const description = splitLines(job.description);
  const requirement = splitLines(job.requirement);
  return (
    <div className="mt-4 grid gap-4 border-t border-[#ebe7df] pt-4 lg:grid-cols-2">
      <div>
        <h4 className="mb-2 text-xs font-bold tracking-wider text-slate-500">
          岗位职责
        </h4>
        <div className="space-y-2 text-sm leading-6 text-slate-700">
          {description.length ? (
            description.map((line, i) => <p key={i}>{line}</p>)
          ) : (
            <p>请打开官网查看完整职责。</p>
          )}
        </div>
      </div>
      <div>
        <h4 className="mb-2 text-xs font-bold tracking-wider text-slate-500">
          任职要求
        </h4>
        <div className="space-y-2 text-sm leading-6 text-slate-700">
          {requirement.length ? (
            requirement.map((line, i) => <p key={i}>{line}</p>)
          ) : (
            <p>请打开官网查看完整要求。</p>
          )}
        </div>
      </div>
    </div>
  );
}

function ResultCard({
  job,
  saved,
  onSave,
  onAssess,
}: {
  job: OfficialJob;
  saved: boolean;
  onSave: () => void;
  onAssess: (job: OfficialJob) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const fixture = (job as CareerJob).source === "fixture" || job.id.startsWith("fixture:");
  return (
    <article className="border-b border-[#e9e4da] py-5 last:border-b-0 sm:px-1">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-[#bd3d2b]">{job.company}</span>
            {job.category && <span>{job.category}</span>}
            {job.department && (
              <span className="max-w-full truncate">{job.department}</span>
            )}
          </div>
          {fixture ? (
            <span className="inline-flex max-w-full items-start gap-1.5 text-left text-base font-bold leading-6 text-slate-900 sm:text-lg">
              <span>{job.title}</span>
              <FlaskConical className="mt-1 size-4 shrink-0 text-amber-600" aria-label="本地评测 fixture" />
            </span>
          ) : (
            <a
              href={job.url}
              target="_blank"
              rel="noreferrer"
              className="group inline-flex max-w-full items-start gap-1.5 text-left text-base font-bold leading-6 text-slate-900 hover:text-[#bd3d2b] sm:text-lg"
            >
              <span>{job.title}</span>
              <ArrowUpRight className="mt-1 size-4 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
            </a>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              {job.location || "地点未知"}
            </span>
            {job.updatedAt && (
              <span className="inline-flex items-center gap-1">
                <Clock3 className="size-3.5" />
                更新 {job.updatedAt}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setExpanded(v => !v)}
            aria-expanded={expanded}
          >
            {expanded ? "收起" : "看详情"}
            <ChevronDown
              className={cn(
                "size-4 transition-transform",
                expanded && "rotate-180"
              )}
            />
          </Button>
          <Button variant="default" size="sm" onClick={() => onAssess(job)}>
            <FileCheck2 className="size-4" />选择简历评估
          </Button>
          <Button
            variant={saved ? "secondary" : "outline"}
            size="sm"
            onClick={onSave}
            disabled={saved}
          >
            {saved ? (
              <Check className="size-4" />
            ) : (
              <BookmarkPlus className="size-4" />
            )}
            {saved ? "已收藏" : "收藏"}
          </Button>
        </div>
      </div>
      <p
        className={cn(
          "mt-3 whitespace-pre-line text-sm leading-6 text-slate-600",
          !expanded && "line-clamp-2"
        )}
      >
        {job.description || job.requirement}
      </p>
      {expanded && <JobDetail job={job} />}
      {fixture ? (
        <p className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
          <FlaskConical className="size-3" />本地评测 fixture · 无真实岗位详情链接
        </p>
      ) : job.url ? (
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#bd3d2b] hover:underline"
        >
          打开公司官网岗位页 <ExternalLink className="size-3" />
        </a>
      ) : null}
    </article>
  );
}

export default function Jobs({ go, params }: SectionProps) {
  const initialStores = useState(() => ({
    targets: loadTargets(),
    customCompanies: loadCustomCompanies(),
    jobCache: loadJobCache(),
    reports: loadReports(),
  }))[0];
  const [targets, setTargets] = useState(initialStores.targets.items);
  const targetContextRequested = params.has("targetId");
  const targetId = params.get("targetId") || null;
  const target = targets.find(item => item.id === targetId);
  const targetCompany = target
    ? [...initialStores.customCompanies.items, ...COMPANY_SEEDS]
        .find(company => company.id === target.companyId) ||
      JOB_COMPANIES.find(company => company.id === target.companyId)
    : undefined;
  const jobContextRequested = params.has("jobId");
  const linkedJobId = params.get("jobId") || null;
  const [linkedJob] = useState<CareerJob | undefined>(() =>
    findJobById(linkedJobId, initialStores.jobCache.items, initialStores.reports.items),
  );
  const jobCacheRef = useRef(initialStores.jobCache.items);

  const [companyInput, setCompanyInput] = useState(
    params.get("company") || targetCompany?.name || linkedJob?.company || "腾讯",
  );
  const [keyword, setKeyword] = useState(params.get("keyword") || "产品经理");
  const [tab, setTab] = useState<"search" | "saved">("search");
  const [result, setResult] = useState<JobSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [candidateSelection, setCandidateSelection] =
    useState<CandidateSelection | null>(null);
  const [selectedOfficialUrl, setSelectedOfficialUrl] = useState("");
  const [candidateLoadingUrl, setCandidateLoadingUrl] = useState("");
  const [groupIndex, setGroupIndex] = useState(0);
  const [savedJobs, setSavedJobs] = useState<SavedJob[]>(readSavedJobs);
  const [savedFilter, setSavedFilter] = useState<"active" | "inactive">(
    "active"
  );
  const [storageWarning, setStorageWarning] = useState(
    [
      initialStores.targets.warning,
      initialStores.customCompanies.warning,
      initialStores.jobCache.warning,
      initialStores.reports.warning,
    ].filter(Boolean).join(" "),
  );
  const [contextWarning] = useState(() => {
    if (targetContextRequested && !targetId) return "目标公司链接缺少 targetId；当前仍可使用岗位检索，但不会更新名单状态。请返回目标名单重新选择。";
    if (targetId && !target) return "目标名单条目不存在或已被移除；仍可按当前公司名检索，但不会更新名单状态。请返回目标名单重新选择。";
    if (targetId && target && !targetCompany) return "名单关联的公司目录记录缺失；个人备注仍保留在本地存储中，但当前无法自动带出公司名。请返回名单检查。";
    if (jobContextRequested && !linkedJobId) return "岗位链接缺少 jobId，无法恢复关联岗位。请返回岗位检索重新选择；URL 不包含完整岗位内容。";
    if (linkedJobId && !findJobById(linkedJobId, initialStores.jobCache.items, initialStores.reports.items)) {
      return "岗位 ID 不存在，或本地岗位缓存与历史报告均已损坏／清理。请返回岗位检索重新选择；未加载整份岗位内容到 URL。";
    }
    return "";
  });

  useEffect(() => {
    try {
      localStorage.setItem("ops-jobs-v2", JSON.stringify(savedJobs));
    } catch {
      setStorageWarning("浏览器存储不可用，收藏状态可能无法在刷新后恢复。");
    }
  }, [savedJobs]);

  const savedUrls = useMemo(
    () => new Set(savedJobs.map(job => job.url)),
    [savedJobs]
  );
  const visibleSaved = savedJobs.filter(
    job => job.active === (savedFilter === "active")
  );
  const keywordGroups = result?.keywordGroups?.length
    ? result.keywordGroups
    : result
      ? [
          {
            label: result.keyword || "全部岗位",
            terms: [] as string[],
            total: result.jobs.length,
            jobs: result.jobs,
          },
        ]
      : [];
  const activeKeywordGroup =
    keywordGroups[Math.min(groupIndex, Math.max(0, keywordGroups.length - 1))];

  function resolveCompany(): CompanyId | "custom" {
    const normalized = companyInput.trim().toLowerCase().replace(/\s/g, "");
    return (
      JOB_COMPANIES.find(company =>
        [company.id, company.name, ...company.aliases].some(
          alias => alias.toLowerCase().replace(/\s/g, "") === normalized
        )
      )?.id || "custom"
    );
  }

  function rememberJobs(jobs: OfficialJob[]) {
    if (!jobs.length) return;
    const normalized = jobs.map(normalizeJob);
    const next = mergeJobCache(jobCacheRef.current, normalized);
    jobCacheRef.current = next;
    const saved = saveJobCache(next);
    if (!saved.ok) setStorageWarning(saved.warning || "岗位关联信息无法保存，刷新后可能无法从深链恢复。");
  }

  function markSearchStarted() {
    if (!targetId) return;
    const marked = markTargetSearchStarted(targets, targetId);
    if (!marked.found) {
      setNotice("未找到目标名单条目，本次检索不会更新名单；公司名和现有名单数据未被改写。");
      return;
    }
    setTargets(marked.targets);
    const saved = saveTargets(marked.targets);
    if (!saved.ok) setStorageWarning(saved.warning || "检索时间未能写入目标名单。");
  }

  function returnToCompanies() {
    const allowedKeys = ["view", "q", "industry", "direction", "type", "listQ", "listIndustry", "priority", "status", "tag", "searched"];
    const query = safeReturnQuery(params.get("return"), allowedKeys);
    query.set("view", query.get("view") || (targetContextRequested ? "list" : "discover"));
    query.set("restore", "1");
    go("companies", query);
  }

  function assessJob(job: OfficialJob) {
    const normalized = normalizeJob(job);
    rememberJobs([normalized]);
    const current = new URLSearchParams(window.location.hash.split("?")[1] || "");
    current.set("jobId", normalized.id);
    const nextHash = buildSectionHash("jobs", current);
    window.history.replaceState(window.history.state, "", nextHash);
    go("resumes", {
      jobId: normalized.id,
      from: "jobs",
      return: current.toString(),
    });
  }

  function loadFixtureJobs() {
    if (!companyInput.trim()) {
      setError("请先输入公司名，再加载本地评测岗位。");
      return;
    }
    markSearchStarted();
    resetSearchTarget();
    const next = buildFixtureSearchResult(companyInput.trim(), keyword.trim());
    setResult(next);
    setError("");
    setNotice("已加载本地评测 fixture；这不是官网检索结果，也不代表目标公司存在这些岗位。");
    setTab("search");
    rememberJobs(next.jobs);
  }

  function resetSearchTarget() {
    setSelectedOfficialUrl("");
    setCandidateSelection(null);
    setCandidateLoadingUrl("");
    setResult(null);
    setGroupIndex(0);
  }

  function updateCompany(value: string) {
    setCompanyInput(value);
    resetSearchTarget();
  }

  function updateKeyword(value: string) {
    setKeyword(value);
    resetSearchTarget();
  }

  async function performSearch(forceRefresh: boolean, officialUrl = "") {
    const companyId = resolveCompany();
    if (!companyInput.trim()) {
      setError("请输入企业名称，例如“大疆创新”。");
      return;
    }
    markSearchStarted();
    setLoading(true);
    setError("");
    setNotice("");
    setResult(null);
    setGroupIndex(0);
    setTab("search");
    try {
      const params = new URLSearchParams({
        company: companyId,
        keyword: keyword.trim(),
      });
      if (companyId === "custom") {
        params.set("companyName", companyInput.trim());
        if (officialUrl) params.set("officialUrl", officialUrl);
      }
      if (forceRefresh) params.set("refresh", "1");
      const response = await fetch(`/api/jobs/search?${params}`);
      const responseText = await response.text();
      let payload: Partial<JobSearchResult> & { error?: string };
      try {
        payload = JSON.parse(responseText) as Partial<JobSearchResult> & { error?: string };
      } catch {
        throw new Error(
          `服务端返回了非 JSON 响应（HTTP ${response.status}），可能是登录态过期、网关超时或官网拦截页，可点“重试当前检索”再试一次。`
        );
      }
      if (!response.ok) throw new Error(payload.error || `检索失败（HTTP ${response.status}）`);

      if (payload.requiresSelection) {
        setSelectedOfficialUrl(officialUrl || "");
        setCandidateSelection({
          company: companyInput.trim(),
          keyword: keyword.trim(),
          candidates: payload.candidates || [],
          notice: payload.notice,
        });
        return;
      }

      const nextResult = payload as JobSearchResult;
      setCandidateSelection(null);
      setSelectedOfficialUrl(nextResult.selectedOfficialUrl || officialUrl);
      setResult(nextResult);
      rememberJobs(nextResult.keywordGroups?.flatMap(group => group.jobs) || nextResult.jobs);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "官网暂时无法访问，请稍后重试。"
      );
    } finally {
      setLoading(false);
      setCandidateLoadingUrl("");
    }
  }

  async function searchJobs(event?: FormEvent, forceRefresh = false) {
    event?.preventDefault();
    await performSearch(forceRefresh, selectedOfficialUrl);
  }

  async function chooseCandidate(candidate: JobCandidate) {
    // 先记住已确认入口：即使本次请求失败，错误框的“重试当前检索”仍会带上 officialUrl。
    setSelectedOfficialUrl(candidate.url);
    setCandidateLoadingUrl(candidate.url);
    setError("");
    await performSearch(true, candidate.url);
  }

  async function retryCurrentSearch() {
    await performSearch(true, selectedOfficialUrl);
  }

  function saveJob(job: OfficialJob) {
    if (savedUrls.has(job.url)) return;
    const normalized = normalizeJob(job);
    setSavedJobs(jobs => [
      { ...normalized, active: true, savedAt: new Date().toISOString() },
      ...jobs,
    ]);
  }

  return (
    <div>
      <SectionHeader
        code="LIVE"
        title="机会检索"
        desc="常用公司直接查官网；也可输入其他企业名称，先发现官方招聘入口再检索。官网结果缓存 10 分钟，可手动刷新。"
      />

      {(targetContextRequested || params.get("from") === "companies") && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel2/70 px-4 py-3">
          <div className="min-w-0 text-xs leading-5 text-dim">
            <p className="font-semibold text-slate-200">来自目标公司的逐家检索</p>
            {target ? (
              <p>
                名单状态：{TARGET_STATUS_LABELS[target.status]}
                {target.lastSearchedAt ? ` · 最近发起 ${new Date(target.lastSearchedAt).toLocaleString("zh-CN")}` : " · 尚未发起检索"}
                。发起检索只记录动作，不代表已经获得岗位。
              </p>
            ) : <p>未关联到有效名单条目，仍可使用原有岗位检索。</p>}
          </div>
          <Button variant="outline" size="sm" onClick={returnToCompanies}>
            <ArrowLeft className="size-4" />返回目标名单
          </Button>
        </div>
      )}

      {contextWarning && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-800">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />{contextWarning}
        </div>
      )}
      {storageWarning && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">{storageWarning}</div>}
      {notice && <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs leading-5 text-emerald-800">{notice}</div>}

      {linkedJob && (
        <section className="mb-6 rounded-xl border border-[#d8d2c6] bg-white px-4 shadow-sm sm:px-5" aria-label="关联岗位详情">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebe7df] py-3">
            <h3 className="text-sm font-bold text-slate-900">链接中的岗位</h3>
            <span className="font-mono text-[11px] text-slate-400">{linkedJob.id}</span>
          </div>
          <ResultCard
            job={linkedJob}
            saved={savedUrls.has(linkedJob.url)}
            onSave={() => saveJob(linkedJob)}
            onAssess={assessJob}
          />
        </section>
      )}

      <div className="mb-6 flex w-fit rounded-lg border border-[#dfdbd2] bg-[#f4f1ea] p-1">
        <button
          className={cn(
            "rounded-md px-4 py-2 text-sm font-medium",
            tab === "search"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-500"
          )}
          onClick={() => setTab("search")}
        >
          官网直查
        </button>
        <button
          className={cn(
            "rounded-md px-4 py-2 text-sm font-medium",
            tab === "saved"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-500"
          )}
          onClick={() => setTab("saved")}
        >
          我的岗位库 <span className="ml-1 text-xs">{savedJobs.length}</span>
        </button>
      </div>

      {tab === "search" ? (
        <>
          <form
            onSubmit={searchJobs}
            className="mb-8 rounded-xl border border-[#e2ddd3] bg-[#fbfaf7] p-4 sm:p-6"
          >
            <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr_auto] lg:items-end">
              <CompanyPicker value={companyInput} onChange={updateCompany} />
              <div>
                <label
                  htmlFor="job-keyword"
                  className="mb-2 block text-sm font-medium"
                >
                  岗位关键词
                </label>
                <Input
                  id="job-keyword"
                  value={keyword}
                  onChange={e => updateKeyword(e.target.value)}
                  placeholder="如：产品经理、AI、游戏"
                  className="h-11 bg-white"
                />
                <p className="mt-3 text-xs text-slate-400">
                  留空则查看该公司近期岗位
                </p>
              </div>
              <Button
                type="submit"
                size="lg"
                disabled={loading}
                className="h-11 w-full lg:w-auto"
              >
                {loading ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Search className="size-4" />
                )}
                {loading ? "正在查官网" : "检索官网岗位"}
              </Button>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#e6e0d5] pt-3">
              <p className="text-[11px] leading-5 text-slate-500">官网不可用或没有匹配结果时，可用明确标注的本地 fixture 继续验证后续流程。</p>
              <Button type="button" variant="outline" size="sm" onClick={loadFixtureJobs} disabled={loading}>
                <FlaskConical className="size-4" />加载本地评测岗位
              </Button>
            </div>
          </form>

          {candidateSelection && !loading && (
            <section className="mb-6 rounded-xl border border-[#e2ddd3] bg-white p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-slate-900">
                    确认「{candidateSelection.company}」的官方招聘入口
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    以下入口来自搜索候选，仍建议人工看一眼域名；选错入口会直接影响岗位结果。
                  </p>
                </div>
                <Badge variant="outline" className="shrink-0">
                  候选 {candidateSelection.candidates.length} 个
                </Badge>
              </div>
              {candidateSelection.notice && (
                <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  {candidateSelection.notice}
                </div>
              )}
              <div className="space-y-3">
                {candidateSelection.candidates.map((candidate, index) => (
                  <article
                    key={candidate.url}
                    className="rounded-lg border border-[#e8e3d9] p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="mb-1.5 flex flex-wrap items-center gap-2">
                          {index === 0 && (
                            <Badge className="bg-[#bd3d2b] text-white hover:bg-[#bd3d2b]">
                              优先候选
                            </Badge>
                          )}
                          <span className="text-xs font-medium text-slate-500">
                            {hostOf(candidate.url)}
                          </span>
                        </div>
                        <a
                          href={candidate.url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold leading-6 text-slate-900 hover:text-[#bd3d2b]"
                        >
                          {candidate.title || "未命名招聘入口"}{" "}
                          <ExternalLink className="inline size-3.5" />
                        </a>
                        {candidate.snippet && (
                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                            {candidate.snippet}
                          </p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        className="shrink-0"
                        disabled={Boolean(candidateLoadingUrl)}
                        onClick={() => chooseCandidate(candidate)}
                      >
                        {candidateLoadingUrl === candidate.url ? (
                          <LoaderCircle className="size-4 animate-spin" />
                        ) : (
                          <Check className="size-4" />
                        )}
                        用这个入口检索
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {error && (
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span className="leading-6">{error}</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0 border-red-200 bg-white text-red-700 hover:bg-red-100 hover:text-red-800"
                disabled={loading}
                onClick={() => void retryCurrentSearch()}
              >
                {loading ? <LoaderCircle className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                重试当前检索
              </Button>
            </div>
          )}
          {loading && (
            <div className="rounded-xl border border-[#e7e2d9] bg-white py-16 text-center">
              <LoaderCircle className="mx-auto mb-3 size-6 animate-spin text-[#bd3d2b]" />
              <p className="text-sm text-slate-600">
                正在访问公司官网，获取岗位详情…
              </p>
              <p className="mt-1 text-xs text-slate-400">
                部分官网响应较慢，请稍等
              </p>
            </div>
          )}
          {!loading && !result && !error && !candidateSelection && (
            <div className="rounded-xl border border-dashed border-[#d9d2c5] py-14 text-center">
              <BriefcaseBusiness className="mx-auto mb-3 size-7 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">
                选择公司，开始查真实岗位
              </p>
              <p className="mt-2 text-xs text-slate-400">
                仅使用企业官方招聘网站，不采集第三方招聘平台
              </p>
            </div>
          )}
          {result && !loading && (
            <section>
              <div className="mb-2 flex flex-wrap items-end justify-between gap-2 border-b border-[#dcd6cb] pb-3">
                <div>
                  <h3 className="font-bold text-slate-900">
                    {result.company.name} · {result.keyword || "全部岗位"}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    当前 {activeKeywordGroup?.total || 0} 条 · 共 {result.total}{" "}
                    条 · {result.parser || "官网解析"} ·{" "}
                    {result.source === "fixture"
                      ? "虚构测试数据，非实时招聘"
                      : result.fromCache ? "10 分钟内缓存" : "刚刚从官网获取"} ·{" "}
                    {new Date(result.fetchedAt).toLocaleTimeString("zh-CN", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {result.source !== "fixture" && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => searchJobs(undefined, true)}
                        className="h-8 px-2 text-xs"
                      >
                        <RotateCcw className="size-3.5" />
                        刷新官网
                      </Button>
                      {result.company.home && (
                        <a
                          href={result.company.home}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#bd3d2b]"
                        >
                          访问招聘官网 <ExternalLink className="size-3" />
                        </a>
                      )}
                    </>
                  )}
                </div>
              </div>

              {keywordGroups.length > 1 && (
                <div
                  className="my-4 flex w-fit rounded-lg border border-[#dfdbd2] bg-[#f4f1ea] p-1"
                  role="tablist"
                  aria-label="岗位关键词分组"
                >
                  {keywordGroups.map((group, index) => (
                    <button
                      key={`${group.label}-${index}`}
                      role="tab"
                      aria-selected={
                        index === Math.min(groupIndex, keywordGroups.length - 1)
                      }
                      onClick={() => setGroupIndex(index)}
                      className={cn(
                        "rounded-md px-4 py-2 text-sm font-medium",
                        index === Math.min(groupIndex, keywordGroups.length - 1)
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-800"
                      )}
                    >
                      {group.label}{" "}
                      <span className="ml-1 text-xs">{group.total}</span>
                    </button>
                  ))}
                </div>
              )}

              {activeKeywordGroup?.terms.length ? (
                <div className="mb-4 rounded-lg border border-[#e6e0d6] bg-[#fbfaf7] px-3 py-2 text-xs leading-5 text-slate-500">
                  <span className="font-semibold text-slate-700">
                    固定扩展词表：
                  </span>
                  {activeKeywordGroup.terms.join(" / ")}
                </div>
              ) : null}

              {result.notice && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  {result.notice}
                </div>
              )}
              {result.warnings?.map(warning => (
                <div
                  key={warning}
                  className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  {warning}
                </div>
              ))}

              {activeKeywordGroup?.jobs.length ? (
                activeKeywordGroup.jobs.map(job => (
                  <ResultCard
                    key={job.url}
                    job={job}
                    saved={savedUrls.has(job.url)}
                    onSave={() => saveJob(job)}
                    onAssess={assessJob}
                  />
                ))
              ) : (
                <div className="py-14 text-center text-sm text-slate-500">
                  {result.status === "no-jobs"
                    ? "官网岗位接口返回了 0 个结果。可以换相近词，或打开官网确认。"
                    : result.status === "dynamic-unreadable"
                      ? "已找到官网入口，但当前无法读取动态岗位。可打开官网继续查询。"
                      : result.status === "no-exact-matches"
                        ? "已读取页面，但没有找到当前分组的匹配岗位。"
                        : "当前分组没有岗位。可以切换到旁边的相近岗位 Tab。"}
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        <section>
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="flex gap-2">
              {(["active", "inactive"] as const).map(filter => (
                <Button
                  key={filter}
                  variant={savedFilter === filter ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSavedFilter(filter)}
                >
                  {filter === "active" ? "跟进中" : "已失效"}
                </Button>
              ))}
            </div>
            <span className="text-xs text-slate-400">投递状态只在本模块维护 · 保存在当前浏览器</span>
          </div>
          {visibleSaved.length ? (
            visibleSaved.map(job => (
              <article
                key={job.url}
                className={cn(
                  "border-b border-[#e5dfd5] py-5",
                  !job.active && "opacity-55"
                )}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className={cn(!job.active && "line-through")}>
                    <Badge variant="outline" className="mb-2">
                      {job.company}
                    </Badge>
                    {job.source === "fixture" ? (
                      <span className="block font-bold text-slate-900">{job.title} <FlaskConical className="inline size-4 text-amber-600" /></span>
                    ) : (
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block font-bold text-slate-900 hover:text-[#bd3d2b]"
                      >
                        {job.title} <ArrowUpRight className="inline size-4" />
                      </a>
                    )}
                    <p className="mt-2 text-xs text-slate-500">
                      {job.location || "地点未知"} · 收藏于 {job.savedAt.slice(0, 10)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2">
                    <Button variant="default" size="sm" onClick={() => assessJob(job)}>
                      <FileCheck2 className="size-4" />选择简历评估
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setSavedJobs(jobs =>
                          jobs.map(j =>
                            j.url === job.url ? { ...j, active: !j.active } : j
                          )
                        )
                      }
                    >
                      <RotateCcw className="size-4" />
                      {job.active ? "标记失效" : "恢复"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setSavedJobs(jobs =>
                          jobs.filter(j => j.url !== job.url)
                        )
                      }
                      aria-label={`删除 ${job.title}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              </article>
            ))
          ) : (
            <div className="rounded-xl border border-dashed border-[#d9d2c5] py-14 text-center">
              <BookmarkPlus className="mx-auto mb-3 size-7 text-slate-300" />
              <p className="text-sm text-slate-500">这里还没有岗位</p>
              <Button
                variant="link"
                onClick={() => setTab("search")}
                className="mt-2"
              >
                去官网检索并收藏
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
