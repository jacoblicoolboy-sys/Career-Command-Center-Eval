import { createHash, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { RESUME_FILES, RESUME_FOLDER, type ResumeFile } from "@contracts/resumes";
import { storage, StorageError } from "../lib/storage";
import {
  ResumeValidationError,
  extractYearFromFileName,
  resumeStorageFileName,
  sanitizeResumeFileName,
  validateResumeSize,
} from "../lib/resumeUpload";
import {
  appendUploadedResume,
  listUploadedResumes,
} from "../queries/resumeLibraryState";

export const resumeRoutes = new Hono();

const uploadBodyLimit = bodyLimit({
  // 单文件上限 20MB；multipart 封装有少量开销，请求体放到 24MB。
  maxSize: 24 * 1024 * 1024,
  onError: c => c.json({ error: "文件过大：单个简历不能超过 20MB。" }, 413),
});

function findStaticResume(id: string) {
  return RESUME_FILES.find(file => file.id === id);
}

async function findResume(id: string): Promise<ResumeFile | undefined> {
  const staticFile = findStaticResume(id);
  if (staticFile) return staticFile;
  const uploaded = await listUploadedResumes();
  return uploaded.find(file => file.id === id);
}

resumeRoutes.get("/files", async c => {
  try {
    const files = await listUploadedResumes();
    return c.json({ files });
  } catch (error) {
    console.error("[resumes] list uploaded files failed", error);
    return c.json({ error: "上传记录暂时无法读取，请稍后刷新重试。" }, 503);
  }
});

resumeRoutes.post("/upload", uploadBodyLimit, async c => {
  let safeName = "";
  let storageKey = "";
  try {
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) {
      throw new ResumeValidationError("请选择一个简历文件（字段名 file）。");
    }

    validateResumeSize(file.size);
    const sanitized = sanitizeResumeFileName(file.name);
    safeName = sanitized.safeName;
    validateResumeSize(file.size);

    const bytes = new Uint8Array(await file.arrayBuffer());
    validateResumeSize(bytes.byteLength);
    if (bytes.byteLength === 0) throw new ResumeValidationError("文件内容为空。");

    storageKey = resumeStorageFileName(safeName);
    const uploaded = await storage.uploadFile({
      fileContent: bytes,
      fileName: storageKey,
      contentType: sanitized.contentType,
    });

    const resume: ResumeFile = {
      id: `upload-${randomUUID()}`,
      name: safeName,
      path: `${RESUME_FOLDER}/上传/${safeName}`,
      year: extractYearFromFileName(safeName),
      kind: sanitized.ext,
      size: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      key: uploaded.key,
      contentType: uploaded.contentType || sanitized.contentType,
      uploadedAt: new Date().toISOString(),
      source: "upload",
    };

    try {
      await appendUploadedResume(resume);
    } catch (dbError) {
      // 元数据落库失败时回收已上传对象，避免产生无法从列表访问的孤儿文件。
      await storage.deleteFile({ fileKey: uploaded.key }).catch(() => undefined);
      throw dbError;
    }

    return c.json({ ok: true, file: resume });
  } catch (error) {
    if (error instanceof ResumeValidationError) {
      return c.json({ error: error.message }, error.status);
    }
    if (error instanceof StorageError) {
      const status = error.code === "STORAGE_NOT_PROVISIONED" ? 503 : 502;
      const message = error.code === "STORAGE_NOT_PROVISIONED"
        ? "文件存储尚未在当前部署环境供给；未假装上传成功。请在已配置 KIMI_STORAGE_* 的环境重试。"
        : error.code === "STORAGE_REVIEW_REJECTED"
          ? "文件未通过存储安全审核，上传失败。"
          : "文件上传到对象存储失败，请稍后重试。";
      return c.json({ error: message, code: error.code }, status);
    }
    console.error("[resumes] upload failed", { safeName, storageKey, error });
    return c.json({ error: "上传失败，文件未写入简历库索引，请稍后重试。" }, 500);
  }
});

resumeRoutes.get("/:id/url", async c => {
  const file = await findResume(c.req.param("id"));
  if (!file) return c.json({ error: "没有找到这份简历。" }, 404);
  if (!["pdf", "png", "jpg", "jpeg"].includes(file.kind)) {
    return c.json({ error: "这个格式请下载原件后查看。" }, 400);
  }
  const result = await storage.getPresignedUrl({ key: file.key });
  return c.json({ url: result.url, expireTime: result.expireTime });
});

resumeRoutes.get("/:id/download", async c => {
  const file = await findResume(c.req.param("id"));
  if (!file) return c.json({ error: "没有找到这份简历。" }, 404);
  const bytes = Uint8Array.from(await storage.readFile({ fileKey: file.key }));
  return c.body(bytes.buffer as ArrayBuffer, 200, {
    "Content-Type": file.contentType,
    "Content-Length": String(file.size),
    "Content-Disposition": `attachment; filename="resume.${file.kind}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
});

resumeRoutes.onError((error, c) => {
  if (error instanceof StorageError) {
    const message = error.code === "STORAGE_NOT_PROVISIONED"
      ? "简历云存储尚未就绪，请稍后重试。"
      : error.code === "STORAGE_OBJECT_NOT_FOUND"
        ? "云端没有找到这份原件，请检查文件索引。"
        : "简历原件暂时无法读取，请稍后重试。";
    return c.json({ error: message, code: error.code }, error.code === "STORAGE_NOT_PROVISIONED" ? 503 : 502);
  }
  console.error("[resumes] route error", error);
  return c.json({ error: "简历原件暂时无法读取，请稍后重试。" }, 502);
});
