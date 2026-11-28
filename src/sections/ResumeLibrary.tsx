import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileImage,
  FileText,
  FileType2,
  FolderOpen,
  ArrowLeft,
  LoaderCircle,
  Search,
  ShieldCheck,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import PdfPreview from "@/components/PdfPreview";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RESUME_FILES, RESUME_FOLDER, type ResumeFile } from "@contracts/resumes";
import { cn } from "@/lib/utils";
import { getResumeProfile } from "@/data/resumeProfiles";
import { findJobById } from "@/lib/jobFixtures";
import { loadJobCache, loadReports } from "@/lib/careerFlowStore";
import type { SectionProps } from "./types";

type Filter = "all" | "pdf" | "word" | "image";
type PreviewState = { file: ResumeFile; url: string; error: string; loading: boolean };
type UploadStatus = "invalid" | "waiting" | "uploading" | "success" | "error";
type UploadTask = {
  tempId: string;
  name: string;
  size: number;
  status: UploadStatus;
  message: string;
};

const ALLOWED_UPLOAD_EXTENSIONS = ["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx"];
const MAX_UPLOAD_SIZE = 20 * 1024 * 1024;

const FILTERS: { id: Filter; name: string }[] = [
  { id: "all", name: "全部" },
  { id: "pdf", name: "PDF" },
  { id: "word", name: "Word" },
  { id: "image", name: "图片" },
];

function formatSize(size: number) {
  return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(2)} MB` : `${Math.ceil(size / 1024)} KB`;
}

function fileKind(file: ResumeFile) {
  if (file.kind === "pdf") return "PDF";
  if (["doc", "docx"].includes(file.kind)) return file.kind.toUpperCase();
  return file.kind.toUpperCase();
}

function matchesFilter(file: ResumeFile, filter: Filter) {
  if (filter === "all") return true;
  if (filter === "word") return ["doc", "docx"].includes(file.kind);
  if (filter === "image") return ["jpg", "jpeg", "png"].includes(file.kind);
  return file.kind === "pdf";
}

function canPreview(file: ResumeFile) {
  return file.kind === "pdf" || ["jpg", "jpeg", "png"].includes(file.kind);
}

function FileIcon({ file }: { file: ResumeFile }) {
  if (["jpg", "jpeg", "png"].includes(file.kind)) return <FileImage className="size-5" />;
  if (["doc", "docx"].includes(file.kind)) return <FileType2 className="size-5" />;
  return <FileText className="size-5" />;
}

export default function ResumeLibrary({ go, params }: SectionProps) {
  const initialCareerData = useState(() => ({
    jobs: loadJobCache(),
    reports: loadReports(),
  }))[0];
  const jobContextRequested = params.has("jobId");
  const jobId = params.get("jobId") || null;
  const [linkedJob] = useState(() =>
    findJobById(jobId, initialCareerData.jobs.items, initialCareerData.reports.items),
  );
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [matchError, setMatchError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<ResumeFile[]>([]);
  const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [listError, setListError] = useState("");
  const requestId = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepth = useRef(0);
  const fileMap = useRef(new Map<string, File>());

  useEffect(() => {
    let alive = true;
    fetch("/api/resumes/files")
      .then(async response => {
        const payload = await response.json().catch(() => ({})) as { files?: ResumeFile[]; error?: string };
        if (!response.ok) throw new Error(payload.error || "上传记录读取失败");
        if (alive) {
          setUploadedFiles(Array.isArray(payload.files) ? payload.files : []);
          setListError("");
        }
      })
      .catch(reason => {
        if (alive) setListError(reason instanceof Error ? reason.message : "上传记录暂时无法读取");
      });
    return () => { alive = false; };
  }, []);

  // 防止文件拖到上传区外时浏览器直接打开本地文件。
  useEffect(() => {
    const preventDefault = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", preventDefault);
    window.addEventListener("drop", preventDefault);
    return () => {
      window.removeEventListener("dragover", preventDefault);
      window.removeEventListener("drop", preventDefault);
    };
  }, []);

  const allFiles = useMemo(() => {
    const staticIds = new Set(RESUME_FILES.map(file => file.id));
    const uploaded = uploadedFiles.filter(file => !staticIds.has(file.id));
    return [...uploaded, ...RESUME_FILES];
  }, [uploadedFiles]);

  const filtered = useMemo(() => allFiles.filter(file =>
    matchesFilter(file, filter) && `${file.name} ${file.year}`.toLowerCase().includes(query.trim().toLowerCase()),
  ), [allFiles, filter, query]);
  const years = useMemo(() => [...new Set(filtered.map(file => file.year))].sort().reverse(), [filtered]);
  const totalSize = allFiles.reduce((sum, file) => sum + file.size, 0);

  function updateTask(tempId: string, patch: Partial<UploadTask>) {
    setUploadTasks(prev => prev.map(task => task.tempId === tempId ? { ...task, ...patch } : task));
  }

  function validateClientFile(file: File): string {
    const dot = file.name.lastIndexOf(".");
    const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
    if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
      return "不支持的格式：仅支持 PDF、DOC、DOCX、PPT、PPTX、XLS、XLSX。";
    }
    if (file.size <= 0) return "文件为空。";
    if (file.size > MAX_UPLOAD_SIZE) return "文件超过 20MB 上限。";
    return "";
  }

  async function uploadOne(tempId: string) {
    const file = fileMap.current.get(tempId);
    if (!file) {
      updateTask(tempId, { status: "error", message: "浏览器未保留文件对象，请重新选择。" });
      return;
    }
    updateTask(tempId, { status: "uploading", message: "正在上传到简历库…" });
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/resumes/upload", { method: "POST", body: form });
      const payload = await response.json().catch(() => ({})) as { file?: ResumeFile; error?: string };
      if (!response.ok || !payload.file) {
        throw new Error(payload.error || `上传失败（HTTP ${response.status}）`);
      }
      setUploadedFiles(prev => [payload.file as ResumeFile, ...prev.filter(item => item.id !== payload.file!.id)]);
      updateTask(tempId, { status: "success", message: "上传成功，已进入简历库列表。" });
      fileMap.current.delete(tempId);
    } catch (reason) {
      updateTask(tempId, {
        status: "error",
        message: reason instanceof Error ? reason.message : "上传失败，请稍后重试。",
      });
    }
  }

  function enqueueFiles(fileList: FileList | File[] | null) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const tasks: UploadTask[] = files.map(file => {
      const tempId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const error = validateClientFile(file);
      if (!error) fileMap.current.set(tempId, file);
      return {
        tempId,
        name: file.name,
        size: file.size,
        status: error ? "invalid" : "waiting",
        message: error || "等待上传",
      };
    });
    setUploadTasks(prev => [...tasks, ...prev]);
    tasks.filter(task => task.status === "waiting").forEach(task => {
      void uploadOne(task.tempId);
    });
  }

  function removeTask(tempId: string) {
    fileMap.current.delete(tempId);
    setUploadTasks(prev => prev.filter(task => task.tempId !== tempId));
  }

  async function openPreview(file: ResumeFile) {
    const id = ++requestId.current;
    setPreview({ file, url: "", error: "", loading: true });
    try {
      const response = await fetch(`/api/resumes/${file.id}/url`);
      const payload = await response.json().catch(() => ({})) as { url?: string; error?: string };
      if (!response.ok || !payload.url) throw new Error(payload.error || "原件预览暂时无法打开");
      if (requestId.current === id) setPreview({ file, url: payload.url, error: "", loading: false });
    } catch (reason) {
      if (requestId.current === id) {
        setPreview({ file, url: "", error: reason instanceof Error ? reason.message : "原件预览暂时无法打开", loading: false });
      }
    }
  }

  function closePreview() {
    requestId.current += 1;
    setPreview(null);
  }

  // 下载原件：改用 fetch 拿到 blob 后触发浏览器下载，失败时明确提示，
  // 替代原先 <a href> 直链（直链在存储未供给或 key 缺失时静默无反应）。
  async function downloadFile(file: ResumeFile) {
    try {
      const response = await fetch(`/api/resumes/${file.id}/download`);
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error || `下载失败（HTTP ${response.status}）`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "下载失败，请稍后重试";
      // 复用列表顶部的错误提示区域，避免再用原生 alert。
      setListError(`下载失败：${message}`);
      window.setTimeout(() => {
        setListError("");
      }, 6000);
    }
  }

  function backToJob() {
    const query = new URLSearchParams(params.get("return") || "");
    if (jobId) query.set("jobId", jobId);
    go("jobs", query);
  }

  function confirmResumeMatch() {
    if (!jobId || !linkedJob) {
      setMatchError("岗位关联无效或已不存在，请返回机会检索重新选择岗位。");
      return;
    }
    if (!selectedResumeId) {
      setMatchError("请先选择一份用于匹配的简历。");
      return;
    }
    if (!getResumeProfile(selectedResumeId)) {
      setMatchError("这份上传简历暂无结构化评测摘要，请选择 8 份评测简历之一；原件不会被修改。");
      return;
    }
    setMatchError("");
    go("careerCopilot", { jobId, resumeId: selectedResumeId });
  }

  const selectedResume = allFiles.find(file => file.id === selectedResumeId);

  return (
    <div>
      <SectionHeader
        code="ARCHIVE"
        title="简历库"
        desc="近几年简历原件集中归档。保留原始文件名、格式和目录，不做内容改写；后续如何整理由你决定。"
      />

      {jobContextRequested && (
        <section className="mb-5 rounded-lg border border-live/40 bg-live/10 p-4" aria-label="当前匹配岗位">
          {linkedJob ? (
            <>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-semibold tracking-wide text-live">正在为此岗位选择简历</p>
                  <h3 className="mt-1 break-all text-base font-bold text-slate-100">{linkedJob.company} · {linkedJob.title}</h3>
                  <p className="mt-1 break-all font-mono text-[11px] text-dim">jobId: {jobId}{linkedJob.source === "fixture" ? " · 本地评测 fixture" : ""}</p>
                  <p className="mt-2 text-xs leading-5 text-dim">可继续搜索、筛选、预览和下载原件。选择简历并确认后，将携带 jobId 与 resumeId 进入求职助手。</p>
                </div>
                <Button variant="outline" size="sm" onClick={backToJob} className="shrink-0"><ArrowLeft />返回岗位</Button>
              </div>
            </>
          ) : (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-crit">jobId 缺失或对应岗位不存在</p>
                <p className="mt-1 text-xs leading-5 text-dim">岗位可能已从本地缓存清除，或链接参数不完整。简历库原有功能仍可使用，请返回岗位重新选择。</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => go("jobs")}><ArrowLeft />返回机会检索</Button>
            </div>
          )}
        </section>
      )}
      {matchError && <div role="alert" className="mb-4 rounded-md border border-crit/30 bg-crit/10 px-3 py-2 text-sm text-crit">{matchError}</div>}

      <div className="panel-card mb-5 p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <FolderOpen className="size-9 shrink-0 text-live" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="break-all text-lg font-bold text-slate-100">{RESUME_FOLDER}</h3>
              <Tag tone="safe">原件已归档</Tag>
            </div>
            <p className="mt-2 text-sm text-dim">2021—2025 · {allFiles.length} 个文件 · 共 {formatSize(totalSize)}</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-safe">
            <ShieldCheck className="size-4" />原样保存 · 未做内容解析
          </div>
        </div>
      </div>

      <section className="panel-card mb-5 p-5 sm:p-6" aria-label="上传简历文件">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-100">上传新简历</h3>
            <p className="mt-1 text-sm text-dim">支持一次选择或拖入多个文件，逐个显示上传结果；成功后立即进入下方简历列表。</p>
          </div>
          <Tag tone="safe">原文件持久化保存</Tag>
        </div>

        <div
          role="button"
          tabIndex={0}
          aria-label="选择或拖放简历文件"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={event => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragEnter={event => {
            event.preventDefault();
            dragDepth.current += 1;
            setDragOver(true);
          }}
          onDragOver={event => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setDragOver(true);
          }}
          onDragLeave={event => {
            event.preventDefault();
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (dragDepth.current === 0) setDragOver(false);
          }}
          onDrop={event => {
            event.preventDefault();
            dragDepth.current = 0;
            setDragOver(false);
            enqueueFiles(event.dataTransfer.files);
          }}
          className={cn(
            "mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-5 py-8 text-center transition-colors",
            dragOver ? "border-live bg-live/10" : "border-line bg-white/40 hover:border-live/40",
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={event => {
              enqueueFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <UploadCloud className={cn("mb-3 size-9", dragOver ? "text-live" : "text-dim")} />
          <div className="text-sm font-semibold text-slate-100">
            {dragOver ? "松开鼠标即可上传" : "点击选择文件，或将多个文件拖到此处"}
          </div>
          <p className="mt-2 max-w-xl text-xs leading-5 text-dim">
            支持 PDF、DOC、DOCX、PPT、PPTX、XLS、XLSX；单文件不超过 20MB。不支持的格式会在列表中明确提示，不会假装上传成功。
          </p>
        </div>

        {listError && (
          <p role="alert" className="mt-3 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-xs leading-5 text-warn">
            上传记录读取失败：{listError}。已有简历仍可浏览/下载；新上传需要对象存储与简历索引数据库可用。
          </p>
        )}

        {uploadTasks.length > 0 && (
          <div className="mt-4 space-y-2" aria-label="多文件上传状态">
            {uploadTasks.map(task => (
              <div
                key={task.tempId}
                className="flex items-center gap-3 rounded-md border border-line bg-white/50 px-3 py-2.5"
              >
                {task.status === "uploading" || task.status === "waiting" ? (
                  <LoaderCircle className="size-4 shrink-0 animate-spin text-live" />
                ) : task.status === "success" ? (
                  <CheckCircle2 className="size-4 shrink-0 text-safe" />
                ) : (
                  <XCircle className="size-4 shrink-0 text-crit" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-slate-200">{task.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-dim">{formatSize(task.size)}</span>
                  </div>
                  <p className={cn(
                    "mt-0.5 truncate text-xs",
                    task.status === "success" ? "text-safe" : task.status === "error" || task.status === "invalid" ? "text-crit" : "text-dim",
                  )}>
                    {task.status === "waiting" ? "等待上传" : task.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeTask(task.tempId)}
                  className="shrink-0 rounded px-2 py-1 text-xs text-dim hover:bg-panel2 hover:text-slate-200"
                  aria-label={`移除上传任务 ${task.name}`}
                >
                  移除
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="panel-card p-4 sm:p-5">
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative lg:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" />
            <Input
              aria-label="搜索简历"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="搜索年份、方向或版本…"
              className="h-11 bg-white pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-2" aria-label="按文件格式筛选">
            {FILTERS.map(item => (
              <button
                key={item.id}
                type="button"
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
                className={cn(
                  "min-h-11 cursor-pointer rounded-md border px-4 text-sm transition-colors",
                  filter === item.id
                    ? "border-live/40 bg-live/10 font-semibold text-live"
                    : "border-line bg-white text-dim hover:border-live/30 hover:text-live",
                )}
              >{item.name}</button>
            ))}
          </div>
        </div>

        <div className="mb-3 flex items-center justify-between border-b border-line pb-3 text-xs text-dim">
          <span>显示 {filtered.length} / {allFiles.length} 份</span>
          <span className="hidden sm:block">原目录 / {RESUME_FOLDER}</span>
        </div>

        {years.map(year => (
          <section key={year} className="mb-6 last:mb-0" aria-label={`${year} 年简历`}>
            <h3 className="mb-1 flex items-center gap-2 py-2 font-mono text-sm font-bold text-slate-100">
              <Archive className="size-4 text-live" />{year}<span className="font-normal text-dim">{filtered.filter(file => file.year === year).length} 份</span>
            </h3>
            <div className="border-y border-line">
              {filtered.filter(file => file.year === year).map(file => (
                <article key={file.id} className="border-b border-line py-4 last:border-b-0">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0 text-dim"><FileIcon file={file} /></span>
                    <div className="min-w-0 flex-1">
                      <h4 className="break-all text-sm font-semibold leading-6 text-slate-100">{file.name}</h4>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-dim">
                        <span>{fileKind(file)}</span><span>{formatSize(file.size)}</span><span>原始文件</span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 pl-8 sm:justify-end">
                    {jobContextRequested && linkedJob && (
                      getResumeProfile(file.id) ? (
                        <Button
                          variant={selectedResumeId === file.id ? "default" : "secondary"}
                          size="sm"
                          className="min-h-11 flex-1 sm:flex-none"
                          aria-pressed={selectedResumeId === file.id}
                          onClick={() => { setSelectedResumeId(file.id); setMatchError(""); }}
                        >
                          <FileCheck2 />{selectedResumeId === file.id ? "已选择此简历" : "选择用于匹配"}
                        </Button>
                      ) : (
                        <span className="self-center text-[11px] leading-5 text-warn">上传文件暂无结构化摘要，不能用于本次确定性评分</span>
                      )
                    )}
                    {canPreview(file) && (
                      <Button variant="outline" size="sm" onClick={() => openPreview(file)} className="min-h-11 flex-1 sm:flex-none">
                        <ExternalLink />预览
                      </Button>
                    )}
                    <Button
                      variant={canPreview(file) ? "ghost" : "outline"}
                      size="sm"
                      className="min-h-11 flex-1 sm:flex-none"
                      onClick={() => downloadFile(file)}
                    >
                      <Download />下载原件
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}

        {!filtered.length && (
          <div className="py-14 text-center">
            <FileText className="mx-auto mb-3 size-7 text-dim" />
            <p className="text-sm font-medium text-slate-300">没有找到匹配的简历</p>
            <button type="button" onClick={() => { setQuery(""); setFilter("all"); }} className="mt-3 min-h-11 cursor-pointer px-3 text-sm text-live hover:underline">清除筛选</button>
          </div>
        )}
      </div>

      {jobContextRequested && linkedJob && (
        <div className="sticky bottom-4 z-20 mt-4 flex flex-col gap-3 rounded-lg border border-live/40 bg-[#102a32]/95 p-4 shadow-xl backdrop-blur sm:flex-row sm:items-center sm:justify-between" role="region" aria-label="确认简历匹配">
          <div className="min-w-0 text-xs leading-5 text-dim">
            <p className="font-semibold text-slate-100">{selectedResume ? `已选择：${selectedResume.name}` : "尚未选择简历"}</p>
            <p>仅使用评测结构化摘要生成报告，不修改、覆盖或重命名任何简历原件。</p>
          </div>
          <Button onClick={confirmResumeMatch} disabled={!selectedResumeId} className="shrink-0">
            <FileCheck2 />确认用于此岗位匹配
          </Button>
        </div>
      )}

      <Dialog open={Boolean(preview)} onOpenChange={open => { if (!open) closePreview(); }}>
        <DialogContent className="flex max-h-[92dvh] flex-col overflow-hidden sm:max-w-5xl">
          {preview && (
            <>
              <DialogHeader className="pr-8">
                <DialogTitle className="break-all leading-6">{preview.file.name}</DialogTitle>
                <DialogDescription>原文件预览 · 预览地址约 10 分钟过期，不会长期保存</DialogDescription>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-auto rounded-md border border-line bg-panel2/45">
                {preview.loading && (
                  <div className="flex min-h-64 items-center justify-center text-sm text-dim"><LoaderCircle className="mr-2 size-5 animate-spin text-live" />正在读取原件</div>
                )}
                {preview.error && (
                  <div role="alert" className="flex min-h-64 flex-col items-center justify-center p-6 text-center">
                    <AlertCircle className="mb-3 size-7 text-crit" />
                    <p className="text-sm text-crit">{preview.error}</p>
                    <p className="mt-2 text-xs text-dim">仍可使用下方按钮下载原件。</p>
                  </div>
                )}
                {!preview.loading && !preview.error && preview.url && preview.file.kind === "pdf" && (
                  <PdfPreview url={preview.url} title={preview.file.name} />
                )}
                {!preview.loading && !preview.error && preview.url && preview.file.kind !== "pdf" && (
                  <div className="flex min-h-64 items-center justify-center p-3">
                    <img src={preview.url} alt={preview.file.name} className="max-h-[68dvh] max-w-full object-contain" />
                  </div>
                )}
              </div>
              <DialogFooter className="shrink-0">
                {preview.url && (
                  <Button asChild variant="outline" className="min-h-11">
                    <a href={preview.url} target="_blank" rel="noreferrer">新窗口打开 <ExternalLink /></a>
                  </Button>
                )}
                <Button className="min-h-11" onClick={() => downloadFile(preview.file)}>下载原件 <Download /></Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
