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
  ClipboardCheck,
  Clock3,
  ExternalLink,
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
import {
  JOB_COMPANIES,
  type CompanyId,
  type JobCandidate,
  type JobSearchResult,
  type OfficialJob,
} from "@contracts/jobs";
import {
  cacheJob,
  cacheJobs,
  createPreparedEvalJob,
  findEvalJobs,
  getJobId,
  resolveJob,
} from "@/features/career-flow/jobs";
import { loadTargets, recordTargetSearchStarted } from "@/features/career-flow/targets";
import { parseReturnTo, useRouteParams } from "@/features/career-flow/navigation";
import { isRecord, stringValue } from "@/features/career-flow/storage";
import type { CareerJobSnapshot, GoToSection } from "@/features/career-flow/types";

type SavedJob = OfficialJob & { active: boolean; savedAt: string };

type CandidateSelection = {
  company: string;
  keyword: string;
  candidates: JobCandidate[];
  notice?: string;
};

function readSavedJobs(): SavedJob[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem("ops-jobs-v2") || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecord).flatMap(item => {
      const url = stringValue(item.url);
      const title = stringValue(item.title);
      const company = stringValue(item.company);
      if (!url || !title || !company) return [];
      return [{
        id: stringValue(item.id) || url,
        companyId: item.companyId === "custom" ? "custom" : (item.companyId as SavedJob["companyId"]) || "custom",
        company,
        title,
        location: stringValue(item.location),
        category: stringValue(item.category),
        department: stringValue(item.department) || undefined,
        updatedAt: stringValue(item.updatedAt) || undefined,
        description: stringValue(item.description),
        requirement: stringValue(item.requirement),
        url,
        active: item.active !== false,
        savedAt: stringValue(item.savedAt) || new Date(0).toISOString(),
      }];
    });
  } catch {
    return [];
  }
}

function targetSearchFailureMessage(targetId: string): string {
  const loaded = loadTargets();
  if (loaded.status === "unavailable") {
    return "浏览器本地存储不可用，最近检索时间未能写入名单；岗位检索仍可继续。";
  }
  if (loaded.status === "corrupt" || loaded.status === "unsupported-version") {
    return "名单本地数据无法读取，最近检索时间未写入；可返回目标名单使用安全恢复。";
  }
  if (!loaded.items.some(target => target.id === targetId)) {
    return "targetId 对应的名单条目不存在或已被移除；仍可检索岗位，返回名单后可重新添加。";
  }
  return "最近检索时间未能写入名单，可能是存储空间不足；岗位检索仍可继续。";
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
  initialExpanded = false,
  highlighted = false,
}: {
  job: OfficialJob;
  saved: boolean;
  onSave: () => void;
  onAssess: (job: OfficialJob) => void;
  initialExpanded?: boolean;
  highlighted?: boolean;
}) {
  const [expanded, setExpanded] = useState(initialExpanded);
  const fixture = "fixture" in job && Boolean((job as CareerJobSnapshot).fixture);
  return (
    <article
      data-job-id={getJobId(job)}
      className={cn(
        "border-b border-[#e9e4da] py-5 last:border-b-0 sm:px-1",
        highlighted && "rounded-lg border border-amber-300 bg-amber-50/60 px-3",
      )}
    >
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-[#bd3d2b]">{job.company}</span>
            {job.category && <span>{job.category}</span>}
            {job.department && (
              <span className="max-w-full truncate">{job.department}</span>
            )}
            {fixture && (
              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                本地评测 fixture · 非真实职位
              </span>
            )}
          </div>
          {fixture ? (
            <h4 className="max-w-full break-words text-base font-bold leading-6 text-slate-900 sm:text-lg">
              {job.title}
            </h4>
          ) : (
            <a
              href={job.url}
              target="_blank"
              rel="noreferrer"
              className="group inline-flex max-w-full items-start gap-1.5 text-left text-base font-bold leading-6 text-slate-900 hover:text-[#bd3d2b] sm:text-lg"
            >
              <span className="break-words">{job.title}</span>
              <ArrowUpRight className="mt-1 size-4 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
            </a>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              {job.location || "地点未知"}
            </span>
            {"salary" in job && typeof job.salary === "string" && job.salary && (
              <span>{job.salary}</span>
            )}
            {job.updatedAt && (
              <span className="inline-flex items-center gap-1">
                <Clock3 className="size-3.5" />
                更新 {job.updatedAt}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setExpanded(v => !v)} aria-expanded={expanded}>
            {expanded ? "收起" : "看详情"}
            <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} />
          </Button>
          <Button variant={saved ? "secondary" : "outline"} size="sm" onClick={onSave} disabled={saved}>
            {saved ? <Check className="size-4" /> : <BookmarkPlus className="size-4" />}
            {saved ? "已收藏" : "收藏"}
          </Button>
          <Button size="sm" onClick={() => onAssess(job)}>
            <ClipboardCheck className="size-4" />选择简历评估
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
        <p className="mt-3 text-xs leading-5 text-amber-800">
          该岗位仅用于验证跨模块流程，不代表该公司正在招聘；请勿据此投递。
        </p>
      ) : (
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#bd3d2b] hover:underline"
        >
          打开公司官网岗位页 <ExternalLink className="size-3" />
        </a>
      )}
    </article>
  );
}

export default function Jobs({ go }: { go?: GoToSection }) {
  const routeParams = useRouteParams();
  const targetId = routeParams.get("targetId") || "";
  const returnTo = routeParams.get("returnTo") || "";
  const requestedJobId = routeParams.get("jobId") || "";
  const [deepLinkedJob] = useState<CareerJobSnapshot | null>(() =>
    requestedJobId ? resolveJob(requestedJobId) : null,
  );
  const [companyInput, setCompanyInput] = useState(
    routeParams.get("company") || deepLinkedJob?.company || "腾讯",
  );
  const [keyword, setKeyword] = useState(routeParams.get("keyword") || "产品经理");
  const [tab, setTab] = useState<"search" | "saved">("search");
  const [result, setResult] = useState<JobSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [candidateSelection, setCandidateSelection] =
    useState<CandidateSelection | null>(null);
  const [selectedOfficialUrl, setSelectedOfficialUrl] = useState("");
  const [candidateLoadingUrl, setCandidateLoadingUrl] = useState("");
  const [groupIndex, setGroupIndex] = useState(0);
  const [savedJobs, setSavedJobs] = useState<SavedJob[]>(readSavedJobs);
  const [savedFilter, setSavedFilter] = useState<"active" | "inactive">(
    "active"
  );
  const [preparedJobs, setPreparedJobs] = useState<CareerJobSnapshot[]>([]);
  const [targetNotice, setTargetNotice] = useState("");
  const [targetWarning, setTargetWarning] = useState("");
  const searchStartedRef = useRef(false);
  const firstSavedWrite = useRef(true);

  useEffect(() => {
    if (!targetId || searchStartedRef.current) return;
    searchStartedRef.current = true;
    const updated = recordTargetSearchStarted(targetId);
    if (updated) {
      setTargetNotice("已记录本次检索发起时间；是否获得岗位结果以页面返回为准。");
    } else {
      setTargetWarning(targetSearchFailureMessage(targetId));
    }
  }, [targetId]);

  useEffect(() => {
    if (firstSavedWrite.current) {
      firstSavedWrite.current = false;
      return;
    }
    try {
      localStorage.setItem("ops-jobs-v2", JSON.stringify(savedJobs));
    } catch {
      setError("岗位收藏未能写入浏览器存储；当前页面内仍可使用。");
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
  const fixtureJobs = useMemo(() => {
    const merged = new Map<string, CareerJobSnapshot>();
    for (const job of findEvalJobs(companyInput, keyword)) merged.set(job.jobId, job);
    for (const job of preparedJobs) merged.set(job.jobId, job);
    return [...merged.values()];
  }, [companyInput, keyword, preparedJobs]);

  function navigate(section: string, params?: Record<string, string | undefined>) {
    if (go) {
      go(section, params);
      return;
    }
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (value) query.set(key, value);
    }
    window.location.hash = `#${section}${query.toString() ? `?${query}` : ""}`;
  }

  function returnToTargetList() {
    const parsed = parseReturnTo(returnTo, ["targetCompanies"]);
    if (parsed) {
      navigate(parsed.section, Object.fromEntries(parsed.params.entries()));
    } else {
      navigate("targetCompanies", { view: "list" });
    }
  }

  function assessJob(job: OfficialJob) {
    const snapshot = cacheJob(job);
    navigate("resumes", {
      jobId: snapshot.jobId,
      company: companyInput.trim() || snapshot.company,
      keyword: keyword.trim() || undefined,
      from: "jobs",
      targetId: targetId || undefined,
      returnTo: returnTo || undefined,
    });
  }

  function prepareEvalJob() {
    if (companyInput.trim().length < 2) {
      setError("请先输入至少两个字的公司名，再准备本地评测岗位。");
      return;
    }
    const job = createPreparedEvalJob(companyInput, keyword);
    cacheJob(job);
    setPreparedJobs(current => [job, ...current.filter(item => item.jobId !== job.jobId)]);
  }

  function resolveCompany(): CompanyId | "custom" | null {
    const normalized = companyInput.trim().toLowerCase().replace(/\s/g, "");
    if (normalized.length < 2) return null;
    return (
      JOB_COMPANIES.find(company =>
        [company.id, company.name, ...company.aliases].some(
          alias => alias.toLowerCase().replace(/\s/g, "") === normalized
        )
      )?.id || "custom"
    );
  }

  function resetSearchTarget() {
    setSelectedOfficialUrl("");
    setCandidateSelection(null);
    setCandidateLoadingUrl("");
    setResult(null);
    setGroupIndex(0);
    setPreparedJobs([]);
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
    if (!companyId) {
      setError("请输入至少两个字的企业名称，例如“大疆创新”。");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    setGroupIndex(0);
    setTab("search");
    if (targetId) {
      const updated = recordTargetSearchStarted(targetId);
      if (updated) {
        setTargetNotice("已记录本次检索发起时间；是否获得岗位结果以页面返回为准。");
        setTargetWarning("");
      } else {
        setTargetWarning(targetSearchFailureMessage(targetId));
      }
    }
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
      const allResultJobs = [
        ...(Array.isArray(nextResult.jobs) ? nextResult.jobs : []),
        ...(Array.isArray(nextResult.keywordGroups)
          ? nextResult.keywordGroups.flatMap(group => Array.isArray(group.jobs) ? group.jobs : [])
          : []),
      ];
      if (allResultJobs.length) cacheJobs(allResultJobs);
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
    cacheJob(job);
    if (savedUrls.has(job.url)) return;
    setSavedJobs(jobs => [
      { ...job, active: true, savedAt: new Date().toISOString() },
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

      {(targetId || returnTo || routeParams.get("from") === "companies") && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs leading-5 text-sky-900">
          <div>
            <p className="font-semibold">已从目标名单带入「{companyInput}」</p>
            <p>{targetNotice || "可直接检索，也可使用下方明确标注的本地评测岗位继续流程。"}</p>
            {targetWarning && <p role="alert" className="mt-1 font-medium text-amber-800">{targetWarning}</p>}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={returnToTargetList} className="min-h-9 shrink-0 border-sky-300 bg-white">
            <ArrowLeft className="size-4" />返回目标名单
          </Button>
        </div>
      )}

      {requestedJobId && !deepLinkedJob && (
        <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-bold">找不到 jobId 对应的本地岗位引用</p>
          <p className="mt-1 text-xs leading-5">
            岗位没有服务端详情接口，跨模块关联依赖当前浏览器中的岗位缓存；清理缓存或换设备后，旧 jobId 可能无法解析。
            已生成的报告仍可通过 reportId 查看完整岗位快照。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => navigate("jobs")}>返回机会检索</Button>
            <Button type="button" size="sm" variant="ghost" onClick={returnToTargetList}>返回目标名单</Button>
          </div>
        </div>
      )}

      {deepLinkedJob && (
        <section className="mb-6 rounded-xl border border-amber-300 bg-white p-4 shadow-sm sm:p-5" aria-label="关联岗位详情">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">从简历、报告或待办返回的岗位</h3>
            <Button type="button" size="sm" variant="ghost" onClick={() => navigate("jobs", { company: companyInput, keyword, targetId: targetId || undefined, returnTo: returnTo || undefined })}>
              清除岗位定位
            </Button>
          </div>
          <ResultCard
            job={deepLinkedJob}
            saved={savedUrls.has(deepLinkedJob.url)}
            onSave={() => saveJob(deepLinkedJob)}
            onAssess={assessJob}
            initialExpanded
            highlighted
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
          </form>

          {!loading && (
            <section className="mb-6 rounded-xl border border-dashed border-amber-300 bg-amber-50/50 p-4 sm:p-5" aria-label="本地评测岗位准备">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-2">
                  <FlaskConical className="mt-0.5 size-4 shrink-0 text-amber-700" />
                  <div>
                    <h3 className="text-sm font-bold text-amber-950">本地评测岗位 · 离线流程准备</h3>
                    <p className="mt-1 text-xs leading-5 text-amber-900">
                      以下是结构一致的虚构 fixture，不是真实在招职位，也不会冒充官网结果。
                      官网无结果、无法访问或需要候选确认时，仍可从这里选择岗位并继续简历评估。
                    </p>
                  </div>
                </div>
                {!fixtureJobs.length && (
                  <Button type="button" size="sm" variant="outline" onClick={prepareEvalJob} className="shrink-0 border-amber-300 bg-white">
                    <FlaskConical className="size-4" />准备该公司的模拟岗位
                  </Button>
                )}
              </div>
              {fixtureJobs.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-200 bg-white px-4">
                  {fixtureJobs.map(job => (
                    <ResultCard
                      key={job.jobId}
                      job={job}
                      saved={savedUrls.has(job.url)}
                      onSave={() => saveJob(job)}
                      onAssess={assessJob}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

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
                    {result.fromCache ? "10 分钟内缓存" : "刚刚从官网获取"} ·{" "}
                    {new Date(result.fetchedAt).toLocaleTimeString("zh-CN", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => searchJobs(undefined, true)}
                    className="h-8 px-2 text-xs"
                  >
                    <RotateCcw className="size-3.5" />
                    刷新官网
                  </Button>
                  <a
                    href={result.company.home}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#bd3d2b]"
                  >
                    访问招聘官网 <ExternalLink className="size-3" />
                  </a>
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
                    key={getJobId(job)}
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
            <span className="text-xs text-slate-400">保存在当前浏览器</span>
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
                    <a
                      href={job.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block font-bold text-slate-900 hover:text-[#bd3d2b]"
                    >
                      {job.title} <ArrowUpRight className="inline size-4" />
                    </a>
                    <p className="mt-2 text-xs text-slate-500">
                      {job.location} · 收藏于 {job.savedAt.slice(0, 10)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button size="sm" onClick={() => assessJob(job)}>
                      <ClipboardCheck className="size-4" />选择简历评估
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
