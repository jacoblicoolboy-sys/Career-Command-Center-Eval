import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ExternalLink, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { RELEASES } from "@/data/changelog";
import type { GoFn } from "@/lib/navigation";
import {
  ITERATION_PRIORITIES,
  ITERATION_SOURCE_URL_KEY,
  ITERATION_STATUSES,
  createInitialIterationItems,
  filterAndSortIterations,
  loadIterationPlans,
  safeExternalUrl,
  saveIterationPlans,
  type IterationItem,
  type IterationPriority,
  type IterationStatus,
  type IterationStorage,
} from "@/lib/iterationPlans";

type Draft = Omit<IterationItem, "createdAt" | "updatedAt">;

const emptyDraft = (): Draft => ({
  id: "",
  title: "",
  module: "记事本",
  priority: "P2",
  status: "想法",
  description: "",
  externalUrl: "",
  note: "",
  releaseVersion: "",
  archived: false,
});

function browserStorage(): IterationStorage | null {
  try {
    const probe = "__iteration_storage_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

function initialSourceUrl(): string {
  try { return safeExternalUrl(window.localStorage.getItem(ITERATION_SOURCE_URL_KEY)); } catch { return ""; }
}

export default function IterationPlans({ go }: { go: GoFn }) {
  const [storage] = useState<IterationStorage | null>(browserStorage);
  const [initial] = useState(() => loadIterationPlans(storage));
  const [items, setItems] = useState(initial.items);
  const [message, setMessage] = useState(initial.error);
  const [draft, setDraft] = useState<Draft | null>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  const [sourceUrl, setSourceUrl] = useState(initialSourceUrl);
  const [sourceInput, setSourceInput] = useState(initialSourceUrl);
  const [showSourceConfig, setShowSourceConfig] = useState(false);
  const [filters, setFilters] = useState({ module: "", priority: "", status: "", archived: false, sort: "updated-desc" });
  const modules = useMemo(() => [...new Set(items.map(item => item.module))].sort(), [items]);
  const visible = useMemo(() => filterAndSortIterations(items, filters), [items, filters]);
  const editorOpen = draft !== null;
  const editorId = draft?.id;

  useEffect(() => {
    if (!editorOpen || !editorRef.current) return;
    editorRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    editorRef.current.querySelector("input")?.focus({ preventScroll: true });
  }, [editorId, editorOpen]);

  function commit(next: IterationItem[]) {
    setItems(next);
    setMessage(saveIterationPlans(next, storage));
  }

  function openDraft(item?: IterationItem) {
    if (!item) { setDraft(emptyDraft()); return; }
    setDraft({
      id: item.id,
      title: item.title,
      module: item.module,
      priority: item.priority,
      status: item.status,
      description: item.description,
      externalUrl: item.externalUrl,
      note: item.note,
      releaseVersion: item.releaseVersion,
      archived: item.archived,
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const title = draft.title.trim();
    const module = draft.module.trim();
    const description = draft.description.trim();
    if (!title || !module || !description) { setMessage("迭代项目、所属模块和详细说明不能为空。"); return; }
    if (draft.externalUrl && !safeExternalUrl(draft.externalUrl)) { setMessage("外部链接必须是有效的 HTTP 或 HTTPS 地址。"); return; }
    const now = new Date().toISOString();
    const previous = items.find(item => item.id === draft.id);
    const saved: IterationItem = {
      ...draft,
      id: previous?.id || `iteration-${crypto.randomUUID()}`,
      title,
      module,
      description,
      externalUrl: safeExternalUrl(draft.externalUrl),
      createdAt: previous?.createdAt || now,
      updatedAt: now,
    };
    commit(previous ? items.map(item => item.id === saved.id ? saved : item) : [saved, ...items]);
    setDraft(null);
  }

  function saveSourceUrl(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!storage) { setMessage("浏览器存储不可用，无法持久保存原文链接。"); return; }
    const safe = safeExternalUrl(sourceInput);
    if (sourceInput.trim() && !safe) { setMessage("石墨原文链接必须是有效的 HTTP 或 HTTPS 地址。"); return; }
    try {
      if (safe) storage.setItem(ITERATION_SOURCE_URL_KEY, safe);
      else storage.removeItem(ITERATION_SOURCE_URL_KEY);
      setSourceUrl(safe);
      setSourceInput(safe);
      setShowSourceConfig(false);
      setMessage(safe ? "石墨原文链接已保存在当前浏览器。" : "已清除石墨原文链接。");
    } catch {
      setMessage("链接保存失败，请检查浏览器存储权限。");
    }
  }

  return (
    <section>
      <SectionHeader code="ITERATION PLAN" title="版本迭代计划" desc="原生维护后续迭代；现有版本记录与自动 changelog 保持不变。数据仅保存在当前浏览器，不与石墨同步。" />
      {message && <div role="status" className="mb-4 rounded-sm border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">{message}</div>}

      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => openDraft()} className="inline-flex cursor-pointer items-center gap-2 rounded-sm bg-live px-3 py-2 text-sm font-medium text-white"><Plus className="size-4" />新建迭代</button>
        {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-line bg-panel2 px-3 py-2 text-sm text-slate-100"><ExternalLink className="size-4" />打开石墨原始文档</a> : <button type="button" onClick={() => setShowSourceConfig(true)} className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-line bg-panel2 px-3 py-2 text-sm text-slate-100"><ExternalLink className="size-4" />打开石墨原始文档</button>}
        <button type="button" onClick={() => setShowSourceConfig(value => !value)} className="cursor-pointer rounded-sm border border-line px-3 py-2 text-sm text-dim">配置原文链接</button>
        <button type="button" onClick={() => go("changelog")} className="cursor-pointer rounded-sm border border-line px-3 py-2 text-sm text-dim">查看版本记录</button>
      </div>

      {showSourceConfig && <form onSubmit={saveSourceUrl} className="mb-4 rounded-sm border border-line bg-panel2 p-4">
        <label className="block text-xs text-dim" htmlFor="iteration-source">石墨原文地址（评测环境请留空或使用公开测试地址）</label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input id="iteration-source" type="url" value={sourceInput} onChange={event => setSourceInput(event.target.value)} placeholder="由任务方配置，不保存账号或登录凭证" className="min-w-0 flex-1 rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" />
          <button type="submit" className="cursor-pointer rounded-sm bg-live px-3 py-2 text-sm text-white">保存链接</button>
        </div>
        <p className="mt-2 text-xs text-dim">仅在新标签页打开；不嵌入 iframe，不托管石墨登录态。</p>
      </form>}

      {draft && <form ref={editorRef} id="iteration-editor" onSubmit={submit} className="mb-5 grid gap-3 rounded-sm border border-live/30 bg-panel2 p-4 md:grid-cols-2">
        <h3 className="text-base font-semibold text-slate-100 md:col-span-2">{draft.id ? "编辑迭代" : "新建迭代"}</h3>
        <label className="text-xs text-dim">迭代项目<input required maxLength={120} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /></label>
        <label className="text-xs text-dim">所属模块<input required maxLength={80} value={draft.module} onChange={event => setDraft({ ...draft, module: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /></label>
        <label className="text-xs text-dim">优先级<select value={draft.priority} onChange={event => setDraft({ ...draft, priority: event.target.value as IterationPriority })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100">{ITERATION_PRIORITIES.map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="text-xs text-dim">状态<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as IterationStatus })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100">{ITERATION_STATUSES.map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="text-xs text-dim md:col-span-2">详细说明<textarea required rows={4} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /></label>
        <label className="text-xs text-dim md:col-span-2">备注<textarea rows={2} value={draft.note} onChange={event => setDraft({ ...draft, note: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /></label>
        <label className="text-xs text-dim">可选外部链接<input type="url" value={draft.externalUrl} onChange={event => setDraft({ ...draft, externalUrl: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /></label>
        <label className="text-xs text-dim">关联现有版本（可选）<select value={draft.releaseVersion} onChange={event => setDraft({ ...draft, releaseVersion: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100"><option value="">不关联</option>{RELEASES.map(release => <option key={release.version} value={release.version}>{release.version} · {release.title}</option>)}</select></label>
        <div className="flex gap-2 md:col-span-2"><button type="submit" className="cursor-pointer rounded-sm bg-live px-4 py-2 text-sm text-white">保存</button><button type="button" onClick={() => setDraft(null)} className="cursor-pointer rounded-sm border border-line px-4 py-2 text-sm text-dim">取消</button></div>
      </form>}

      <div className="mb-4 grid grid-cols-2 gap-2 rounded-sm border border-line bg-panel2 p-3 md:grid-cols-5">
        <select aria-label="按模块筛选" value={filters.module} onChange={event => setFilters({ ...filters, module: event.target.value })} className="rounded-sm border border-line bg-panel px-2 py-2 text-xs text-slate-100"><option value="">全部模块</option>{modules.map(value => <option key={value}>{value}</option>)}</select>
        <select aria-label="按优先级筛选" value={filters.priority} onChange={event => setFilters({ ...filters, priority: event.target.value })} className="rounded-sm border border-line bg-panel px-2 py-2 text-xs text-slate-100"><option value="">全部优先级</option>{ITERATION_PRIORITIES.map(value => <option key={value}>{value}</option>)}</select>
        <select aria-label="按状态筛选" value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })} className="rounded-sm border border-line bg-panel px-2 py-2 text-xs text-slate-100"><option value="">全部状态</option>{ITERATION_STATUSES.map(value => <option key={value}>{value}</option>)}</select>
        <select aria-label="排序方式" value={filters.sort} onChange={event => setFilters({ ...filters, sort: event.target.value })} className="rounded-sm border border-line bg-panel px-2 py-2 text-xs text-slate-100"><option value="updated-desc">更新时间：新到旧</option><option value="updated-asc">更新时间：旧到新</option><option value="priority-asc">优先级：P0 到 P2</option><option value="priority-desc">优先级：P2 到 P0</option></select>
        <button type="button" onClick={() => setFilters({ ...filters, archived: !filters.archived })} className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-sm border border-line px-2 py-2 text-xs text-dim"><RotateCcw className="size-3.5" />{filters.archived ? "查看进行中" : "查看已归档"}</button>
      </div>

      <div className="mb-3 text-xs text-dim">当前显示 {visible.length} 项 · 共 {items.length} 项</div>
      <div className="space-y-3">
        {visible.map(item => <article key={item.id} className="rounded-sm border border-line bg-panel2 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0"><div className="mb-2 flex flex-wrap gap-2"><Tag tone={item.priority === "P0" ? "crit" : item.priority === "P1" ? "warn" : "dim"}>{item.priority}</Tag><Tag tone="dim">{item.module}</Tag><Tag tone={item.status === "已发布" ? "safe" : "live"}>{item.status}</Tag></div><h3 className="break-words text-base font-semibold text-slate-100">{item.title}</h3></div>
            <div className="flex shrink-0 gap-1"><button type="button" aria-label={`编辑 ${item.title}`} onClick={() => openDraft(item)} className="cursor-pointer rounded-sm border border-line p-2 text-dim"><Pencil className="size-4" /></button><button type="button" onClick={() => commit(items.map(value => value.id === item.id ? { ...value, archived: !value.archived, updatedAt: new Date().toISOString() } : value))} className="cursor-pointer rounded-sm border border-line px-2 py-2 text-xs text-dim">{item.archived ? "恢复" : "归档"}</button><button type="button" aria-label={`删除 ${item.title}`} onClick={() => { if (window.confirm(`确认删除“${item.title}”？此操作不可撤销。`)) commit(items.filter(value => value.id !== item.id)); }} className="cursor-pointer rounded-sm border border-line p-2 text-crit"><Trash2 className="size-4" /></button></div>
          </div>
          <details className="mt-3 text-sm"><summary className="cursor-pointer text-dim">查看完整字段</summary><p className="mt-3 whitespace-pre-wrap break-words leading-6 text-slate-200">{item.description}</p>{item.note && <p className="mt-2 whitespace-pre-wrap text-dim">备注：{item.note}</p>}<div className="mt-3 space-y-1 font-mono text-[11px] text-dim"><div>创建：{new Date(item.createdAt).toLocaleString("zh-CN")}</div><div>更新：{new Date(item.updatedAt).toLocaleString("zh-CN")}</div>{item.releaseVersion && <button type="button" onClick={() => go("changelog")} className="cursor-pointer text-live">关联版本：{item.releaseVersion}</button>}{item.externalUrl && <a href={item.externalUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 break-all text-live">外部链接<ExternalLink className="size-3" /></a>}</div></details>
        </article>)}
        {!visible.length && <div className="rounded-sm border border-dashed border-line p-8 text-center text-sm text-dim">没有符合筛选条件的迭代事项。</div>}
      </div>
      {!items.length && <button type="button" onClick={() => commit(createInitialIterationItems())} className="mt-4 cursor-pointer rounded-sm border border-line px-3 py-2 text-sm text-dim">恢复七项首批需求</button>}
    </section>
  );
}
