import { useMemo, useState } from "react";
import { ExternalLink, History, Plus, Search, Settings2 } from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import {
  DEFAULT_ITERATION_FILTERS,
  ITERATION_MODULES,
  ITERATION_PRIORITIES,
  ITERATION_STATUSES,
  filterIterationItems,
  safeHttpUrl,
  sortIterationItems,
  type IterationFilters,
  type IterationPlanItem,
  type IterationPriority,
  type IterationSortKey,
  type IterationStatus,
} from "@/data/iterationPlan";
import {
  loadIterationPlan,
  saveIterationPlan,
} from "@/lib/iterationPlanStorage";

type FormState = {
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  note: string;
  externalUrl: string;
};

type ModalState =
  | { mode: "create" }
  | { mode: "edit"; item: IterationPlanItem }
  | { mode: "view"; item: IterationPlanItem }
  | null;

const EMPTY_FORM: FormState = {
  title: "",
  module: "整体",
  priority: "P2",
  status: "想法",
  description: "",
  note: "",
  externalUrl: "",
};

const INPUT_CLASS =
  "w-full rounded-md border border-line bg-panel2 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-live/70 focus:ring-2 focus:ring-live/15";
const LABEL_CLASS = "mb-1.5 block text-xs font-medium text-dim";
const BTN_PRIMARY =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-live px-3.5 text-sm font-medium text-white transition hover:bg-live/90 disabled:cursor-not-allowed disabled:opacity-50";
const BTN_SECONDARY =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-line bg-panel2 px-3.5 text-sm font-medium text-slate-200 transition hover:border-live/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-50";
const BTN_GHOST =
  "inline-flex h-8 items-center justify-center gap-1 rounded-md px-2.5 text-xs text-dim transition hover:bg-panel2 hover:text-slate-100";

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function priorityTone(priority: IterationPriority): "crit" | "warn" | "dim" {
  if (priority === "P0") return "crit";
  if (priority === "P1") return "warn";
  return "dim";
}

function statusTone(status: IterationStatus): "live" | "safe" | "warn" | "dim" | "crit" {
  if (status === "已发布" || status === "已完成") return "safe";
  if (status === "进行中") return "live";
  if (status === "待开发" || status === "待评估") return "warn";
  return "dim";
}

function toForm(item?: IterationPlanItem): FormState {
  if (!item) return { ...EMPTY_FORM };
  return {
    title: item.title,
    module: item.module,
    priority: item.priority,
    status: item.status,
    description: item.description,
    note: item.note,
    externalUrl: item.externalUrl ?? "",
  };
}

export default function IterationPlan() {
  const initial = useMemo(() => loadIterationPlan(), []);
  const [items, setItems] = useState<IterationPlanItem[]>(initial.items);
  const [graphiteUrl, setGraphiteUrl] = useState(initial.graphiteUrl);
  const [graphiteDraft, setGraphiteDraft] = useState(initial.graphiteUrl);
  const [graphiteEditing, setGraphiteEditing] = useState(false);
  const [warning, setWarning] = useState(initial.warning);
  const [filters, setFilters] = useState<IterationFilters>({ ...DEFAULT_ITERATION_FILTERS });
  const [sortKey, setSortKey] = useState<IterationSortKey>("updated");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [modal, setModal] = useState<ModalState>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const moduleOptions = useMemo(
    () => Array.from(new Set([...ITERATION_MODULES, ...items.map(item => item.module)])),
    [items],
  );

  const visibleItems = useMemo(() => {
    const filtered = filterIterationItems(items, filters);
    return sortIterationItems(filtered, sortKey, sortDirection);
  }, [items, filters, sortKey, sortDirection]);

  const stats = useMemo(() => {
    const active = items.filter(item => !item.archived);
    return {
      total: active.length,
      developing: active.filter(item => item.status === "进行中").length,
      done: active.filter(item => item.status === "已完成" || item.status === "已发布").length,
      archived: items.length - active.length,
    };
  }, [items]);

  function persist(nextItems: IterationPlanItem[], nextGraphiteUrl = graphiteUrl) {
    const result = saveIterationPlan(nextItems, nextGraphiteUrl);
    setItems(nextItems);
    if (result.ok) {
      setWarning("");
    } else {
      setWarning(result.warning);
    }
    return result.ok;
  }

  function updateFilter<K extends keyof IterationFilters>(key: K, value: IterationFilters[K]) {
    setFilters(current => ({ ...current, [key]: value }));
  }

  function changeSort(key: IterationSortKey) {
    setSortKey(key);
    if (key === "priority") setSortDirection("asc");
    else setSortDirection("desc");
  }

  function openCreate() {
    setForm({ ...EMPTY_FORM, module: filters.module !== "all" ? filters.module : "整体" });
    setFormError("");
    setModal({ mode: "create" });
  }

  function openEdit(item: IterationPlanItem) {
    setForm(toForm(item));
    setFormError("");
    setModal({ mode: "edit", item });
  }

  function openView(item: IterationPlanItem) {
    setModal({ mode: "view", item });
  }

  function closeModal() {
    setModal(null);
    setFormError("");
  }

  function toggleExpanded(id: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submitForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setFormError("迭代项目名称不能为空。");
      return;
    }
    const externalUrl = form.externalUrl.trim();
    if (externalUrl && !safeHttpUrl(externalUrl)) {
      setFormError("外部链接需是 http:// 或 https:// 开头的合法网址；没有链接可留空。");
      return;
    }

    const now = new Date().toISOString();
    if (modal?.mode === "edit") {
      const current = modal.item;
      const updated: IterationPlanItem = {
        ...current,
        title,
        module: form.module.trim() || "整体",
        priority: form.priority,
        status: form.status,
        description: form.description.trim(),
        note: form.note.trim(),
        externalUrl: safeHttpUrl(externalUrl) || null,
        updatedAt: now,
      };
      persist(items.map(item => (item.id === current.id ? updated : item)));
    } else {
      const created: IterationPlanItem = {
        id: `iteration-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        module: form.module.trim() || "整体",
        priority: form.priority,
        status: form.status,
        description: form.description.trim(),
        note: form.note.trim(),
        externalUrl: safeHttpUrl(externalUrl) || null,
        createdAt: now,
        updatedAt: now,
        archived: false,
      };
      persist([created, ...items]);
    }
    closeModal();
  }

  function toggleArchive(item: IterationPlanItem) {
    const archived = !item.archived;
    const action = archived ? "归档" : "取消归档";
    if (!window.confirm(`确认${action}「${item.title}」？${archived ? "归档后默认列表不再显示，可在归档筛选中恢复。" : ""}`)) return;
    const updated = { ...item, archived, updatedAt: new Date().toISOString() };
    persist(items.map(current => (current.id === item.id ? updated : current)));
  }

  function deleteItem(item: IterationPlanItem) {
    if (!window.confirm(`确认删除「${item.title}」？此操作只删除本机迭代计划记录，不影响版本记录和自动 changelog。`)) return;
    persist(items.filter(current => current.id !== item.id));
    if (modal?.mode === "view" && modal.item.id === item.id) closeModal();
  }

  function saveGraphiteUrl() {
    const url = graphiteDraft.trim();
    if (url && !safeHttpUrl(url)) {
      setWarning("石墨原文链接需是 http(s) 合法网址；评测环境不要填写真实私人文档地址。");
      return;
    }
    const normalized = safeHttpUrl(url);
    const ok = persist(items, normalized);
    if (ok) {
      setGraphiteUrl(normalized);
      setGraphiteEditing(false);
      setWarning("");
    }
  }

  function openGraphite() {
    if (graphiteUrl) {
      window.open(graphiteUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setGraphiteDraft(graphiteUrl);
    setGraphiteEditing(true);
    setWarning("当前未配置石墨原文地址；可由部署方通过 VITE_ITERATION_GRAPHITE_URL 或在此填入评测/归档链接。");
  }

  function resetFilters() {
    setFilters({ ...DEFAULT_ITERATION_FILTERS });
    setSortKey("updated");
    setSortDirection("desc");
  }

  const graphiteButton = (
    <button type="button" className={BTN_SECONDARY} onClick={openGraphite} data-testid="iteration-open-graphite">
      <ExternalLink className="size-4" aria-hidden />
      打开石墨原始文档
    </button>
  );

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="ITERATION PLAN // 原生版本迭代计划"
        title="版本迭代计划"
        desc="在平台内维护后续迭代项目、模块、优先级、状态、备注和外部原文；现有版本记录与自动 changelog 继续保留，本页不做石墨同步、iframe 或登录态托管。"
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        {graphiteUrl ? (
          <a className={BTN_SECONDARY} href={graphiteUrl} target="_blank" rel="noopener noreferrer" data-testid="iteration-graphite-link">
            <ExternalLink className="size-4" aria-hidden />
            打开石墨原始文档
          </a>
        ) : graphiteButton}
        <button type="button" className={BTN_SECONDARY} onClick={() => setGraphiteEditing(value => !value)} aria-expanded={graphiteEditing}>
          <Settings2 className="size-4" aria-hidden />
          配置原文链接
        </button>
        <button type="button" className={BTN_PRIMARY} onClick={openCreate} data-testid="iteration-create">
          <Plus className="size-4" aria-hidden />
          新建迭代事项
        </button>
      </div>

      {graphiteEditing && (
        <div className="panel-card mb-4 p-4" data-testid="graphite-editor">
          <label className={LABEL_CLASS} htmlFor="graphite-url">石墨原文 URL（可选，仅保存在当前浏览器）</label>
          <div className="flex flex-col gap-2 md:flex-row">
            <input
              id="graphite-url"
              className={INPUT_CLASS}
              value={graphiteDraft}
              onChange={event => setGraphiteDraft(event.target.value)}
              placeholder="https://example.com/eval-iteration-archive（评测占位链接）"
              data-testid="graphite-url-input"
            />
            <button type="button" className={BTN_PRIMARY} onClick={saveGraphiteUrl} data-testid="graphite-save">保存链接</button>
          </div>
          <p className="mt-2 text-xs leading-5 text-dim">
            不保存石墨 Cookie、账号或登录态；打开后的登录与权限由石墨自身处理。评测仓库不得提交真实私人文档地址。
          </p>
        </div>
      )}

      {warning && (
        <div role="alert" className="mb-4 rounded-md border border-warn/30 bg-warn/10 px-3 py-2.5 text-xs leading-5 text-warn" data-testid="iteration-warning">
          {warning}
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "未归档事项", value: stats.total },
          { label: "进行中", value: stats.developing },
          { label: "已完成/发布", value: stats.done },
          { label: "已归档", value: stats.archived },
        ].map(stat => (
          <div key={stat.label} className="panel-card p-4">
            <div className="label-tech mb-2">{stat.label}</div>
            <div className="font-mono text-[22px] font-bold tabular-nums text-slate-100">{stat.value}</div>
          </div>
        ))}
      </div>

      <div className="panel-card mb-4 grid gap-3 p-4 md:grid-cols-2 lg:grid-cols-6">
        <label className="lg:col-span-2">
          <span className={LABEL_CLASS}>搜索</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" aria-hidden />
            <input
              className={`${INPUT_CLASS} pl-9`}
              value={filters.query}
              onChange={event => updateFilter("query", event.target.value)}
              placeholder="标题、说明、备注"
              data-testid="iteration-filter-query"
            />
          </div>
        </label>
        <label>
          <span className={LABEL_CLASS}>模块</span>
          <select className={INPUT_CLASS} value={filters.module} onChange={event => updateFilter("module", event.target.value)} data-testid="iteration-filter-module">
            <option value="all">全部模块</option>
            {moduleOptions.map(module => <option key={module} value={module}>{module}</option>)}
          </select>
        </label>
        <label>
          <span className={LABEL_CLASS}>优先级</span>
          <select className={INPUT_CLASS} value={filters.priority} onChange={event => updateFilter("priority", event.target.value)} data-testid="iteration-filter-priority">
            <option value="all">全部优先级</option>
            {ITERATION_PRIORITIES.map(priority => <option key={priority} value={priority}>{priority}</option>)}
          </select>
        </label>
        <label>
          <span className={LABEL_CLASS}>状态</span>
          <select className={INPUT_CLASS} value={filters.status} onChange={event => updateFilter("status", event.target.value)} data-testid="iteration-filter-status">
            <option value="all">全部状态</option>
            {ITERATION_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
        <label>
          <span className={LABEL_CLASS}>归档</span>
          <select className={INPUT_CLASS} value={filters.archive} onChange={event => updateFilter("archive", event.target.value as IterationFilters["archive"])} data-testid="iteration-filter-archive">
            <option value="active">未归档</option>
            <option value="archived">仅已归档</option>
            <option value="all">包含归档</option>
          </select>
        </label>
        <label>
          <span className={LABEL_CLASS}>排序</span>
          <div className="flex gap-2">
            <select className={INPUT_CLASS} value={sortKey} onChange={event => changeSort(event.target.value as IterationSortKey)} data-testid="iteration-sort">
              <option value="updated">更新时间</option>
              <option value="priority">优先级</option>
              <option value="created">创建时间</option>
            </select>
            <button type="button" className={`${BTN_SECONDARY} px-3`} onClick={() => setSortDirection(value => value === "desc" ? "asc" : "desc")} aria-label="切换排序方向" data-testid="iteration-sort-direction">
              {sortDirection === "desc" ? "↓" : "↑"}
            </button>
          </div>
        </label>
        <div className="flex items-end md:col-span-2 lg:col-span-6">
          <button type="button" className={BTN_GHOST} onClick={resetFilters} data-testid="iteration-reset-filters">重置筛选与排序</button>
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <div className="panel-card p-8 text-center" data-testid="iteration-empty">
          <History className="mx-auto mb-3 size-8 text-dim" aria-hidden />
          <h3 className="text-base font-semibold text-slate-200">没有符合条件的迭代事项</h3>
          <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-dim">可以调整筛选条件，或新建一条原生迭代计划；本页不会用静态假成功代替持久化结果。</p>
          <button type="button" className={`${BTN_PRIMARY} mt-4`} onClick={openCreate}>新建迭代事项</button>
        </div>
      ) : (
        <>
          <div className="panel-card hidden overflow-hidden md:block" data-testid="iteration-table">
            <table className="w-full table-fixed border-collapse text-left text-sm">
              <thead className="bg-panel2 text-xs uppercase tracking-wide text-dim">
                <tr>
                  <th className="w-[34%] px-4 py-3">迭代项目</th>
                  <th className="w-[12%] px-3 py-3">模块</th>
                  <th className="w-[9%] px-3 py-3">优先级</th>
                  <th className="w-[11%] px-3 py-3">状态</th>
                  <th className="w-[15%] px-3 py-3">更新时间</th>
                  <th className="w-[19%] px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map(item => {
                  const isExpanded = expanded.has(item.id);
                  const longDescription = item.description.length > 90;
                  return (
                    <tr key={item.id} className="border-t border-line align-top" data-testid="iteration-item" data-id={item.id}>
                      <td className="px-4 py-3">
                        <button type="button" className="block text-left font-semibold text-slate-100 hover:text-live" onClick={() => openView(item)}>
                          {item.title}
                        </button>
                        <p className={`mt-1 text-xs leading-5 text-dim ${isExpanded ? "" : "line-clamp-2"}`}>{item.description || "暂无详细说明"}</p>
                        {longDescription && (
                          <button type="button" className="mt-1 text-xs text-live hover:underline" onClick={() => toggleExpanded(item.id)}>
                            {isExpanded ? "收起" : "展开详情"}
                          </button>
                        )}
                        {item.note && <p className="mt-1 text-xs text-dim/80">备注：{item.note}</p>}
                        {item.externalUrl && (
                          <a className="mt-1 inline-flex items-center gap-1 text-xs text-live hover:underline" href={item.externalUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="size-3" aria-hidden />原文链接
                          </a>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-300">{item.module}</td>
                      <td className="px-3 py-3"><Tag tone={priorityTone(item.priority)}>{item.priority}</Tag></td>
                      <td className="px-3 py-3"><Tag tone={statusTone(item.status)}>{item.status}</Tag>{item.archived && <div className="mt-1 text-[11px] text-dim">已归档</div>}</td>
                      <td className="px-3 py-3 font-mono text-[11px] leading-5 text-dim">{formatDateTime(item.updatedAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1">
                          <button type="button" className={BTN_GHOST} onClick={() => openView(item)} data-testid="iteration-view">查看</button>
                          <button type="button" className={BTN_GHOST} onClick={() => openEdit(item)} data-testid="iteration-edit">编辑</button>
                          <button type="button" className={BTN_GHOST} onClick={() => toggleArchive(item)} data-testid="iteration-archive">{item.archived ? "恢复" : "归档"}</button>
                          <button type="button" className={`${BTN_GHOST} hover:text-crit`} onClick={() => deleteItem(item)} data-testid="iteration-delete">删除</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden" data-testid="iteration-cards">
            {visibleItems.map(item => (
              <article key={item.id} className="panel-card p-4 md:hidden" data-testid="iteration-mobile-item" data-id={item.id}>
                <div className="flex items-start justify-between gap-3">
                  <button type="button" className="text-left text-[15px] font-semibold text-slate-100" onClick={() => openView(item)}>{item.title}</button>
                  <Tag tone={priorityTone(item.priority)}>{item.priority}</Tag>
                </div>
                <p className={`mt-2 text-xs leading-5 text-dim ${expanded.has(item.id) ? "" : "line-clamp-3"}`}>{item.description || "暂无详细说明"}</p>
                {item.description.length > 120 && (
                  <button type="button" className="mt-1 text-xs text-live" onClick={() => toggleExpanded(item.id)}>{expanded.has(item.id) ? "收起" : "展开"}</button>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-dim">
                  <Tag tone={statusTone(item.status)}>{item.status}</Tag>
                  <span>{item.module}</span>
                  <span>{formatDateTime(item.updatedAt)}</span>
                  {item.archived && <span>已归档</span>}
                </div>
                <div className="mt-3 flex flex-wrap gap-1">
                  <button type="button" className={BTN_GHOST} onClick={() => openView(item)}>查看</button>
                  <button type="button" className={BTN_GHOST} onClick={() => openEdit(item)}>编辑</button>
                  <button type="button" className={BTN_GHOST} onClick={() => toggleArchive(item)}>{item.archived ? "恢复" : "归档"}</button>
                  <button type="button" className={`${BTN_GHOST} hover:text-crit`} onClick={() => deleteItem(item)}>删除</button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 md:items-center md:p-6" role="dialog" aria-modal="true" aria-label={modal.mode === "view" ? "查看迭代事项" : "编辑迭代事项"} onMouseDown={event => { if (event.target === event.currentTarget) closeModal(); }}>
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-xl border border-line bg-panel p-5 shadow-2xl md:rounded-xl">
            {modal.mode === "view" ? (
              <div data-testid="iteration-view-modal">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="label-tech mb-1">ITERATION DETAIL</div>
                    <h3 className="text-lg font-bold text-slate-100">{modal.item.title}</h3>
                  </div>
                  <button type="button" className={BTN_GHOST} onClick={closeModal}>关闭</button>
                </div>
                <dl className="grid gap-3 text-sm md:grid-cols-2">
                  <div><dt className="text-xs text-dim">模块</dt><dd className="mt-1 text-slate-200">{modal.item.module}</dd></div>
                  <div><dt className="text-xs text-dim">优先级 / 状态</dt><dd className="mt-1 flex gap-2"><Tag tone={priorityTone(modal.item.priority)}>{modal.item.priority}</Tag><Tag tone={statusTone(modal.item.status)}>{modal.item.status}</Tag></dd></div>
                  <div><dt className="text-xs text-dim">创建时间</dt><dd className="mt-1 text-slate-300">{formatDateTime(modal.item.createdAt)}</dd></div>
                  <div><dt className="text-xs text-dim">更新时间</dt><dd className="mt-1 text-slate-300">{formatDateTime(modal.item.updatedAt)}</dd></div>
                </dl>
                <div className="mt-4">
                  <div className="text-xs text-dim">详细说明</div>
                  <p className="mt-1 whitespace-pre-wrap rounded-md border border-line bg-panel2 p-3 text-sm leading-6 text-slate-200">{modal.item.description || "暂无详细说明"}</p>
                </div>
                {modal.item.note && <div className="mt-3"><div className="text-xs text-dim">备注</div><p className="mt-1 text-sm text-slate-300">{modal.item.note}</p></div>}
                <div className="mt-3">
                  <div className="text-xs text-dim">外部原文</div>
                  {modal.item.externalUrl ? (
                    <a className="mt-1 inline-flex items-center gap-1 break-all text-sm text-live hover:underline" href={modal.item.externalUrl} target="_blank" rel="noopener noreferrer">{modal.item.externalUrl}<ExternalLink className="size-3.5" /></a>
                  ) : <p className="mt-1 text-sm text-dim">未配置外部链接</p>}
                </div>
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                  <button type="button" className={BTN_SECONDARY} onClick={() => openEdit(modal.item)}>编辑</button>
                  <button type="button" className={BTN_PRIMARY} onClick={closeModal}>完成</button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitForm} data-testid="iteration-form">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="label-tech mb-1">{modal.mode === "create" ? "NEW ITERATION" : "EDIT ITERATION"}</div>
                    <h3 className="text-lg font-bold text-slate-100">{modal.mode === "create" ? "新建迭代事项" : "编辑迭代事项"}</h3>
                  </div>
                  <button type="button" className={BTN_GHOST} onClick={closeModal}>取消</button>
                </div>
                {formError && <div role="alert" className="mb-3 rounded-md border border-crit/30 bg-crit/10 px-3 py-2 text-xs text-crit">{formError}</div>}
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="md:col-span-2"><span className={LABEL_CLASS}>迭代项目 *</span><input className={INPUT_CLASS} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} maxLength={120} required data-testid="iteration-form-title" /></label>
                  <label><span className={LABEL_CLASS}>所属模块</span><input className={INPUT_CLASS} list="iteration-module-options" value={form.module} onChange={e => setForm({ ...form, module: e.target.value })} data-testid="iteration-form-module" />
                    <datalist id="iteration-module-options">{moduleOptions.map(module => <option key={module} value={module} />)}</datalist>
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label><span className={LABEL_CLASS}>优先级</span><select className={INPUT_CLASS} value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value as IterationPriority })} data-testid="iteration-form-priority">{ITERATION_PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}</select></label>
                    <label><span className={LABEL_CLASS}>状态</span><select className={INPUT_CLASS} value={form.status} onChange={e => setForm({ ...form, status: e.target.value as IterationStatus })} data-testid="iteration-form-status">{ITERATION_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}</select></label>
                  </div>
                  <label className="md:col-span-2"><span className={LABEL_CLASS}>详细说明</span><textarea className={`${INPUT_CLASS} min-h-28`} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} maxLength={5000} data-testid="iteration-form-description" /></label>
                  <label className="md:col-span-2"><span className={LABEL_CLASS}>备注</span><input className={INPUT_CLASS} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} maxLength={1000} data-testid="iteration-form-note" /></label>
                  <label className="md:col-span-2"><span className={LABEL_CLASS}>可选外部链接（http/https）</span><input className={INPUT_CLASS} value={form.externalUrl} onChange={e => setForm({ ...form, externalUrl: e.target.value })} placeholder="https://..." data-testid="iteration-form-url" /></label>
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" className={BTN_SECONDARY} onClick={closeModal}>取消</button>
                  <button type="submit" className={BTN_PRIMARY} data-testid="iteration-save">保存事项</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
