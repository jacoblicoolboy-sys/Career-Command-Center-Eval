import { useCallback, useEffect, useState } from "react";
import { BookOpenCheck, Car, FileHeart, GraduationCap, HeartPulse, LibraryBig, LockKeyhole, Plus, RefreshCw, Sparkles, Trash2, Pencil, Upload, FileText, X } from "lucide-react";
import ResumeLibrary from "@/sections/ResumeLibrary";
import type { GoFn } from "@/lib/navigation";

type TabId = "resume" | "education" | "body" | "checkup" | "vehicle" | "other";
type Category = Exclude<TabId, "resume">;

interface LibraryAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  storageKey: string;
  uploadedAt: string;
}

interface LibraryRecord {
  id: string;
  category: Category;
  title: string;
  fields: Record<string, string>;
  attachments: LibraryAttachment[];
  createdAt: string;
  updatedAt: string;
}

interface FieldDef {
  name: string;
  label: string;
  type?: "text" | "date" | "month" | "number" | "textarea";
  placeholder?: string;
}

const TABS: Array<{ id: TabId; label: string; icon: typeof GraduationCap }> = [
  { id: "resume", label: "简历库", icon: BookOpenCheck },
  { id: "education", label: "教育信息", icon: GraduationCap },
  { id: "body", label: "身体信息", icon: HeartPulse },
  { id: "checkup", label: "体检报告", icon: FileHeart },
  { id: "vehicle", label: "车辆信息", icon: Car },
  { id: "other", label: "其他资料", icon: LibraryBig },
];

const FIELDS: Record<Category, FieldDef[]> = {
  education: [
    { name: "school", label: "学校", placeholder: "示例大学" },
    { name: "major", label: "专业", placeholder: "软件工程" },
    { name: "degree", label: "学位", placeholder: "学士 / 硕士" },
    { name: "educationLevel", label: "学历", placeholder: "本科 / 研究生" },
    { name: "startDate", label: "开始时间", type: "month" },
    { name: "endDate", label: "结束时间", type: "month" },
    { name: "note", label: "备注", type: "textarea" },
  ],
  body: [
    { name: "heightCm", label: "身高（cm）", type: "number", placeholder: "172" },
    { name: "weightKg", label: "体重（kg）", type: "number", placeholder: "68" },
    { name: "measuredAt", label: "测量日期", type: "date" },
    { name: "note", label: "备注", type: "textarea", placeholder: "当日状态、围度或医生建议" },
  ],
  checkup: [
    { name: "checkDate", label: "检查日期", type: "date" },
    { name: "institution", label: "体检机构", placeholder: "示例体检中心" },
    { name: "note", label: "备注", type: "textarea", placeholder: "指标变化、复查项或医生建议" },
  ],
  vehicle: [
    { name: "purchaseDate", label: "购置日期", type: "date" },
    { name: "insuranceDate", label: "保险到期日期", type: "date" },
    { name: "inspectionDate", label: "年检日期", type: "date" },
    { name: "plateNote", label: "车牌/车辆备注", placeholder: "仅保存必要信息" },
    { name: "note", label: "备注", type: "textarea" },
  ],
  other: [
    { name: "customClassification", label: "自定义分类", placeholder: "证书、保单、证件扫描件等" },
    { name: "content", label: "正文备注", type: "textarea" },
  ],
};

const TITLE_LABEL: Record<Category, string> = {
  education: "教育标题",
  body: "记录标题",
  checkup: "报告名称",
  vehicle: "车辆名称/车型",
  other: "资料标题",
};

function initialTab(): TabId {
  if (typeof window === "undefined") return "resume";
  const hash = window.location.hash || "";
  const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
  const tab = new URLSearchParams(query).get("tab");
  return TABS.some((item) => item.id === tab) ? (tab as TabId) : "resume";
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/library${path}`, {
    credentials: "same-origin",
    ...init,
    headers: init?.body instanceof FormData ? init.headers : { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

function ShellTabs({ tab, onChange }: { tab: TabId; onChange: (tab: TabId) => void }) {
  return (
    <div className="mb-5 flex gap-2 overflow-x-auto rounded-xl border border-line bg-panel p-2" role="tablist" aria-label="个人资料库子板块">
      {TABS.map((item) => {
        const Icon = item.icon;
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex min-w-max items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition ${active ? "bg-cyan-600 text-white" : "text-slate-300 hover:bg-panel2"}`}
          >
            <Icon className="size-4" />
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function LibraryGate({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      const session = await apiJson<{ configured: boolean; unlocked: boolean }>("/auth/session");
      setConfigured(session.configured);
      setUnlocked(session.unlocked);
    } catch (err) {
      setError(err instanceof Error ? err.message : "资料库状态读取失败");
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!configured && password !== confirmPassword) {
      setError("两次输入的密码不一致");
      return;
    }
    if (password.length < 8) {
      setError("访问密码至少需要 8 位");
      return;
    }
    setBusy(true);
    try {
      await apiJson(configured ? "/auth/unlock" : "/auth/setup", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setPassword("");
      setConfirmPassword("");
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "验证失败");
    } finally {
      setBusy(false);
    }
  }

  async function lock() {
    await apiJson("/auth/lock", { method: "POST" }).catch(() => undefined);
    setConfigured(true);
    setUnlocked(false);
    setPassword("");
    setConfirmPassword("");
    setError("");
  }

  if (checking) {
    return <div className="panel-card mx-auto mt-16 max-w-md p-8 text-center text-sm text-dim">正在检查个人资料库访问状态…</div>;
  }

  if (!unlocked) {
    return (
      <div className="mx-auto flex min-h-[70dvh] max-w-md items-center px-4 py-10">
        <form onSubmit={submit} className="panel-card w-full p-6 md:p-8">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-cyan-500/15 text-cyan-300"><LockKeyhole className="size-5" /></span>
            <div>
              <h2 className="text-xl font-bold text-slate-100">{configured ? "解锁个人资料库" : "首次设置资料库密码"}</h2>
              <p className="mt-1 text-xs leading-5 text-dim">简历库、教育、体检、车辆和其他资料均受独立访问密码保护。密码仅以 bcrypt 哈希保存在服务端。</p>
            </div>
          </div>
          <label className="mb-4 block text-xs font-medium text-dim">
            访问密码
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5 w-full rounded-md border border-line bg-panel2 px-3 py-2.5 text-sm text-slate-100" placeholder="至少 8 位" />
          </label>
          {!configured && (
            <label className="mb-4 block text-xs font-medium text-dim">
              确认密码
              <input type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="mt-1.5 w-full rounded-md border border-line bg-panel2 px-3 py-2.5 text-sm text-slate-100" />
            </label>
          )}
          {error && <div role="alert" className="mb-4 rounded-md border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}
          <button type="submit" disabled={busy} className="w-full rounded-md bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-60">{busy ? "请稍候…" : configured ? "解锁" : "设置并进入"}</button>
          <p className="mt-4 text-center text-[11px] leading-5 text-dim">解锁会话 15 分钟有效；连续输错将临时限流。密码不会写入 localStorage、URL 或日志。</p>
        </form>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex justify-end">
        <button type="button" aria-label="立即锁定资料库" onClick={lock} className="inline-flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/60">
          <LockKeyhole className="size-3.5" /> 立即锁定资料库
        </button>
      </div>
      {children}
    </div>
  );
}

function emptyForm(category: Category) {
  return { title: "", fields: Object.fromEntries(FIELDS[category].map((field) => [field.name, ""])) };
}

function LibraryManager({ category }: { category: Category }) {
  const [records, setRecords] = useState<LibraryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<LibraryRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(() => emptyForm(category));
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [advice, setAdvice] = useState("");
  const [adviceLoading, setAdviceLoading] = useState(false);

  const fieldDefs = FIELDS[category];

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiJson<{ records: LibraryRecord[] }>(`/records?category=${category}`);
      setRecords(data.records);
    } catch (err) {
      setError(err instanceof Error ? err.message : "资料加载失败");
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    setSelected(new Set());
    setAdvice("");
    setForm(emptyForm(category));
    setFormOpen(false);
    void load();
  }, [category, load]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm(category));
    setPendingFiles([]);
    setFormOpen(true);
  }

  function openEdit(record: LibraryRecord) {
    setEditing(record);
    setForm({ title: record.title, fields: Object.fromEntries(fieldDefs.map((field) => [field.name, record.fields[field.name] || ""])) });
    setPendingFiles([]);
    setFormOpen(true);
  }

  function updateField(name: string, value: string) {
    setForm((current) => ({ ...current, fields: { ...current.fields, [name]: value } }));
  }

  async function uploadPending(recordId: string) {
    for (const file of pendingFiles) {
      const body = new FormData();
      body.set("file", file);
      body.set("recordId", recordId);
      await apiJson("/attachments", { method: "POST", body });
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    setError("");
    try {
      const payload = { category, title: form.title.trim(), fields: form.fields };
      let recordId = editing?.id;
      if (editing) {
        await apiJson(`/records/${editing.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      } else {
        const created = await apiJson<{ record: LibraryRecord }>("/records", { method: "POST", body: JSON.stringify(payload) });
        recordId = created.record.id;
      }
      if (recordId && pendingFiles.length) await uploadPending(recordId);
      setFormOpen(false);
      setPendingFiles([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function remove(record: LibraryRecord) {
    if (!window.confirm(`确认删除“${record.title}”？该资料及其附件索引将同步删除。`)) return;
    try {
      await apiJson(`/records/${record.id}`, { method: "DELETE" });
      setSelected((current) => { const next = new Set(current); next.delete(record.id); return next; });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    }
  }

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function getAdvice() {
    if (!selected.size) return;
    setAdviceLoading(true);
    setAdvice("");
    try {
      const data = await apiJson<{ advice: string }>("/ai-advice", {
        method: "POST",
        body: JSON.stringify({ category, recordIds: [...selected].slice(0, 5) }),
      });
      setAdvice(data.advice);
    } catch (err) {
      setAdvice(`AI 建议生成失败：${err instanceof Error ? err.message : "请稍后重试"}。资料查看和编辑不受影响。`);
    } finally {
      setAdviceLoading(false);
    }
  }

  const summaryFields = (record: LibraryRecord) => fieldDefs.filter((field) => record.fields[field.name]).slice(0, 4);

  return (
    <section aria-label={`${category} 资料管理`}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={openCreate} className="inline-flex items-center gap-2 rounded-md bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500">
          <Plus className="size-4" /> 新增{TABS.find((tab) => tab.id === category)?.label}
        </button>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-sm text-slate-200 hover:border-cyan-400/60">
          <RefreshCw className="size-4" /> 刷新
        </button>
        <button type="button" onClick={getAdvice} disabled={!selected.size || adviceLoading} className="inline-flex items-center gap-2 rounded-md border border-violet-400/40 bg-violet-500/10 px-3 py-2 text-sm font-semibold text-violet-200 disabled:opacity-50">
          <Sparkles className="size-4" /> {adviceLoading ? "分析中…" : `获取 AI 建议（${selected.size}）`}
        </button>
      </div>

      {error && <div role="alert" className="mb-4 rounded-md border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}
      {advice && <div className="mb-4 rounded-xl border border-violet-400/30 bg-violet-500/10 p-4 text-sm leading-7 text-violet-50"><div className="mb-1 font-semibold">AI 建议（仅供整理与一般性参考，体检问题请咨询专业医生）</div><p className="whitespace-pre-wrap">{advice}</p></div>}

      {loading ? (
        <div className="panel-card p-10 text-center text-sm text-dim">正在加载资料…</div>
      ) : records.length === 0 ? (
        <div className="panel-card p-10 text-center text-sm leading-7 text-dim">
          <FileText className="mx-auto mb-3 size-8 opacity-60" />
          当前分类还没有资料。点击“新增”开始记录；刷新后会从服务端恢复。
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {records.map((record) => (
            <article key={record.id} className="panel-card flex min-w-0 flex-col gap-3 p-4">
              <div className="flex items-start gap-3">
                <input type="checkbox" aria-label={`选择 ${record.title}`} checked={selected.has(record.id)} onChange={() => toggleSelected(record.id)} className="mt-1 size-4" />
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-base font-semibold text-slate-100">{record.title}</h3>
                  <div className="mt-2 grid gap-1 text-xs leading-5 text-dim">
                    {summaryFields(record).map((field) => (
                      <div key={field.name} className="break-words"><span className="text-slate-400">{field.label}：</span>{record.fields[field.name]}</div>
                    ))}
                  </div>
                  {record.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {record.attachments.map((attachment) => (
                        <a key={attachment.id} href={`/api/library/attachments/${attachment.id}/download`} className="inline-flex items-center gap-1 rounded-full border border-line bg-panel2 px-2.5 py-1 text-[11px] text-cyan-300 hover:border-cyan-400/60">
                          <Upload className="size-3" /> {attachment.name}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-line/70 pt-3">
                <button type="button" onClick={() => openEdit(record)} className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400/60"><Pencil className="size-3.5" /> 编辑</button>
                <button type="button" onClick={() => void remove(record)} className="inline-flex items-center gap-1 rounded-md border border-red-400/30 px-2.5 py-1.5 text-xs text-red-300 hover:bg-red-500/10"><Trash2 className="size-3.5" /> 删除</button>
                <span className="ml-auto text-[11px] text-dim">更新 {new Date(record.updatedAt).toLocaleString("zh-CN", { hour12: false })}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 p-4">
          <form onSubmit={save} className="panel-card mx-auto my-6 w-full max-w-2xl p-5 md:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-100">{editing ? "编辑资料" : "新增资料"}</h3>
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-md border border-line p-1.5 text-slate-300" aria-label="关闭"><X className="size-4" /></button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-xs font-medium text-dim md:col-span-2">{TITLE_LABEL[category]}
                <input required value={form.title} onChange={(e) => setForm((current) => ({ ...current, title: e.target.value }))} className="mt-1.5 w-full rounded-md border border-line bg-panel2 px-3 py-2 text-sm text-slate-100" />
              </label>
              {fieldDefs.map((field) => (
                <label key={field.name} className={`text-xs font-medium text-dim ${field.type === "textarea" ? "md:col-span-2" : ""}`}>
                  {field.label}
                  {field.type === "textarea" ? (
                    <textarea rows={3} value={form.fields[field.name] || ""} placeholder={field.placeholder} onChange={(e) => updateField(field.name, e.target.value)} className="mt-1.5 w-full rounded-md border border-line bg-panel2 px-3 py-2 text-sm text-slate-100" />
                  ) : (
                    <input type={field.type || "text"} inputMode={field.type === "number" ? "decimal" : undefined} value={form.fields[field.name] || ""} placeholder={field.placeholder} onChange={(e) => updateField(field.name, e.target.value)} className="mt-1.5 w-full rounded-md border border-line bg-panel2 px-3 py-2 text-sm text-slate-100" />
                  )}
                </label>
              ))}
              <label className="text-xs font-medium text-dim md:col-span-2">附件（PDF / PNG / JPEG / WebP，单个 ≤10MB）
                <input type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => setPendingFiles([...(e.target.files || [])])} className="mt-1.5 block w-full text-sm text-slate-300" />
              </label>
              {editing?.attachments.length ? (
                <div className="md:col-span-2 flex flex-wrap gap-2">
                  {editing.attachments.map((attachment) => <a key={attachment.id} href={`/api/library/attachments/${attachment.id}/download`} className="rounded-full border border-line bg-panel2 px-2.5 py-1 text-[11px] text-cyan-300">{attachment.name}</a>)}
                </div>
              ) : null}
            </div>
            {error && <div className="mt-3 rounded-md border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-md border border-line px-4 py-2 text-sm text-slate-200">取消</button>
              <button type="submit" disabled={saving} className="rounded-md bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-60">{saving ? "保存中…" : "保存"}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

export default function PersonalLibrary({ go }: { go: GoFn }) {
  const [tab, setTab] = useState<TabId>(initialTab);
  useEffect(() => {
    const onHashChange = () => setTab(initialTab());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8">
      <div className="mb-5">
        <div className="label-tech mb-1 flex items-center gap-2"><LibraryBig className="size-4 text-cyan-300" /> PERSONAL LIBRARY</div>
        <h1 className="text-xl font-bold tracking-wide text-slate-100 md:text-2xl">个人资料库</h1>
        <p className="mt-1 text-sm text-dim">完整保留简历库能力，并集中管理教育、身体、体检、车辆和其他资料。</p>
      </div>
      <LibraryGate>
        <ShellTabs tab={tab} onChange={setTab} />
        {tab === "resume" ? <ResumeLibrary go={go} /> : <LibraryManager key={tab} category={tab} />}
      </LibraryGate>
    </div>
  );
}
