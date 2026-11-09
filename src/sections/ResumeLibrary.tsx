import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  FileType2,
  FolderOpen,
  LoaderCircle,
  Search,
  ShieldCheck,
} from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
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

type Filter = "all" | "pdf" | "word" | "image";
type PreviewState = { file: ResumeFile; url: string; error: string; loading: boolean };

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

export default function ResumeLibrary() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const requestId = useRef(0);

  const filtered = useMemo(() => RESUME_FILES.filter(file =>
    matchesFilter(file, filter) && `${file.name} ${file.year}`.toLowerCase().includes(query.trim().toLowerCase()),
  ), [filter, query]);
  const years = useMemo(() => [...new Set(filtered.map(file => file.year))].sort().reverse(), [filtered]);
  const totalSize = RESUME_FILES.reduce((sum, file) => sum + file.size, 0);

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

  return (
    <div>
      <SectionHeader
        code="ARCHIVE"
        title="简历库"
        desc="近几年简历原件集中归档。保留原始文件名、格式和目录，不做内容改写；后续如何整理由你决定。"
      />

      <div className="panel-card mb-5 p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <FolderOpen className="size-9 shrink-0 text-live" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="break-all text-lg font-bold text-slate-100">{RESUME_FOLDER}</h3>
              <Tag tone="safe">原件已归档</Tag>
            </div>
            <p className="mt-2 text-sm text-dim">2021—2025 · {RESUME_FILES.length} 个文件 · 共 {formatSize(totalSize)}</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-safe">
            <ShieldCheck className="size-4" />原样保存 · 未做内容解析
          </div>
        </div>
      </div>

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
          <span>显示 {filtered.length} / {RESUME_FILES.length} 份</span>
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
                  <div className="mt-3 flex gap-2 pl-8 sm:justify-end">
                    {canPreview(file) && (
                      <Button variant="outline" size="sm" onClick={() => openPreview(file)} className="min-h-11 flex-1 sm:flex-none">
                        <ExternalLink />预览
                      </Button>
                    )}
                    <Button asChild variant={canPreview(file) ? "ghost" : "outline"} size="sm" className="min-h-11 flex-1 sm:flex-none">
                      <a href={`/api/resumes/${file.id}/download`} download={file.name}>
                        <Download />下载原件
                      </a>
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
                  <iframe src={preview.url} title={preview.file.name} className="h-[68dvh] min-h-80 w-full bg-white" />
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
                <Button asChild className="min-h-11">
                  <a href={`/api/resumes/${preview.file.id}/download`} download={preview.file.name}>下载原件 <Download /></a>
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
