import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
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
import { buildHash, safeReturnTo } from "@/features/career-flow/hashRoute";
import { COMPANY_STORAGE_KEY, companyCatalog, EMPTY_COMPANY_STATE, markTargetSearchStarted, normalizeCompanyState, targetAssociation } from "@/features/career-flow/companyStore";
import { fixturesForCompany, JOB_FIXTURES, jobEvaluationId, lookupEvaluationJob, saveEvaluationJob } from "@/features/career-flow/jobs";
import { readSavedJobs, writeSavedJobs, type SavedJob } from "@/features/career-flow/savedJobs";
import { readVersioned, writeVersioned } from "@/features/career-flow/storage";
import type { SectionRoute } from "@/features/career-flow/types";
import {
  JOB_COMPANIES,
  type CompanyId,
  type JobCandidate,
  type JobSearchResult,
  type OfficialJob,
} from "@contracts/jobs";

type CandidateSelection = {
  company: string;
  keyword: string;
  candidates: JobCandidate[];
  notice?: string;
};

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
  onEvaluate,
  isFixture = false,
  savedDurable = true,
}: {
  job: OfficialJob;
  saved: boolean;
  onSave: () => void;
  onEvaluate: () => void;
  isFixture?: boolean;
  savedDurable?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="border-b border-[#e9e4da] py-5 last:border-b-0 sm:px-1">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="min-w-0 break-all font-semibold text-[#bd3d2b]">{job.company}</span>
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
          ) : <h3 className="text-base font-bold leading-6 text-slate-900 sm:text-lg">{job.title}</h3>}
          {isFixture && <Badge variant="outline" className="mt-2 border-amber-300 bg-amber-50 text-amber-800">本地评测 fixture · 非真实在招岗位</Badge>}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              {job.location}
            </span>
            {job.updatedAt && (
              <span className="inline-flex items-center gap-1">
                <Clock3 className="size-3.5" />
                更新 {job.updatedAt}
              </span>
            )}
          </div>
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
          {!isFixture && (
            <Button
              variant={saved ? "secondary" : "outline"}
              size="sm"
              onClick={onSave}
              disabled={saved}
            >
              {saved ? <Check className="size-4" /> : <BookmarkPlus className="size-4" />}
              {saved ? (savedDurable ? "已收藏" : "未保存收藏") : "收藏"}
            </Button>
          )}
          <Button size="sm" data-testid={`evaluate-job-${jobEvaluationId(job)}`} onClick={onEvaluate} className="min-h-9">
            <FileCheck2 />选择简历评估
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

export default function Jobs(props: { go: (id: string) => void; route: SectionRoute }) {
  return <JobsContent key={props.route.raw} {...props} />;
}

function JobsContent({ go, route }: { go: (id: string) => void; route: SectionRoute }) {
  const linkedCompany = route.params.get("company") || "";
  const linkedCompanyId = route.params.get("companyId");
  const linkedTargetId = route.params.get("targetId");
  const linkedJobId = route.params.get("jobId");
  const [companyInput, setCompanyInput] = useState(linkedCompany || "腾讯");
  const [keyword, setKeyword] = useState(route.params.get("keyword") ?? "产品经理");
  const [tab, setTab] = useState<"search" | "saved">("search");
  const [result, setResult] = useState<JobSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [candidateSelection, setCandidateSelection] =
    useState<CandidateSelection | null>(null);
  const [selectedOfficialUrl, setSelectedOfficialUrl] = useState("");
  const [candidateLoadingUrl, setCandidateLoadingUrl] = useState("");
  const [groupIndex, setGroupIndex] = useState(0);
  const [initialSavedJobs] = useState(readSavedJobs);
  const [savedJobs, setSavedJobs] = useState<SavedJob[]>(initialSavedJobs.jobs);
  const [savedJobsWarning, setSavedJobsWarning] = useState(initialSavedJobs.warning);
  const [savedJobsReadError] = useState(initialSavedJobs.readError);
  const [savedFilter, setSavedFilter] = useState<"active" | "inactive">(
    "active"
  );
  const [fixtureCompany, setFixtureCompany] = useState("");
  const [contextError, setContextError] = useState("");
  const [targetLinkError, setTargetLinkError] = useState("");
  const [validatedTargetId, setValidatedTargetId] = useState<string | null>(null);
  const lastAutoSearch = useRef("");
  const requestSequence = useRef(0);
  const abortController = useRef<AbortController | null>(null);
  const localFixtures = useMemo(() => fixtureCompany ? fixturesForCompany(fixtureCompany) : [], [fixtureCompany]);
  const showLocalFixtures = !loading && localFixtures.length > 0 && (!result || result.total === 0 || Boolean(error) || Boolean(candidateSelection));
  const linkedJobLookup = lookupEvaluationJob(linkedJobId);
  const linkedJob = linkedJobLookup.job;
  const returnTo = safeReturnTo(route.params.get("returnTo"));

  const savedIds = useMemo(
    () => new Set(savedJobs.map(job => jobEvaluationId(job))),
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

  useEffect(() => () => {
    lastAutoSearch.current = "";
    requestSequence.current += 1;
    abortController.current?.abort();
  }, []);

  function resolveCompany(value = companyInput): CompanyId | "custom" | null {
    const normalized = value.trim().toLowerCase().replace(/\s/g, "");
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
    requestSequence.current += 1;
    abortController.current?.abort();
    setLoading(false);
    setSelectedOfficialUrl("");
    setCandidateSelection(null);
    setCandidateLoadingUrl("");
    setResult(null);
    setFixtureCompany("");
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

  async function performSearch(forceRefresh: boolean, officialUrl = "", companyValue = companyInput, keywordValue = keyword) {
    const requestId = ++requestSequence.current;
    const companyId = resolveCompany(companyValue);
    if (!companyId) {
      setError("请输入至少两个字的企业名称，例如“大疆创新”。");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    setFixtureCompany(companyValue.trim());
    setGroupIndex(0);
    setTab("search");
    const controller = new AbortController();
    abortController.current?.abort();
    abortController.current = controller;
    try {
      const params = new URLSearchParams({
        company: companyId,
        keyword: keywordValue.trim(),
      });
      if (companyId === "custom") {
        params.set("companyName", companyValue.trim());
        if (officialUrl) params.set("officialUrl", officialUrl);
      }
      if (forceRefresh) params.set("refresh", "1");
      const response = await fetch(`/api/jobs/search?${params}`, { signal: controller.signal });
      const responseText = await response.text();
      if (requestId !== requestSequence.current) return;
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
          company: companyValue.trim(),
          keyword: keywordValue.trim(),
          candidates: payload.candidates || [],
          notice: payload.notice,
        });
        return;
      }

      const nextResult = payload as JobSearchResult;
      setCandidateSelection(null);
      setSelectedOfficialUrl(nextResult.selectedOfficialUrl || officialUrl);
      setResult(nextResult);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      if (requestId === requestSequence.current) {
        setError(e instanceof Error ? e.message : "官网暂时无法访问，请稍后重试。");
      }
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false);
        setCandidateLoadingUrl("");
      }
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

  function commitSavedJobs(next: SavedJob[]) {
    if (savedJobsReadError) {
      setSavedJobsWarning("原岗位收藏无法安全读取，为避免覆盖已有数据，本次修改未执行。请恢复该存储后重试。");
      return;
    }
    const { warning } = writeSavedJobs(next);
    setSavedJobs(next);
    setSavedJobsWarning(warning);
  }

  function saveJob(job: OfficialJob) {
    const id = jobEvaluationId(job);
    if (savedIds.has(id)) return;
    commitSavedJobs([
      { ...job, active: true, savedAt: new Date().toISOString() },
      ...savedJobs,
    ]);
  }

  function chooseResume(job: OfficialJob) {
    const isPortableFixture = JOB_FIXTURES.some(item => item.job.id === job.id);
    const saved = isPortableFixture ? { jobId: jobEvaluationId(job), warning: "", canContinue: true } : saveEvaluationJob(job);
    if (!saved.canContinue) {
      setContextError(`岗位快照无法安全保存：${saved.warning} 可改用明确标识的内置 fixture 继续。`);
      return;
    }
    if (saved.warning) setContextError(saved.warning);
    go(buildHash("resumes", {
      jobId: saved.jobId,
      targetId: validatedTargetId,
      returnTo: buildHash("jobs", route.params),
    }));
  }

  const runLinkedSearch = useEffectEvent((rawRoute: string) => {
    if (!linkedCompany || lastAutoSearch.current === rawRoute) return;
    lastAutoSearch.current = rawRoute;
    const nextKeyword = route.params.get("keyword") ?? "产品经理";
    setCompanyInput(linkedCompany);
    setKeyword(nextKeyword);
    resetSearchTarget();
    setContextError("");
    setTargetLinkError("");
    setValidatedTargetId(null);
    if (route.params.has("targetId")) {
      const currentRead = readVersioned(COMPANY_STORAGE_KEY, 1, EMPTY_COMPANY_STATE, normalizeCompanyState);
      const current = currentRead.value;
      const expectedCompanyId = linkedCompanyId || companyCatalog(current.customCompanies).find(company => company.name === linkedCompany)?.id || "";
      const association = linkedTargetId
        ? targetAssociation(current, linkedTargetId, expectedCompanyId)
        : { target: null, error: "targetId 为空。" };
      const error = currentRead.warning || association.error;
      if (error || !association.target) {
        const message = `目标名单关联无效：${error || "目标不存在。"} 本次只检索公司，不更新名单或传递该 targetId。`;
        setTargetLinkError(message);
        setContextError(message);
      } else {
        setValidatedTargetId(association.target.id);
        const next = markTargetSearchStarted(current, association.target.id, new Date().toISOString());
        const { warning } = writeVersioned(COMPANY_STORAGE_KEY, next);
        if (warning) setContextError(warning);
      }
    }
    void performSearch(false, "", linkedCompany, nextKeyword);
  });

  useEffect(() => runLinkedSearch(route.raw), [route.raw]);

  return (
    <div>
      <SectionHeader
        code="LIVE"
        title="机会检索"
        desc="常用公司直接查官网；也可输入其他企业名称，先发现官方招聘入口再检索。官网结果缓存 10 分钟，可手动刷新。"
      />

      {(linkedCompany || route.params.has("returnTo")) && (
        <div className="mb-5 flex min-w-0 break-all flex-col gap-3 rounded-lg border border-live/30 bg-live/10 p-4 text-sm text-slate-200 sm:flex-row sm:items-center sm:justify-between">
          <div><strong className="text-live">目标公司：{linkedCompany || "关联岗位"}</strong><p className="mt-1 text-xs text-dim">{targetLinkError ? "名单关联未通过校验；仅执行普通公司检索。" : "公司名与有效名单关联已带入。已发起检索不代表已经获得岗位结果；本地 fixture 会单独标注。"}</p></div>
          <Button type="button" variant="outline" size="sm" data-testid="return-target-list" onClick={() => go(returnTo)} className="min-h-10 shrink-0"><ArrowLeft />返回目标名单</Button>
        </div>
      )}
      {(contextError || savedJobsWarning || linkedJobLookup.warning || (linkedJobId && !linkedJob)) && (
        <div role="alert" className="mb-5 rounded-lg border border-crit/30 bg-crit/10 p-4 text-sm text-crit">
          {contextError || savedJobsWarning || linkedJobLookup.warning || `找不到 jobId 为 ${linkedJobId} 的岗位记录。记录可能未保存在此浏览器。`}
          {linkedJobId && !linkedJob && <Button type="button" variant="link" onClick={() => go("#jobs")} className="ml-2">返回普通岗位检索</Button>}
        </div>
      )}
      {linkedJob && (
        <section data-testid="linked-job-detail" className="mb-6 rounded-xl border border-live/30 bg-white p-4 sm:p-5">
          <Badge variant="outline">{linkedJob.source === "fixture" ? "本地评测岗位" : "浏览器内岗位快照"}</Badge>
          <h3 className="mt-2 break-all text-lg font-bold text-slate-900">{linkedJob.job.company} · {linkedJob.job.title}</h3>
          <p className="mt-1 text-sm text-slate-600">{linkedJob.job.location || "地点未知"} · {linkedJob.job.category}</p>
          <JobDetail job={linkedJob.job} />
          <Button type="button" data-testid={`evaluate-job-${jobEvaluationId(linkedJob.job)}`} onClick={() => chooseResume(linkedJob.job)} className="mt-4 min-h-11"><FileCheck2 />选择简历评估</Button>
        </section>
      )}

      <div className="mb-6 flex w-fit rounded-lg border border-[#dfdbd2] bg-[#f4f1ea] p-1">
        <button
          data-testid="jobs-search-tab"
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
          data-testid="jobs-saved-tab"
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
          {showLocalFixtures && (
            <section data-testid="local-job-fixtures" className="mb-8 rounded-xl border border-amber-200 bg-amber-50/50 p-4 sm:p-5">
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">本地评测数据 · 非官网结果</Badge>
              <h3 className="mt-2 font-bold text-slate-900">离线测试数据准备</h3>
              <p className="mt-1 text-xs leading-5 text-slate-600">官网无结果、失败或需要确认入口时，仍可从这里选择结构一致的 fixture 验证后续匹配。它们不代表该公司当前有真实在招岗位。</p>
              <div className="mt-2">
                {localFixtures.map(item => (
                  <ResultCard key={item.job.id} job={item.job} saved={false} onSave={() => undefined} onEvaluate={() => chooseResume(item.job)} isFixture />
                ))}
              </div>
            </section>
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
                  <h3 className="break-all font-bold text-slate-900">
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
                    key={jobEvaluationId(job)}
                    job={job}
                    saved={savedIds.has(jobEvaluationId(job))}
                    savedDurable={!savedJobsWarning}
                    onSave={() => saveJob(job)}
                    onEvaluate={() => chooseResume(job)}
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
            <span className={`text-xs ${savedJobsWarning ? "text-warn" : "text-slate-400"}`} data-testid="saved-jobs-persistence">{savedJobsWarning ? "含未保存修改 · 当前页面临时状态" : "保存在当前浏览器"}</span>
          </div>
          {visibleSaved.length ? (
            visibleSaved.map(job => (
              <article
                key={jobEvaluationId(job)}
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
                      {job.location} · 收藏于 {typeof job.savedAt === "string" && job.savedAt ? job.savedAt.slice(0, 10) : "日期未知"}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button variant="default" size="sm" onClick={() => chooseResume(job)} data-testid={`evaluate-saved-${jobEvaluationId(job)}`} className="min-h-9">
                      <FileCheck2 />选择简历评估
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const id = jobEvaluationId(job);
                        commitSavedJobs(savedJobs.map(current => jobEvaluationId(current) === id ? { ...current, active: !current.active } : current));
                      }}
                    >
                      <RotateCcw className="size-4" />
                      {job.active ? "标记失效" : "恢复"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const id = jobEvaluationId(job);
                        commitSavedJobs(savedJobs.filter(current => jobEvaluationId(current) !== id));
                      }}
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
