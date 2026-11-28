import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Building2, ExternalLink, ListFilter, Plus, Search, Trash2 } from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { buildHash } from "@/features/career-flow/hashRoute";
import {
  addTarget,
  COMPANY_SEEDS,
  COMPANY_STORAGE_KEY,
  createCustomCompany,
  EMPTY_COMPANY_STATE,
  filterCompanies,
  filterTargets,
  markTargetSearchStarted,
  normalizeCompanyState,
  removeTarget,
  updateTarget,
} from "@/features/career-flow/companyStore";
import { usePersistentState } from "@/features/career-flow/storage";
import type { CareerDirection, CompanyDirectoryEntry, CompanyKind, Industry, SectionRoute, TargetCompany, TargetPriority, TargetSearchStatus } from "@/features/career-flow/types";

const INDUSTRIES: Industry[] = ["人工智能", "游戏互动娱乐", "智能汽车", "内容平台", "企业服务", "未知"];
const DIRECTIONS: CareerDirection[] = ["AI/大模型", "游戏互动娱乐", "智能汽车", "内容平台", "企业服务"];
const KIND_NAMES = { all: "全部类型", mature: "头部／成熟公司", growth: "成长／潜力观察公司", unknown: "类型待补充" } as const;
const PRIORITY_NAMES = { high: "高", medium: "中", low: "低" } as const;
const STATUS_NAMES = { pending: "待检索", started: "已发起检索", interested: "有意向", paused: "暂缓" } as const;

type View = "discover" | "list";
type Filters = {
  query: string;
  industry: Industry | "all";
  direction: CareerDirection | "all";
  kind: CompanyKind | "all";
  priority: TargetPriority | "all";
  status: TargetSearchStatus | "all";
};

function filtersFromRoute(route: SectionRoute): Filters {
  const value = (key: string) => route.params.get(key) || "";
  const industry = value("industry");
  const direction = value("direction");
  const kind = value("kind");
  const priority = value("priority");
  const status = value("status");
  return {
    query: value("query"),
    industry: INDUSTRIES.includes(industry as Industry) ? industry as Industry : "all",
    direction: DIRECTIONS.includes(direction as CareerDirection) ? direction as CareerDirection : "all",
    kind: ["mature", "growth", "unknown"].includes(kind) ? kind as CompanyKind : "all",
    priority: ["high", "medium", "low"].includes(priority) ? priority as TargetPriority : "all",
    status: ["pending", "started", "interested", "paused"].includes(status) ? status as TargetSearchStatus : "all",
  };
}

function formatTime(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "尚未检索";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function selectClass() {
  return "h-11 min-w-0 rounded-md border border-line bg-white px-3 text-sm text-slate-700";
}

export default function TargetCompanies(props: { go: (id: string) => void; route: SectionRoute }) {
  return <TargetCompaniesContent key={props.route.raw} {...props} />;
}

function TargetCompaniesContent({ go, route }: { go: (id: string) => void; route: SectionRoute }) {
  const view: View = route.params.get("view") === "list" ? "list" : "discover";
  const [filters, setFilters] = useState(() => filtersFromRoute(route));
  const [notice, setNotice] = useState("");
  const [state, setState, storageWarning] = usePersistentState(COMPANY_STORAGE_KEY, 1, EMPTY_COMPANY_STATE, normalizeCompanyState);

  useEffect(() => {
    const scroll = Number(route.params.get("scroll"));
    if (Number.isFinite(scroll) && scroll > 0) {
      const timer = window.setTimeout(() => window.scrollTo({ top: scroll, behavior: "instant" as ScrollBehavior }), 0);
      return () => window.clearTimeout(timer);
    }
  }, [route]);

  const catalog = useMemo(() => [...COMPANY_SEEDS, ...state.customCompanies], [state.customCompanies]);
  const companyMap = useMemo(() => new Map(catalog.map(company => [company.id, company])), [catalog]);
  const targetMap = useMemo(() => new Map(state.targets.map(target => [target.companyId, target])), [state.targets]);
  const discovered = useMemo(() => filterCompanies(catalog, filters), [catalog, filters]);
  const listedTargets = useMemo(() => filterTargets(state.targets, catalog, filters), [state.targets, catalog, filters]);
  const orphanTargetCount = state.targets.filter(target => !companyMap.has(target.companyId)).length;
  const currentParams = useMemo(() => {
    const params = new URLSearchParams();
    params.set("view", view);
    Object.entries(filters).forEach(([key, value]) => {
      if (value && value !== "all") params.set(key, value);
    });
    return params;
  }, [filters, view]);

  function updateFilters(patch: Partial<Filters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    const params = new URLSearchParams(currentParams);
    Object.entries(patch).forEach(([key, value]) => value && value !== "all" ? params.set(key, value) : params.delete(key));
    window.history.replaceState(null, "", buildHash("companies", params));
  }

  function switchView(next: View) {
    const params = new URLSearchParams(currentParams);
    params.set("view", next);
    go(buildHash("companies", params));
  }

  function add(companyId: string) {
    const result = addTarget(state, companyId, new Date().toISOString());
    setState(result.state);
    setNotice(result.created ? "已加入我的名单。个人备注和优先级只保存在当前浏览器。" : "这家公司已在我的名单中，可在我的名单继续编辑。");
  }

  function createCustom() {
    const name = filters.query.trim();
    if (!name) return;
    const existing = catalog.find(company => company.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) {
      add(existing.id);
      return;
    }
    const company = createCustomCompany(name, new Date().toISOString());
    const withCompany = { ...state, customCompanies: [company, ...state.customCompanies] };
    const result = addTarget(withCompany, company.id, new Date().toISOString());
    setState(result.state);
    setNotice(`已凭公司名创建“${name}”并加入名单；行业、官网和招聘页均标记为待补充。`);
  }

  function searchJobs(companyId: string) {
    const company = companyMap.get(companyId);
    if (!company) return;
    const target = targetMap.get(companyId);
    const now = new Date().toISOString();
    if (target) setState(markTargetSearchStarted(state, target.id, now));
    const returnParams = new URLSearchParams(currentParams);
    returnParams.set("scroll", String(Math.max(0, Math.round(window.scrollY))));
    go(buildHash("jobs", { company: company.name, companyId: company.id, targetId: target?.id, returnTo: buildHash("companies", returnParams) }));
  }

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="TARGETS // 公司雷达"
        title="目标公司"
        desc="先发现并按自己的节奏检索公司。公共目录与个人名单分离；所有个人编辑均为本地评测数据，不跨设备同步。"
      />

      <div className="mb-5 rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-5 text-sky-900">
        公司目录为人工整理的公开信息快照（整理日期 2026-11-27），不是实时企业数据库。成长／潜力观察仅是收录视角，不构成投资或确定的发展结论；官网与岗位请在访问时自行核验。
      </div>
      {orphanTargetCount > 0 && <p role="alert" className="mb-4 rounded-md border border-warn/40 bg-warn/10 p-3 text-sm text-warn">有 {orphanTargetCount} 条名单关联的公司目录记录缺失，已隔离为“未知公司”。个人备注和标签仍保留，可移除条目或重新建立公司关联；不会自动清空。</p>}
      {(storageWarning || notice) && (
        <p role="status" className={`mb-4 break-words rounded-md border px-3 py-2 text-sm ${storageWarning ? "border-warn/40 bg-warn/10 text-warn" : "border-live/30 bg-live/10 text-live"}`}>
          {storageWarning || notice}
        </p>
      )}

      <div className="mb-6 grid grid-cols-2 gap-2" role="tablist" aria-label="目标公司视图">
        <button type="button" role="tab" aria-selected={view === "discover"} data-testid="view-discover" onClick={() => switchView("discover")} className={`min-h-11 rounded-md border px-4 text-sm font-semibold ${view === "discover" ? "border-live bg-live/10 text-live" : "border-line bg-panel text-dim"}`}>
          发现公司 <span className="ml-1 text-xs">{catalog.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={view === "list"} data-testid="view-list" onClick={() => switchView("list")} className={`min-h-11 rounded-md border px-4 text-sm font-semibold ${view === "list" ? "border-live bg-live/10 text-live" : "border-line bg-panel text-dim"}`}>
          我的名单 <span className="ml-1 text-xs">{state.targets.length}</span>
        </button>
      </div>

      {view === "discover" ? (
        <>
          <section className="panel-card mb-5 p-4 sm:p-5" aria-label="发现公司筛选">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" />
              <Input aria-label="搜索公司名称" data-testid="company-search" value={filters.query} onChange={event => updateFilters({ query: event.target.value })} placeholder="输入已知公司名，或留空按条件发现" className="h-11 bg-white pl-9" />
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="text-xs text-dim">行业
                <select aria-label="公司行业" className={`${selectClass()} mt-1 w-full`} value={filters.industry} onChange={event => updateFilters({ industry: event.target.value as Filters["industry"] })}>
                  <option value="all">全部行业</option>{INDUSTRIES.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="text-xs text-dim">职业方向
                <select aria-label="公司方向" className={`${selectClass()} mt-1 w-full`} value={filters.direction} onChange={event => updateFilters({ direction: event.target.value as Filters["direction"] })}>
                  <option value="all">全部方向</option>{DIRECTIONS.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="text-xs text-dim">公司类型
                <select aria-label="公司类型" className={`${selectClass()} mt-1 w-full`} value={filters.kind} onChange={event => updateFilters({ kind: event.target.value as Filters["kind"] })}>
                  {Object.entries(KIND_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
          </section>

          <div className="mb-3 flex items-center justify-between text-xs text-dim">
            <span>找到 {discovered.length} 家公司</span><span>来源与日期随每条目录展示</span>
          </div>
          <div className="space-y-3">
            {discovered.map(company => {
              const target = targetMap.get(company.id);
              return (
                <article key={company.id} data-testid={`company-card-${company.id}`} className="panel-card p-4 sm:p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Building2 className="size-5 shrink-0 text-live" />
                        <h3 className="min-w-0 break-all text-lg font-bold text-slate-100">{company.name}</h3>
                        <Tag tone={company.kind === "mature" ? "safe" : company.kind === "growth" ? "warn" : "dim"}>{KIND_NAMES[company.kind]}</Tag>
                      </div>
                      <p className="mt-2 text-sm text-dim">{company.industry} · {company.directions.length ? company.directions.join(" / ") : "方向待补充"}</p>
                      {company.observationReason && <p className="mt-3 rounded-md border border-warn/20 bg-warn/5 p-3 text-xs leading-5 text-warn"><strong>观察收录理由：</strong>{company.observationReason}</p>}
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-dim">
                        {company.officialUrl ? <a href={company.officialUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 text-live hover:underline">公司官网<ExternalLink className="size-3" /></a> : <span>官网：未知／待补充</span>}
                        {company.careersUrl ? <a href={company.careersUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 text-live hover:underline">招聘页<ExternalLink className="size-3" /></a> : <span>招聘页：未知／待补充</span>}
                      </div>
                      <p className="mt-2 break-all text-[11px] leading-5 text-dim">信息来源：{company.sourceUrl ? <a href={company.sourceUrl} target="_blank" rel="noreferrer" className="hover:underline">{company.sourceLabel}</a> : company.sourceLabel} · 更新／整理：{company.updatedAt}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2 sm:max-w-44 sm:justify-end">
                      <Button type="button" variant={target ? "secondary" : "outline"} size="sm" data-testid={`add-company-${company.id}`} disabled={Boolean(target)} onClick={() => add(company.id)} className="min-h-10">
                        <Plus />{target ? "已在名单" : "加入目标名单"}
                      </Button>
                      <Button type="button" size="sm" data-testid={`search-company-${company.id}`} onClick={() => searchJobs(company.id)} className="min-h-10">去职位检索<ArrowRight /></Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {!discovered.length && (
            <div className="panel-card border-dashed px-5 py-12 text-center">
              <ListFilter className="mx-auto mb-3 size-7 text-dim" />
              <p className="text-sm text-slate-200">本地目录没有匹配公司</p>
              {filters.query.trim() ? (
                <>
                  <p className="mx-auto mt-2 max-w-lg break-all text-xs leading-5 text-dim">可只凭“{filters.query.trim()}”创建自定义条目并加入名单；其他信息保持未知，后续通过检索补充。</p>
                  <Button type="button" data-testid="create-custom-company" onClick={createCustom} className="mt-4 min-h-11"><Plus />创建并加入我的名单</Button>
                </>
              ) : <Button type="button" variant="outline" className="mt-4" onClick={() => updateFilters({ query: "", industry: "all", direction: "all", kind: "all", priority: "all", status: "all" })}>清除筛选</Button>}
            </div>
          )}
        </>
      ) : (
        <>
          <section className="panel-card mb-5 grid gap-3 p-4 sm:grid-cols-3" aria-label="我的名单筛选">
            <label className="text-xs text-dim">行业<select aria-label="名单行业" className={`${selectClass()} mt-1 w-full`} value={filters.industry} onChange={event => updateFilters({ industry: event.target.value as Filters["industry"] })}><option value="all">全部行业</option>{INDUSTRIES.map(item => <option key={item}>{item}</option>)}</select></label>
            <label className="text-xs text-dim">优先级<select aria-label="名单优先级筛选" className={`${selectClass()} mt-1 w-full`} value={filters.priority} onChange={event => updateFilters({ priority: event.target.value as Filters["priority"] })}><option value="all">全部优先级</option>{Object.entries(PRIORITY_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="text-xs text-dim">检索状态<select aria-label="名单状态筛选" className={`${selectClass()} mt-1 w-full`} value={filters.status} onChange={event => updateFilters({ status: event.target.value as Filters["status"] })}><option value="all">全部状态</option>{Object.entries(STATUS_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </section>
          <div className="space-y-4">
            {listedTargets.map(target => {
              const company = companyMap.get(target.companyId);
              return <TargetCard key={target.id} target={target} company={company} onChange={patch => setState(updateTarget(state, target.id, patch, new Date().toISOString()))} onSearch={() => searchJobs(target.companyId)} onRemove={() => { if (window.confirm(`确定从名单移除“${company?.name || target.companyId}”吗？公共目录不会被修改。`)) setState(removeTarget(state, target.id)); }} />;
            })}
          </div>
          {!listedTargets.length && <div className="panel-card border-dashed px-5 py-14 text-center"><p className="text-sm text-slate-200">{state.targets.length ? "当前筛选下没有名单条目" : "我的名单还是空的"}</p><Button type="button" variant="outline" className="mt-4" onClick={() => switchView("discover")}><ArrowLeft />去发现公司</Button></div>}
        </>
      )}
    </div>
  );
}

function TargetCard({ target, company, onChange, onSearch, onRemove }: {
  target: TargetCompany;
  company: CompanyDirectoryEntry | undefined;
  onChange: (patch: Partial<Pick<TargetCompany, "priority" | "status" | "note" | "tags">>) => void;
  onSearch: () => void;
  onRemove: () => void;
}) {
  const [tagText, setTagText] = useState(target.tags.join(", "));
  return (
    <article data-testid={`target-${target.id}`} className="panel-card p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0"><h3 className="break-all text-lg font-bold text-slate-100">{company?.name || `未知公司（${target.companyId}）`}</h3><p className="mt-1 text-sm text-dim">{company?.industry || "未知"} · {company?.directions.join(" / ") || "方向待补充"}</p><p className="mt-1 text-xs text-dim">最近检索：{formatTime(target.lastSearchAt)}</p></div>
        <div className="flex gap-2"><Button type="button" data-testid={`target-search-${target.id}`} onClick={onSearch} disabled={!company} className="min-h-11">去职位检索<ArrowRight /></Button><Button type="button" variant="ghost" onClick={onRemove} aria-label={`移除 ${company?.name || target.companyId}`} className="min-h-11 text-crit"><Trash2 /></Button></div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-dim">优先级<select aria-label={`优先级 ${company?.name || target.companyId}`} data-testid={`priority-${target.id}`} className={`${selectClass()} mt-1 w-full`} value={target.priority} onChange={event => onChange({ priority: event.target.value as TargetPriority })}>{Object.entries(PRIORITY_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-xs text-dim">检索状态<select aria-label={`检索状态 ${company?.name || target.companyId}`} className={`${selectClass()} mt-1 w-full`} value={target.status} onChange={event => onChange({ status: event.target.value as TargetSearchStatus })}>{Object.entries(STATUS_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      <label className="mt-3 block text-xs text-dim">个人备注（不修改公共目录）<Textarea aria-label={`备注 ${company?.name || target.companyId}`} data-testid={`note-${target.id}`} value={target.note} onChange={event => onChange({ note: event.target.value })} className="mt-1 min-h-20 bg-white text-sm" placeholder="记录关注点、联系人或下一步…" /></label>
      <label className="mt-3 block text-xs text-dim">自定义标签（用逗号分隔）<Input aria-label={`标签 ${company?.name || target.companyId}`} data-testid={`tags-${target.id}`} value={tagText} onChange={event => setTagText(event.target.value)} onBlur={() => onChange({ tags: tagText.split(/[,，]/).map(item => item.trim()).filter(Boolean).slice(0, 12) })} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} className="mt-1 bg-white" placeholder="AI, 正编, 重点观察" /></label>
    </article>
  );
}
