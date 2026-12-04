import { Fragment, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Archive,
  ArchiveRestore,
  ExternalLink,
  Filter,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { RELEASES } from "@/data/changelog";
import type { GoFn } from "@/lib/navigation";
import {
  ITERATION_MODULES,
  ITERATION_PRIORITIES,
  ITERATION_STATUSES,
  archiveIterationItem,
  cloneSeedItems,
  createIterationItem,
  displayIterationText,
  filterAndSortIterations,
  getBrowserStorage,
  normalizeExternalUrl,
  readGraphiteUrl,
  readIterationPlan,
  writeGraphiteUrl,
  writeIterationPlan,
  updateIterationItem,
  type IterationFilters,
  type IterationItem,
  type IterationPriority,
  type IterationSortKey,
  type IterationStatus,
} from "@/lib/iterationPlan";

type EditorState =
  | { mode: "create" }
  | { mode: "edit"; item: IterationItem }
  | null;

type FormState = {
  title: string;
  module: string;
  priority: IterationPriority;
  status: IterationStatus;
  description: string;
  note: string;
  externalUrl: string;
  linkedVersion: string;
};

const DEFAULT_FILTERS: IterationFilters = {
  module: "all",
  priority: "all",
  status: "all",
  includeArchived: false,
  query: "",
};

function toForm(item?: IterationItem): FormState {
  return {
    title: displayIterationText(item?.title ?? ""),
    module: item?.module ?? ITERATION_MODULES[0],
    priority: item?.priority ?? "P2",
    status: item?.status ?? "想法",
    description: displayIterationText(item?.description ?? ""),
    note: displayIterationText(item?.note ?? ""),
    externalUrl: item?.externalUrl ?? "",
    linkedVersion: item?.linkedVersion ?? "",
  };
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "—";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function PriorityBadge({ value }: { value: IterationPriority }) {
  const tone =
    value === "P0"
      ? "border-rose-300 bg-rose-50 text-rose-700"
      : value === "P1"
        ? "border-orange-300 bg-orange-50 text-orange-700"
        : "border-sky-300 bg-sky-50 text-sky-700";
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
      {value}
    </span>
  );
}

function StatusBadge({ value, archived }: { value: IterationStatus; archived: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
        {value}
      </span>
      {archived && (
        <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
          已归档
        </span>
      )}
    </span>
  );
}

export default function IterationPlan({ go }: { go: GoFn }) {
  const [storage] = useState(() => getBrowserStorage());
  const [initialPlan] = useState(() => readIterationPlan(storage));
  const [items, setItems] = useState<IterationItem[]>(() => initialPlan.items);
  const [storageAvailable, setStorageAvailable] = useState(() => initialPlan.available);
  const [corrupted, setCorrupted] = useState(() => initialPlan.corrupted);
  const [savedAt, setSavedAt] = useState(() => initialPlan.updatedAt);
  const [filters, setFilters] = useState<IterationFilters>(DEFAULT_FILTERS);
  const [sortKey, setSortKey] = useState<IterationSortKey>("priority");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<EditorState>(null);
  const [form, setForm] = useState<FormState>(() => toForm());
  const [formError, setFormError] = useState("");
  const [viewing, setViewing] = useState<IterationItem | null>(null);
  const [graphiteUrl, setGraphiteUrl] = useState(() => {
    const envUrl = String(import.meta.env.VITE_GRAPHITE_DOC_URL ?? "");
    return readGraphiteUrl(storage) || normalizeExternalUrl(envUrl);
  });
  const [graphiteDraft, setGraphiteDraft] = useState(() => graphiteUrl);
  const [graphiteEditing, setGraphiteEditing] = useState(false);
  const [graphiteMessage, setGraphiteMessage] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!initialPlan.exists && initialPlan.available) {
      writeIterationPlan(storage, initialPlan.items);
    }
  }, [initialPlan, storage]);

  const visibleItems = useMemo(
    () => filterAndSortIterations(items, filters, sortKey),
    [items, filters, sortKey],
  );

  const versionOptions = useMemo(
    () => RELEASES.map(release => release.version),
    [],
  );

  function commit(nextItems: IterationItem[], message: string) {
    setItems(nextItems);
    const ok = writeIterationPlan(storage, nextItems);
    setStorageAvailable(ok);
    if (ok) {
      setSavedAt(new Date().toISOString());
      setCorrupted(false);
      setNotice(message);
      window.setTimeout(() => setNotice(""), 2600);
    } else {
      setNotice("浏览器存储不可用：本次更改仍在当前页面，但刷新后可能丢失。");
    }
  }

  function openCreate() {
    setForm(toForm());
    setFormError("");
    setEditor({ mode: "create" });
  }

  function openEdit(item: IterationItem) {
    setForm(toForm(item));
    setFormError("");
    setEditor({ mode: "edit", item });
  }

  function closeEditor() {
    setEditor(null);
    setFormError("");
  }

  function submitEditor(event: React.FormEvent) {
    event.preventDefault();
    if (!editor) return;
    const title = form.title.trim();
    if (!title) {
      setFormError("迭代项目名称不能为空。");
      return;
    }
    if (form.externalUrl.trim() && !normalizeExternalUrl(form.externalUrl)) {
      setFormError("外部链接需为 http(s) 开头的完整地址，或留空。");
      return;
    }
    if (editor.mode === "create") {
      const item = createIterationItem(form);
      commit([item, ...items], "已新建迭代事项。");
    } else {
      const next = items.map(item =>
        item.id === editor.item.id ? updateIterationItem(item, form) : item,
      );
      commit(next, "已保存迭代事项。");
      setViewing(current => (current?.id === editor.item.id ? updateIterationItem(editor.item, form) : current));
    }
    closeEditor();
  }

  function toggleExpand(id: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function removeItem(item: IterationItem) {
    if (!window.confirm(`确认删除「${displayIterationText(item.title)}」？删除后可由初始化示例手动恢复，此操作不可撤销。`)) return;
    commit(items.filter(entry => entry.id !== item.id), "已删除迭代事项。");
    if (viewing?.id === item.id) setViewing(null);
  }

  function toggleArchive(item: IterationItem) {
    const next = items.map(entry => (entry.id === item.id ? archiveIterationItem(entry) : entry));
    commit(next, item.archived ? "已取消归档。" : "已归档该事项。");
    setViewing(current => (current?.id === item.id ? archiveIterationItem(item) : current));
  }

  function restoreSeeds() {
    const seeds = cloneSeedItems();
    commit(seeds, "已恢复七项首批评测初始化数据。");
  }

  function saveGraphiteUrl() {
    const result = writeGraphiteUrl(storage, graphiteDraft);
    if (!result.ok) {
      setGraphiteMessage(result.error || "保存失败");
      return;
    }
    setGraphiteUrl(result.url);
    setGraphiteDraft(result.url);
    setGraphiteEditing(false);
    setGraphiteMessage(result.url ? "石墨入口地址已保存在本机。" : "已清空本机石墨地址；可由部署环境配置。");
    window.setTimeout(() => setGraphiteMessage(""), 3000);
  }

  return (
    <section className="space-y-5">
      <header className="rounded-lg border border-line bg-panel/85 p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">版本迭代计划</h1>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                原生计划页
              </span>
            </div>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
              在主平台维护迭代项目、模块、优先级、状态、详情、备注和外部原文；本页不做石墨同步、iframe 内嵌或登录态托管。
            </p>
            <p className="mt-2 text-xs text-slate-500">
              最近持久化：{savedAt ? formatTime(savedAt) : "使用浏览器本地存储"} · 共 {items.length} 项，当前筛选 {visibleItems.length} 项
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {graphiteUrl ? (
              <a
                href={graphiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-indigo-400 hover:text-indigo-700"
              >
                <ExternalLink className="size-4" />
                打开石墨原始文档
                <ArrowUpRight className="size-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setGraphiteEditing(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-600 hover:border-indigo-400 hover:text-indigo-700"
              >
                <ExternalLink className="size-4" />
                配置石墨原文入口
              </button>
            )}
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <Plus className="size-4" />
              新建迭代事项
            </button>
          </div>
        </div>

        {graphiteEditing && (
          <div className="mt-4 rounded-md border border-indigo-200 bg-indigo-50/70 p-3">
            <label className="text-xs font-semibold text-indigo-900" htmlFor="graphite-url">
              石墨原文 URL（仅保存在当前浏览器；评测环境请使用任务方提供的非私人示例地址）
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="graphite-url"
                value={graphiteDraft}
                onChange={event => setGraphiteDraft(event.target.value)}
                placeholder="https://example.feishu.cn/docs/... 或任务方配置的只读归档地址"
                className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <button type="button" onClick={saveGraphiteUrl} className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white">
                  保存入口
                </button>
                <button
                  type="button"
                  onClick={() => { setGraphiteEditing(false); setGraphiteDraft(graphiteUrl); setGraphiteMessage(""); }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  取消
                </button>
              </div>
            </div>
            {graphiteMessage && <p className="mt-2 text-xs text-indigo-800">{graphiteMessage}</p>}
          </div>
        )}
        {!graphiteEditing && graphiteMessage && <p className="mt-2 text-xs text-slate-600">{graphiteMessage}</p>}
      </header>

      {notice && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {corrupted && (
        <div className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <span>检测到本地迭代计划缓存损坏、版本不兼容或字段缺失，已临时展示七项初始化数据；修复保存前不会覆盖损坏原文。</span>
          <button type="button" onClick={restoreSeeds} className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold">
            恢复并覆盖为初始化示例
          </button>
        </div>
      )}
      {!storageAvailable && (
        <div role="alert" className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          浏览器 localStorage 不可用（隐私模式或配额受限）。页面可继续查看和编辑当前内存状态，但刷新后不会保留。
        </div>
      )}

      <section className="rounded-lg border border-line bg-panel/85 p-4">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(130px,1fr))_auto] lg:items-end">
          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600"><Search className="size-3.5" />关键词</span>
            <input
              value={filters.query}
              onChange={event => setFilters(current => ({ ...current, query: event.target.value }))}
              placeholder="搜索标题、说明、备注或版本"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <FilterSelect label="模块" value={filters.module} onChange={value => setFilters(current => ({ ...current, module: value }))} options={["all", ...ITERATION_MODULES]} allLabel="全部模块" />
          <FilterSelect label="优先级" value={filters.priority} onChange={value => setFilters(current => ({ ...current, priority: value }))} options={["all", ...ITERATION_PRIORITIES]} allLabel="全部优先级" />
          <FilterSelect label="状态" value={filters.status} onChange={value => setFilters(current => ({ ...current, status: value }))} options={["all", ...ITERATION_STATUSES]} allLabel="全部状态" />
          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600"><Filter className="size-3.5" />排序</span>
            <select
              value={sortKey}
              onChange={event => setSortKey(event.target.value as IterationSortKey)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="priority">优先级 + 最近更新</option>
              <option value="updatedDesc">更新时间：新到旧</option>
              <option value="updatedAsc">更新时间：旧到新</option>
            </select>
          </label>
          <label className="flex h-[38px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={filters.includeArchived}
              onChange={event => setFilters(current => ({ ...current, includeArchived: event.target.checked }))}
            />
            含归档
          </label>
        </div>
      </section>

      {visibleItems.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <p className="text-base font-semibold text-slate-800">当前筛选下没有迭代事项</p>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-500">
            可以放宽筛选条件，或新建事项。首次使用的七项需求可通过初始化数据恢复。
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button type="button" onClick={openCreate} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">新建事项</button>
            <button type="button" onClick={restoreSeeds} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm">恢复七项示例</button>
          </div>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-lg border border-line bg-panel/90 md:block">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-[26%] px-4 py-3">迭代项目</th>
                  <th className="w-[10%] px-3 py-3">模块</th>
                  <th className="w-[8%] px-3 py-3">优先级</th>
                  <th className="w-[12%] px-3 py-3">状态</th>
                  <th className="w-[18%] px-3 py-3">更新时间</th>
                  <th className="w-[26%] px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map(item => {
                  const expandedRow = expanded.has(item.id);
                  return (
                    <Fragment key={item.id}>
                      <tr className="border-t border-line align-top hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <button type="button" onClick={() => setViewing(item)} className="block text-left font-semibold text-slate-900 hover:text-indigo-700">
                            {displayIterationText(item.title)}
                          </button>
                          <p className={`mt-1 text-xs leading-5 text-slate-500 ${expandedRow ? "" : "line-clamp-2"}`}>
                            {displayIterationText(item.description || "暂无详细说明")}
                          </p>
                          <button type="button" onClick={() => toggleExpand(item.id)} className="mt-1 text-xs font-medium text-indigo-700">
                            {expandedRow ? "收起详情" : "展开详情"}
                          </button>
                        </td>
                        <td className="px-3 py-3 text-slate-700">{item.module}</td>
                        <td className="px-3 py-3"><PriorityBadge value={item.priority} /></td>
                        <td className="px-3 py-3"><StatusBadge value={item.status} archived={item.archived} /></td>
                        <td className="px-3 py-3 text-xs leading-5 text-slate-500">{formatTime(item.updatedAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <IconButton label="查看" onClick={() => setViewing(item)}><Search className="size-3.5" /></IconButton>
                            <IconButton label="编辑" onClick={() => openEdit(item)}><Pencil className="size-3.5" /></IconButton>
                            <IconButton label={item.archived ? "取消归档" : "归档"} onClick={() => toggleArchive(item)}>
                              {item.archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
                            </IconButton>
                            <IconButton label="删除" danger onClick={() => removeItem(item)}><Trash2 className="size-3.5" /></IconButton>
                          </div>
                        </td>
                      </tr>
                      {expandedRow && (
                        <tr className="border-t border-line bg-slate-50/60">
                          <td colSpan={6} className="px-5 py-4">
                            <ItemDetail item={item} onOpenChangelog={() => go("changelog")} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {visibleItems.map(item => (
              <article key={item.id} className="rounded-lg border border-line bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <button type="button" onClick={() => setViewing(item)} className="min-w-0 text-left">
                    <h3 className="text-sm font-bold leading-5 text-slate-900">{displayIterationText(item.title)}</h3>
                  </button>
                  <PriorityBadge value={item.priority} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>{item.module}</span>
                  <StatusBadge value={item.status} archived={item.archived} />
                </div>
                <p className={`mt-2 text-xs leading-5 text-slate-600 ${expanded.has(item.id) ? "" : "line-clamp-3"}`}>
                  {displayIterationText(item.description || "暂无详细说明")}
                </p>
                <button type="button" onClick={() => toggleExpand(item.id)} className="mt-1 text-xs font-semibold text-indigo-700">
                  {expanded.has(item.id) ? "收起" : "展开完整内容"}
                </button>
                {expanded.has(item.id) && <div className="mt-3"><ItemDetail item={item} onOpenChangelog={() => go("changelog")} /></div>}
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <button type="button" onClick={() => setViewing(item)} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs">查看</button>
                  <button type="button" onClick={() => openEdit(item)} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs">编辑</button>
                  <button type="button" onClick={() => toggleArchive(item)} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs">
                    {item.archived ? "取消归档" : "归档"}
                  </button>
                  <button type="button" onClick={() => removeItem(item)} className="rounded border border-rose-200 px-2.5 py-1.5 text-xs text-rose-700">删除</button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {editor && (
        <Modal title={editor.mode === "create" ? "新建迭代事项" : "编辑迭代事项"} onClose={closeEditor}>
          <form onSubmit={submitEditor} className="space-y-3">
            <Field label="迭代项目" required>
              <input className={inputClass} value={form.title} onChange={e => setForm(current => ({ ...current, title: e.target.value }))} maxLength={120} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="所属模块">
                <select className={inputClass} value={form.module} onChange={e => setForm(current => ({ ...current, module: e.target.value }))}>
                  {ITERATION_MODULES.map(module => <option key={module}>{module}</option>)}
                </select>
              </Field>
              <Field label="优先级">
                <select className={inputClass} value={form.priority} onChange={e => setForm(current => ({ ...current, priority: e.target.value as IterationPriority }))}>
                  {ITERATION_PRIORITIES.map(priority => <option key={priority}>{priority}</option>)}
                </select>
              </Field>
              <Field label="状态">
                <select className={inputClass} value={form.status} onChange={e => setForm(current => ({ ...current, status: e.target.value as IterationStatus }))}>
                  {ITERATION_STATUSES.map(status => <option key={status}>{status}</option>)}
                </select>
              </Field>
            </div>
            <Field label="详细说明">
              <textarea className={inputClass} rows={4} value={form.description} onChange={e => setForm(current => ({ ...current, description: e.target.value }))} />
            </Field>
            <Field label="备注">
              <textarea className={inputClass} rows={2} value={form.note} onChange={e => setForm(current => ({ ...current, note: e.target.value }))} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="可选外部原文链接">
                <input className={inputClass} value={form.externalUrl} onChange={e => setForm(current => ({ ...current, externalUrl: e.target.value }))} placeholder="https://..." />
              </Field>
              <Field label="关联版本记录（只读关联，不改 changelog）">
                <input className={inputClass} list="iteration-version-options" value={form.linkedVersion} onChange={e => setForm(current => ({ ...current, linkedVersion: e.target.value }))} placeholder="例如 1.2.0" />
                <datalist id="iteration-version-options">
                  {versionOptions.map(version => <option key={version} value={version} />)}
                </datalist>
              </Field>
            </div>
            {formError && <p role="alert" className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={closeEditor} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm">取消</button>
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
                <Save className="size-4" />确认保存
              </button>
            </div>
          </form>
        </Modal>
      )}

      {viewing && (
        <Modal title={displayIterationText(viewing.title)} onClose={() => setViewing(null)} wide>
          <ItemDetail item={viewing} onOpenChangelog={() => { setViewing(null); go("changelog"); }} />
          <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => toggleArchive(viewing)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              {viewing.archived ? "取消归档" : "归档"}
            </button>
            <button type="button" onClick={() => { openEdit(viewing); setViewing(null); }} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">编辑</button>
            {viewing.externalUrl && (
              <a href={viewing.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                <ExternalLink className="size-4" />原文
              </a>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

function FilterSelect(props: { label: string; value: string; onChange: (value: string) => void; options: string[]; allLabel: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-600">{props.label}</span>
      <select value={props.value} onChange={event => props.onChange(event.target.value)} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
        <option value="all">{props.allLabel}</option>
        {props.options.filter(option => option !== "all").map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-600">{label}{required && <span className="ml-0.5 text-rose-600">*</span>}</span>
      {children}
    </label>
  );
}

function IconButton({ children, label, onClick, danger }: { children: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex size-8 items-center justify-center rounded border ${danger ? "border-rose-200 text-rose-700 hover:bg-rose-50" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
    >
      {children}
    </button>
  );
}

function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 sm:items-center sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-xl bg-white p-5 shadow-xl sm:rounded-xl ${wide ? "sm:max-w-3xl" : "sm:max-w-2xl"}`}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="关闭弹窗" className="rounded-md border border-slate-200 px-2 py-1 text-sm text-slate-500">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ItemDetail({ item, onOpenChangelog }: { item: IterationItem; onOpenChangelog: () => void }) {
  const description = displayIterationText(item.description || "暂无");
  const note = displayIterationText(item.note);
  return (
    <div className="grid gap-4 text-sm md:grid-cols-[minmax(0,1fr)_240px]">
      <div className="space-y-3">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">详细说明</h4>
          <p className="mt-1 whitespace-pre-wrap leading-6 text-slate-700">{description}</p>
        </div>
        {note && (
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">备注</h4>
            <p className="mt-1 whitespace-pre-wrap leading-6 text-slate-700">{note}</p>
          </div>
        )}
        {item.externalUrl && (
          <a href={item.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline">
            <ExternalLink className="size-4" />在新标签打开外部原文
          </a>
        )}
      </div>
      <dl className="space-y-2 rounded-md bg-white p-3 text-xs leading-5 text-slate-600 md:border md:border-slate-200">
        <div><dt className="inline font-semibold">模块：</dt><dd className="inline">{item.module}</dd></div>
        <div><dt className="inline font-semibold">优先级：</dt><dd className="inline">{item.priority}</dd></div>
        <div><dt className="inline font-semibold">状态：</dt><dd className="inline">{item.status}{item.archived ? "（已归档）" : ""}</dd></div>
        <div><dt className="inline font-semibold">创建：</dt><dd className="inline">{formatTime(item.createdAt)}</dd></div>
        <div><dt className="inline font-semibold">更新：</dt><dd className="inline">{formatTime(item.updatedAt)}</dd></div>
        <div>
          <dt className="inline font-semibold">版本关联：</dt>
          <dd className="inline">
            {item.linkedVersion ? (
              <button type="button" onClick={onOpenChangelog} className="font-medium text-indigo-700 hover:underline">
                {item.linkedVersion}（查看自动 changelog）
              </button>
            ) : "未关联"}
          </dd>
        </div>
      </dl>
    </div>
  );
}
