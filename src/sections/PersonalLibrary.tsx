import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookUser,
  Car,
  FolderLock,
  GraduationCap,
  HeartPulse,
  Lock,
  LockKeyhole,
  Plus,
  RefreshCw,
  Sparkles,
  Stethoscope,
  Trash2,
  Pencil,
  Paperclip,
  Download,
  X,
} from "lucide-react";
import ResumeLibrary from "./ResumeLibrary";
import { useHashRoute, type GoFn } from "@/lib/navigation";

type LibraryType = "education" | "body" | "medical" | "vehicle" | "other";
type TabId = "resume" | LibraryType;
type Attachment = { id: string; name: string; mimeType?: string; size?: number };
type LibraryRecord = {
  id: string;
  type: LibraryType;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  attachments?: Attachment[];
};

type FieldKind = "text" | "date" | "number" | "textarea";
type FieldConfig = { key: string; label: string; kind: FieldKind; required?: boolean; placeholder?: string };
type TypeConfig = { id: LibraryType; tab: string; title: string; empty: string; titleKey: string; fields: FieldConfig[] };

const TABS: Array<{ id: TabId; label: string; icon: typeof GraduationCap }> = [
  { id: "resume", label: "简历库", icon: BookUser },
  { id: "education", label: "教育信息", icon: GraduationCap },
  { id: "body", label: "身体信息", icon: HeartPulse },
  { id: "medical", label: "体检报告", icon: Stethoscope },
  { id: "vehicle", label: "车辆信息", icon: Car },
  { id: "other", label: "其他资料", icon: FolderLock },
];

const TYPE_CONFIGS: Record<LibraryType, TypeConfig> = {
  education: {
    id: "education", tab: "教育信息", title: "教育信息", empty: "还没有教育经历，可新增学校、专业、学历和起止时间。", titleKey: "school",
    fields: [
      { key: "school", label: "学校", kind: "text", required: true, placeholder: "例如：测试大学" },
      { key: "major", label: "专业", kind: "text" },
      { key: "degree", label: "学历/学位", kind: "text", placeholder: "本科 / 硕士 / 学士" },
      { key: "startDate", label: "开始时间", kind: "date" },
      { key: "endDate", label: "结束时间", kind: "date" },
      { key: "note", label: "备注", kind: "textarea" },
    ],
  },
  body: {
    id: "body", tab: "身体信息", title: "身体历史", empty: "还没有身体测量记录；可按日期保存多条身高、体重历史。", titleKey: "measuredAt",
    fields: [
      { key: "measuredAt", label: "测量日期", kind: "date", required: true },
      { key: "heightCm", label: "身高（cm）", kind: "number" },
      { key: "weightKg", label: "体重（kg）", kind: "number" },
      { key: "note", label: "备注", kind: "textarea", placeholder: "晨起、餐后或运动后等测量条件" },
    ],
  },
  medical: {
    id: "medical", tab: "体检报告", title: "体检报告", empty: "还没有体检报告；可登记报告信息并上传 PDF 或图片附件。", titleKey: "name",
    fields: [
      { key: "name", label: "报告名称", kind: "text", required: true, placeholder: "例如：年度体检报告" },
      { key: "examDate", label: "检查日期", kind: "date" },
      { key: "institution", label: "体检机构", kind: "text" },
      { key: "note", label: "备注/关注指标", kind: "textarea" },
    ],
  },
  vehicle: {
    id: "vehicle", tab: "车辆信息", title: "车辆信息", empty: "还没有车辆资料；可记录车型、购置、保险和年检日期。", titleKey: "name",
    fields: [
      { key: "name", label: "车辆名称/车型", kind: "text", required: true },
      { key: "purchaseDate", label: "购置日期", kind: "date" },
      { key: "insuranceDate", label: "保险到期日期", kind: "date" },
      { key: "inspectionDate", label: "年检日期", kind: "date" },
      { key: "note", label: "备注", kind: "textarea" },
    ],
  },
  other: {
    id: "other", tab: "其他资料", title: "其他资料", empty: "还没有其他资料；可按自定义分类保存标题、正文和附件。", titleKey: "title",
    fields: [
      { key: "title", label: "标题", kind: "text", required: true },
      { key: "category", label: "自定义分类", kind: "text", placeholder: "证件、保修、家庭资料等" },
      { key: "note", label: "正文备注", kind: "textarea" },
    ],
  },
};

function asString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

async function libraryFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const response = await fetch(`/api/library${path}`, {
    credentials: "same-origin",
    ...init,
    headers: isForm ? init.headers : { "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string }).error || `请求失败（${response.status}）`);
  return data as T;
}

function LockScreen({ configured, onUnlocked }: { configured: boolean; onUnlocked: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await libraryFetch(configured ? "/login" : "/setup", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      onUnlocked();
    } catch (e) {
      setError(e instanceof Error ? e.message : "验证失败");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto mt-8 max-w-md rounded-xl border border-emerald-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><FolderLock className="size-5" /></span>
        <div>
          <h2 className="text-lg font-bold text-slate-900">个人资料库</h2>
          <p className="text-xs leading-5 text-slate-500">简历、教育、健康、体检、车辆与其他附件均需独立访问验证。</p>
        </div>
      </div>
      <label className="mb-1 block text-xs font-semibold text-slate-600">{configured ? "输入资料库访问密码" : "首次使用：设置访问密码（至少 8 位）"}</label>
      <input
        type="password"
        value={password}
        autoComplete="current-password"
        onChange={e => setPassword(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") void submit(); }}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
      />
      {error && <p role="alert" className="mt-2 rounded bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      <button
        type="button"
        disabled={busy || password.length < 8}
        onClick={() => void submit()}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        {configured ? <LockKeyhole className="size-4" /> : <Lock className="size-4" />}
        {busy ? "验证中…" : configured ? "解锁资料库" : "设置并进入"}
      </button>
      <p className="mt-3 text-[11px] leading-5 text-slate-400">密码仅以 bcrypt 哈希保存在服务端；解锁会话 15 分钟有效，可随时主动锁定。</p>
    </div>
  );
}

function RecordEditor({ type, record, onClose, onSaved }: {
  type: LibraryType;
  record: LibraryRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const config = TYPE_CONFIGS[type];
  const [form, setForm] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of config.fields) initial[field.key] = record ? asString(record.data[field.key]) : "";
    return initial;
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploadMsg, setUploadMsg] = useState("");

  const save = async () => {
    setBusy(true);
    setError("");
    const missing = config.fields.find(f => f.required && !form[f.key]?.trim());
    if (missing) { setError(`请填写：${missing.label}`); setBusy(false); return; }
    try {
      if (record) {
        await libraryFetch(`/records/${record.id}`, { method: "PUT", body: JSON.stringify({ data: form }) });
      } else {
        await libraryFetch("/records", { method: "POST", body: JSON.stringify({ type, data: form }) });
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally { setBusy(false); }
  };

  const upload = async (file: File) => {
    if (!record) { setUploadMsg("请先保存记录，再上传附件。"); return; }
    const body = new FormData();
    body.set("recordId", record.id);
    body.set("file", file);
    setUploadMsg("上传中…");
    try {
      await libraryFetch("/attachments", { method: "POST", body });
      setUploadMsg("附件已上传，刷新后可下载。");
      onSaved();
    } catch (e) { setUploadMsg(e instanceof Error ? e.message : "上传失败"); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 sm:items-center sm:p-6" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={config.title} className="max-h-[92dvh] w-full overflow-y-auto rounded-t-xl bg-white p-5 shadow-xl sm:max-w-2xl sm:rounded-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">{record ? "编辑" : "新增"}{config.title}</h3>
          <button type="button" aria-label="关闭弹窗" onClick={onClose} className="rounded border border-slate-200 p-1.5 text-slate-500"><X className="size-4" /></button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {config.fields.map(field => (
            <label key={field.key} className={field.kind === "textarea" ? "sm:col-span-2" : ""}>
              <span className="mb-1 block text-xs font-semibold text-slate-600">{field.label}{field.required && <span className="text-rose-600"> *</span>}</span>
              {field.kind === "textarea" ? (
                <textarea rows={3} value={form[field.key]} placeholder={field.placeholder} onChange={e => setForm(v => ({ ...v, [field.key]: e.target.value }))} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              ) : (
                <input type={field.kind} value={form[field.key]} placeholder={field.placeholder} onChange={e => setForm(v => ({ ...v, [field.key]: e.target.value }))} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              )}
            </label>
          ))}
        </div>
        {record && (
          <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-600"><Paperclip className="size-4" />附件（PDF / 图片 / Word，≤10MB）</div>
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} className="text-xs" />
            {uploadMsg && <p className="mt-2 text-xs text-slate-500">{uploadMsg}</p>}
            <div className="mt-2 space-y-1">
              {(record.attachments || []).map(a => (
                <a key={a.id} href={`/api/library/attachments/${a.id}/download`} className="flex items-center gap-2 rounded bg-white px-2 py-1.5 text-xs text-emerald-800 ring-1 ring-slate-200">
                  <Download className="size-3.5" />{a.name}
                </a>
              ))}
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-3 rounded bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm">取消</button>
          <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "保存中…" : "保存"}</button>
        </div>
      </div>
    </div>
  );
}

function LibraryManager({ type }: { type: LibraryType }) {
  const config = TYPE_CONFIGS[type];
  const [records, setRecords] = useState<LibraryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<LibraryRecord | "new" | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [aiLoading, setAiLoading] = useState(false);
  const [suggestion, setSuggestion] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await libraryFetch<{ records: LibraryRecord[] }>(`/records?type=${type}`);
      setRecords(data.records);
    } catch (e) { setError(e instanceof Error ? e.message : "加载失败"); }
    finally { setLoading(false); }
  }, [type]);
  useEffect(() => { void load(); }, [load]);

  const remove = async (record: LibraryRecord) => {
    if (!window.confirm(`确认删除「${asString(record.data[config.titleKey]) || "该资料"}」？附件也会同步删除。`)) return;
    try { await libraryFetch(`/records/${record.id}`, { method: "DELETE" }); await load(); }
    catch (e) { window.alert(e instanceof Error ? e.message : "删除失败"); }
  };

  const toggle = (id: string) => setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const askAi = async () => {
    if (!selected.size) return;
    setAiLoading(true); setSuggestion("");
    try {
      const result = await libraryFetch<{ suggestion: string; disclaimer: string }>("/ai/suggest", {
        method: "POST", body: JSON.stringify({ type, recordIds: [...selected] }),
      });
      setSuggestion(`${result.suggestion}\n\n${result.disclaimer}`);
    } catch (e) { setSuggestion(`AI 暂不可用：${e instanceof Error ? e.message : "请求失败"}。资料查看和编辑不受影响。`); }
    finally { setAiLoading(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900">{config.title}</h3>
          <p className="text-xs text-slate-500">服务端加密保存；删除需二次确认，刷新后从服务端恢复。</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"><RefreshCw className="size-3.5" />刷新</button>
          <button type="button" onClick={() => setEditing("new")} className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"><Plus className="size-3.5" />新增</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/60 p-3">
        <Sparkles className="size-4 text-emerald-700" />
        <span className="text-xs text-emerald-900">勾选一条或一组历史记录后获取 AI 整理；不会发送整个资料库。</span>
        <button type="button" disabled={!selected.size || aiLoading} onClick={() => void askAi()} className="ml-auto rounded-md border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-50">{aiLoading ? "分析中…" : "获取 AI 建议"}</button>
      </div>
      {suggestion && <pre className="whitespace-pre-wrap rounded-lg border border-emerald-100 bg-white p-3 text-xs leading-6 text-slate-700">{suggestion}</pre>}

      {loading ? <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">加载中…</div> :
        error ? <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">加载失败：{error}<button onClick={() => void load()} className="ml-2 underline">重试</button></div> :
        records.length === 0 ? <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm leading-6 text-slate-500">{config.empty}</div> :
        <div className="grid gap-3 md:grid-cols-2">
          {records.map(record => (
            <article key={record.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <input type="checkbox" aria-label="选择用于 AI" checked={selected.has(record.id)} onChange={() => toggle(record.id)} className="mt-1" />
                <div className="min-w-0 flex-1">
                  <h4 className="break-words text-sm font-bold text-slate-900">{asString(record.data[config.titleKey]) || "未命名资料"}</h4>
                  <dl className="mt-2 space-y-1 text-xs leading-5 text-slate-600">
                    {config.fields.filter(f => f.key !== config.titleKey).map(f => {
                      const value = asString(record.data[f.key]);
                      return value ? <div key={f.key} className="flex gap-2"><dt className="shrink-0 text-slate-400">{f.label}：</dt><dd className="min-w-0 break-words">{value}</dd></div> : null;
                    })}
                  </dl>
                  {(record.attachments || []).length > 0 && <div className="mt-2 space-y-1">{record.attachments!.map(a => <a key={a.id} href={`/api/library/attachments/${a.id}/download`} className="flex items-center gap-1 text-xs text-emerald-800"><Paperclip className="size-3.5" />{a.name}</a>)}</div>}
                </div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" aria-label="编辑" onClick={() => setEditing(record)} className="rounded border border-slate-200 p-1.5 text-slate-600"><Pencil className="size-3.5" /></button>
                  <button type="button" aria-label="删除" onClick={() => void remove(record)} className="rounded border border-rose-200 p-1.5 text-rose-700"><Trash2 className="size-3.5" /></button>
                </div>
              </div>
            </article>
          ))}
        </div>}
      {editing && <RecordEditor type={type} record={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => void load()} />}
    </div>
  );
}

export default function PersonalLibrary({ go }: { go: GoFn }) {
  const { params } = useHashRoute();
  const tabParam = params.get("tab") as TabId | null;
  const [status, setStatus] = useState<{ loading: boolean; configured: boolean; unlocked: boolean }>({ loading: true, configured: false, unlocked: false });
  const [tab, setTab] = useState<TabId>(() => (TABS.some(t => t.id === tabParam) ? (tabParam as TabId) : "resume"));

  const refreshStatus = useCallback(async () => {
    try { const s = await libraryFetch<{ configured: boolean; unlocked: boolean }>("/status"); setStatus({ loading: false, ...s }); }
    catch { setStatus({ loading: false, configured: false, unlocked: false }); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void refreshStatus(); }, [refreshStatus]);
  // URL hash is an external navigation source; synchronizing the active tab is intentional.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (tabParam && TABS.some(t => t.id === tabParam)) setTab(tabParam as TabId); }, [tabParam]);

  const switchTab = (next: TabId) => {
    setTab(next);
    if (next === "resume") go("resumes");
    else go("resumes", { tab: next });
  };
  const lock = async () => { await libraryFetch("/lock", { method: "POST" }).catch(() => undefined); await refreshStatus(); };

  const tabs = useMemo(() => TABS, []);
  if (status.loading) return <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">正在检查资料库解锁状态…</div>;
  if (!status.unlocked) return <LockScreen configured={status.configured} onUnlocked={refreshStatus} />;

  return (
    <section className="space-y-5">
      <header className="rounded-xl border border-emerald-100 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"><FolderLock className="size-5" /></span>
              <h1 className="text-xl font-bold text-slate-900">个人资料库</h1>
            </div>
            <p className="mt-2 max-w-3xl text-xs leading-6 text-slate-500">简历库完整保留为默认子板块；教育、身体、体检、车辆和其他资料独立加密存储，附件使用服务端鉴权下载。</p>
          </div>
          <button type="button" onClick={() => void lock()} className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"><Lock className="size-3.5" />主动锁定</button>
        </div>
        <nav className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="个人资料库子板块">
          {tabs.map(item => {
            const Icon = item.icon;
            const active = tab === item.id;
            return <button key={item.id} type="button" data-library-tab={item.id} onClick={() => switchTab(item.id)} className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${active ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300"}`}><Icon className="size-3.5" />{item.label}</button>;
          })}
        </nav>
      </header>
      {tab === "resume" ? <ResumeLibrary go={go} /> : <LibraryManager type={tab as LibraryType} />}
    </section>
  );
}
