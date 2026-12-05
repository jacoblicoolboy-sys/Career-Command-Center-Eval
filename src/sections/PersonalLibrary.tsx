import { useCallback, useEffect, useMemo, useState } from "react";
import { BookUser, FileLock2, FolderLock, GraduationCap, HeartPulse, Car, FileText, Lock, LogOut, Sparkles, UploadCloud } from "lucide-react";
import ResumeLibrary from "./ResumeLibrary";
import type { GoFn } from "@/lib/navigation";

type Kind = "education" | "body" | "medical" | "vehicle" | "other";
type TabId = "resumes" | Kind;

type Attachment = { id: string; recordId: string; originalName: string; mimeType: string; size: number; createdAt: string };
type LibraryRecord = {
  id: string; kind: Kind; title: string; recordDate: string;
  payload: Record<string, string>; attachments: Attachment[]; createdAt: string; updatedAt: string;
};
type Status = { initialized: boolean; unlocked: boolean; locked: boolean; lockedUntil: string | null; storage?: string };

const TABS: Array<{ id: TabId; label: string; icon: typeof BookUser }> = [
  { id: "resumes", label: "简历库", icon: BookUser },
  { id: "education", label: "教育信息", icon: GraduationCap },
  { id: "body", label: "身体信息", icon: HeartPulse },
  { id: "medical", label: "体检报告", icon: FileText },
  { id: "vehicle", label: "车辆信息", icon: Car },
  { id: "other", label: "其他资料", icon: FolderLock },
];

const FIELD_CONFIG: Record<Kind, Array<{ key: string; label: string; type?: string; textarea?: boolean; placeholder?: string }>> = {
  education: [
    { key: "school", label: "学校", placeholder: "学校名称" },
    { key: "major", label: "专业", placeholder: "专业" },
    { key: "degree", label: "学位", placeholder: "学士/硕士" },
    { key: "educationLevel", label: "学历", placeholder: "本科/研究生" },
    { key: "startDate", label: "开始时间", type: "month" },
    { key: "endDate", label: "结束时间", type: "month" },
    { key: "note", label: "备注", textarea: true },
  ],
  body: [
    { key: "heightCm", label: "身高(cm)", type: "number", placeholder: "175" },
    { key: "weightKg", label: "体重(kg)", type: "number", placeholder: "70" },
    { key: "measuredAt", label: "测量日期", type: "date" },
    { key: "note", label: "备注", textarea: true },
  ],
  medical: [
    { key: "reportName", label: "报告名称", placeholder: "年度体检报告" },
    { key: "examDate", label: "检查日期", type: "date" },
    { key: "organization", label: "检查机构", placeholder: "医院/体检机构" },
    { key: "note", label: "备注", textarea: true },
  ],
  vehicle: [
    { key: "model", label: "车辆名称/车型", placeholder: "品牌车型" },
    { key: "purchaseDate", label: "购置日期", type: "date" },
    { key: "insuranceDate", label: "保险日期", type: "date" },
    { key: "inspectionDate", label: "年检日期", type: "date" },
    { key: "note", label: "备注", textarea: true },
  ],
  other: [
    { key: "title", label: "标题", placeholder: "资料标题" },
    { key: "category", label: "自定义分类", placeholder: "证件/保单/其他" },
    { key: "body", label: "正文备注", textarea: true },
    { key: "note", label: "补充备注", textarea: true },
  ],
};

const EMPTY_FORM: Record<string, string> = {};

function formatDate(value?: string) {
  if (!value) return "未填日期";
  const d = new Date(value.length === 7 ? `${value}-01` : value);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("zh-CN") : value;
}

function formatSize(size: number) {
  return size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(size / 1024))}KB`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/personal-library${path}`, { credentials: "same-origin", ...init });
  const data = await res.json().catch(() => ({})) as T & { error?: string; code?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || `请求失败 (${res.status})`), { status: res.status, code: data.code });
  return data;
}

function AccessGate({ onUnlocked }: { onUnlocked: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const s = await request<Status>("/access/status");
    setStatus(s);
    if (s.unlocked) onUnlocked();
  }, [onUnlocked]);

  useEffect(() => { void refresh().catch(e => setError(e.message)); }, [refresh]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      if (!status?.initialized) {
        if (password.length < 8) throw new Error("密码至少 8 位");
        if (password !== confirm) throw new Error("两次密码不一致");
        await request("/access/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, confirm }) });
      } else {
        await request("/access/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      }
      setPassword(""); setConfirm(""); onUnlocked();
    } catch (e) {
      setError(e instanceof Error ? e.message : "验证失败");
      await refresh().catch(() => undefined);
    } finally { setBusy(false); }
  }

  if (!status) return <div className="panel-card p-8 text-center text-sm text-dim">正在检查个人资料库访问状态…</div>;
  if (status.unlocked) return null;

  return (
    <div className="mx-auto mt-10 max-w-md">
      <div className="panel-card p-6 md:p-8">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl border border-live/30 bg-live/10 text-live"><FileLock2 className="size-5" /></span>
          <div><h2 className="text-lg font-bold text-slate-100">个人资料库</h2><p className="text-xs text-dim">简历、教育、体检、车辆与其他私有资料均需解锁</p></div>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <label className="block"><span className="mb-1 block text-xs text-dim">访问密码</span>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" className="h-10 w-full rounded-md border border-line bg-panel2 px-3 text-sm text-slate-100 outline-none focus:border-live/70" placeholder={status.initialized ? "输入访问密码" : "首次设置至少 8 位密码"} />
          </label>
          {!status.initialized && <label className="block"><span className="mb-1 block text-xs text-dim">确认密码</span>
            <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" className="h-10 w-full rounded-md border border-line bg-panel2 px-3 text-sm text-slate-100 outline-none focus:border-live/70" placeholder="再次输入密码" />
          </label>}
          {status.lockedUntil && <div role="alert" className="rounded-md border border-crit/30 bg-crit/10 p-2 text-xs text-crit">错误次数过多，临时锁定至 {formatDate(status.lockedUntil)}</div>}
          {error && <div role="alert" className="rounded-md border border-crit/30 bg-crit/10 p-2 text-xs text-crit">{error}</div>}
          <button disabled={busy} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-live px-4 text-sm font-medium text-white disabled:opacity-50">
            <Lock className="size-4" />{busy ? "请稍候…" : status.initialized ? "解锁资料库" : "设置密码并进入"}
          </button>
          <p className="text-center text-[11px] leading-5 text-dim">密码仅以 bcrypt 哈希保存在服务端；解锁 Cookie 为 HttpOnly，15 分钟有效。忘记密码需通过主账号安全重置，不能在前端绕过。</p>
        </form>
      </div>
    </div>
  );
}

function RecordPanel({ kind }: { kind: Kind }) {
  const fields = FIELD_CONFIG[kind];
  const [records, setRecords] = useState<LibraryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Record<string, string>>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiResult, setAiResult] = useState<Record<string, unknown> | null>(null);
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const data = await request<{ records: LibraryRecord[] }>(`/records?kind=${kind}`); setRecords(data.records || []); }
    catch (e) { setError(e instanceof Error ? e.message : "加载失败"); }
    finally { setLoading(false); }
  }, [kind]);

  useEffect(() => { void load(); }, [load]);

  function resetForm() { setForm({}); setEditingId(null); }
  function startEdit(record: LibraryRecord) { setEditingId(record.id); setForm({ ...record.payload }); window.scrollTo({ top: 0, behavior: "smooth" }); }

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (editingId) await request(`/records/${editingId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, fields: form }) });
      else await request("/records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, fields: form }) });
      resetForm(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败"); }
    finally { setBusy(false); }
  }

  async function remove(record: LibraryRecord) {
    if (!window.confirm(`确认删除「${record.title}」？附件会一并删除，此操作不可在前端撤销。`)) return;
    try { await request(`/records/${record.id}`, { method: "DELETE" }); await load(); }
    catch (e) { window.alert(e instanceof Error ? e.message : "删除失败"); }
  }

  async function uploadAttachment(record: LibraryRecord, file: File) {
    const body = new FormData(); body.set("recordId", record.id); body.set("file", file);
    try { await request("/attachments", { method: "POST", body }); await load(); }
    catch (e) { window.alert(e instanceof Error ? e.message : "附件上传失败"); }
  }

  async function aiSuggest(record: LibraryRecord, allHistory = false) {
    setAiBusyId(record.id + (allHistory ? "-history" : "")); setAiResult(null);
    try {
      const payload = allHistory ? { kind, includeHistory: true } : { kind, recordIds: [record.id] };
      const data = await request<{ result: Record<string, unknown> }>("/ai-suggest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      setAiResult(data.result);
    } catch (e) { setError(e instanceof Error ? e.message : "AI 建议失败"); }
    finally { setAiBusyId(null); }
  }

  const title = useMemo(() => TABS.find(t => t.id === kind)?.label || "资料", [kind]);

  return (
    <div className="space-y-4">
      <form data-testid="library-record-form" onSubmit={submit} className="panel-card space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-100">{editingId ? `编辑${title}` : `新增${title}`}</h3>
          {editingId && <button type="button" className="text-xs text-dim hover:text-slate-100" onClick={resetForm}>取消编辑</button>}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {fields.map(field => (
            <label key={field.key} className={field.textarea ? "md:col-span-2" : ""}>
              <span className="mb-1 block text-xs text-dim">{field.label}</span>
              {field.textarea ? (
                <textarea className="min-h-20 w-full rounded-md border border-line bg-panel2 px-3 py-2 text-sm text-slate-100 outline-none focus:border-live/70" value={form[field.key] || ""} placeholder={field.placeholder} onChange={e => setForm(v => ({ ...v, [field.key]: e.target.value }))} />
              ) : (
                <input type={field.type || "text"} className="h-10 w-full rounded-md border border-line bg-panel2 px-3 text-sm text-slate-100 outline-none focus:border-live/70" value={form[field.key] || ""} placeholder={field.placeholder} onChange={e => setForm(v => ({ ...v, [field.key]: e.target.value }))} />
              )}
            </label>
          ))}
        </div>
        {error && <div role="alert" className="rounded-md border border-crit/30 bg-crit/10 p-2 text-xs text-crit">{error}</div>}
        <button type="submit" disabled={busy} className="inline-flex h-9 items-center rounded-md bg-live px-4 text-sm font-medium text-white disabled:opacity-50">{busy ? "保存中…" : editingId ? "保存修改" : "新增资料"}</button>
      </form>

      {kind === "body" && records.length > 1 && (
        <button type="button" disabled={aiBusyId !== null} onClick={() => aiSuggest(records[0], true)} className="inline-flex h-9 items-center gap-2 rounded-md border border-live/40 bg-live/10 px-3 text-xs text-live disabled:opacity-50">
          <Sparkles className="size-4" />{aiBusyId?.endsWith("-history") ? "分析中…" : "获取全部身体历史 AI 建议"}
        </button>
      )}

      {aiResult && <AiResult result={aiResult} onClose={() => setAiResult(null)} />}

      {loading ? <div className="panel-card p-8 text-center text-sm text-dim">正在加载{title}…</div> : records.length === 0 ? (
        <div className="panel-card p-8 text-center"><FolderLock className="mx-auto mb-3 size-8 text-dim" /><h4 className="text-sm font-semibold text-slate-200">暂无{title}</h4><p className="mx-auto mt-1 max-w-md text-xs leading-5 text-dim">可使用上方表单新增；附件、刷新恢复和删除均在服务端鉴权后执行。</p></div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {records.map(record => (
            <article key={record.id} className="panel-card space-y-3 p-4" data-testid="library-record" data-id={record.id}>
              <div className="flex items-start justify-between gap-3">
                <div><h4 className="text-sm font-semibold text-slate-100">{record.title}</h4><div className="mt-1 text-[11px] text-dim">{formatDate(record.recordDate)} · 更新于 {formatDate(record.updatedAt)}</div></div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" className="rounded px-2 py-1 text-xs text-dim hover:bg-panel2 hover:text-slate-100" onClick={() => startEdit(record)}>编辑</button>
                  <button type="button" className="rounded px-2 py-1 text-xs text-dim hover:bg-crit/10 hover:text-crit" onClick={() => remove(record)}>删除</button>
                </div>
              </div>
              <dl className="grid gap-2 text-xs md:grid-cols-2">
                {fields.filter(f => f.key !== "note" && f.key !== "body").map(f => record.payload[f.key] ? (
                  <div key={f.key}><dt className="text-dim">{f.label}</dt><dd className="mt-0.5 break-words text-slate-300">{record.payload[f.key]}</dd></div>
                ) : null)}
              </dl>
              {(record.payload.note || record.payload.body) && <p className="whitespace-pre-wrap rounded-md border border-line bg-panel2 p-2 text-xs leading-5 text-slate-300">{record.payload.body || record.payload.note}</p>}
              <AttachmentList record={record} onUpload={uploadAttachment} />
              <button type="button" disabled={aiBusyId !== null} onClick={() => aiSuggest(record)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-live/40 bg-live/10 px-3 text-xs text-live disabled:opacity-50">
                <Sparkles className="size-3.5" />{aiBusyId === record.id ? "AI 整理中…" : "获取 AI 建议"}
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function AttachmentList({ record, onUpload }: { record: LibraryRecord; onUpload: (record: LibraryRecord, file: File) => void }) {
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-line bg-panel2 px-3 text-xs text-slate-200 hover:border-live/50">
        <UploadCloud className="size-3.5" />上传 PDF/图片
        <input type="file" className="hidden" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={e => { const f = e.target.files?.[0]; if (f) onUpload(record, f); e.currentTarget.value = ""; }} />
      </label>
      {record.attachments.length > 0 && <ul className="space-y-1">{record.attachments.map(a => (
        <li key={a.id} className="flex flex-wrap items-center gap-2 text-xs">
          <a className="min-w-0 flex-1 truncate text-live hover:underline" href={`/api/personal-library/attachments/${a.id}/download`}>{a.originalName}</a>
          <span className="text-dim">{formatSize(a.size)}</span>
        </li>
      ))}</ul>}
    </div>
  );
}

function AiResult({ result, onClose }: { result: Record<string, unknown>; onClose: () => void }) {
  const summary = String(result.summary || "");
  const focus = Array.isArray(result.focus) ? result.focus.map(String) : [];
  const suggestions = Array.isArray(result.suggestions) ? result.suggestions.map(String) : [];
  return (
    <div className="panel-card space-y-2 border-live/30 p-4" data-testid="library-ai-result">
      <div className="flex items-center justify-between"><h4 className="flex items-center gap-2 text-sm font-semibold text-live"><Sparkles className="size-4" />AI 建议（仅供参考）</h4><button type="button" className="text-xs text-dim hover:text-slate-100" onClick={onClose}>关闭</button></div>
      {summary && <p className="text-sm leading-6 text-slate-200">{summary}</p>}
      {focus.length > 0 && <ul className="list-disc pl-5 text-xs leading-6 text-slate-300">{focus.map(x => <li key={x}>{x}</li>)}</ul>}
      {suggestions.length > 0 && <ol className="list-decimal pl-5 text-xs leading-6 text-slate-300">{suggestions.map(x => <li key={x}>{x}</li>)}</ol>}
      {Boolean(result.disclaimer) && <p className="text-[11px] leading-5 text-dim">{String(result.disclaimer)}</p>}
    </div>
  );
}

export default function PersonalLibrary({ go }: { go: GoFn }) {
  const [unlocked, setUnlocked] = useState(false);
  const [tab, setTab] = useState<TabId>("resumes");
  const [lockBusy, setLockBusy] = useState(false);

  async function lock() {
    setLockBusy(true);
    try { await request("/access/lock", { method: "POST" }); } finally { setUnlocked(false); setLockBusy(false); }
  }

  if (!unlocked) return <AccessGate onUnlocked={() => setUnlocked(true)} />;

  return (
    <div className="space-y-5">
      <div className="panel-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <div className="label-tech mb-1">PERSONAL LIBRARY</div>
          <h2 className="text-xl font-bold text-slate-100">个人资料库</h2>
          <p className="mt-1 text-xs leading-5 text-dim">简历库为默认子板块；教育、身体、体检、车辆和其他资料按分类加密保存，附件经服务端鉴权下载。</p>
        </div>
        <button type="button" onClick={lock} disabled={lockBusy} className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-panel2 px-3 text-xs text-slate-200 hover:border-crit/50 hover:text-crit disabled:opacity-50"><LogOut className="size-4" />主动锁定</button>
      </div>

      <div role="tablist" aria-label="个人资料库子板块" className="flex gap-2 overflow-x-auto pb-1">
        {TABS.map(item => {
          const Icon = item.icon;
          const active = tab === item.id;
          return <button key={item.id} role="tab" aria-selected={active} type="button" onClick={() => setTab(item.id)} className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-md border px-3 text-sm transition ${active ? "border-live/50 bg-live/15 text-live" : "border-line bg-panel text-dim hover:text-slate-100"}`}><Icon className="size-4" />{item.label}</button>;
        })}
      </div>

      {tab === "resumes" ? <ResumeLibrary go={go} /> : <RecordPanel key={tab} kind={tab} />}
    </div>
  );
}
