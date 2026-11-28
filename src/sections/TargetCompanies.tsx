import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Building2,
  Check,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import { SectionHeader } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocalDataBanner, StorageWarning } from "@/components/career-flow/FlowUi";
import { safeExternalUrl } from "@/features/career-flow/urls";
import {
  CAREER_DIRECTIONS,
  COMPANY_DIRECTORY,
  createCustomCompany,
  createTargetRecord,
  filterCompanies,
  findCompanyByName,
} from "@/features/career-flow/companies";
import {
  CUSTOM_COMPANY_STORAGE_KEY,
  TARGET_STORAGE_KEY,
  filterTargetRecords,
} from "@/features/career-flow/targets";
import {
  parseReturnTo,
  replaceHashParams,
  routeKey,
  useRouteParams,
} from "@/features/career-flow/navigation";
import { usePersistentCollection } from "@/features/career-flow/storage";
import {
  validateCustomCompany,
  validateTargetRecord,
} from "@/features/career-flow/companies";
import {
  COMPANY_TYPE_LABELS,
  TARGET_PRIORITY_LABELS,
  TARGET_PRIORITIES,
  TARGET_STATUS_LABELS,
  TARGET_STATUSES,
  type CompanyDirectoryEntry,
  type GoToSection,
  type TargetCompanyRecord,
  type TargetPriority,
  type TargetStatus,
} from "@/features/career-flow/types";
import { cn } from "@/lib/utils";

interface ViewState {
  view: "discover" | "list";
  q: string;
  industry: string;
  direction: string;
  companyType: string;
  listIndustry: string;
  priority: string;
  status: string;
}

function viewFromParams(params: URLSearchParams): ViewState {
  return {
    view: params.get("view") === "list" ? "list" : "discover",
    q: params.get("q") || "",
    industry: params.get("industry") || "",
    direction: params.get("direction") || "",
    companyType: params.get("companyType") || "",
    listIndustry: params.get("listIndustry") || "",
    priority: params.get("priority") || "",
    status: params.get("status") || "",
  };
}

function viewToParams(view: ViewState): Record<string, string> {
  return {
    view: view.view,
    q: view.q,
    industry: view.industry,
    direction: view.direction,
    companyType: view.companyType,
    listIndustry: view.listIndustry,
    priority: view.priority,
    status: view.status,
  };
}

function formatTime(value: string | undefined): string {
  if (!value) return "尚未发起";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function TagEditor({
  target,
  onCommit,
}: {
  target: TargetCompanyRecord;
  onCommit: (tags: string[]) => void;
}) {
  const [value, setValue] = useState(target.tags.join(", "));
  return (
    <Input
      id={`target-tags-${target.id}`}
      aria-label={`${target.id} 自定义标签`}
      value={value}
      onChange={event => setValue(event.target.value)}
      onBlur={() => {
        const tags = [...new Set(value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))];
        onCommit(tags);
        setValue(tags.join(", "));
      }}
      placeholder="自定义标签，用逗号分隔"
      className="h-9 bg-white text-sm"
    />
  );
}

function CustomCompanyEditor({
  company,
  onSave,
}: {
  company: CompanyDirectoryEntry;
  onSave: (patch: Partial<CompanyDirectoryEntry>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [industry, setIndustry] = useState(company.industry === "未补充" ? "" : company.industry);
  const [directions, setDirections] = useState(company.directions.join(", "));
  const [website, setWebsite] = useState(company.website || "");
  const [error, setError] = useState("");

  function save() {
    const trimmedWebsite = website.trim();
    if (trimmedWebsite && !safeExternalUrl(trimmedWebsite)) {
      setError("官网需以 http:// 或 https:// 开头。");
      return;
    }
    onSave({
      industry: industry.trim() || "未补充",
      directions: [...new Set(directions.split(/[,，]/).map(item => item.trim()).filter(Boolean))],
      website: trimmedWebsite || undefined,
      sourceUrl: trimmedWebsite || undefined,
      dataUpdatedAt: new Date().toISOString().slice(0, 10),
    });
    setError("");
    setOpen(false);
  }

  return (
    <div className="mt-3 rounded-md border border-dashed border-line bg-white/40 p-3">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-live hover:underline"
      >
        <Pencil className="size-3.5" />
        {open ? "收起公司资料" : "补充自定义公司资料"}
      </button>
      {open && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-dim">
            行业
            <Input value={industry} onChange={event => setIndustry(event.target.value)} placeholder="如：企业服务" className="mt-1 h-9 bg-white" />
          </label>
          <label className="text-xs text-dim">
            方向（逗号分隔）
            <Input value={directions} onChange={event => setDirections(event.target.value)} placeholder="AI/大模型, 企业服务" className="mt-1 h-9 bg-white" />
          </label>
          <label className="text-xs text-dim">
            官网
            <Input value={website} onChange={event => setWebsite(event.target.value)} placeholder="https://example.com" className="mt-1 h-9 bg-white" />
          </label>
          {error && <p role="alert" className="text-xs text-crit sm:col-span-3">{error}</p>}
          <div className="sm:col-span-3">
            <Button type="button" size="sm" onClick={save}>保存公司资料</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TargetCompanies({ go }: { go: GoToSection }) {
  const routeParams = useRouteParams();
  const routeSignature = routeKey(routeParams);
  const [viewState, setViewState] = useState<ViewState>(() => viewFromParams(routeParams));
  const [message, setMessage] = useState("");
  const [messageWarning, setMessageWarning] = useState(false);
  const [lastRemoved, setLastRemoved] = useState<{ record: TargetCompanyRecord; index: number } | null>(null);

  const targetStore = usePersistentCollection(
    TARGET_STORAGE_KEY,
    "targets",
    validateTargetRecord,
  );
  const customStore = usePersistentCollection(
    CUSTOM_COMPANY_STORAGE_KEY,
    "companies",
    validateCustomCompany,
  );

  function notify(text: string, warning = false) {
    setMessage(text);
    setMessageWarning(warning);
  }

  useEffect(() => {
    setViewState(viewFromParams(routeParams));
    // 仅在浏览器前进/后退导致路由参数变化时同步；筛选输入本身使用 replaceState。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSignature]);

  const allCompanies = useMemo(
    () => [...customStore.items, ...COMPANY_DIRECTORY],
    [customStore.items],
  );
  const companyMap = useMemo(
    () => new Map(allCompanies.map(company => [company.id, company])),
    [allCompanies],
  );
  const targetByCompany = useMemo(
    () => new Map(targetStore.items.map(target => [target.companyId, target])),
    [targetStore.items],
  );

  const industries = useMemo(
    () => [...new Set(allCompanies.map(company => company.industry).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN")),
    [allCompanies],
  );
  const directions = useMemo(
    () => [...new Set([...CAREER_DIRECTIONS, ...allCompanies.flatMap(company => company.directions)])],
    [allCompanies],
  );

  const discovered = useMemo(() => filterCompanies(allCompanies, {
    query: viewState.q,
    industry: viewState.industry,
    direction: viewState.direction,
    companyType: viewState.companyType,
  }), [allCompanies, viewState.q, viewState.industry, viewState.direction, viewState.companyType]);

  const listTargets = useMemo(() => filterTargetRecords(targetStore.items, companyMap, {
    industry: viewState.listIndustry,
    priority: viewState.priority,
    status: viewState.status,
  }), [targetStore.items, companyMap, viewState.listIndustry, viewState.priority, viewState.status]);

  const returnRoute = parseReturnTo(routeParams.get("returnTo"), ["targetCompanies"]);

  function updateView(patch: Partial<ViewState>) {
    const next = { ...viewState, ...patch };
    setViewState(next);
    replaceHashParams("targetCompanies", viewToParams(next));
  }

  function addToTargets(company: CompanyDirectoryEntry) {
    if (targetByCompany.has(company.id)) {
      notify(`「${company.name}」已经在我的名单中。`);
      return;
    }
    const now = new Date().toISOString();
    const saved = targetStore.update(current => [...current, createTargetRecord(company.id, now)]);
    notify(
      saved
        ? `已将「${company.name}」加入目标名单。`
        : `「${company.name}」已在当前页面加入，但浏览器存储写入失败，刷新后可能丢失。`,
      !saved,
    );
  }

  function createCustomAndAdd() {
    const name = viewState.q.trim();
    if (name.length < 2) {
      notify("请输入至少两个字的公司名，再创建自定义条目。", true);
      return;
    }
    const existing = findCompanyByName(name, allCompanies);
    if (existing) {
      addToTargets(existing);
      return;
    }
    const custom = createCustomCompany(name);
    const customSaved = customStore.update(current => [...current, custom]);
    const targetSaved = targetStore.update(current => [...current, createTargetRecord(custom.id)]);
    const saved = customSaved && targetSaved;
    notify(
      saved
        ? `已创建自定义公司「${name}」并加入名单；行业、官网等资料可稍后补充。`
        : `「${name}」已在当前页面创建并加入，但至少一项本地数据写入失败，刷新后可能丢失。`,
      !saved,
    );
  }

  function goToJobs(companyName: string, target?: TargetCompanyRecord) {
    if (companyName.trim().length < 2) {
      notify("公司资料缺少有效名称，无法带入岗位检索；请先补充公司名。", true);
      return;
    }
    const returnParams = new URLSearchParams(viewToParams({ ...viewState, view: "list" }));
    go("jobs", {
      company: companyName,
      keyword: "产品经理",
      targetId: target?.id,
      from: "companies",
      returnTo: `targetCompanies?${returnParams.toString()}`,
    });
  }

  function updateTarget(id: string, patch: Partial<TargetCompanyRecord>) {
    const now = new Date().toISOString();
    targetStore.update(current => current.map(target =>
      target.id === id ? { ...target, ...patch, updatedAt: now } : target,
    ));
  }

  function removeTarget(target: TargetCompanyRecord) {
    const index = targetStore.items.findIndex(item => item.id === target.id);
    const saved = targetStore.update(current => current.filter(item => item.id !== target.id));
    setLastRemoved({ record: target, index: Math.max(0, index) });
    notify(
      saved
        ? "已从我的名单移除；公共公司目录未改变。"
        : "条目已从当前页面移除，但浏览器存储写入失败；刷新后可能重新出现。",
      !saved,
    );
  }

  function undoRemove() {
    if (!lastRemoved) return;
    const saved = targetStore.update(current => {
      if (current.some(item => item.id === lastRemoved.record.id)) return current;
      const next = [...current];
      next.splice(Math.min(lastRemoved.index, next.length), 0, lastRemoved.record);
      return next;
    });
    setLastRemoved(null);
    notify(saved ? "已恢复名单条目。" : "条目已在当前页面恢复，但浏览器存储写入失败。", !saved);
  }

  function updateCustomCompany(id: string, patch: Partial<CompanyDirectoryEntry>) {
    customStore.update(current => current.map(company =>
      company.id === id ? { ...company, ...patch } : company,
    ));
  }

  const exactQueryCompany = findCompanyByName(viewState.q, allCompanies);
  const hasUnknownQuery = Boolean(viewState.q.trim()) && discovered.length === 0 && !exactQueryCompany;

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="TARGETS // 目标公司"
        title="目标公司"
        desc="先发现并维护目标公司，再按自己的节奏逐家进入机会检索。公共目录与个人名单分开保存。"
      />
      <LocalDataBanner />
      <StorageWarning status={targetStore.status} dropped={targetStore.dropped} writeError={targetStore.writeError} onRepair={targetStore.repair} onReset={targetStore.reset} />
      <StorageWarning status={customStore.status} dropped={customStore.dropped} writeError={customStore.writeError} onRepair={customStore.repair} onReset={customStore.reset} />

      {returnRoute && (
        <button
          type="button"
          onClick={() => go(returnRoute.section, Object.fromEntries(returnRoute.params.entries()))}
          className="mb-4 inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-sm text-slate-700 hover:border-live/40 hover:text-live"
        >
          ← 返回上次的目标名单
        </button>
      )}

      <div className="mb-5 flex w-fit max-w-full rounded-lg border border-[#dfdbd2] bg-[#f4f1ea] p-1" role="tablist" aria-label="目标公司视图">
        <button
          type="button"
          role="tab"
          aria-selected={viewState.view === "discover"}
          onClick={() => updateView({ view: "discover" })}
          className={cn("min-h-10 flex-1 whitespace-nowrap rounded-md px-4 text-sm font-medium sm:flex-none", viewState.view === "discover" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}
        >
          发现公司
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewState.view === "list"}
          onClick={() => updateView({ view: "list" })}
          className={cn("min-h-10 flex-1 whitespace-nowrap rounded-md px-4 text-sm font-medium sm:flex-none", viewState.view === "list" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}
        >
          我的名单 <span className="ml-1 text-xs">({targetStore.items.length})</span>
        </button>
      </div>

      {message && (
        <div role={messageWarning ? "alert" : "status"} className={cn(
          "mb-4 flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5 text-sm",
          messageWarning ? "border-amber-300 bg-amber-50 text-amber-900" : "border-safe/30 bg-safe/10 text-safe",
        )}>
          <span className="min-w-0 flex-1">{message}</span>
          {lastRemoved && (
            <button type="button" onClick={undoRemove} className="inline-flex items-center gap-1 text-xs font-semibold hover:underline">
              <Undo2 className="size-3.5" />撤销移除
            </button>
          )}
        </div>
      )}

      {viewState.view === "discover" && (
        <>
          <section className="panel-card mb-5 p-4 sm:p-5">
            <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
              <label className="text-xs font-medium text-dim">
                公司名／别名
                <div className="relative mt-1.5">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="target-company-search"
                    value={viewState.q}
                    onChange={event => updateView({ q: event.target.value })}
                    placeholder="如：月之暗面、米哈游、小红书"
                    className="h-11 bg-white pl-9"
                  />
                </div>
              </label>
              <label className="text-xs font-medium text-dim">
                行业
                <select value={viewState.industry} onChange={event => updateView({ industry: event.target.value })} className="mt-1.5 h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900">
                  <option value="">全部行业</option>
                  {industries.map(industry => <option key={industry} value={industry}>{industry}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-dim">
                职业方向
                <select value={viewState.direction} onChange={event => updateView({ direction: event.target.value })} className="mt-1.5 h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900">
                  <option value="">全部方向</option>
                  {directions.map(direction => <option key={direction} value={direction}>{direction}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-dim">
                公司类型
                <select value={viewState.companyType} onChange={event => updateView({ companyType: event.target.value })} className="mt-1.5 h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900">
                  <option value="">全部类型</option>
                  <option value="established">{COMPANY_TYPE_LABELS.established}</option>
                  <option value="growth">{COMPANY_TYPE_LABELS.growth}</option>
                  <option value="unknown">{COMPANY_TYPE_LABELS.unknown}</option>
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
              <span>显示 {discovered.length} / {allCompanies.length} 家 · 种子资料整理日期 {COMPANY_DIRECTORY[0]?.dataUpdatedAt}</span>
              <button type="button" onClick={() => updateView({ q: "", industry: "", direction: "", companyType: "" })} className="min-h-9 px-2 text-live hover:underline">
                清除发现筛选
              </button>
            </div>
          </section>

          {hasUnknownQuery && (
            <section className="mb-5 rounded-xl border border-dashed border-live/40 bg-live/5 p-5">
              <Building2 className="mb-2 size-6 text-live" />
              <h3 className="font-bold text-slate-100">目录中没有「{viewState.q.trim()}」</h3>
              <p className="mt-1 text-sm leading-6 text-dim">
                可以只凭公司名创建自定义本地条目并加入名单；行业、方向和官网之后补充。自定义资料不会改写公共目录。
              </p>
              <Button type="button" className="mt-3" onClick={createCustomAndAdd}>
                <Plus className="size-4" />创建「{viewState.q.trim()}」并加入名单
              </Button>
            </section>
          )}

          <div className="grid gap-4 xl:grid-cols-2">
            {discovered.map(company => {
              const target = targetByCompany.get(company.id);
              const website = safeExternalUrl(company.website);
              const sourceUrl = safeExternalUrl(company.sourceUrl);
              return (
                <article
                  key={company.id}
                  data-company-id={company.id}
                  className="panel-card flex min-w-0 flex-col p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="break-words text-base font-bold text-slate-100">{company.name}</h3>
                      <p className="mt-1 text-xs text-dim">{company.industry} · {COMPANY_TYPE_LABELS[company.companyType]}</p>
                    </div>
                    <span className={cn("rounded-full border px-2 py-0.5 text-[11px]", company.companyType === "growth" ? "border-amber-300 bg-amber-50 text-amber-800" : "border-line bg-white/60 text-dim")}>
                      {COMPANY_TYPE_LABELS[company.companyType]}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {company.directions.length ? company.directions.map(direction => (
                      <span key={direction} className="rounded bg-live/10 px-2 py-1 text-[11px] text-live">{direction}</span>
                    )) : <span className="text-xs text-dim">方向待补充</span>}
                  </div>

                  {company.companyType === "growth" && company.growthReason && (
                    <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs leading-5 text-amber-900">
                      <strong>收录理由：</strong>{company.growthReason}
                      <span className="mt-1 block text-amber-700">仅为公开业务方向的求职观察，不构成投资、经营或发展结论。</span>
                    </div>
                  )}

                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-dim">
                    <div>规模：<span className="text-slate-300">{company.size || "未知"}</span></div>
                    <div>融资：<span className="text-slate-300">{company.financing || "未知"}</span></div>
                  </dl>

                  <div className="mt-3 space-y-1 text-[11px] leading-5 text-dim">
                    <p>
                      来源：{sourceUrl ? (
                        <a href={sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-live hover:underline">
                          {company.sourceLabel}<ExternalLink className="size-3" />
                        </a>
                      ) : company.sourceLabel}
                    </p>
                    <p>资料日期：{company.dataUpdatedAt} · 未实时核验岗位、规模或融资</p>
                  </div>

                  <div className="mt-4 flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:flex-wrap">
                    <Button
                      type="button"
                      size="sm"
                      variant={target ? "secondary" : "default"}
                      disabled={Boolean(target)}
                      onClick={() => addToTargets(company)}
                      data-testid={`add-target-${company.id}`}
                      className="min-h-10 flex-1 sm:flex-none"
                    >
                      {target ? <Check className="size-4" /> : <Plus className="size-4" />}
                      {target ? "已在名单" : "加入目标名单"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => goToJobs(company.name, target)}
                      data-testid={`go-jobs-${company.id}`}
                      className="min-h-10 flex-1 sm:flex-none"
                    >
                      去职位检索<ArrowRight className="size-4" />
                    </Button>
                    {website && (
                      <Button asChild type="button" size="sm" variant="ghost" className="min-h-10">
                        <a href={website} target="_blank" rel="noreferrer">官网<ExternalLink className="size-3.5" /></a>
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {!discovered.length && !hasUnknownQuery && (
            <div className="rounded-xl border border-dashed border-line py-14 text-center text-sm text-dim">
              没有符合筛选条件的公司，请调整行业、方向或公司类型。
            </div>
          )}
        </>
      )}

      {viewState.view === "list" && (
        <>
          <section className="panel-card mb-5 grid gap-3 p-4 sm:p-5 lg:grid-cols-3">
            <label className="text-xs font-medium text-dim">
              行业
              <select
                aria-label="名单按行业筛选"
                value={viewState.listIndustry}
                onChange={event => updateView({ listIndustry: event.target.value })}
                className="mt-1.5 h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900"
              >
                <option value="">全部行业</option>
                {industries.map(industry => <option key={industry} value={industry}>{industry}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-dim">
              优先级
              <select
                aria-label="名单按优先级筛选"
                value={viewState.priority}
                onChange={event => updateView({ priority: event.target.value })}
                className="mt-1.5 h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900"
              >
                <option value="">全部优先级</option>
                {TARGET_PRIORITIES.map(priority => <option key={priority} value={priority}>{TARGET_PRIORITY_LABELS[priority]}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-dim">
              检索状态
              <select
                aria-label="名单按检索状态筛选"
                value={viewState.status}
                onChange={event => updateView({ status: event.target.value })}
                className="mt-1.5 h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-900"
              >
                <option value="">全部状态</option>
                {TARGET_STATUSES.map(status => <option key={status} value={status}>{TARGET_STATUS_LABELS[status]}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-3">
              <span className="text-xs text-dim">显示 {listTargets.length} / {targetStore.items.length} 条 · 状态“已发起检索”不代表已经获得岗位结果</span>
              <button type="button" onClick={() => updateView({ listIndustry: "", priority: "", status: "" })} className="min-h-9 px-2 text-xs text-live hover:underline">清除名单筛选</button>
            </div>
          </section>

          <div className="space-y-4">
            {listTargets.map(target => {
              const company = companyMap.get(target.companyId);
              const companyName = company?.name || target.companyId;
              const website = safeExternalUrl(company?.website);
              return (
                <article key={target.id} data-target-id={target.id} className="panel-card min-w-0 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="break-words text-base font-bold text-slate-100">{companyName}</h3>
                        <span className="rounded bg-white/70 px-2 py-0.5 text-[11px] text-dim">{company?.industry || "行业未知"}</span>
                        {company?.companyType === "growth" && <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">观察名单</span>}
                      </div>
                      <p className="mt-1 text-xs leading-5 text-dim">
                        方向：{company?.directions.length ? company.directions.join(" / ") : "待补充"}
                        {website && <> · <a href={website} target="_blank" rel="noreferrer" className="text-live hover:underline">公司官网</a></>}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-dim">最近检索：{formatTime(target.lastSearchAt)}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Button type="button" size="sm" onClick={() => goToJobs(companyName, target)} data-testid={`go-jobs-${target.id}`} className="min-h-10">
                        去职位检索<ArrowRight className="size-4" />
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => removeTarget(target)} aria-label={`移除 ${companyName}`} className="min-h-10 text-crit hover:text-crit">
                        <Trash2 className="size-4" />移除
                      </Button>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-xs text-dim">
                      优先级
                      <select
                        aria-label={`${companyName} 优先级`}
                        value={target.priority}
                        onChange={event => updateTarget(target.id, { priority: event.target.value as TargetPriority })}
                        className="mt-1 h-10 w-full rounded-md border border-input bg-white px-2 text-sm text-slate-900"
                      >
                        {TARGET_PRIORITIES.map(priority => <option key={priority} value={priority}>{TARGET_PRIORITY_LABELS[priority]}</option>)}
                      </select>
                    </label>
                    <label className="text-xs text-dim sm:col-span-1 lg:col-span-2">
                      检索状态
                      <select
                        aria-label={`${companyName} 检索状态`}
                        value={target.status}
                        onChange={event => updateTarget(target.id, { status: event.target.value as TargetStatus })}
                        className="mt-1 h-10 w-full rounded-md border border-input bg-white px-2 text-sm text-slate-900"
                      >
                        {TARGET_STATUSES.map(status => <option key={status} value={status}>{TARGET_STATUS_LABELS[status]}</option>)}
                      </select>
                    </label>
                    <div className="text-xs text-dim">
                      标签
                      <div className="mt-1">
                        <TagEditor key={`${target.id}-${target.tags.join(",")}`} target={target} onCommit={tags => updateTarget(target.id, { tags })} />
                      </div>
                    </div>
                  </div>

                  <label className="mt-3 block text-xs text-dim">
                    个人备注（只写入我的名单，不修改公共公司目录）
                    <textarea
                      aria-label={`${companyName} 个人备注`}
                      value={target.notes}
                      onChange={event => updateTarget(target.id, { notes: event.target.value })}
                      rows={2}
                      placeholder="例如：关注 AI 平台岗位；下周再查一次；已找内推人确认。"
                      className="mt-1 w-full resize-y rounded-md border border-input bg-white px-3 py-2 text-sm leading-6 text-slate-900"
                    />
                  </label>

                  {company?.id.startsWith("custom_") && (
                    <CustomCompanyEditor company={company} onSave={patch => updateCustomCompany(company.id, patch)} />
                  )}
                </article>
              );
            })}
          </div>

          {!listTargets.length && (
            <div className="rounded-xl border border-dashed border-line py-14 text-center">
              <Building2 className="mx-auto mb-3 size-7 text-dim" />
              <p className="text-sm font-medium text-slate-300">
                {targetStore.items.length ? "没有符合筛选条件的名单条目" : "我的名单还是空的"}
              </p>
              <p className="mt-2 text-xs text-dim">
                {targetStore.items.length ? "调整行业、优先级或状态筛选。" : "去发现公司，加入第一家目标公司；也可以只加入后逐家检索。"}
              </p>
              <Button type="button" variant="outline" className="mt-4" onClick={() => updateView({ view: "discover" })}>
                去发现公司
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
