import { Hono } from "hono";
import { RESUME_FILES } from "@contracts/resumes";
import { storage, StorageError } from "../lib/storage";

export const resumeRoutes = new Hono();

function findResume(id: string) {
  return RESUME_FILES.find(file => file.id === id);
}

resumeRoutes.get("/:id/url", async c => {
  const file = findResume(c.req.param("id"));
  if (!file) return c.json({ error: "没有找到这份简历。" }, 404);
  if (!["pdf", "png", "jpg", "jpeg"].includes(file.kind)) {
    return c.json({ error: "这个格式请下载原件后查看。" }, 400);
  }
  const result = await storage.getPresignedUrl({ key: file.key });
  return c.json({ url: result.url, expireTime: result.expireTime });
});

resumeRoutes.get("/:id/download", async c => {
  const file = findResume(c.req.param("id"));
  if (!file) return c.json({ error: "没有找到这份简历。" }, 404);
  const bytes = Uint8Array.from(await storage.readFile({ fileKey: file.key }));
  return c.body(bytes.buffer, 200, {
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
  return c.json({ error: "简历原件暂时无法读取，请稍后重试。" }, 502);
});
