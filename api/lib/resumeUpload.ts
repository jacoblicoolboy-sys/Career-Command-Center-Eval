export const RESUME_UPLOAD_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
] as const;

export const MAX_RESUME_FILE_BYTES = 20 * 1024 * 1024;

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export class ResumeValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "ResumeValidationError";
  }
}

export function getResumeExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() || "";
  const dot = base.lastIndexOf(".");
  if (dot < 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function truncateUtf8Bytes(value: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(value).length <= maxBytes) return value;
  const chars = Array.from(value);
  let result = "";
  let bytes = 0;
  for (const char of chars) {
    const size = encoder.encode(char).length;
    if (bytes + size > maxBytes) break;
    result += char;
    bytes += size;
  }
  return result;
}

/**
 * 只保留 basename，剥离客户端可能伪造的目录路径；移除控制字符和 `..` 段。
 * 保留中文、空格等对象存储 SDK 允许的字符；同时限制 UTF-8 字节长度以满足 key 上限。
 */
export function sanitizeResumeFileName(originalName: string): {
  safeName: string;
  ext: string;
  contentType: string;
} {
  const ext = getResumeExtension(originalName);
  if (!RESUME_UPLOAD_EXTENSIONS.includes(ext as (typeof RESUME_UPLOAD_EXTENSIONS)[number])) {
    throw new ResumeValidationError("仅支持 PDF、Word、PPT、Excel 格式（pdf/doc/docx/ppt/pptx/xls/xlsx）。");
  }

  let base = (originalName || "")
    .normalize("NFC")
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, "")
    .replace(/[\\/]+/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^\.+/, "")
    .trim();

  if (!base || base === "." || base === "..") base = `resume-${Date.now()}.${ext}`;

  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const safeStem = truncateUtf8Bytes(stem, 150).trim() || "resume";
  const safeName = `${safeStem}.${ext}`;

  return {
    safeName,
    ext,
    contentType: CONTENT_TYPES[ext] || "application/octet-stream",
  };
}

export function validateResumeSize(size: number): void {
  if (!Number.isFinite(size) || size <= 0) {
    throw new ResumeValidationError("文件为空或大小无效。");
  }
  if (size > MAX_RESUME_FILE_BYTES) {
    throw new ResumeValidationError(`单个文件不能超过 ${Math.round(MAX_RESUME_FILE_BYTES / 1024 / 1024)}MB。`);
  }
}

export function resumeStorageFileName(safeName: string): string {
  // storage SDK 会在文件名末段追加随机后缀，目录层级保持不变。
  return `resume-library/uploads/${safeName}`;
}

export function extractYearFromFileName(fileName: string): string {
  const match = fileName.match(/(20\d{2})/);
  return match ? match[1] : String(new Date().getFullYear());
}
