import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/storage", () => ({
  StorageError: class StorageError extends Error {
    code = "STORAGE_UPSTREAM_ERROR";
  },
  storage: {
    uploadFile: vi.fn(),
    deleteFile: vi.fn().mockResolvedValue({ deleted: [], failed: [] }),
    getPresignedUrl: vi.fn(),
    readFile: vi.fn(),
  },
}));

vi.mock("../queries/resumeLibraryState", () => ({
  appendUploadedResume: vi.fn(async file => [file]),
  listUploadedResumes: vi.fn(async () => []),
}));

import { resumeRoutes } from "./resumes";
import { storage } from "../lib/storage";
import { appendUploadedResume } from "../queries/resumeLibraryState";

describe("POST /api/resumes/upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.uploadFile).mockResolvedValue({
      key: "resume-library/uploads/测试简历-abcd1234.pdf",
      fileName: "测试简历-abcd1234.pdf",
      size: 16,
      contentType: "application/pdf",
      reviewStatus: "active",
    });
  });

  it("rejects unsupported file types without touching storage", async () => {
    const form = new FormData();
    form.append("file", new File(["MZ"], "evil.exe", { type: "application/octet-stream" }));
    const response = await resumeRoutes.request("/upload", { method: "POST", body: form });
    expect(response.status).toBe(400);
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(appendUploadedResume).not.toHaveBeenCalled();
  });

  it("uploads a valid file and saves resume metadata", async () => {
    const form = new FormData();
    form.append("file", new File(["%PDF-1.4 fake pdf"], "产品经理简历.pdf", { type: "application/pdf" }));
    const response = await resumeRoutes.request("/upload", { method: "POST", body: form });
    expect(response.status).toBe(200);
    const data = await response.json() as { ok: boolean; file: { id: string; key: string; kind: string; source: string } };
    expect(data.ok).toBe(true);
    expect(data.file.kind).toBe("pdf");
    expect(data.file.source).toBe("upload");
    expect(data.file.key).toContain("resume-library/uploads/");
    expect(storage.uploadFile).toHaveBeenCalledTimes(1);
    expect(appendUploadedResume).toHaveBeenCalledTimes(1);
  });
});
