import { useMemo, useState } from "react";
import { ExternalLink, Pencil, Plus, Search, Trash2, Archive, ArchiveRestore } from "lucide-react";
import { SectionHeader } from "@/components/chrome";
import { displayAssistantText } from "@/lib/brand";
import {
  DEFAULT_ITERATION_FILTER,
  ITERATION_PRIORITIES,
  ITERATION_STATUSES,
  filterIterationItems,
  iterationModules,
  loadIterationPlan,
  normalizeIterationItem,
  resolveShimoLink,
  saveIterationPlan,
  type IterationPlanFilter,
  type IterationPlanItem,
  type IterationPriority,
  type IterationStatus,
} from "@/lib/iterationPlan";

type FormState = {
  id?: string;
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  note: string;
  externalUrl: string;
};

const EMPTY_FORM: FormState = {
  title: "",
  module: "",
  priority: "P2",
  status: "想法",
  description: "",
  note: "",
  externalUrl: "",
};

function formatTime(value: string): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "—";
  return new Date(time).toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function priorityClass(priority: IterationPriority): string {
  if (priority === "P0") return "border-red-400/40 bg-red-500/10 text-red-300";
  if (priority === "P1") return "border-amber-400/40 bg-amber-500/10 text-amber-300";
  return "border-emerald-400/40 bg-emerald-500/10 text-emerald-300";
}

export default function IterationPlan() {
  const [initialState] = useState(() => loadIterationPlan());
  const [items, setItems] = useState<IterationPlanItem[]>(initialState.items);
  const [loading] = useState(false);
  const [warning, setWarning] = useState(initialState.warning);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<IterationPlanFilter>(DEFAULT_ITERATION_FILTER);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const modules = useMemo(() => iterationModules(items), [items]);
  const activeCount = useMemo(() => items.filter((item) => !item.archived).length, [items]);
  const archivedCount = useMemo(() => items.filter((item) => item.archived).length, [items]);
  const visibleItems = useMemo(() => filterIterationItems(items, filter), [items, filter]);
  const shimo = useMemo(() => resolveShimoLink({ env: import.meta.env as Record<string, string | undefined> }), []);

  function commit(next: IterationPlanItem[], message: string) {
    const result = saveIterationPlan(next);
    setItems(next);
    setWarning(result.ok ? "" : result.error);
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2600);
  }

  function openCreate() {
    setForm(EMPTY_FORM);
    setFormError("");
    setDialogOpen(true);
  }

  function openEdit(item: IterationPlanItem) {
    setForm({
      id: item.id,
      title: item.title,
      module: item.module,
      priority: item.priority,
      status: item.status,
      description: item.description,
      note: item.note,
      externalUrl: item.externalUrl ?? "",
    });
    setFormError("");
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setFormError("");
  }

  function submitForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const existing = form.id ? items.find((item) => item.id === form.id) : undefined;
      const normalized = normalizeIterationItem({
        id: form.id,
        title: form.title,
        module: form.module,
        priority: form.priority,
        status: form.status,
        description: form.description,
        note: form.note,
        externalUrl: form.externalUrl,
      }, { existing });
      const next = existing
        ? items.map((item) => (item.id === existing.id ? normalized : item))
        : [normalized, ...items];
      commit(next, existing ? "迭代事项已更新" : "迭代事项已创建");
      closeDialog();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "表单内容不合法");
    }
  }

  function toggleArchive(item: IterationPlanItem) {
    const updated = normalizeIterationItem({ archived: !item.archived }, { partial: true, existing: item });
    commit(items.map((candidate) => (candidate.id === item.id ? updated : candidate)), item.archived ? "已取消归档" : "已归档");
  }

  function removeItem(item: IterationPlanItem) {
    if (!window.confirm(`确认删除“${item.title}”？此操作会更新本地迭代计划。`)) return;
    commit(items.filter((candidate) => candidate.id !== item.id), "迭代事项已删除");
  }

  function toggleExpanded(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openShimo() {
    if (!shimo.configured || !shimo.href) {
      setNotice(shimo.reason || "石墨原文地址未配置");
      return;
    }
    window.open(shimo.href, "_blank", "noopener,noreferrer");
  }

  const inputClass = "w-full rounded-md border border-line bg-panel2 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-cyan-400/70";
  const labelClass = "grid gap-1.5 text-xs font-medium text-dim";

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8">
      <SectionHeader code="ITERATION PLAN" title="版本迭代计划" desc="原生维护后续迭代事项；评测数据仅保存在当前浏览器本地，不代表云端或跨设备同步。现有版本记录与自动 changelog 继续保留，石墨文档仅提供新标签归档入口。" />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={openCreate} className="inline-flex items-center gap-2 rounded-md bg-cyan-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-cyan-500">
          <Plus className="size-4" /> 新建迭代事项
        </button>
        <button type="button" onClick={openShimo} className="inline-flex items-center gap-2 rounded-md border border-line bg-panel px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-cyan-400/60">
          <ExternalLink className="size-4" /> 打开石墨原始文档
        </button>
        {notice && <span role="status" className="text-sm text-cyan-300">{notice}</span>}
      </div>

      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="迭代计划归档视图">
        <button
          type="button"
          role="tab"
          aria-selected={!filter.archiveOnly}
          onClick={() => setFilter((value) => ({ ...value, includeArchived: false, archiveOnly: false }))}
          className={`rounded-md border px-4 py-2 text-sm font-semibold transition ${!filter.archiveOnly ? "border-cyan-400/70 bg-cyan-500/15 text-cyan-200" : "border-line bg-panel text-slate-300 hover:border-cyan-400/50"}`}
        >
          未归档（{activeCount}）
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter.archiveOnly}
          onClick={() => setFilter(() => ({ ...DEFAULT_ITERATION_FILTER, includeArchived: true, archiveOnly: true }))}
          className={`rounded-md border px-4 py-2 text-sm font-semibold transition ${filter.archiveOnly ? "border-amber-400/70 bg-amber-500/15 text-amber-200" : "border-line bg-panel text-slate-300 hover:border-amber-400/50"}`}
        >
          <Archive className="mr-1 inline size-4" />
          查看已归档（{archivedCount}）
        </button>
      </div>

      {(warning || !shimo.configured) && (
        <div className="mb-4 rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
          {warning || shimo.reason}
        </div>
      )}

      <div className="panel-card mb-4 grid gap-3 p-4 md:grid-cols-[repeat(4,minmax(0,1fr))_minmax(220px,1.4fr)]">
        <label className={labelClass}>
          所属模块
          <select className={inputClass} value={filter.module} onChange={(event) => setFilter((value) => ({ ...value, module: event.target.value }))}>
            {modules.map((module) => <option key={module} value={module}>{module}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          优先级
          <select className={inputClass} value={filter.priority} onChange={(event) => setFilter((value) => ({ ...value, priority: event.target.value as IterationPlanFilter["priority"] }))}>
            <option value="全部">全部</option>
            {ITERATION_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          状态
          <select className={inputClass} value={filter.status} onChange={(event) => setFilter((value) => ({ ...value, status: event.target.value as IterationPlanFilter["status"] }))}>
            <option value="全部">全部</option>
            {ITERATION_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          排序
          <select className={inputClass} value={filter.sort} onChange={(event) => setFilter((value) => ({ ...value, sort: event.target.value as IterationPlanFilter["sort"] }))}>
            <option value="priority">按优先级</option>
            <option value="updated">按更新时间</option>
          </select>
        </label>
        <label className={labelClass}>
          搜索
          <span className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" />
            <input className={`${inputClass} pl-9`} value={filter.query} onChange={(event) => setFilter((value) => ({ ...value, query: event.target.value }))} placeholder="标题、说明、备注" />
          </span>
        </label>
      </div>

      {loading ? (
        <div className="panel-card p-10 text-center text-sm text-dim">正在加载版本迭代计划…</div>
      ) : visibleItems.length === 0 ? (
        <div className="panel-card p-10 text-center text-sm text-dim">没有符合筛选条件的迭代事项，可调整筛选或新建事项。</div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visibleItems.map((item) => {
            const isExpanded = expanded.has(item.id);
            return (
              <article key={item.id} className="panel-card flex min-w-0 flex-col gap-3 p-4">
                <header className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold leading-6 text-slate-100">{displayAssistantText(item.title)}</h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className="rounded-full border border-line bg-panel2 px-2 py-0.5 text-[11px] text-slate-300">{displayAssistantText(item.module)}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${priorityClass(item.priority)}`}>{item.priority}</span>
                      <span className="rounded-full border border-line bg-panel2 px-2 py-0.5 text-[11px] text-slate-300">{item.status}</span>
                      {item.archived && <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-dim">已归档</span>}
                    </div>
                  </div>
                  {item.externalUrl && (
                    <a href={item.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-xs text-cyan-300 hover:text-cyan-200">
                      原文 <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </header>

                {!isExpanded && (
                  <p className="line-clamp-4 whitespace-pre-wrap text-sm leading-6 text-slate-300">{displayAssistantText(item.description)}</p>
                )}
                {isExpanded && (
                  <div id={`iteration-detail-${item.id}`} className="rounded-md border border-line/70 bg-panel2/60 p-3">
                    <p className="whitespace-pre-wrap text-sm leading-6 text-slate-200">{displayAssistantText(item.description)}</p>
                    <dl className="mt-3 grid gap-2 border-t border-line/60 pt-3 text-xs text-dim sm:grid-cols-2">
                      <div><dt className="inline font-semibold text-slate-400">所属模块：</dt><dd className="inline">{displayAssistantText(item.module)}</dd></div>
                      <div><dt className="inline font-semibold text-slate-400">优先级：</dt><dd className="inline">{item.priority}</dd></div>
                      <div><dt className="inline font-semibold text-slate-400">状态：</dt><dd className="inline">{item.status}</dd></div>
                      <div><dt className="inline font-semibold text-slate-400">归档：</dt><dd className="inline">{item.archived ? "已归档" : "未归档"}</dd></div>
                      <div><dt className="inline font-semibold text-slate-400">创建时间：</dt><dd className="inline">{formatTime(item.createdAt)}</dd></div>
                      <div><dt className="inline font-semibold text-slate-400">更新时间：</dt><dd className="inline">{formatTime(item.updatedAt)}</dd></div>
                      {item.note && <div className="sm:col-span-2"><dt className="inline font-semibold text-slate-400">备注：</dt><dd className="inline">{displayAssistantText(item.note)}</dd></div>}
                      {item.externalUrl && (
                        <div className="sm:col-span-2">
                          <dt className="inline font-semibold text-slate-400">外部链接：</dt>
                          <dd className="inline"><a className="text-cyan-300 underline-offset-2 hover:underline" href={item.externalUrl} target="_blank" rel="noopener noreferrer">新标签打开原文</a></dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`iteration-detail-${item.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400/60"
                    onClick={() => toggleExpanded(item.id)}
                  >
                    {isExpanded ? "收起详情" : "展开详情"}
                  </button>
                  <button type="button" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400/60" onClick={() => openEdit(item)}>
                    <Pencil className="size-3.5" /> 编辑
                  </button>
                  <button type="button" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400/60" onClick={() => toggleArchive(item)}>
                    {item.archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />} {item.archived ? "取消归档" : "归档"}
                  </button>
                  <button type="button" className="inline-flex items-center gap-1 rounded-md border border-red-400/30 px-2.5 py-1.5 text-xs text-red-300 hover:bg-red-500/10" onClick={() => removeItem(item)}>
                    <Trash2 className="size-3.5" /> 删除
                  </button>
                  <span className="ml-auto text-[11px] text-dim">更新 {formatTime(item.updatedAt)}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {dialogOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 md:items-center md:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }}>
          <form onSubmit={submitForm} className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-xl border border-line bg-panel p-5 shadow-2xl md:rounded-xl">
            <h3 className="mb-4 text-lg font-bold text-slate-100">{form.id ? "编辑迭代事项" : "新建迭代事项"}</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <label className={`${labelClass} md:col-span-2`}>迭代项目<input className={inputClass} required maxLength={120} value={form.title} onChange={(e) => setForm((value) => ({ ...value, title: e.target.value }))} /></label>
              <label className={labelClass}>所属模块<input className={inputClass} required list="iteration-modules" value={form.module} onChange={(e) => setForm((value) => ({ ...value, module: e.target.value }))} /></label>
              <datalist id="iteration-modules">{modules.filter((module) => module !== "全部").map((module) => <option key={module} value={module} />)}</datalist>
              <label className={labelClass}>优先级
                <select className={inputClass} value={form.priority} onChange={(e) => setForm((value) => ({ ...value, priority: e.target.value as IterationPriority }))}>
                  {ITERATION_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
                </select>
              </label>
              <label className={labelClass}>状态
                <select className={inputClass} value={form.status} onChange={(e) => setForm((value) => ({ ...value, status: e.target.value as IterationStatus }))}>
                  {ITERATION_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </label>
              <label className={`${labelClass} md:col-span-2`}>详细说明<textarea className={inputClass} required rows={4} value={form.description} onChange={(e) => setForm((value) => ({ ...value, description: e.target.value }))} /></label>
              <label className={`${labelClass} md:col-span-2`}>备注<input className={inputClass} maxLength={200} value={form.note} onChange={(e) => setForm((value) => ({ ...value, note: e.target.value }))} /></label>
              <label className={`${labelClass} md:col-span-2`}>可选外部链接<input className={inputClass} type="url" placeholder="https://…" value={form.externalUrl} onChange={(e) => setForm((value) => ({ ...value, externalUrl: e.target.value }))} /></label>
            </div>
            {formError && <p role="alert" className="mt-3 rounded border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{formError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="rounded-md border border-line px-4 py-2 text-sm text-slate-200" onClick={closeDialog}>取消</button>
              <button type="submit" className="rounded-md bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500">保存</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
