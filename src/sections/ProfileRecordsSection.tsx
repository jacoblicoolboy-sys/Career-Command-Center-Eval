import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Download, LoaderCircle, Lock, Pencil, Plus, RefreshCw, Sparkles, Trash2, Upload, X } from "lucide-react";
import type { ProfileAttachment, ProfileItem, ProfileType } from "@contracts/profileLibrary";
import { PROFILE_FIELDS, PROFILE_TYPE_LABELS, emptyProfilePayload, metricsToText, profileFieldText, profileItemTitle, textToMetrics } from "@/lib/profileLibrary";

type ApiError = Error & { code?: string };
type Advice = { summary: string; advice: string[]; generatedAt: string };

async function request(path: string, options?: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const error = new Error(String(data.error || `请求失败（${response.status}）`)) as ApiError;
    error.code = String(data.code || "");
    throw error;
  }
  return data;
}

function requestId(): string {
  return `profile-${crypto.randomUUID()}`;
}

export default function ProfileRecordsSection({ type, onLocked }: { type: ProfileType; onLocked: () => void }) {
  const [items, setItems] = useState<ProfileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Record<string, unknown> | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [adviceLoading, setAdviceLoading] = useState(false);
  const requestSequence = useRef(0);
  const submissionId = useRef("");
  const editorRef = useRef<HTMLFormElement>(null);
  const fields = PROFILE_FIELDS[type];
  const sortedItems = useMemo(() => [...items].sort((left, right) => {
    if (type === "body") return String(right.payload.measuredAt || "").localeCompare(String(left.payload.measuredAt || ""));
    return right.updatedAt.localeCompare(left.updatedAt);
  }), [items, type]);

  const handleError = useCallback((reason: unknown) => {
    const apiError = reason as ApiError;
    if (apiError.code === "PROFILE_LOCKED" || apiError.code === "ACCOUNT_REQUIRED") onLocked();
    return apiError.message || "操作失败";
  }, [onLocked]);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    try {
      const data = await request(`/api/profile/items/${type}`);
      if (sequence !== requestSequence.current) return;
      setItems(Array.isArray(data.items) ? data.items as ProfileItem[] : []);
      setError("");
    } catch (reason) {
      if (sequence === requestSequence.current) setError(handleError(reason));
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [type, handleError]);

  useEffect(() => {
    setForm(null);
    setEditingId(null);
    setAdvice(null);
    setSelected(new Set());
    void load();
    return () => { requestSequence.current += 1; };
  }, [type, load]);

  const editorOpen = form !== null;
  useEffect(() => {
    if (!editorOpen || !editorRef.current) return;
    editorRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    editorRef.current.querySelector("input")?.focus({ preventScroll: true });
  }, [editingId, editorOpen]);

  function openCreate() {
    submissionId.current = requestId();
    setEditingId(null);
    setForm(emptyProfilePayload(type));
    setNotice("");
    setFile(null);
  }

  function openEdit(item: ProfileItem) {
    submissionId.current = requestId();
    setEditingId(item.id);
    setForm({ ...emptyProfilePayload(type), ...item.payload });
    setNotice("");
    setFile(null);
  }

  function payloadForSubmit(): Record<string, unknown> {
    if (!form) throw new Error("表单未打开");
    const payload: Record<string, unknown> = {};
    for (const field of fields) {
      const value = form[field.key];
      if (field.required && (value === "" || value === undefined || value === null)) throw new Error(`请填写${field.label}`);
      if (field.kind === "number") {
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) throw new Error(`${field.label}格式无效`);
        payload[field.key] = numeric;
      } else if (field.kind === "metrics") payload[field.key] = textToMetrics(String(value ?? ""));
      else payload[field.key] = String(value ?? "").trim();
    }
    return payload;
  }

  function upsert(item: ProfileItem) {
    setItems(current => {
      const exists = current.some(value => value.id === item.id);
      return exists ? current.map(value => value.id === item.id ? item : value) : [item, ...current];
    });
  }

  async function uploadAttachment(item: ProfileItem): Promise<void> {
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    const data = await request(`/api/profile/items/${item.type}/${item.id}/attachments`, { method: "POST", body });
    upsert({ ...item, attachments: [...(item.attachments || []), data.attachment as ProfileAttachment] });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice("");
    try {
      const payload = payloadForSubmit();
      const data = await request(editingId ? `/api/profile/items/${type}/${editingId}` : `/api/profile/items/${type}`, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { payload } : { payload, requestId: submissionId.current }),
      });
      const item = data.item as ProfileItem;
      upsert(item);
      let attachmentWarning = "";
      if (file) {
        try { await uploadAttachment(item); } catch (reason) { attachmentWarning = `资料已保存，但附件上传失败：${handleError(reason)}`; }
      }
      setForm(null);
      setEditingId(null);
      setFile(null);
      setNotice(attachmentWarning || "已保存到个人资料库");
      await load();
    } catch (reason) {
      setNotice(handleError(reason));
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: ProfileItem) {
    if (!window.confirm(`确认删除“${profileItemTitle(item)}”？关联附件也会删除，此操作不可撤销。`)) return;
    try {
      await request(`/api/profile/items/${item.type}/${item.id}`, { method: "DELETE" });
      setItems(current => current.filter(value => value.id !== item.id));
      setSelected(current => { const next = new Set(current); next.delete(item.id); return next; });
      setNotice("资料及关联附件已删除");
    } catch (reason) {
      setNotice(handleError(reason));
    }
  }

  async function download(attachment: ProfileAttachment) {
    try {
      const data = await request(`/api/profile/attachments/${attachment.id}/url`);
      const link = document.createElement("a");
      link.href = String(data.url);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.click();
    } catch (reason) {
      setNotice(handleError(reason));
    }
  }

  async function removeAttachment(attachment: ProfileAttachment) {
    if (!window.confirm(`确认删除附件“${attachment.name}”？`)) return;
    try {
      await request(`/api/profile/attachments/${attachment.id}`, { method: "DELETE" });
      setItems(current => current.map(item => ({ ...item, attachments: item.attachments?.filter(value => value.id !== attachment.id) })));
    } catch (reason) {
      setNotice(handleError(reason));
    }
  }

  async function getAdvice() {
    if (adviceLoading) return;
    const ids = [...selected];
    if (!ids.length) { setNotice(type === "body" ? "请先勾选一份或多份身体历史记录" : "请先勾选一份资料"); return; }
    setAdviceLoading(true);
    setAdvice(null);
    try {
      const data = await request("/api/profile/ai/advice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, itemIds: ids }),
      });
      setAdvice(data as unknown as Advice);
    } catch (reason) {
      setNotice(handleError(reason));
    } finally {
      setAdviceLoading(false);
    }
  }

  function toggleSelected(id: string) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <section aria-label={PROFILE_TYPE_LABELS[type]}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={openCreate} className="inline-flex cursor-pointer items-center gap-2 rounded-sm bg-live px-3 py-2 text-sm text-white"><Plus className="size-4" />新增{PROFILE_TYPE_LABELS[type]}</button>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-line px-3 py-2 text-sm text-dim disabled:opacity-50"><RefreshCw className="size-4" />刷新</button>
        <span className="text-xs text-dim">服务端加密保存 · 当前浏览器不存储资料正文</span>
      </div>
      {notice && <div role="status" className="mb-4 rounded-sm border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">{notice}</div>}
      {error && <div role="alert" className="mb-4 rounded-sm border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}

      {form && <form ref={editorRef} onSubmit={submit} className="mb-5 rounded-sm border border-live/30 bg-panel2 p-4">
        <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-slate-100">{editingId ? "编辑" : "新增"}{PROFILE_TYPE_LABELS[type]}</h3><button type="button" aria-label="关闭编辑" onClick={() => { setForm(null); setEditingId(null); setFile(null); }} className="cursor-pointer text-dim"><X className="size-4" /></button></div>
        <div className="grid gap-3 md:grid-cols-2">
          {fields.map(field => <label key={field.key} className={field.kind === "textarea" || field.kind === "metrics" ? "text-xs text-dim md:col-span-2" : "text-xs text-dim"}>{field.label}{field.required ? " *" : ""}
            {field.kind === "textarea" || field.kind === "metrics" ? <textarea required={field.required} rows={field.kind === "metrics" ? 4 : 3} value={field.kind === "metrics" ? metricsToText(form[field.key]) : String(form[field.key] ?? "")} onChange={event => setForm({ ...form, [field.key]: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /> : <input required={field.required} type={field.kind} step={field.kind === "number" ? "0.1" : undefined} value={String(form[field.key] ?? "")} onChange={event => setForm({ ...form, [field.key]: event.target.value })} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" />}
          </label>)}
        </div>
        <label className="mt-3 block text-xs text-dim">可选附件（PDF／PNG／JPG，最大 5MB）<input type="file" accept=".pdf,image/png,image/jpeg" onChange={event => setFile(event.target.files?.[0] || null)} className="mt-2 block w-full text-xs text-dim" /></label>
        <div className="mt-4 flex flex-wrap gap-2"><button type="submit" disabled={saving} className="inline-flex cursor-pointer items-center gap-2 rounded-sm bg-live px-4 py-2 text-sm text-white disabled:opacity-50">{saving && <LoaderCircle className="size-4 animate-spin" />}保存</button><button type="button" onClick={() => { setForm(null); setEditingId(null); setFile(null); }} className="cursor-pointer rounded-sm border border-line px-4 py-2 text-sm text-dim">取消</button></div>
      </form>}

      {type === "body" && items.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-sm border border-line bg-panel2 p-3"><span className="text-xs text-dim">已选择 {selected.size} 份历史记录</span><button type="button" disabled={adviceLoading} onClick={() => void getAdvice()} className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-live/40 px-3 py-1.5 text-xs text-live disabled:opacity-50"><Sparkles className="size-4" />获取所选历史 AI 建议</button></div>}
      {type !== "body" && items.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-sm border border-line bg-panel2 p-3"><span className="text-xs text-dim">勾选一份资料后才可请求 AI</span><button type="button" disabled={adviceLoading} onClick={() => void getAdvice()} className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-live/40 px-3 py-1.5 text-xs text-live disabled:opacity-50"><Sparkles className="size-4" />获取 AI 建议</button></div>}
      {adviceLoading && <div className="mb-4 text-sm text-dim"><LoaderCircle className="mr-2 inline size-4 animate-spin" />正在仅使用所选资料生成建议…</div>}
      {advice && <div className="mb-4 rounded-sm border border-live/30 bg-live/5 p-4 text-sm"><div className="mb-2 text-xs text-dim">AI 建议，供参考 · {new Date(advice.generatedAt).toLocaleString("zh-CN")}</div><p className="text-slate-100">{advice.summary}</p><ul className="mt-2 list-disc pl-5 text-dim">{advice.advice.slice(0, 3).map((value, index) => <li key={index}>{value}</li>)}</ul>{type === "medical" && <p className="mt-2 text-xs text-warn">仅整理指标和关注项，不构成诊断；请咨询专业医生。</p>}</div>}

      {loading ? <div className="rounded-sm border border-line p-6 text-center text-sm text-dim"><LoaderCircle className="mr-2 inline size-4 animate-spin" />正在读取{PROFILE_TYPE_LABELS[type]}…</div> : sortedItems.length === 0 ? <div className="rounded-sm border border-dashed border-line p-8 text-center text-sm text-dim">暂无{PROFILE_TYPE_LABELS[type]}，点击上方按钮新增。</div> : <div className="space-y-3">
        {sortedItems.map(item => <article key={item.id} className="rounded-sm border border-line bg-panel2 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex items-start gap-2"><input aria-label={`选择 ${profileItemTitle(item)}`} type="checkbox" checked={selected.has(item.id)} onChange={() => toggleSelected(item.id)} className="mt-1 size-4" /><h3 className="break-words font-semibold text-slate-100">{profileItemTitle(item)}</h3></div><div className="mt-1 text-[11px] text-dim">更新于 {new Date(item.updatedAt).toLocaleString("zh-CN")}</div></div><div className="flex shrink-0 flex-wrap gap-1"><button type="button" aria-label={`编辑 ${profileItemTitle(item)}`} onClick={() => openEdit(item)} className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-line px-2 py-1.5 text-xs text-dim"><Pencil className="size-3.5" />编辑</button><button type="button" aria-label={`删除 ${profileItemTitle(item)}`} onClick={() => void remove(item)} className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-line px-2 py-1.5 text-xs text-crit"><Trash2 className="size-3.5" />删除</button></div></div>
          <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">{fields.map(field => <div key={field.key} className={field.kind === "textarea" || field.kind === "metrics" ? "sm:col-span-2" : ""}><dt className="text-xs text-dim">{field.label}</dt><dd className="whitespace-pre-wrap break-words text-slate-200">{profileFieldText(item, field.key)}</dd></div>)}</dl>
          {item.attachments && item.attachments.length > 0 && <div className="mt-3 border-t border-line pt-3"><div className="mb-2 text-xs text-dim">私有附件</div><div className="space-y-2">{item.attachments.map(attachment => <div key={attachment.id} className="flex flex-wrap items-center gap-2 text-xs"><span className="break-all text-slate-200">{attachment.name}</span><span className="text-dim">({Math.ceil(attachment.size / 1024)} KB)</span><button type="button" onClick={() => void download(attachment)} className="inline-flex cursor-pointer items-center gap-1 text-live"><Download className="size-3.5" />短时链接</button><button type="button" onClick={() => void removeAttachment(attachment)} className="cursor-pointer text-crit">删除附件</button></div>)}</div></div>}
        </article>)}
      </div>}
      <div className="mt-4 flex items-center gap-2 text-xs text-dim"><Lock className="size-3.5" /><Upload className="size-3.5" />附件仅在服务端鉴权后生成短时签名地址，不使用公开永久链接。</div>
    </section>
  );
}
