import { useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PROFILE_TYPE_DESCRIPTIONS,
  PROFILE_TYPE_LABELS,
  profileFieldLabel,
  type ProfileAiAdvice,
  type ProfileAttachment,
  type ProfileItem,
  type ProfileItemType,
} from "@contracts/profileLibrary";
import { cn } from "@/lib/utils";

type FieldDef = {
  key: string;
  label: string;
  kind: "text" | "date" | "number" | "textarea";
  required?: boolean;
  placeholder?: string;
};

const FIELDS: Record<ProfileItemType, FieldDef[]> = {
  education: [
    { key: "school", label: "学校", kind: "text", required: true },
    { key: "major", label: "专业", kind: "text" },
    { key: "degree", label: "学历／学位", kind: "text" },
    { key: "startDate", label: "开始时间", kind: "date" },
    { key: "endDate", label: "结束时间", kind: "date" },
    { key: "notes", label: "备注", kind: "textarea" },
  ],
  body: [
    { key: "measuredAt", label: "测量日期", kind: "date", required: true },
    { key: "heightCm", label: "身高（cm）", kind: "number", placeholder: "例如 175" },
    { key: "weightKg", label: "体重（kg）", kind: "number", placeholder: "例如 68.5" },
    { key: "notes", label: "备注", kind: "textarea" },
  ],
  checkup: [
    { key: "reportName", label: "报告名称", kind: "text", required: true },
    { key: "checkDate", label: "检查日期", kind: "date", required: true },
    { key: "institution", label: "检查机构", kind: "text" },
    { key: "notes", label: "备注", kind: "textarea" },
  ],
  vehicle: [
    { key: "vehicleName", label: "车辆名称／车型", kind: "text", required: true },
    { key: "purchaseDate", label: "购置日期", kind: "date" },
    { key: "insuranceDate", label: "保险日期", kind: "date" },
    { key: "inspectionDate", label: "年检日期", kind: "date" },
    { key: "notes", label: "备注", kind: "textarea" },
  ],
  other: [
    { key: "category", label: "自定义分类", kind: "text", required: true },
    { key: "body", label: "正文备注", kind: "textarea", required: true },
  ],
};

const HAS_ATTACHMENT: Record<ProfileItemType, boolean> = {
  education: true,
  body: false,
  checkup: true,
  vehicle: false,
  other: true,
};

function emptyForm(type: ProfileItemType): Record<string, string> {
  return Object.fromEntries(FIELDS[type].map((field) => [field.key, ""]));
}

function displayValue(item: ProfileItem, key: string): string {
  return String(item.data[key] || "").trim();
}

function formatSize(size: number): string {
  return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(2)} MB` : `${Math.ceil(size / 1024)} KB`;
}

export default function ProfileCategoryPanel({
  type,
  onAuthExpired,
}: {
  type: ProfileItemType;
  onAuthExpired: () => void;
}) {
  const [items, setItems] = useState<ProfileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState<Record<string, string>>(() => emptyForm(type));
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  const [selectedBody, setSelectedBody] = useState<Set<string>>(new Set());
  const [advice, setAdvice] = useState<Record<string, { loading: boolean; error: string; result: ProfileAiAdvice | null }>>({});
  const requestId = useRef(0);
  const fields = FIELDS[type];

  async function loadItems() {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/profile-library/items?type=${encodeURIComponent(type)}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => ({})) as { items?: ProfileItem[]; error?: string };
      if (response.status === 401 || response.status === 403) {
        onAuthExpired();
        throw new Error(payload.error || "资料库未解锁");
      }
      if (!response.ok) throw new Error(payload.error || "资料读取失败");
      if (id === requestId.current) {
        setItems(Array.isArray(payload.items) ? payload.items : []);
        setSelectedBody(new Set());
      }
    } catch (reason) {
      if (id === requestId.current) setError(reason instanceof Error ? reason.message : "资料读取失败");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    setForm(emptyForm(type));
    setFormOpen(false);
    setEditingId("");
    setSelectedBody(new Set());
    setAdvice({});
    void loadItems();
    return () => { requestId.current += 1; };
    // type 是唯一需要重新加载的条件；loadItems 通过 requestId 防止旧请求覆盖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  function openCreate() {
    setEditingId("");
    setForm(emptyForm(type));
    setFormErrors({});
    setFormError("");
    setFile(null);
    setFormOpen(true);
  }

  function openEdit(item: ProfileItem) {
    setEditingId(item.id);
    setForm({ ...emptyForm(type), ...item.data });
    setFormErrors({});
    setFormError("");
    setFile(null);
    setFormOpen(true);
  }

  async function uploadFile(itemId: string, selected: File): Promise<void> {
    setAttachmentError("");
    if (selected.size <= 0 || selected.size > 20 * 1024 * 1024) throw new Error("附件必须小于 20MB。");
    const formData = new FormData();
    formData.append("file", selected);
    const response = await fetch(`/api/profile-library/items/${encodeURIComponent(itemId)}/attachments`, {
      method: "POST", body: formData, credentials: "same-origin",
    });
    const payload = await response.json().catch(() => ({})) as { error?: string };
    if (response.status === 401 || response.status === 403) onAuthExpired();
    if (!response.ok) throw new Error(payload.error || "附件上传失败");
  }

  async function saveItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormErrors({});
    setFormError("");
    try {
      const url = editingId ? `/api/profile-library/items/${encodeURIComponent(editingId)}` : "/api/profile-library/items";
      const response = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, data: form }),
      });
      const payload = await response.json().catch(() => ({})) as { item?: ProfileItem; error?: string; errors?: Record<string, string> };
      if (response.status === 401 || response.status === 403) onAuthExpired();
      if (!response.ok || !payload.item) {
        if (payload.errors) setFormErrors(payload.errors);
        throw new Error(payload.error || "资料保存失败");
      }
      if (file) {
        try {
          await uploadFile(payload.item.id, file);
        } catch (reason) {
          setAttachmentError(reason instanceof Error ? reason.message : "附件上传失败；资料本体已保存。");
        }
      }
      setFile(null);
      setFormOpen(false);
      setEditingId("");
      await loadItems();
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "资料保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(item: ProfileItem) {
    if (!window.confirm(`确定删除「${item.title}」？关联附件也会删除，此操作不可撤销。`)) return;
    try {
      const response = await fetch(`/api/profile-library/items/${encodeURIComponent(item.id)}`, { method: "DELETE", credentials: "same-origin" });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (response.status === 401 || response.status === 403) onAuthExpired();
      if (!response.ok) throw new Error(payload.error || "删除失败");
      await loadItems();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "删除失败");
    }
  }

  async function openAttachment(attachment: ProfileAttachment, download: boolean) {
    setAttachmentError("");
    try {
      if (download) {
        const response = await fetch(`/api/profile-library/attachments/${encodeURIComponent(attachment.id)}/download`, { credentials: "same-origin" });
        if (response.status === 401 || response.status === 403) onAuthExpired();
        if (!response.ok) throw new Error((await response.json().catch(() => ({})) as { error?: string }).error || "附件下载失败");
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = attachment.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const response = await fetch(`/api/profile-library/attachments/${encodeURIComponent(attachment.id)}/url`, { credentials: "same-origin" });
        const payload = await response.json().catch(() => ({})) as { url?: string; error?: string };
        if (response.status === 401 || response.status === 403) onAuthExpired();
        if (!response.ok || !payload.url) throw new Error(payload.error || "附件预览地址获取失败");
        window.open(payload.url, "_blank", "noopener,noreferrer");
      }
    } catch (reason) {
      setAttachmentError(reason instanceof Error ? reason.message : "附件操作失败");
    }
  }

  async function requestAdvice(ids: string[], key: string) {
    if (ids.length === 0 || advice[key]?.loading) return;
    setAdvice(prev => ({ ...prev, [key]: { loading: true, error: "", result: null } }));
    try {
      const response = await fetch("/api/profile-library/ai/advice", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemIds: ids }),
      });
      const payload = await response.json().catch(() => ({})) as { advice?: ProfileAiAdvice; error?: string };
      if (response.status === 401 || response.status === 403) onAuthExpired();
      if (!response.ok || !payload.advice) throw new Error(payload.error || "AI 建议获取失败");
      setAdvice(prev => ({ ...prev, [key]: { loading: false, error: "", result: payload.advice as ProfileAiAdvice } }));
    } catch (reason) {
      setAdvice(prev => ({ ...prev, [key]: { loading: false, error: reason instanceof Error ? reason.message : "AI 建议获取失败", result: null } }));
    }
  }

  function toggleBody(id: string) {
    setSelectedBody(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const sortedItems = useMemo(() => {
    if (type !== "body") return items;
    return [...items].sort((a, b) => String(b.data.measuredAt || "").localeCompare(String(a.data.measuredAt || "")));
  }, [items, type]);

  const bodyAdvice = advice["body-group"];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-100">{PROFILE_TYPE_LABELS[type]}</h3>
          <p className="mt-1 text-sm text-dim">{PROFILE_TYPE_DESCRIPTIONS[type]}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadItems()} disabled={loading}>
            <RefreshCw className={cn("mr-1 size-3.5", loading && "animate-spin")} />刷新
          </Button>
          <Button size="sm" className="bg-live text-white hover:bg-live/90" onClick={openCreate}>
            <FilePlus2 className="mr-1 size-4" />新增{PROFILE_TYPE_LABELS[type]}
          </Button>
        </div>
      </div>

      {formOpen && (
        <section className="panel-card mb-4 p-4" aria-label={`${editingId ? "编辑" : "新增"}${PROFILE_TYPE_LABELS[type]}`}>
          <h4 className="mb-3 text-sm font-semibold text-slate-100">
            {editingId ? "编辑资料" : "新增资料"}
          </h4>
          {formError && <div className="mb-3 rounded-sm border border-crit/40 bg-crit/10 p-3 text-sm text-crit" role="alert">{formError}</div>}
          <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => void saveItem(event)}>
            {fields.map((field) => (
              <label key={field.key} className={cn("flex flex-col gap-1 text-xs text-dim", field.kind === "textarea" && "md:col-span-2")}>
                {field.label}{field.required ? " *" : ""}
                {field.kind === "textarea" ? (
                  <textarea
                    name={field.key}
                    className="min-h-20 rounded-sm border border-line bg-panel px-2 py-2 text-sm text-slate-200 outline-none focus:border-live"
                    value={form[field.key] || ""}
                    maxLength={3000}
                    onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
                    aria-invalid={Boolean(formErrors[field.key])}
                  />
                ) : (
                  <Input
                    name={field.key}
                    type={field.kind === "date" ? "date" : field.kind === "number" ? "number" : "text"}
                    value={form[field.key] || ""}
                    placeholder={field.placeholder}
                    min={field.kind === "number" ? "0" : undefined}
                    max={field.kind === "number" ? "500" : undefined}
                    step={field.kind === "number" ? "0.1" : undefined}
                    onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
                    aria-invalid={Boolean(formErrors[field.key])}
                  />
                )}
                {formErrors[field.key] && <span className="text-crit">{formErrors[field.key]}</span>}
              </label>
            ))}
            {HAS_ATTACHMENT[type] && (
              <label className="flex flex-col gap-1 text-xs text-dim md:col-span-2">
                可选附件（PDF／JPEG／PNG／WebP，最大 20MB）
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(event) => setFile(event.target.files?.[0] || null)}
                  className="rounded-sm border border-line bg-panel px-2 py-2 text-sm text-slate-200"
                />
                {file && <span className="text-safe">已选择：{file.name}</span>}
              </label>
            )}
            {attachmentError && <div className="text-sm text-warn md:col-span-2">{attachmentError}</div>}
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" size="sm" disabled={saving} className="bg-live text-white hover:bg-live/90">
                {saving ? "保存中…" : "保存资料"}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>取消</Button>
            </div>
          </form>
        </section>
      )}

      {attachmentError && !formOpen && <div className="mb-3 rounded-sm border border-warn/40 bg-warn/10 p-3 text-sm text-warn">{attachmentError}</div>}

      {type === "body" && sortedItems.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-line bg-panel/60 p-3">
          <span className="text-xs text-dim">选择身体历史记录（{selectedBody.size} 条）</span>
          <Button
            size="sm"
            variant="outline"
            disabled={selectedBody.size === 0 || bodyAdvice?.loading}
            onClick={() => void requestAdvice([...selectedBody], "body-group")}
          >
            <Sparkles className="mr-1 size-3.5" />{bodyAdvice?.loading ? "分析中…" : "获取所选记录 AI 建议"}
          </Button>
        </div>
      )}

      {bodyAdvice && (
        <AdviceBox
          loading={bodyAdvice.loading}
          error={bodyAdvice.error}
          result={bodyAdvice.result}
        />
      )}

      {loading ? (
        <div className="panel-card p-5 text-sm text-dim">正在读取{PROFILE_TYPE_LABELS[type]}…</div>
      ) : error ? (
        <div className="panel-card border-crit/40 bg-crit/10 p-5 text-sm text-crit" role="alert">
          {error}
          <button type="button" onClick={() => void loadItems()} className="ml-2 underline underline-offset-2">重试</button>
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="panel-card p-6 text-center text-sm text-dim">
          暂无{PROFILE_TYPE_LABELS[type]}记录。可以新增一条，刷新后仍会保留。
        </div>
      ) : (
        <div className="space-y-3">
          {sortedItems.map((item) => {
            const slot = advice[item.id];
            const isBody = type === "body";
            return (
              <article key={item.id} className="panel-card p-4">
                <div className="flex flex-wrap items-start gap-3">
                  {isBody && (
                    <input
                      type="checkbox"
                      checked={selectedBody.has(item.id)}
                      onChange={() => toggleBody(item.id)}
                      aria-label={`选择 ${item.title}`}
                      className="mt-1"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <h4 className="text-[15px] font-semibold text-slate-100">{item.title}</h4>
                    <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm text-dim sm:grid-cols-2">
                      {fields.map((field) => (
                        <div key={field.key} className="flex gap-1">
                          <dt className="shrink-0 text-dim">{profileFieldLabel(field.key)}：</dt>
                          <dd className="min-w-0 break-words text-slate-300">{displayValue(item, field.key) || "未填写"}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="mt-2 text-[11px] text-dim">更新于 {new Date(item.updatedAt).toLocaleString("zh-CN", { hour12: false })}</div>
                    {item.attachments.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {item.attachments.map((attachment) => (
                          <span key={attachment.id} className="inline-flex items-center gap-1 rounded-sm border border-line px-2 py-1 text-[11px] text-dim">
                            {attachment.fileName}（{formatSize(attachment.size)}）
                            <button type="button" onClick={() => void openAttachment(attachment, false)} className="text-live hover:underline">打开</button>
                            <button type="button" onClick={() => void openAttachment(attachment, true)} className="text-live hover:underline">下载</button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => openEdit(item)}>编辑</Button>
                    {!isBody && (
                      <Button size="sm" variant="outline" onClick={() => void requestAdvice([item.id], item.id)} disabled={slot?.loading}>
                        <Sparkles className="mr-1 size-3.5" />{slot?.loading ? "分析中…" : "获取 AI 建议"}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="border-crit/40 text-crit hover:bg-crit/10" onClick={() => void deleteItem(item)}>
                      <Trash2 className="mr-1 size-3.5" />删除
                    </Button>
                  </div>
                </div>
                {!isBody && slot && <AdviceBox loading={slot.loading} error={slot.error} result={slot.result} />}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdviceBox({ loading, error, result }: { loading: boolean; error: string; result: ProfileAiAdvice | null }) {
  if (loading) return <div className="mt-3 rounded-sm border border-live/30 bg-live/5 p-3 text-sm text-dim">正在分析所选资料…</div>;
  if (error) return <div className="mt-3 rounded-sm border border-crit/40 bg-crit/10 p-3 text-sm text-crit" role="alert">{error}</div>;
  if (!result) return null;
  return (
    <div className="mt-3 rounded-sm border border-live/30 bg-live/5 p-3 text-sm leading-6">
      <div className="font-medium text-slate-100">总结</div>
      <p className="text-slate-300">{result.summary}</p>
      {result.keyPoints.length > 0 && (
        <><div className="mt-2 font-medium text-slate-100">重点关注</div><ul className="list-disc pl-5 text-slate-300">{result.keyPoints.map((point) => <li key={point}>{point}</li>)}</ul></>
      )}
      {result.suggestions.length > 0 && (
        <><div className="mt-2 font-medium text-slate-100">一般性建议</div><ul className="list-disc pl-5 text-slate-300">{result.suggestions.map((point) => <li key={point}>{point}</li>)}</ul></>
      )}
      <p className="mt-2 text-[11px] text-warn">{result.disclaimer} · {result.model}</p>
      <div className="mt-1 flex gap-2 text-[11px] text-dim">
        <button type="button" className="text-live hover:underline" onClick={() => { navigator.clipboard?.writeText(result.summary).catch(() => undefined); }}>复制总结</button>
        <span>只读建议，不会改写资料。</span>
      </div>
    </div>
  );
}
