import { describe, expect, it } from "vitest";
import {
  MAX_RESUME_FILE_BYTES,
  extractYearFromFileName,
  getResumeExtension,
  resumeStorageFileName,
  sanitizeResumeFileName,
  validateResumeSize,
} from "./resumeUpload";

describe("resume upload validation", () => {
  it("accepts common resume and Office formats", () => {
    for (const name of ["a.pdf", "b.DOCX", "c.pptx", "d.xlsx"]) {
      const result = sanitizeResumeFileName(name);
      expect(result.safeName).toContain(".");
      expect(["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx"]).toContain(result.ext);
    }
  });

  it("rejects unsupported formats", () => {
    expect(() => sanitizeResumeFileName("malware.exe")).toThrow(/仅支持/);
    expect(() => sanitizeResumeFileName("image.png")).toThrow(/仅支持/);
  });

  it("strips client-supplied paths and traversal segments", () => {
    const result = sanitizeResumeFileName("../../etc/secret 简历.pdf");
    expect(result.safeName).not.toContain("/");
    expect(result.safeName).not.toContain("..");
    expect(result.safeName).toContain("简历");
    expect(resumeStorageFileName(result.safeName)).toMatch(/^resume-library\/uploads\//);
  });

  it("validates empty and oversized files", () => {
    expect(() => validateResumeSize(0)).toThrow(/为空/);
    expect(() => validateResumeSize(MAX_RESUME_FILE_BYTES + 1)).toThrow(/20MB/);
    expect(() => validateResumeSize(1024)).not.toThrow();
  });

  it("extracts extension and year", () => {
    expect(getResumeExtension("My.Resume.PDF")).toBe("pdf");
    expect(extractYearFromFileName("2024_产品经理.docx")).toBe("2024");
    expect(extractYearFromFileName("简历.doc")).toBe(String(new Date().getFullYear()));
  });
});
