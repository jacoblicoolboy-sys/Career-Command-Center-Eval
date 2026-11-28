import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BookmarkPlus,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronDown,
  Clock3,
  ExternalLink,
  FileText,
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
  LOCAL_JOB_SOURCE_LABEL,
  buildGenericLocalJobResult,
  findFixtureJobById,
  searchLocalJobFixtures,
} from "@/data/jobFixtures";
import {
  cacheJobs,
  findCachedJob,
  loadJobSearchResult,
  loadTargetList,
  saveJobSearchResult,
  saveTargetList,
} from "@/lib/careerStorage";
import { markTargetSearchStarted } from "@/lib/targetList";
import { buildHash, useHashRoute, type GoFn } from "@/lib/navigation";

type SavedJob = OfficialJob & { active: boolean; savedAt: string };

type CandidateSelection = {
  company: string;
  keyword: string;
  candidates: JobCandidate[];
  notice?: string;
};

function jobKey(job: Pick<OfficialJob, "id" | "url">): string {
  return job.id || job.url;
}

function readSavedJobs(): SavedJob[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem("ops-jobs-v2") || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((raw): raw is SavedJob => {
      if (!raw || typeof raw !== "object") return false;
      const job = raw as Partial<SavedJob>;
      return typeof job.title === "string" && typeof job.company === "string";
    }).map(job => ({
      ...job,
      id: job.id || job.url || `saved-${job.title}`,
      url: job.url || "",
      location: job.location || "未知",
      category: job.category || "社会招聘",
      description: job.description || "",
      requirement: job.requirement || "",
      active: job.active !== false,
      savedAt: job.savedAt || new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}

function resolveLinkedJob(jobId: string): OfficialJob | null {
  if (!jobId) return null;
  return findCachedJob(jobId) ?? findFixtureJobById(jobId);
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

function JobDetail({
  job,
  onEvaluate,
}: {
  job: OfficialJob;
  onEvaluate: () => void;
}) {
  const description = splitLines(job.description);
  const requirement = splitLines(job.requirement);
  return (
    <>
      {(job.salaryRange || typeof job.experienceYears === "number") && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-500">
          {job.salaryRange && <span>薪资样例：{job.salaryRange}</span>}
          {typeof job.experienceYears === "number" && (
            <span>经验要求：{job.experienceYears} 年</span>
          )}
        </div>
      )}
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
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#ebe7df] pt-4">
        <Button size="sm" onClick={onEvaluate}>
          <FileText className="size-4" />
          选择简历评估
        </Button>
        <span className="text-xs text-slate-400">
          只传 jobId 到简历库，不在 URL 中传整份岗位内容
        </span>
      </div>
    </>
  );
}

function ResultCard({
  job,
  saved,
  onSave,
  onEvaluate,
}: {
  job: OfficialJob;
  saved: boolean;
  onSave: () => void;
  onEvaluate: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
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
          {job.url ? (
            <a
              href={job.url}
              target="_blank"
              rel="noreferrer"
              className="group inline-flex max-w-full items-start gap-1.5 text-left text-base font-bold leading-6 text-slate-900 hover:text-[#bd3d2b] sm:text-lg"
            >
              <span>{job.title}</span>
              <ArrowUpRight className="mt-1 size-4 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
            </a>
          ) : (
            <div className="inline-flex max-w-full items-start gap-1.5 text-left text-base font-bold leading-6 text-slate-900 sm:text-lg">
              <span>{job.title}</span>
              <span className="mt-1 font-mono text-[10px] font-normal text-slate-400">官网待补充</span>
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              {job.location}
            </span>
            {job.salaryRange && <span>薪资样例 {job.salaryRange}</span>}
            {typeof job.experienceYears === "number" && <span>经验 {job.experienceYears} 年</span>}
            {job.updatedAt && (
              <span className="inline-flex items-center gap-1">
                <Clock3 className="size-3.5" />
                更新 {job.updatedAt}
              </span>
            )}
          </div>
          {job.skills?.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {job.skills.slice(0, 8).map(skill => (
                <Badge key={skill} variant="outline" className="font-normal">
                  {skill}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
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
          <Button size="sm" onClick={onEvaluate}>
            <FileText className="size-4" />
            选择简历评估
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
      {expanded && <JobDetail job={job} onEvaluate={onEvaluate} />}
      {job.url && (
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

export default function Jobs({ go }: { go: GoFn }) {
  const { params } = useHashRoute();
  const companyParam = (params.get("company") ?? "").trim();
  const keywordParam = params.has("keyword") ? (params.get("keyword") ?? "") : "";
  const jobIdParam = (params.get("jobId") ?? "").trim();
  const targetIdParam = (params.get("targetId") ?? "").trim();
  const returnTo = params.get("returnTo") ?? "";
  const linkedJob = useMemo(() => resolveLinkedJob(jobIdParam), [jobIdParam]);

  const [companyInput, setCompanyInput] = useState(
    () => companyParam || "腾讯",
  );
  const [keyword, setKeyword] = useState(
    () => (params.has("keyword") ? keywordParam : "产品经理"),
  );
  const [tab, setTab] = useState<"search" | "saved">("search");
  const [result, setResult] = useState<JobSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fallbackNotice, setFallbackNotice] = useState("");
  const [restoredNotice, setRestoredNotice] = useState("");
  const [candidateSelection, setCandidateSelection] =
    useState<CandidateSelection | null>(null);
  const [selectedOfficialUrl, setSelectedOfficialUrl] = useState("");
  const [candidateLoadingUrl, setCandidateLoadingUrl] = useState("");
  const [groupIndex, setGroupIndex] = useState(0);
  const [savedJobs, setSavedJobs] = useState<SavedJob[]>(readSavedJobs);
  const [savedFilter, setSavedFilter] = useState<"active" | "inactive">(
    "active"
  );
  const lastAppliedSignature = useRef("");

  function paramsSignature(
    company: string,
    keywordValue: string,
    jobId: string,
    targetId: string,
  ) {
    return [company.trim(), keywordValue.trim(), jobId.trim(), targetId.trim()].join("|");
  }

  // 从目标公司或其它模块带参数进入时，自动填入公司名/关键词，并恢复最近一次检索结果。
  useEffect(() => {
    if (!companyParam) {
      if (lastAppliedSignature.current) {
        lastAppliedSignature.current = "";
        setResult(null);
        setError("");
        setRestoredNotice("");
      }
      return;
    }
    const nextKeyword = params.has("keyword") ? keywordParam : "产品经理";
    const signature = paramsSignature(companyParam, nextKeyword, jobIdParam, targetIdParam);
    if (lastAppliedSignature.current === signature) return;
    lastAppliedSignature.current = signature;
    setCompanyInput(companyParam);
    setKeyword(nextKeyword);
    setSelectedOfficialUrl("");
    setCandidateSelection(null);
    setCandidateLoadingUrl("");
    setGroupIndex(0);
    setTab("search");
    setError("");
    setFallbackNotice("");
    setRestoredNotice("");
    const cached = loadJobSearchResult(companyParam, nextKeyword, targetIdParam);
    if (cached) {
      setResult(cached.result);
      cacheJobs(cached.result.jobs);
      setRestoredNotice(
        `已恢复 ${new Date(cached.savedAt).toLocaleString("zh-CN")} 的最近一次检索结果（${
          cached.result.source === "local-fixture" ? "本地评测样例" : "官网缓存"
        }）。`,
      );
    } else {
      setResult(null);
    }
  }, [companyParam, keywordParam, jobIdParam, targetIdParam, params]);

  useEffect(() => {
    try {
      localStorage.setItem("ops-jobs-v2", JSON.stringify(savedJobs));
    } catch {
      // 本地存储不可用时不影响页面继续使用。
    }
  }, [savedJobs]);

  const savedKeys = useMemo(
    () => new Set(savedJobs.map(job => jobKey(job))),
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
    setFallbackNotice("");
    setRestoredNotice("");
  }

  function updateCompany(value: string) {
    setCompanyInput(value);
    resetSearchTarget();
  }

  function updateKeyword(value: string) {
    setKeyword(value);
    resetSearchTarget();
  }

  function trackTargetSearch() {
    if (!targetIdParam) return;
    const store = loadTargetList();
    if (!store.available) return;
    const next = markTargetSearchStarted(
      store.items,
      targetIdParam,
      keyword,
      new Date().toISOString(),
    );
    saveTargetList(next);
  }

  function syncJobHash(company: string, keywordValue: string) {
    lastAppliedSignature.current = paramsSignature(
      company,
      keywordValue,
      jobIdParam,
      targetIdParam,
    );
    const nextHash = buildHash("jobs", {
      ...(targetIdParam ? { targetId: targetIdParam } : {}),
      ...(returnTo ? { returnTo } : {}),
      ...(jobIdParam ? { jobId: jobIdParam } : {}),
      company,
      keyword: keywordValue,
    });
    if (window.location.hash === nextHash) return;
    window.history.replaceState(null, "", nextHash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }

  function persistSearchResult(nextResult: JobSearchResult) {
    saveJobSearchResult(nextResult, {
      companyName: companyInput.trim(),
      keyword: keyword.trim(),
      targetId: targetIdParam,
    });
  }

  async function performSearch(forceRefresh: boolean, officialUrl = "") {
    const companyId = resolveCompany();
    if (!companyId) {
      setError("请输入至少两个字的企业名称，例如“大疆创新”。");
      return;
    }
    setLoading(true);
    setError("");
    setFallbackNotice("");
    setRestoredNotice("");
    setResult(null);
    setGroupIndex(0);
    setTab("search");
    let timeoutId: number | undefined;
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
      const controller = new AbortController();
      timeoutId = window.setTimeout(() => controller.abort(), 12_000);
      const response = await fetch(`/api/jobs/search?${params}`, {
        signal: controller.signal,
      });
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
        syncJobHash(companyInput.trim(), keyword.trim());
        return;
      }

      const nextResult = payload as JobSearchResult;
      setCandidateSelection(null);
      setSelectedOfficialUrl(nextResult.selectedOfficialUrl || officialUrl);
      cacheJobs(nextResult.jobs ?? []);
      setResult(nextResult);
      persistSearchResult(nextResult);
      syncJobHash(companyInput.trim(), keyword.trim());
      trackTargetSearch();
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "AbortError";
      const reason = timedOut
        ? "官网检索超过 12 秒未返回"
        : e instanceof Error
          ? e.message
          : "官网暂时无法访问，请稍后重试。";
      const local = searchLocalJobFixtures(companyInput, keyword);
      cacheJobs(local.jobs);
      setCandidateSelection(null);
      setSelectedOfficialUrl("");
      setResult(local);
      persistSearchResult(local);
      syncJobHash(companyInput.trim(), keyword.trim());
      setFallbackNotice(
        `官网检索不可用：${reason} 已切换为${LOCAL_JOB_SOURCE_LABEL}；这不是企业官网实时结果。`,
      );
      trackTargetSearch();
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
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

  function loadLocalFixtures() {
    const local = searchLocalJobFixtures(companyInput, keyword);
    const next = local.jobs.length
      ? local
      : buildGenericLocalJobResult(companyInput, keyword);
    cacheJobs(next.jobs);
    setResult(next);
    setError("");
    setRestoredNotice("");
    setFallbackNotice(
      `已加载${LOCAL_JOB_SOURCE_LABEL}；可继续选择岗位进入简历匹配流程。`,
    );
    persistSearchResult(next);
    syncJobHash(companyInput.trim(), keyword.trim());
    trackTargetSearch();
  }

  function saveJob(job: OfficialJob) {
    const key = jobKey(job);
    if (savedKeys.has(key)) return;
    cacheJobs([job]);
    setSavedJobs(jobs => [
      { ...job, active: true, savedAt: new Date().toISOString() },
      ...jobs,
    ]);
  }

  function evaluateJob(job: OfficialJob) {
    cacheJobs([job]);
    go("resumes", { jobId: job.id, returnTo: "jobs" });
  }

  return (
    <div>
      <SectionHeader
        code="LIVE"
        title="机会检索"
        desc="常用公司直接查官网；也可输入其他企业名称，先发现官方招聘入口再检索。官网结果缓存 10 分钟，可手动刷新。"
      />

      {(returnTo === "targetCompanies" || Boolean(targetIdParam)) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-live/30 bg-live/5 p-3">
          <div className="min-w-0 text-xs leading-5 text-dim">
            {targetIdParam
              ? "已记录为「已发起检索」及时间；这里只记录检索动作，不代表已经拿到岗位结果。"
              : "来自目标公司目录的直达检索。"}
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => go("targetCompanies", { view: "list" })}
          >
            <ArrowUpRight className="size-4" />
            返回目标名单
          </Button>
        </div>
      )}

      {jobIdParam && !linkedJob && (
        <div role="alert" className="mb-5 rounded-md border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              未找到 jobId「{jobIdParam}」对应的岗位记录。可能来自其他浏览器，或本地岗位缓存已被清理。
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => go("targetCompanies", { view: "list" })}>
              返回目标名单
            </Button>
            <Button size="sm" variant="outline" onClick={() => go("resumes")}>
              返回简历库
            </Button>
          </div>
        </div>
      )}

      {linkedJob && (
        <section className="mb-5 rounded-md border border-live/30 bg-live/5 p-4" aria-label="关联岗位">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="label-tech">LINKED JOB · 关联岗位</p>
              <h3 className="mt-1 break-all text-base font-bold text-slate-100">
                {linkedJob.company} · {linkedJob.title}
              </h3>
              <p className="mt-1 text-xs text-dim">
                {linkedJob.location}
                {linkedJob.salaryRange ? ` · ${linkedJob.salaryRange}` : " · 薪资未知"}
                {linkedJob.source === "local-fixture" ? ` · ${LOCAL_JOB_SOURCE_LABEL}` : ""}
              </p>
            </div>
            <Button size="sm" onClick={() => evaluateJob(linkedJob)}>
              <FileText className="size-4" />
              选择简历评估
            </Button>
          </div>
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
          {fallbackNotice && (
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{fallbackNotice}</span>
              </div>
              <Button size="sm" variant="outline" className="shrink-0 border-amber-300 bg-white" onClick={loadLocalFixtures}>
                加载本地评测样例
              </Button>
            </div>
          )}
          {restoredNotice && (
            <div role="status" className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-live/30 bg-live/5 p-3 text-xs leading-5 text-dim">
              <span className="flex min-w-0 items-start gap-2">
                <Clock3 className="mt-0.5 size-4 shrink-0 text-live" />
                {restoredNotice}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setRestoredNotice("")}>
                知道了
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
                  <h3 className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                    {result.company.name} · {result.keyword || "全部岗位"}
                    {result.source === "local-fixture" && (
                      <Badge variant="outline" className="border-amber-300 bg-amber-50 font-normal text-amber-800">
                        本地评测样例
                      </Badge>
                    )}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    当前 {activeKeywordGroup?.total || 0} 条 · 共 {result.total}{" "}
                    条 · {result.parser || "官网解析"} ·{" "}
                    {result.fromCache ? "10 分钟内缓存" : result.source === "local-fixture" ? "本地读取" : "刚刚从官网获取"} ·{" "}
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
                    key={jobKey(job)}
                    job={job}
                    saved={savedKeys.has(jobKey(job))}
                    onSave={() => saveJob(job)}
                    onEvaluate={() => evaluateJob(job)}
                  />
                ))
              ) : (
                <div className="py-14 text-center text-sm text-slate-500">
                  <p>
                    {result.status === "no-jobs"
                      ? "当前没有可展示的岗位。可以换相近词、打开官网确认，或加载本地评测样例继续准备匹配数据。"
                      : result.status === "dynamic-unreadable"
                        ? "已找到官网入口，但当前无法读取动态岗位。可打开官网继续查询。"
                        : result.status === "no-exact-matches"
                          ? "已读取页面，但没有找到当前分组的匹配岗位。"
                          : "当前分组没有岗位。可以切换到旁边的相近岗位 Tab。"}
                  </p>
                  <Button variant="outline" size="sm" className="mt-4" onClick={loadLocalFixtures}>
                    加载本地评测岗位样例
                  </Button>
                  <p className="mt-2 text-xs text-slate-400">
                    本地样例会明确标注来源，不冒充官网实时结果。
                  </p>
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
                key={jobKey(job)}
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
                    {job.source === "local-fixture" && (
                      <Badge variant="outline" className="mb-2 ml-1 border-amber-300 bg-amber-50 font-normal text-amber-800">
                        本地评测样例
                      </Badge>
                    )}
                    {job.url ? (
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block font-bold text-slate-900 hover:text-[#bd3d2b]"
                      >
                        {job.title} <ArrowUpRight className="inline size-4" />
                      </a>
                    ) : (
                      <div className="font-bold text-slate-900">{job.title}</div>
                    )}
                    <p className="mt-2 text-xs text-slate-500">
                      {job.location} · 收藏于 {job.savedAt.slice(0, 10)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button size="sm" onClick={() => evaluateJob(job)}>
                      <FileText className="size-4" />
                      选择简历评估
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setSavedJobs(jobs =>
                          jobs.map(j =>
                            jobKey(j) === jobKey(job) ? { ...j, active: !j.active } : j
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
                          jobs.filter(j => jobKey(j) !== jobKey(job))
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
