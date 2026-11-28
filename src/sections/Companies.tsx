import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ExternalLink,
  Globe2,
  Info,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeader, Tag } from "@/components/chrome";
import {
  COMPANY_DIRECTIONS,
  TARGET_PRIORITIES,
  TARGET_PRIORITY_LABELS,
  TARGET_STATUSES,
  TARGET_STATUS_LABELS,
  type Company,
  type CompanyDirection,
  type CompanyType,
  type TargetCompany,
  type TargetPriority,
  type TargetStatus,
} from "@contracts/careerFlow";
import {
  COMPANY_DIRECTORY_SOURCE,
  COMPANY_DIRECTORY_UPDATED_AT,
  COMPANY_SEEDS,
  searchCompanyDirectory,
} from "@/data/companies";
import { cn } from "@/lib/utils";
import { buildSectionHash } from "@/lib/careerNavigation";
import {
  addTargetToList,
  createEntityId,
  loadCustomCompanies,
  loadTargets,
  safeHttpUrl,
  saveCustomCompanies,
  saveTargets,
  updateTargetInList,
} from "@/lib/careerFlowStore";
import {
  dateTimeToLocalInput,
  filterTargetCompanies,
  localInputToIso,
  type TargetSearchRange,
} from "@/lib/targetFilters";
import type { SectionProps } from "./types";

const TYPE_LABELS: Record<CompanyType, string> = {
  mature: "头部／成熟公司",
  growth: "成长／潜力观察",
  unknown: "类型待补充",
};

const RETURN_SCROLL_KEY = "career-flow:company-return-scroll";

function dateTimeLabel(value?: string): string {
  if (!value) return "尚未发起检索";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "检索时间未知";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function companyTypeTag(type: CompanyType) {
  return <Tag tone={type === "growth" ? "warn" : type === "mature" ? "safe" : "dim"}>{TYPE_LABELS[type]}</Tag>;
}

function ExternalCompanyLink({ href, children }: { href?: string; children: React.ReactNode }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-live hover:underline">
      {children}<ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

interface TargetCardProps {
  target: TargetCompany;
  company?: Company;
  onPatch: (id: string, patch: Partial<Pick<TargetCompany, "priority" | "status" | "notes" | "tags" | "lastSearchedAt">>) => void;
  onRemove: (id: string) => void;
  onSearch: (company: Company | undefined, target: TargetCompany) => void;
}

function TargetCard({ target, company, onPatch, onRemove, onSearch }: TargetCardProps) {
  const [tagDraft, setTagDraft] = useState(target.tags.join("，"));
  const [confirmRemove, setConfirmRemove] = useState(false);
  const companyName = company?.name || `公司信息缺失（${target.companyId}）`;

  useEffect(() => {
    setTagDraft(target.tags.join("，"));
  }, [target.tags]);

  function commitTags() {
    const tags = [...new Set(tagDraft.split(/[,，，;；\n]/).map(tag => tag.trim()).filter(Boolean))];
    setTagDraft(tags.join("，"));
    if (tags.join("|") !== target.tags.join("|")) onPatch(target.id, { tags });
  }

  return (
    <article className="panel-card p-4 sm:p-5" data-target-id={target.id}>
      <div className="flex flex-col gap-3 border-b border-line/70 pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-all text-base font-bold text-slate-100">{companyName}</h3>
            {company && companyTypeTag(company.type)}
            {!company && <Tag tone="crit">目录关联异常</Tag>}
          </div>
          <p className="mt-1 text-xs leading-5 text-dim">
            {company?.industry || "行业未知"} · {company?.directions.join(" / ") || "方向未知"}
          </p>
          <p className="mt-1 font-mono text-[11px] text-dim">最近检索：{dateTimeLabel(target.lastSearchedAt)}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button size="sm" onClick={() => onSearch(company, target)} disabled={!company}>
            <Search className="size-4" />去职位检索
          </Button>
          {!confirmRemove ? (
            <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(true)} aria-label={`移除 ${companyName}`}>
              <Trash2 className="size-4" />移除
            </Button>
          ) : (
            <div className="flex items-center gap-1" role="group" aria-label="确认移除名单条目">
              <Button size="sm" variant="outline" onClick={() => setConfirmRemove(false)}>取消</Button>
              <Button size="sm" variant="destructive" onClick={() => onRemove(target.id)}>确认移除</Button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-dim">
          优先级
          <select
            aria-label={`${companyName} 优先级`}
            value={target.priority}
            onChange={event => onPatch(target.id, { priority: event.target.value as TargetPriority })}
            className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800"
          >
            {TARGET_PRIORITIES.map(priority => <option key={priority} value={priority}>{TARGET_PRIORITY_LABELS[priority]}</option>)}
          </select>
        </label>
        <label className="text-xs text-dim">
          检索状态
          <select
            aria-label={`${companyName} 检索状态`}
            value={target.status}
            onChange={event => onPatch(target.id, { status: event.target.value as TargetStatus })}
            className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800"
          >
            {TARGET_STATUSES.map(status => <option key={status} value={status}>{TARGET_STATUS_LABELS[status]}</option>)}
          </select>
        </label>
        <label className="text-xs text-dim sm:col-span-2">
          自定义标签（逗号分隔，失焦或回车保存）
          <input
            aria-label={`${companyName} 自定义标签`}
            value={tagDraft}
            onChange={event => setTagDraft(event.target.value)}
            onBlur={commitTags}
            onKeyDown={event => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            placeholder="如：重点跟进、AI 中台、待确认 HC"
            className="mt-1 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400"
          />
        </label>
        <label className="text-xs text-dim">
          最近检索时间（可手动校正）
          <input
            type="datetime-local"
            aria-label={`${companyName} 最近检索时间`}
            value={dateTimeToLocalInput(target.lastSearchedAt)}
            onChange={event => onPatch(target.id, { lastSearchedAt: localInputToIso(event.target.value) })}
            className="mt-1 h-10 w-full rounded-md border border-line bg-white px-3 text-sm text-slate-800"
          />
          <span className="mt-1 block text-[11px] leading-4 text-dim">实际发起检索时自动更新；清空可标记为尚未发起。</span>
        </label>
      </div>
      <label className="mt-4 block text-xs text-dim">
        个人备注（只写入我的名单，不修改公共公司目录）
        <textarea
          aria-label={`${companyName} 个人备注`}
          value={target.notes}
          onChange={event => onPatch(target.id, { notes: event.target.value })}
          rows={3}
          placeholder="记录团队、联系人、准备事项或检索节奏…"
          className="mt-1 w-full resize-y rounded-md border border-line bg-white px-3 py-2 text-sm leading-6 text-slate-800 placeholder:text-slate-400"
        />
      </label>
    </article>
  );
}

export default function Companies({ go, params }: SectionProps) {
  const initialTargets = useState(() => loadTargets())[0];
  const initialCustom = useState(() => loadCustomCompanies())[0];
  const [targets, setTargets] = useState<TargetCompany[]>(initialTargets.items);
  const [customCompanies, setCustomCompanies] = useState<Company[]>(initialCustom.items);
  const [storageWarning, setStorageWarning] = useState(
    [initialTargets.warning, initialCustom.warning].filter(Boolean).join(" "),
  );
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"discover" | "list">(params.get("view") === "list" ? "list" : "discover");

  const [nameQuery, setNameQuery] = useState(params.get("q") || "");
  const [industry, setIndustry] = useState(params.get("industry") || "");
  const [direction, setDirection] = useState(params.get("direction") || "");
  const [companyType, setCompanyType] = useState(params.get("type") || "");

  const [listQuery, setListQuery] = useState(params.get("listQ") || "");
  const [listIndustry, setListIndustry] = useState(params.get("listIndustry") || "");
  const [listPriority, setListPriority] = useState(params.get("priority") || "");
  const [listStatus, setListStatus] = useState(params.get("status") || "");
  const [listTag, setListTag] = useState(params.get("tag") || "");
  const [listSearchRange, setListSearchRange] = useState<TargetSearchRange>(() => {
    const value = params.get("searched");
    return value === "never" || value === "today" || value === "7d" || value === "30d" ? value : "all";
  });

  const [customName, setCustomName] = useState(nameQuery);
  const [customIndustry, setCustomIndustry] = useState("");
  const [customDirection, setCustomDirection] = useState("");
  const [customType, setCustomType] = useState<CompanyType>("unknown");
  const [customWebsite, setCustomWebsite] = useState("");
  const [customError, setCustomError] = useState("");
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [editCompanyError, setEditCompanyError] = useState("");

  const allCompanies = useMemo(
    () => [...customCompanies, ...COMPANY_SEEDS.filter(seed => !customCompanies.some(item => item.id === seed.id))],
    [customCompanies],
  );
  const companyMap = useMemo(() => new Map(allCompanies.map(company => [company.id, company])), [allCompanies]);
  const industryOptions = useMemo(() => [...new Set(allCompanies.map(company => company.industry))]
    .sort((a, b) => a.localeCompare(b, "zh-CN")), [allCompanies]);
  const targetCompanyIds = useMemo(() => new Set(targets.map(target => target.companyId)), [targets]);

  const discovered = useMemo(() => searchCompanyDirectory(allCompanies, nameQuery, {
    industry,
    direction,
    type: companyType,
  }), [allCompanies, nameQuery, industry, direction, companyType]);

  const canCreateCustom = Boolean(nameQuery.trim()) &&
    searchCompanyDirectory(allCompanies, nameQuery).length === 0;

  useEffect(() => {
    if (canCreateCustom) setCustomName(nameQuery);
  }, [canCreateCustom, nameQuery]);

  const filteredTargets = useMemo(() => filterTargetCompanies(targets, allCompanies, {
    query: listQuery,
    industry: listIndustry,
    priority: listPriority,
    status: listStatus,
    tag: listTag,
    searchRange: listSearchRange,
  }), [targets, allCompanies, listQuery, listIndustry, listPriority, listStatus, listTag, listSearchRange]);

  const contextQuery = useMemo(() => {
    const query = new URLSearchParams({ view });
    if (view === "list") {
      if (listQuery) query.set("listQ", listQuery);
      if (listIndustry) query.set("listIndustry", listIndustry);
      if (listPriority) query.set("priority", listPriority);
      if (listStatus) query.set("status", listStatus);
      if (listTag) query.set("tag", listTag);
      if (listSearchRange !== "all") query.set("searched", listSearchRange);
    } else {
      if (nameQuery) query.set("q", nameQuery);
      if (industry) query.set("industry", industry);
      if (direction) query.set("direction", direction);
      if (companyType) query.set("type", companyType);
    }
    return query.toString();
  }, [view, listQuery, listIndustry, listPriority, listStatus, listTag, listSearchRange, nameQuery, industry, direction, companyType]);

  useEffect(() => {
    if (!window.location.hash.startsWith("#companies")) return;
    const next = buildSectionHash("companies", new URLSearchParams(contextQuery));
    if (window.location.hash !== next) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [contextQuery]);

  useEffect(() => {
    if (params.get("restore") !== "1") return;
    try {
      const saved = sessionStorage.getItem(RETURN_SCROLL_KEY);
      if (!saved) return;
      const position = Number(JSON.parse(saved).scrollY);
      if (Number.isFinite(position)) {
        const frame = window.requestAnimationFrame(() => window.scrollTo({ top: position }));
        return () => window.cancelAnimationFrame(frame);
      }
    } catch {
      // 滚动位置只是增强体验，存储不可用时不影响筛选恢复。
    }
  }, [params]);

  function reportSave(result: { ok: boolean; warning?: string }) {
    if (!result.ok && result.warning) setStorageWarning(result.warning);
    else if (result.ok) setStorageWarning("");
  }

  function persistTargets(next: TargetCompany[]) {
    setTargets(next);
    reportSave(saveTargets(next));
  }

  function patchTarget(targetId: string, patch: Partial<Pick<TargetCompany, "priority" | "status" | "notes" | "tags" | "lastSearchedAt">>) {
    persistTargets(updateTargetInList(targets, targetId, patch));
  }

  function removeTarget(targetId: string) {
    const target = targets.find(item => item.id === targetId);
    persistTargets(targets.filter(item => item.id !== targetId));
    setNotice(`已从我的名单移除${target ? `「${companyMap.get(target.companyId)?.name || "该公司"}」` : "该条目"}；公共目录未修改。`);
  }

  function returnQuery(): string {
    return contextQuery;
  }

  function rememberScroll() {
    try {
      sessionStorage.setItem(RETURN_SCROLL_KEY, JSON.stringify({ query: contextQuery, scrollY: window.scrollY }));
    } catch {
      // 筛选条件仍通过 URL 恢复。
    }
  }

  function goToJobs(company: Company | undefined, target?: TargetCompany) {
    if (!company) return;
    rememberScroll();
    go("jobs", {
      company: company.name,
      ...(target ? { targetId: target.id } : {}),
      from: "companies",
      return: returnQuery(),
    });
  }

  function addCompany(company: Company) {
    const result = addTargetToList(targets, company.id);
    if (result.duplicate) {
      setNotice(`「${company.name}」已在我的名单中，未重复添加。`);
      return;
    }
    persistTargets(result.targets);
    setNotice(`已将「${company.name}」加入目标名单，默认优先级为中、状态为待检索。`);
  }

  function createCustomCompany(event: FormEvent) {
    event.preventDefault();
    const name = customName.trim();
    if (!name) {
      setCustomError("只填写公司名也可以创建，请先输入名称。");
      return;
    }
    if (allCompanies.some(company => company.name.toLocaleLowerCase("zh-CN") === name.toLocaleLowerCase("zh-CN"))) {
      setCustomError("目录中已有同名公司，请从搜索结果加入，避免重复创建。");
      return;
    }
    const website = customWebsite.trim();
    if (website && !safeHttpUrl(website)) {
      setCustomError("官网地址需为有效的 http:// 或 https:// 链接；也可以留空，之后补充。");
      return;
    }

    const id = createEntityId("company");
    const now = new Date().toISOString();
    const company: Company = {
      id,
      name,
      industry: customIndustry.trim() || "行业待补充",
      directions: customDirection ? [customDirection as CompanyDirection] : [],
      type: customType,
      website: safeHttpUrl(website),
      source: "用户在本地创建的自定义条目；未核验公开企业信息",
      updatedAt: now.slice(0, 10),
      isCustom: true,
    };
    const nextCompanies = [company, ...customCompanies];
    setCustomCompanies(nextCompanies);
    reportSave(saveCustomCompanies(nextCompanies));
    const result = addTargetToList(targets, id, now);
    persistTargets(result.targets);
    setCustomError("");
    setCustomWebsite("");
    setNotice(`已创建「${name}」并加入名单。行业、方向、类型和官网可留待后续补充；该条目仅存于当前浏览器。`);
    setNameQuery(name);
  }

  function saveCustomCompany(event: FormEvent<HTMLFormElement>, company: Company) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "").trim();
    if (!name) {
      setEditCompanyError("公司名不能为空。");
      return;
    }
    if (allCompanies.some(item => item.id !== company.id && item.name.toLocaleLowerCase("zh-CN") === name.toLocaleLowerCase("zh-CN"))) {
      setEditCompanyError("已有另一家同名公司，请保留唯一名称。");
      return;
    }
    const website = String(form.get("website") || "").trim();
    const careersUrl = String(form.get("careersUrl") || "").trim();
    if ((website && !safeHttpUrl(website)) || (careersUrl && !safeHttpUrl(careersUrl))) {
      setEditCompanyError("官网和招聘页需为有效的 http:// 或 https:// 链接；无法确认时请留空。");
      return;
    }
    const type = String(form.get("type") || "unknown") as CompanyType;
    const growthReason = String(form.get("growthReason") || "").trim();
    if (type === "growth" && growthReason.length < 5) {
      setEditCompanyError("选择“成长／潜力观察”时，请填写仅用于职业观察的收录理由。");
      return;
    }
    const direction = String(form.get("direction") || "");
    const updated: Company = {
      ...company,
      name,
      industry: String(form.get("industry") || "").trim() || "行业待补充",
      directions: direction ? [direction as CompanyDirection] : [],
      type,
      website: safeHttpUrl(website),
      careersUrl: safeHttpUrl(careersUrl),
      growthReason: growthReason || undefined,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    const next = customCompanies.map(item => item.id === company.id ? updated : item);
    setCustomCompanies(next);
    reportSave(saveCustomCompanies(next));
    setEditingCompanyId(null);
    setEditCompanyError("");
    setNameQuery(name);
    setNotice(`已补充「${name}」的公共目录信息；我的名单中的备注、标签和优先级未被改写。`);
  }

  function clearDiscoveryFilters() {
    setNameQuery("");
    setIndustry("");
    setDirection("");
    setCompanyType("");
  }

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="TARGET COMPANIES // 目标公司"
        title="目标公司"
        desc="按自己的节奏建立公司池，再逐家进入现有机会检索。公司公共信息与个人优先级、状态、备注分开保存。"
      />

      <div className="mb-5 rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-xs leading-6 text-warn" role="note">
        <strong>本地评测数据边界：</strong>名单、备注、标签、自定义公司及检索时间只保存在当前浏览器，不宣称跨设备同步。
        公共目录是静态公开信息整理，不是实时企业数据库；招聘页与在招状态请以公司官网为准。
      </div>
      {storageWarning && <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-crit/30 bg-crit/10 p-3 text-sm text-crit"><AlertCircle className="mt-0.5 size-4 shrink-0" />{storageWarning}</div>}
      {notice && <div role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-safe/30 bg-safe/10 p-3 text-sm leading-6 text-safe"><Check className="mt-0.5 size-4 shrink-0" />{notice}</div>}

      <div className="mb-5 flex w-fit max-w-full rounded-lg border border-line bg-panel2 p-1" role="tablist" aria-label="目标公司视图">
        <button role="tab" aria-selected={view === "discover"} onClick={() => setView("discover")} className={cn("min-h-10 rounded-md px-4 text-sm font-medium", view === "discover" ? "bg-white text-slate-900 shadow-sm" : "text-dim hover:text-slate-100")}>
          发现公司
        </button>
        <button role="tab" aria-selected={view === "list"} onClick={() => setView("list")} className={cn("min-h-10 rounded-md px-4 text-sm font-medium", view === "list" ? "bg-white text-slate-900 shadow-sm" : "text-dim hover:text-slate-100")}>
          我的名单 <span className="ml-1 text-xs">({targets.length})</span>
        </button>
      </div>

      {view === "discover" ? (
        <>
          <section className="panel-card mb-5 p-4 sm:p-5" aria-label="发现公司筛选">
            <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
              <label className="text-xs text-dim">
                公司名
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input value={nameQuery} onChange={event => setNameQuery(event.target.value)} placeholder="搜索公司名、别名或行业" className="h-10 bg-white pl-9" aria-label="搜索本地公司目录" />
                </div>
              </label>
              <label className="text-xs text-dim">
                行业
                <select value={industry} onChange={event => setIndustry(event.target.value)} aria-label="按行业筛选公司" className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                  <option value="">全部行业</option>
                  {industryOptions.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="text-xs text-dim">
                职业方向
                <select value={direction} onChange={event => setDirection(event.target.value)} aria-label="按职业方向筛选公司" className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                  <option value="">全部方向</option>
                  {COMPANY_DIRECTIONS.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="text-xs text-dim">
                公司类型
                <select value={companyType} onChange={event => setCompanyType(event.target.value)} aria-label="按公司类型筛选" className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                  <option value="">全部类型</option>
                  <option value="mature">头部／成熟公司</option>
                  <option value="growth">成长／潜力观察</option>
                  <option value="unknown">类型待补充</option>
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
              <span>显示 {discovered.length} / {allCompanies.length} 家 · 种子目录 {COMPANY_SEEDS.length} 家 · 自定义 {customCompanies.length} 家</span>
              <button type="button" onClick={clearDiscoveryFilters} className="min-h-9 px-2 text-live hover:underline">清空发现筛选</button>
            </div>
            <p className="mt-3 flex items-start gap-2 border-t border-line/60 pt-3 text-[11px] leading-5 text-dim">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              {COMPANY_DIRECTORY_SOURCE} 目录整理日期：{COMPANY_DIRECTORY_UPDATED_AT}。成长标签仅表示职业观察样本，不是投资、融资或发展结论。
            </p>
          </section>

          {canCreateCustom && (
            <section className="panel-card mb-5 border-live/40 p-4 sm:p-5" aria-label="创建自定义公司">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-100"><Plus className="size-4 text-live" />目录中没有「{nameQuery.trim()}」</h3>
              <p className="mt-1 text-xs leading-5 text-dim">可以只凭公司名创建并加入名单；行业、方向、类型和官网均可留待补充，不会生成虚构公开信息。</p>
              <form onSubmit={createCustomCompany} className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Input value={customName} onChange={event => setCustomName(event.target.value)} aria-label="自定义公司名称" placeholder="公司名（必填）" className="h-10 bg-white" />
                  <Input value={customIndustry} onChange={event => setCustomIndustry(event.target.value)} aria-label="自定义公司行业" placeholder="行业（可选）" className="h-10 bg-white" />
                  <select value={customDirection} onChange={event => setCustomDirection(event.target.value)} aria-label="自定义公司方向" className="h-10 rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                    <option value="">方向待补充</option>
                    {COMPANY_DIRECTIONS.map(item => <option key={item} value={item}>{item}</option>)}
                  </select>
                  <select value={customType} onChange={event => setCustomType(event.target.value as CompanyType)} aria-label="自定义公司类型" className="h-10 rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                    <option value="unknown">类型待补充</option>
                    <option value="mature">头部／成熟公司</option>
                    <option value="growth">成长／潜力观察</option>
                  </select>
                  <Input value={customWebsite} onChange={event => setCustomWebsite(event.target.value)} aria-label="自定义公司官网" placeholder="官网 https://…（可选）" className="h-10 bg-white" />
                  <Button type="submit" className="h-10"><Plus className="size-4" />创建并加入名单</Button>
                </div>
                {customError && <p role="alert" className="text-xs text-crit">{customError}</p>}
              </form>
              <Button variant="link" size="sm" className="mt-2" onClick={() => go("jobs", { company: nameQuery.trim(), from: "companies", return: returnQuery() })}>
                不加入名单，直接以该名称去职位检索<ArrowRight className="size-4" />
              </Button>
            </section>
          )}

          {discovered.length ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {discovered.map(company => {
                const added = targetCompanyIds.has(company.id);
                const target = targets.find(item => item.companyId === company.id);
                return (
                  <article key={company.id} className="panel-card flex min-w-0 flex-col p-4 sm:p-5" data-company-id={company.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="break-all text-base font-bold text-slate-100">{company.name}</h3>
                        <p className="mt-1 text-xs leading-5 text-dim">{company.industry} · {company.directions.join(" / ") || "方向待补充"}</p>
                      </div>
                      <Building2 className="size-5 shrink-0 text-live" aria-hidden />
                    </div>
                    <div className="mt-3">{companyTypeTag(company.type)}</div>
                    {company.type === "growth" && company.growthReason && (
                      <p className="mt-3 rounded-md border border-warn/20 bg-warn/5 px-3 py-2 text-xs leading-5 text-warn">
                        <strong>收录理由（职业观察）：</strong>{company.growthReason}
                      </p>
                    )}
                    <dl className="mt-3 space-y-1.5 text-xs">
                      <div className="flex flex-wrap gap-x-2"><dt className="text-dim">官网：</dt><dd><ExternalCompanyLink href={company.website}>访问官网</ExternalCompanyLink>{!company.website && <span className="text-dim">未知</span>}</dd></div>
                      <div className="flex flex-wrap gap-x-2"><dt className="text-dim">招聘页：</dt><dd><ExternalCompanyLink href={company.careersUrl}>公开招聘页</ExternalCompanyLink>{!company.careersUrl && <span className="text-dim">未知，未猜测链接</span>}</dd></div>
                      <div className="flex flex-wrap gap-x-2"><dt className="text-dim">信息来源：</dt><dd className="text-dim">{company.source}{company.sourceUrl && <a href={company.sourceUrl} target="_blank" rel="noreferrer" className="ml-1 text-live hover:underline">核查来源</a>}</dd></div>
                      <div><dt className="inline text-dim">目录更新日期：</dt><dd className="inline text-dim">{company.updatedAt}</dd></div>
                    </dl>
                    {company.isCustom && editingCompanyId === company.id && (
                      <form onSubmit={event => saveCustomCompany(event, company)} className="mt-4 space-y-3 rounded-lg border border-live/30 bg-live/5 p-3" aria-label={`补充 ${company.name} 公共信息`}>
                        <p className="text-xs leading-5 text-dim">这些字段只更新本机自定义公共目录，不会改写名单备注；无法核实的信息请留空。</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Input name="name" defaultValue={company.name} aria-label="编辑自定义公司名称" className="h-10 bg-white" />
                          <Input name="industry" defaultValue={company.industry === "行业待补充" ? "" : company.industry} aria-label="编辑自定义公司行业" placeholder="行业（可选）" className="h-10 bg-white" />
                          <select name="direction" defaultValue={company.directions[0] || ""} aria-label="编辑自定义公司方向" className="h-10 rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                            <option value="">方向待补充</option>
                            {COMPANY_DIRECTIONS.map(item => <option key={item} value={item}>{item}</option>)}
                          </select>
                          <select name="type" defaultValue={company.type} aria-label="编辑自定义公司类型" className="h-10 rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                            <option value="unknown">类型待补充</option>
                            <option value="mature">头部／成熟公司</option>
                            <option value="growth">成长／潜力观察</option>
                          </select>
                          <Input name="website" defaultValue={company.website || ""} aria-label="编辑自定义公司官网" placeholder="官网 https://…（可选）" className="h-10 bg-white" />
                          <Input name="careersUrl" defaultValue={company.careersUrl || ""} aria-label="编辑自定义公司招聘页" placeholder="招聘页 https://…（可选）" className="h-10 bg-white" />
                        </div>
                        <textarea name="growthReason" defaultValue={company.growthReason || ""} aria-label="编辑自定义公司收录理由" rows={2} placeholder="成长类型需填写收录理由；其他类型可选" className="w-full resize-y rounded-md border border-line bg-white px-3 py-2 text-sm text-slate-800" />
                        {editCompanyError && <p role="alert" className="text-xs text-crit">{editCompanyError}</p>}
                        <div className="flex gap-2">
                          <Button type="submit" size="sm">保存公共信息</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => { setEditingCompanyId(null); setEditCompanyError(""); }}>取消</Button>
                        </div>
                      </form>
                    )}
                    <div className="mt-auto flex flex-wrap gap-2 pt-4">
                      <Button size="sm" variant={added ? "secondary" : "default"} disabled={added} onClick={() => addCompany(company)} aria-label={`将 ${company.name} 加入目标名单`}>
                        {added ? <Check className="size-4" /> : <Plus className="size-4" />}{added ? "已在名单" : "加入目标名单"}
                      </Button>
                      {added && target && <Button size="sm" variant="outline" onClick={() => {
                        setView("list");
                        setListQuery(company.name);
                        setListIndustry("");
                        setListPriority("");
                        setListStatus("");
                        setListTag("");
                        setListSearchRange("all");
                      }}>查看名单条目</Button>}
                      <Button size="sm" variant="outline" onClick={() => goToJobs(company, target)} aria-label={`去 ${company.name} 职位检索`}>
                        <Search className="size-4" />去职位检索
                      </Button>
                      {company.isCustom && (
                        <Button size="sm" variant="ghost" onClick={() => { setEditingCompanyId(company.id); setEditCompanyError(""); }}>
                          补充／编辑公共信息
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="panel-card py-14 text-center">
              <Globe2 className="mx-auto mb-3 size-7 text-dim" />
              <p className="text-sm text-slate-300">当前筛选下没有公司</p>
              <p className="mt-1 text-xs text-dim">可清空筛选，或在上方以准确公司名创建本地自定义条目。</p>
              <Button variant="link" onClick={clearDiscoveryFilters} className="mt-2">清空发现筛选</Button>
            </div>
          )}
        </>
      ) : (
        <>
          <section className="panel-card mb-5 p-4 sm:p-5" aria-label="我的名单筛选">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs text-dim">公司／备注关键词
                <Input value={listQuery} onChange={event => setListQuery(event.target.value)} placeholder="公司名或个人备注" className="mt-1 h-10 bg-white" aria-label="搜索我的名单" />
              </label>
              <label className="text-xs text-dim">行业
                <select value={listIndustry} onChange={event => setListIndustry(event.target.value)} aria-label="按行业筛选名单" className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                  <option value="">全部行业</option>
                  {industryOptions.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="text-xs text-dim">优先级
                <select value={listPriority} onChange={event => setListPriority(event.target.value)} aria-label="按优先级筛选名单" className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                  <option value="">全部优先级</option>
                  {TARGET_PRIORITIES.map(item => <option key={item} value={item}>{TARGET_PRIORITY_LABELS[item]}</option>)}
                </select>
              </label>
              <label className="text-xs text-dim">检索状态
                <select value={listStatus} onChange={event => setListStatus(event.target.value)} aria-label="按检索状态筛选名单" className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                  <option value="">全部状态</option>
                  {TARGET_STATUSES.map(item => <option key={item} value={item}>{TARGET_STATUS_LABELS[item]}</option>)}
                </select>
              </label>
              <label className="text-xs text-dim">标签
                <Input value={listTag} onChange={event => setListTag(event.target.value)} placeholder="如：重点、AI 应用" className="mt-1 h-10 bg-white" aria-label="按标签筛选名单" />
              </label>
              <label className="text-xs text-dim">最近检索
                <select value={listSearchRange} onChange={event => setListSearchRange(event.target.value as TargetSearchRange)} aria-label="按最近检索时间筛选名单" className="mt-1 h-10 w-full rounded-md border border-line bg-white px-2 text-sm text-slate-800">
                  <option value="all">全部时间</option>
                  <option value="never">尚未发起</option>
                  <option value="today">今天</option>
                  <option value="7d">最近 7 天</option>
                  <option value="30d">最近 30 天</option>
                </select>
              </label>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-dim">
              <span>显示 {filteredTargets.length} / {targets.length} 条 · 修改自动保存在本机</span>
              <button type="button" className="min-h-9 px-2 text-live hover:underline" onClick={() => { setListQuery(""); setListIndustry(""); setListPriority(""); setListStatus(""); setListTag(""); setListSearchRange("all"); }}>清空名单筛选</button>
            </div>
          </section>

          {filteredTargets.length ? (
            <div className="space-y-4">
              {filteredTargets.map(target => (
                <TargetCard key={target.id} target={target} company={companyMap.get(target.companyId)} onPatch={patchTarget} onRemove={removeTarget} onSearch={goToJobs} />
              ))}
            </div>
          ) : (
            <div className="panel-card py-14 text-center">
              <Building2 className="mx-auto mb-3 size-7 text-dim" />
              <p className="text-sm font-medium text-slate-300">{targets.length ? "没有符合筛选条件的名单条目" : "我的名单还是空的"}</p>
              <p className="mt-2 text-xs text-dim">{targets.length ? "清空筛选即可看到其他公司。" : "从公开目录选择公司，或只凭公司名创建自定义条目。"}</p>
              <Button variant="outline" className="mt-4" onClick={() => setView("discover")}><ArrowLeft className="size-4" />去发现公司</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
