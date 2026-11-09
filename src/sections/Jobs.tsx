import { useEffect, useMemo, useState } from "react";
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
  type JobSearchResult,
  type OfficialJob,
} from "@contracts/jobs";

type SavedJob = OfficialJob & { active: boolean; savedAt: string };

function readSavedJobs(): SavedJob[] {
  try {
    return JSON.parse(localStorage.getItem("ops-jobs-v2") || "[]");
  } catch {
    return [];
  }
}

function splitLines(text: string) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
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
          onChange={(e) => onChange(e.target.value)}
          placeholder="输入任意企业，如：大疆创新"
          className="h-11 bg-white pl-9"
        />
        <datalist id="company-options">
          {JOB_COMPANIES.map((company) => (
            <option key={company.id} value={company.name} />
          ))}
        </datalist>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {JOB_COMPANIES.map((company) => (
          <button
            key={company.id}
            type="button"
            onClick={() => onChange(company.name)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              value === company.name
                ? "border-[#dd4b39] bg-[#fff3f0] text-[#b73827]"
                : "border-[#e1ddd5] bg-white text-slate-600 hover:border-[#c8c1b5]",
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
        <h4 className="mb-2 text-xs font-bold tracking-wider text-slate-500">岗位职责</h4>
        <div className="space-y-2 text-sm leading-6 text-slate-700">
          {description.length ? description.map((line, i) => <p key={i}>{line}</p>) : <p>请打开官网查看完整职责。</p>}
        </div>
      </div>
      <div>
        <h4 className="mb-2 text-xs font-bold tracking-wider text-slate-500">任职要求</h4>
        <div className="space-y-2 text-sm leading-6 text-slate-700">
          {requirement.length ? requirement.map((line, i) => <p key={i}>{line}</p>) : <p>请打开官网查看完整要求。</p>}
        </div>
      </div>
    </div>
  );
}

function ResultCard({
  job,
  saved,
  onSave,
}: {
  job: OfficialJob;
  saved: boolean;
  onSave: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="border-b border-[#e9e4da] py-5 last:border-b-0 sm:px-1">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-[#bd3d2b]">{job.company}</span>
            {job.category && <span>{job.category}</span>}
            {job.department && <span className="max-w-full truncate">{job.department}</span>}
          </div>
          <a
            href={job.url}
            target="_blank"
            rel="noreferrer"
            className="group inline-flex max-w-full items-start gap-1.5 text-left text-base font-bold leading-6 text-slate-900 hover:text-[#bd3d2b] sm:text-lg"
          >
            <span>{job.title}</span>
            <ArrowUpRight className="mt-1 size-4 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
          </a>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{job.location}</span>
            {job.updatedAt && <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" />更新 {job.updatedAt}</span>}
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? "收起" : "看详情"}
            <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} />
          </Button>
          <Button variant={saved ? "secondary" : "outline"} size="sm" onClick={onSave} disabled={saved}>
            {saved ? <Check className="size-4" /> : <BookmarkPlus className="size-4" />}
            {saved ? "已收藏" : "收藏"}
          </Button>
        </div>
      </div>
      <p className={cn("mt-3 whitespace-pre-line text-sm leading-6 text-slate-600", !expanded && "line-clamp-2")}>
        {job.description || job.requirement}
      </p>
      {expanded && <JobDetail job={job} />}
      <a
        href={job.url}
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#bd3d2b] hover:underline"
      >
        打开公司官网岗位页 <ExternalLink className="size-3" />
      </a>
    </article>
  );
}

export default function Jobs() {
  const [companyInput, setCompanyInput] = useState("腾讯");
  const [keyword, setKeyword] = useState("产品经理");
  const [tab, setTab] = useState<"search" | "saved">("search");
  const [result, setResult] = useState<JobSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [savedJobs, setSavedJobs] = useState<SavedJob[]>(readSavedJobs);
  const [savedFilter, setSavedFilter] = useState<"active" | "inactive">("active");

  useEffect(() => {
    localStorage.setItem("ops-jobs-v2", JSON.stringify(savedJobs));
  }, [savedJobs]);

  const savedUrls = useMemo(() => new Set(savedJobs.map((job) => job.url)), [savedJobs]);
  const visibleSaved = savedJobs.filter((job) => job.active === (savedFilter === "active"));

  function resolveCompany(): CompanyId | "custom" | null {
    const normalized = companyInput.trim().toLowerCase().replace(/\s/g, "");
    if (normalized.length < 2) return null;
    return JOB_COMPANIES.find((company) =>
      [company.id, company.name, ...company.aliases].some(
        (alias) => alias.toLowerCase().replace(/\s/g, "") === normalized,
      ),
    )?.id || "custom";
  }

  async function searchJobs(event?: FormEvent, forceRefresh = false) {
    event?.preventDefault();
    const companyId = resolveCompany();
    if (!companyId) {
      setError("请输入至少两个字的企业名称，例如“大疆创新”。");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    setTab("search");
    try {
      const params = new URLSearchParams({ company: companyId, keyword: keyword.trim() });
      if (companyId === "custom") params.set("companyName", companyInput.trim());
      if (forceRefresh) params.set("refresh", "1");
      const response = await fetch(`/api/jobs/search?${params}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "检索失败");
      setResult(payload as JobSearchResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : "官网暂时无法访问，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }

  function saveJob(job: OfficialJob) {
    if (savedUrls.has(job.url)) return;
    setSavedJobs((jobs) => [{ ...job, active: true, savedAt: new Date().toISOString() }, ...jobs]);
  }

  return (
    <div>
      <SectionHeader
        code="LIVE"
        title="机会检索"
        desc="常用公司直接查官网；也可输入其他企业名称，先发现官方招聘入口再检索。官网结果缓存 10 分钟，可手动刷新。"
      />

      <div className="mb-6 flex w-fit rounded-lg border border-[#dfdbd2] bg-[#f4f1ea] p-1">
        <button
          className={cn("rounded-md px-4 py-2 text-sm font-medium", tab === "search" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}
          onClick={() => setTab("search")}
        >官网直查</button>
        <button
          className={cn("rounded-md px-4 py-2 text-sm font-medium", tab === "saved" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}
          onClick={() => setTab("saved")}
        >我的岗位库 <span className="ml-1 text-xs">{savedJobs.length}</span></button>
      </div>

      {tab === "search" ? (
        <>
          <form onSubmit={searchJobs} className="mb-8 rounded-xl border border-[#e2ddd3] bg-[#fbfaf7] p-4 sm:p-6">
            <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr_auto] lg:items-end">
              <CompanyPicker value={companyInput} onChange={setCompanyInput} />
              <div>
                <label htmlFor="job-keyword" className="mb-2 block text-sm font-medium">岗位关键词</label>
                <Input
                  id="job-keyword"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="如：产品经理、AI、游戏"
                  className="h-11 bg-white"
                />
                <p className="mt-3 text-xs text-slate-400">留空则查看该公司近期岗位</p>
              </div>
              <Button type="submit" size="lg" disabled={loading} className="h-11 w-full lg:w-auto">
                {loading ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}
                {loading ? "正在查官网" : "检索官网岗位"}
              </Button>
            </div>
          </form>

          {error && (
            <div className="mb-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />{error}
            </div>
          )}
          {loading && (
            <div className="rounded-xl border border-[#e7e2d9] bg-white py-16 text-center">
              <LoaderCircle className="mx-auto mb-3 size-6 animate-spin text-[#bd3d2b]" />
              <p className="text-sm text-slate-600">正在访问公司官网，获取岗位详情…</p>
              <p className="mt-1 text-xs text-slate-400">部分官网响应较慢，请稍等</p>
            </div>
          )}
          {!loading && !result && !error && (
            <div className="rounded-xl border border-dashed border-[#d9d2c5] py-14 text-center">
              <BriefcaseBusiness className="mx-auto mb-3 size-7 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">选择公司，开始查真实岗位</p>
              <p className="mt-2 text-xs text-slate-400">仅使用企业官方招聘网站，不采集第三方招聘平台</p>
            </div>
          )}
          {result && !loading && (
            <section>
              <div className="mb-2 flex flex-wrap items-end justify-between gap-2 border-b border-[#dcd6cb] pb-3">
                <div>
                  <h3 className="font-bold text-slate-900">{result.company.name} · {result.keyword || "全部岗位"}</h3>
                  <p className="mt-1 text-xs text-slate-400">
                    本次返回 {result.total} 条 · {result.fromCache ? "10 分钟内缓存" : "刚刚从官网获取"} · {new Date(result.fetchedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Button variant="ghost" size="sm" onClick={() => searchJobs(undefined, true)} className="h-8 px-2 text-xs">
                    <RotateCcw className="size-3.5" />刷新官网
                  </Button>
                  <a href={result.company.home} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#bd3d2b]">
                    访问招聘官网 <ExternalLink className="size-3" />
                  </a>
                </div>
              </div>
              {result.notice && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />{result.notice}
                </div>
              )}
              {result.jobs.length ? result.jobs.map((job) => (
                <ResultCard key={job.url} job={job} saved={savedUrls.has(job.url)} onSave={() => saveJob(job)} />
              )) : (
                <div className="py-14 text-center text-sm text-slate-500">
                  官网没有返回匹配岗位。试试更短的关键词，例如「产品」「AI」。
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        <section>
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="flex gap-2">
              {(["active", "inactive"] as const).map((filter) => (
                <Button key={filter} variant={savedFilter === filter ? "default" : "outline"} size="sm" onClick={() => setSavedFilter(filter)}>
                  {filter === "active" ? "跟进中" : "已失效"}
                </Button>
              ))}
            </div>
            <span className="text-xs text-slate-400">保存在当前浏览器</span>
          </div>
          {visibleSaved.length ? visibleSaved.map((job) => (
            <article key={job.url} className={cn("border-b border-[#e5dfd5] py-5", !job.active && "opacity-55")}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className={cn(!job.active && "line-through")}>
                  <Badge variant="outline" className="mb-2">{job.company}</Badge>
                  <a href={job.url} target="_blank" rel="noreferrer" className="block font-bold text-slate-900 hover:text-[#bd3d2b]">{job.title} <ArrowUpRight className="inline size-4" /></a>
                  <p className="mt-2 text-xs text-slate-500">{job.location} · 收藏于 {job.savedAt.slice(0, 10)}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button variant="outline" size="sm" onClick={() => setSavedJobs((jobs) => jobs.map((j) => j.url === job.url ? { ...j, active: !j.active } : j))}>
                    <RotateCcw className="size-4" />{job.active ? "标记失效" : "恢复"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setSavedJobs((jobs) => jobs.filter((j) => j.url !== job.url))} aria-label={`删除 ${job.title}`}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
            </article>
          )) : (
            <div className="rounded-xl border border-dashed border-[#d9d2c5] py-14 text-center">
              <BookmarkPlus className="mx-auto mb-3 size-7 text-slate-300" />
              <p className="text-sm text-slate-500">这里还没有岗位</p>
              <Button variant="link" onClick={() => setTab("search")} className="mt-2">去官网检索并收藏</Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
