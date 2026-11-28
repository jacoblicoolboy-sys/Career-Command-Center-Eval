import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  ExternalLink,
  Filter,
  Globe2,
  MapPin,
  Plus,
  Search,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CAREER_DIRECTIONS,
  COMPANY_TYPE_LABEL,
  LOCAL_PERSISTENCE_LABEL,
  TARGET_PRIORITY_LABEL,
  TARGET_STATUS_LABEL,
  type CompanyDirectoryEntry,
  type TargetListItem,
  type TargetPriority,
  type TargetSearchStatus,
} from "@contracts/careerFlow";
import {
  COMPANY_DIRECTORY,
  DIRECTORY_SNAPSHOT_DATE,
  DIRECTORY_SOURCE_LABEL,
  findDirectoryCompany,
} from "@/data/companyDirectory";
import { cn } from "@/lib/utils";
import type { GoFn } from "@/lib/navigation";
import { useHashRoute } from "@/lib/navigation";
import {
  addTargetItem,
  createCustomTargetItem,
  createTargetItemFromDirectory,
  dateTimeToLocalInput,
  filterTargetItems,
  localInputToIso,
  markTargetSearchStarted,
  parseTags,
  priorityLabel,
  removeTargetItem,
  statusLabel,
  targetDisplay,
  targetSearchParams,
  updateTargetItem,
  type TargetSearchRange,
} from "@/lib/targetList";
import {
  loadTargetList,
  loadTargetView,
  saveTargetList,
  saveTargetView,
  type TargetViewState,
} from "@/lib/careerStorage";

type PriorityOption = TargetPriority;
type StatusOption = TargetSearchStatus;

const PRIORITIES: PriorityOption[] = ["high", "medium", "low"];
const STATUSES: StatusOption[] = ["pending", "searched", "interested", "paused"];

function nowISO() {
  return new Date().toISOString();
}

function formatTime(value: string | undefined): string {
  if (!value) return "尚未检索";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function priorityTone(priority: TargetPriority) {
  return priority === "high" ? "crit" : priority === "medium" ? "warn" : "dim";
}

function statusTone(status: TargetSearchStatus) {
  return status === "interested"
    ? "safe"
    : status === "searched"
      ? "live"
      : status === "paused"
        ? "dim"
        : "warn";
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
  ariaLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  ariaLabel?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-dim">
      <span>{label}</span>
      <select
        value={value}
        onChange={event => onChange(event.target.value)}
        aria-label={ariaLabel}
        className="h-10 min-w-0 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
      >
        {children}
      </select>
    </label>
  );
}

function DirectoryCard({
  entry,
  added,
  onAdd,
  onSearch,
}: {
  entry: CompanyDirectoryEntry;
  added: boolean;
  onAdd: () => void;
  onSearch: () => void;
}) {
  const isGrowth = entry.companyType === "growth";
  return (
    <article className="panel-card flex flex-col p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-all text-base font-bold text-slate-100">{entry.name}</h3>
          <p className="mt-1 text-xs text-dim">
            {entry.industry} · {entry.direction}
          </p>
        </div>
        <Tag tone={isGrowth ? "warn" : "safe"}>
          {COMPANY_TYPE_LABEL[entry.companyType]}
        </Tag>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs leading-5">
        <div>
          <dt className="label-tech">城市</dt>
          <dd className="text-slate-300">{entry.city ?? "未知"}</dd>
        </div>
        <div>
          <dt className="label-tech">规模／融资</dt>
          <dd className="text-slate-300">
            {entry.size ?? "未知"} · {entry.funding ?? "未知"}
          </dd>
        </div>
      </dl>

      {entry.note && <p className="mt-2 text-xs leading-5 text-dim">{entry.note}</p>}

      {isGrowth && (
        <div className="mt-3 rounded-md border border-warn/30 bg-warn/5 p-3 text-xs leading-5 text-warn">
          <span className="font-semibold">观察线索，不构成结论。</span>
          {entry.inclusionReason ?? "收录理由待补充。"}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {entry.website ? (
          <a
            href={entry.website}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-live hover:underline"
          >
            <Globe2 className="size-3.5" />官网
          </a>
        ) : (
          <span className="text-dim">官网：未知</span>
        )}
        {entry.careersUrl ? (
          <a
            href={entry.careersUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-live hover:underline"
          >
            <BriefcaseIcon />招聘页
          </a>
        ) : (
          <span className="text-dim">招聘页：未知</span>
        )}
      </div>

      <p className="mt-2 font-mono text-[10px] leading-4 text-dim">
        来源：{entry.sourceLabel} · 更新 {entry.updatedAt}
      </p>

      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        <Button size="sm" variant={added ? "secondary" : "default"} onClick={onAdd} disabled={added}>
          {added ? <Check className="size-4" /> : <Plus className="size-4" />}
          {added ? "已在名单" : "加入目标名单"}
        </Button>
        <Button size="sm" variant="outline" onClick={onSearch}>
          <ArrowRight className="size-4" />
          去职位检索
        </Button>
      </div>
    </article>
  );
}

function BriefcaseIcon() {
  return <Building2 className="size-3.5" />;
}

export default function TargetCompanies({ go }: { go: GoFn }) {
  const { params } = useHashRoute();
  const initial = useMemo(() => loadTargetList(), []);
  const [items, setItems] = useState<TargetListItem[]>(initial.items);
  const [warning, setWarning] = useState(initial.error);
  const [notice, setNotice] = useState("");
  const initialView = useMemo(() => loadTargetView(), []);
  const [storedView, setStoredView] = useState<TargetViewState["view"]>(initialView.view);
  const requestedView = params.get("view");
  const view: TargetViewState["view"] =
    requestedView === "list" || requestedView === "discover"
      ? requestedView
      : storedView;
  const [query, setQuery] = useState(initialView.query);
  const [direction, setDirection] = useState(initialView.direction);
  const [industry, setIndustry] = useState(initialView.industry);
  const [companyType, setCompanyType] = useState(initialView.companyType);
  const [priority, setPriority] = useState(initialView.priority);
  const [status, setStatus] = useState(initialView.status);
  const [noteQuery, setNoteQuery] = useState(initialView.noteQuery ?? "");
  const [tag, setTag] = useState(initialView.tag ?? "");
  const [searchRange, setSearchRange] = useState<TargetSearchRange>(initialView.searchRange ?? "all");
  const [customName, setCustomName] = useState("");
  const [customError, setCustomError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    priority: "medium" as PriorityOption,
    status: "pending" as StatusOption,
    note: "",
    tags: "",
    customIndustry: "",
    customDirection: "",
    customWebsite: "",
    lastSearchedAt: "",
  });

  // 视图以 hash 的 ?view= 为准；同时写入本地浏览上下文，刷新后仍可恢复。
  function setView(next: TargetViewState["view"]) {
    setStoredView(next);
    go("targetCompanies", { view: next });
  }

  useEffect(() => {
    saveTargetView({ view, direction, industry, companyType, priority, status, query, noteQuery, tag, searchRange });
  }, [view, direction, industry, companyType, priority, status, query, noteQuery, tag, searchRange]);

  const industryOptions = useMemo(
    () => [...new Set(COMPANY_DIRECTORY.map(entry => entry.industry))].sort(),
    [],
  );
  const listIndustryOptions = useMemo(
    () => [...new Set([
      ...industryOptions,
      ...items.map(item => item.customIndustry?.trim()).filter((value): value is string => Boolean(value)),
    ])].sort(),
    [industryOptions, items],
  );
  const listDirectionOptions = useMemo(
    () => [...new Set([
      ...CAREER_DIRECTIONS,
      ...items.map(item => item.customDirection?.trim()).filter((value): value is string => Boolean(value)),
    ])].sort(),
    [items],
  );

  const directoryMatches = useMemo(() => {
    const normalized = query.trim().toLowerCase().replace(/\s+/g, "");
    return COMPANY_DIRECTORY.filter(entry => {
      if (direction && entry.direction !== direction) return false;
      if (industry && entry.industry !== industry) return false;
      if (companyType && entry.companyType !== companyType) return false;
      if (!normalized) return true;
      return [entry.name, ...entry.aliases].some(alias =>
        alias.toLowerCase().replace(/\s+/g, "").includes(normalized),
      );
    });
  }, [query, direction, industry, companyType]);

  const listMatches = useMemo(
    () => filterTargetItems(items, { industry, direction, companyType, priority, status, query: noteQuery, tag, searchRange }),
    [items, industry, direction, companyType, priority, status, noteQuery, tag, searchRange],
  );

  const addedIds = useMemo(
    () => new Set(items.map(item => item.companyId)),
    [items],
  );

  function persist(next: TargetListItem[]) {
    setItems(next);
    const result = saveTargetList(next);
    if (!result.ok) setWarning(result.error);
  }

  function flash(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 4500);
  }

  function addEntry(entry: CompanyDirectoryEntry) {
    const result = addTargetItem(items, createTargetItemFromDirectory(entry, nowISO()));
    if (!result.added) {
      flash(`「${entry.name}」已在你的目标名单中。`);
      return;
    }
    persist(result.items);
    flash(`已把「${entry.name}」加入目标名单，可到“我的名单”编辑优先级和备注。`);
  }

  function addCustom() {
    const name = customName.trim();
    if (!name) {
      setCustomError("请输入公司名。");
      return;
    }
    const existingDirectory = findDirectoryCompany(name);
    if (existingDirectory) {
      setCustomError(`目录中已有「${existingDirectory.name}」，请直接在目录结果中加入名单。`);
      return;
    }
    const result = addTargetItem(items, createCustomTargetItem(name, nowISO()));
    if (!result.added) {
      setCustomError(`「${name}」已在你的目标名单中。`);
      return;
    }
    persist(result.items);
    setCustomName("");
    setCustomError("");
    flash(`已创建自定义公司「${name}」，其他信息可在“我的名单”继续补充。`);
  }

  function startEdit(item: TargetListItem) {
    setEditingId(item.id);
    setDraft({
      priority: item.priority,
      status: item.status,
      note: item.note,
      tags: item.tags.join("、"),
      customIndustry: item.customIndustry ?? "",
      customDirection: item.customDirection ?? "",
      customWebsite: item.customWebsite ?? "",
      lastSearchedAt: dateTimeToLocalInput(item.lastSearchedAt),
    });
  }

  function saveEdit(item: TargetListItem) {
    const next = updateTargetItem(
      items,
      item.id,
      {
        priority: draft.priority,
        status: draft.status,
        note: draft.note.trim(),
        tags: parseTags(draft.tags),
        customIndustry: draft.customIndustry.trim() || undefined,
        customDirection: draft.customDirection.trim() || undefined,
        customWebsite: draft.customWebsite.trim() || undefined,
        lastSearchedAt: localInputToIso(draft.lastSearchedAt) ?? "",
      },
      nowISO(),
    );
    persist(next);
    setEditingId(null);
    flash("名单编辑已保存到当前浏览器。");
  }

  function removeItem(item: TargetListItem) {
    persist(removeTargetItem(items, item.id));
    if (editingId === item.id) setEditingId(null);
    flash(`已从名单移除「${item.companyName}」。`);
  }

  function goToJobSearch(item: TargetListItem) {
    const next = markTargetSearchStarted(items, item.id, "", nowISO());
    persist(next);
    go("jobs", targetSearchParams(item));
  }

  function directSearch(entry: CompanyDirectoryEntry) {
    go("jobs", {
      company: entry.name,
      keyword: "",
      returnTo: "targetCompanies",
    });
  }

  return (
    <div>
      <SectionHeader
        code="TARGETS // 目标公司"
        title="目标公司"
        desc="先发现，再逐家检索。公司目录是公共静态快照；“我的名单”只保存你的优先级、状态、备注和标签。"
      />

      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-md border border-live/30 bg-live/5 px-3 py-2 text-xs leading-5 text-dim">
        <StatusDot tone="live" />
        <span className="font-semibold text-live">{LOCAL_PERSISTENCE_LABEL}</span>
        <span>目录：{DIRECTORY_SOURCE_LABEL} · 快照 {DIRECTORY_SNAPSHOT_DATE} · 非实时企业数据库</span>
      </div>

      {warning && (
        <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-md border border-warn/30 bg-warn/5 p-3 text-xs leading-5 text-warn">
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {warning}
          </span>
          <button type="button" onClick={() => setWarning("")} aria-label="关闭本地数据提示">
            <X className="size-4" />
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 rounded-md border border-safe/30 bg-safe/5 p-3 text-xs leading-5 text-safe">
          {notice}
        </div>
      )}

      <div className="mb-6 flex w-fit rounded-lg border border-line bg-panel2 p-1" role="tablist" aria-label="目标公司视图">
        <button
          role="tab"
          aria-selected={view === "discover"}
          onClick={() => setView("discover")}
          className={cn(
            "rounded-md px-4 py-2 text-sm font-medium",
            view === "discover" ? "bg-panel text-slate-100 shadow-sm" : "text-dim",
          )}
        >
          发现公司
        </button>
        <button
          role="tab"
          aria-selected={view === "list"}
          onClick={() => setView("list")}
          className={cn(
            "rounded-md px-4 py-2 text-sm font-medium",
            view === "list" ? "bg-panel text-slate-100 shadow-sm" : "text-dim",
          )}
        >
          我的名单 <span className="ml-1 text-xs">{items.length}</span>
        </button>
      </div>

      {view === "discover" ? (
        <>
          <section className="panel-card mb-5 p-4 sm:p-5" aria-label="搜索与筛选公司目录">
            <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
              <label className="flex flex-col gap-1 text-xs text-dim">
                <span>按公司名搜索</span>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" />
                  <Input
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="如：米哈游、比亚迪、小红书"
                    className="h-10 bg-panel pl-9"
                  />
                </div>
              </label>
              <FilterSelect label="职业方向" value={direction} onChange={setDirection}>
                <option value="">全部方向</option>
                {CAREER_DIRECTIONS.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </FilterSelect>
              <FilterSelect label="行业" value={industry} onChange={setIndustry}>
                <option value="">全部行业</option>
                {industryOptions.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </FilterSelect>
              <FilterSelect label="公司类型" value={companyType} onChange={setCompanyType}>
                <option value="">全部类型</option>
                <option value="head">头部／成熟公司</option>
                <option value="growth">成长／潜力观察公司</option>
              </FilterSelect>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
              <span className="inline-flex items-center gap-1.5">
                <Filter className="size-3.5" />
                本地目录共 {COMPANY_DIRECTORY.length} 家 · 当前匹配 {directoryMatches.length} 家
              </span>
              {(query || direction || industry || companyType) && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setDirection("");
                    setIndustry("");
                    setCompanyType("");
                  }}
                  className="text-live hover:underline"
                >
                  清除筛选
                </button>
              )}
            </div>
          </section>

          {directoryMatches.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {directoryMatches.map(entry => (
                <DirectoryCard
                  key={entry.id}
                  entry={entry}
                  added={addedIds.has(entry.id)}
                  onAdd={() => addEntry(entry)}
                  onSearch={() => directSearch(entry)}
                />
              ))}
            </div>
          ) : (
            <div className="panel-card mb-4 p-6 text-center">
              <Building2 className="mx-auto mb-3 size-8 text-dim" />
              <p className="text-sm font-semibold text-slate-200">
                {query.trim()
                  ? `本地目录里没有找到「${query.trim()}」`
                  : "当前筛选下没有公司"}
              </p>
              <p className="mt-1 text-xs leading-5 text-dim">
                可以只凭公司名创建自定义条目，其他信息稍后在“我的名单”补充；不会写入公共目录。
              </p>
            </div>
          )}

          <section className="panel-card mt-5 p-4 sm:p-5" aria-label="创建自定义公司">
            <div className="flex items-center gap-2">
              <Target className="size-4 text-live" />
              <h3 className="text-sm font-bold text-slate-100">目录中没有？创建自定义条目</h3>
            </div>
            <p className="mt-1 text-xs leading-5 text-dim">
              只保存公司名也可以。自定义条目不会写入公共公司目录，也不会编造官网或融资信息。
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Input
                value={customName}
                onChange={event => {
                  setCustomName(event.target.value);
                  setCustomError("");
                }}
                onKeyDown={event => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addCustom();
                  }
                }}
                placeholder="输入目录中不存在的公司名"
                aria-label="自定义公司名"
                className="h-10 flex-1 bg-panel"
              />
              <Button onClick={addCustom} className="h-10">
                <Plus className="size-4" />
                创建并加入名单
              </Button>
            </div>
            {customError && (
              <p role="alert" className="mt-2 text-xs text-crit">{customError}</p>
            )}
          </section>
        </>
      ) : (
        <>
          <section className="panel-card mb-5 p-4 sm:p-5" aria-label="筛选我的目标名单">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FilterSelect label="行业" value={industry} onChange={setIndustry}>
                <option value="">全部行业</option>
                {listIndustryOptions.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </FilterSelect>
              <FilterSelect label="优先级" value={priority} onChange={setPriority}>
                <option value="">全部优先级</option>
                {PRIORITIES.map(item => (
                  <option key={item} value={item}>{TARGET_PRIORITY_LABEL[item]}</option>
                ))}
              </FilterSelect>
              <FilterSelect label="检索状态" value={status} onChange={setStatus}>
                <option value="">全部状态</option>
                {STATUSES.map(item => (
                  <option key={item} value={item}>{TARGET_STATUS_LABEL[item]}</option>
                ))}
              </FilterSelect>
              <FilterSelect label="职业方向" value={direction} onChange={setDirection}>
                <option value="">全部方向</option>
                {listDirectionOptions.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </FilterSelect>
              <label className="flex min-w-0 flex-col gap-1 text-xs text-dim">
                <span>公司／备注关键词</span>
                <Input
                  value={noteQuery}
                  onChange={event => setNoteQuery(event.target.value)}
                  placeholder="公司名或个人备注"
                  aria-label="按备注筛选名单"
                  className="h-10 bg-panel"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs text-dim">
                <span>标签</span>
                <Input
                  value={tag}
                  onChange={event => setTag(event.target.value)}
                  placeholder="如：重点、AI"
                  aria-label="按标签筛选名单"
                  className="h-10 bg-panel"
                />
              </label>
              <FilterSelect label="最近检索" value={searchRange} onChange={value => setSearchRange(value as TargetSearchRange)} ariaLabel="按最近检索时间筛选名单">
                <option value="all">全部时间</option>
                <option value="never">尚未发起</option>
                <option value="today">今天</option>
                <option value="7d">最近 7 天</option>
                <option value="30d">最近 30 天</option>
              </FilterSelect>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-dim">
              <span>显示 {listMatches.length} / {items.length} 家 · 筛选条件会随刷新恢复</span>
              {(industry || priority || status || direction || noteQuery || tag || searchRange !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setIndustry("");
                    setPriority("");
                    setStatus("");
                    setDirection("");
                    setNoteQuery("");
                    setTag("");
                    setSearchRange("all");
                  }}
                  className="text-live hover:underline"
                >
                  清除筛选
                </button>
              )}
            </div>
          </section>

          {!items.length ? (
            <div className="rounded-xl border border-dashed border-line py-14 text-center">
              <Target className="mx-auto mb-3 size-8 text-dim" />
              <p className="text-sm font-medium text-slate-200">目标名单还是空的</p>
              <p className="mt-1 text-xs text-dim">先去“发现公司”按名称或方向挑几家。</p>
              <Button variant="link" onClick={() => setView("discover")} className="mt-2">
                去发现公司
              </Button>
            </div>
          ) : !listMatches.length ? (
            <div className="rounded-xl border border-dashed border-line py-14 text-center">
              <p className="text-sm font-medium text-slate-200">当前筛选下没有名单记录</p>
              <p className="mt-1 text-xs text-dim">名单本身仍然保留，清除筛选即可看到全部。</p>
            </div>
          ) : (
            <div className="space-y-3">
              {listMatches.map(item => {
                const display = targetDisplay(item);
                const isEditing = editingId === item.id;
                return (
                  <article key={item.id} className="panel-card p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-all text-base font-bold text-slate-100">{item.companyName}</h3>
                          {item.isCustom && <Tag tone="dim">自定义条目</Tag>}
                          <Tag tone={priorityTone(item.priority)}>优先级 {priorityLabel(item.priority)}</Tag>
                          <Tag tone={statusTone(item.status)}>{statusLabel(item.status)}</Tag>
                        </div>
                        <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs leading-5 sm:grid-cols-2">
                          <div>
                            <dt className="label-tech inline">行业</dt>{" "}
                            <dd className="inline text-slate-300">{display.industry}</dd>
                          </div>
                          <div>
                            <dt className="label-tech inline">方向</dt>{" "}
                            <dd className="inline text-slate-300">{display.direction}</dd>
                          </div>
                          <div>
                            <dt className="label-tech inline">类型</dt>{" "}
                            <dd className="inline text-slate-300">{display.companyType}</dd>
                          </div>
                          <div>
                            <dt className="label-tech inline">最近检索</dt>{" "}
                            <dd className="inline text-slate-300">
                              {formatTime(item.lastSearchedAt)}
                              {item.lastSearchKeyword ? ` · ${item.lastSearchKeyword}` : ""}
                            </dd>
                          </div>
                        </dl>
                        <p className="mt-2 text-xs leading-5 text-dim">
                          <span className="font-semibold text-slate-300">备注：</span>
                          {item.note || "暂无备注"}
                        </p>
                        {item.tags.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {item.tags.map(tag => <Tag key={tag} tone="dim">{tag}</Tag>)}
                          </div>
                        )}
                        {display.inclusionReason && (
                          <p className="mt-2 rounded-md border border-warn/25 bg-warn/5 p-2 text-[11px] leading-4 text-warn">
                            {display.inclusionReason}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button size="sm" onClick={() => goToJobSearch(item)}>
                          <ArrowRight className="size-4" />
                          去职位检索
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => startEdit(item)}>
                          {isEditing ? "编辑中" : "编辑"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => removeItem(item)} aria-label={`从名单移除 ${item.companyName}`}>
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-xs text-dim">
                          <span>优先级</span>
                          <select
                            value={draft.priority}
                            onChange={event => setDraft(prev => ({ ...prev, priority: event.target.value as PriorityOption }))}
                            className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
                          >
                            {PRIORITIES.map(value => (
                              <option key={value} value={value}>{TARGET_PRIORITY_LABEL[value]}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-dim">
                          <span>检索状态</span>
                          <select
                            value={draft.status}
                            onChange={event => setDraft(prev => ({ ...prev, status: event.target.value as StatusOption }))}
                            className="h-10 rounded-md border border-line bg-panel px-3 text-sm text-slate-200"
                          >
                            {STATUSES.map(value => (
                              <option key={value} value={value}>{TARGET_STATUS_LABEL[value]}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-dim">
                          <span>最近检索时间（可手动校正）</span>
                          <Input
                            type="datetime-local"
                            value={draft.lastSearchedAt}
                            onChange={event => setDraft(prev => ({ ...prev, lastSearchedAt: event.target.value }))}
                            aria-label={`${item.companyName} 最近检索时间`}
                            className="h-10 bg-panel"
                          />
                          <span className="text-[11px] leading-4 text-dim">发起检索时自动更新；清空表示尚未发起，不会生成岗位结果。</span>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-dim sm:col-span-2">
                          <span>个人备注</span>
                          <textarea
                            value={draft.note}
                            onChange={event => setDraft(prev => ({ ...prev, note: event.target.value }))}
                            rows={3}
                            className="rounded-md border border-line bg-panel px-3 py-2 text-sm text-slate-200"
                            placeholder="记录联系人、投递判断或需要确认的信息"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-dim sm:col-span-2">
                          <span>自定义标签（用逗号或顿号分隔）</span>
                          <Input
                            value={draft.tags}
                            onChange={event => setDraft(prev => ({ ...prev, tags: event.target.value }))}
                            placeholder="如：游戏AI、出海、内推"
                            className="h-10 bg-panel"
                          />
                        </label>
                        {item.isCustom && (
                          <>
                            <label className="flex flex-col gap-1 text-xs text-dim">
                              <span>补充行业</span>
                              <Input
                                value={draft.customIndustry}
                                onChange={event => setDraft(prev => ({ ...prev, customIndustry: event.target.value }))}
                                placeholder="未知"
                                className="h-10 bg-panel"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-dim">
                              <span>补充方向</span>
                              <Input
                                value={draft.customDirection}
                                onChange={event => setDraft(prev => ({ ...prev, customDirection: event.target.value }))}
                                placeholder="未知"
                                className="h-10 bg-panel"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-dim sm:col-span-2">
                              <span>补充官网（只填可核查地址）</span>
                              <Input
                                value={draft.customWebsite}
                                onChange={event => setDraft(prev => ({ ...prev, customWebsite: event.target.value }))}
                                placeholder="留空表示未知"
                                className="h-10 bg-panel"
                              />
                            </label>
                          </>
                        )}
                        <div className="flex gap-2 sm:col-span-2">
                          <Button size="sm" onClick={() => saveEdit(item)}>保存修改</Button>
                          <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>取消</Button>
                        </div>
                      </div>
                    )}

                    {!isEditing && (display.website || display.careersUrl) && (
                      <div className="mt-3 flex flex-wrap gap-3 border-t border-line pt-3 text-xs">
                        {display.website && (
                          <a href={display.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-live hover:underline">
                            <Globe2 className="size-3.5" />官网 <ExternalLink className="size-3" />
                          </a>
                        )}
                        {display.careersUrl && (
                          <a href={display.careersUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-live hover:underline">
                            <MapPin className="size-3.5" />招聘页 <ExternalLink className="size-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
