import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(here, "./sections/PersonalLibrary.tsx"), "utf8");

describe("personal library frontend contract", () => {
  it("preserves resume library as default sub-board", () => {
    expect(source).toContain('id: "resume"');
    expect(source).toContain("<ResumeLibrary go={go} />");
    expect(source).toContain("from \"@/sections/ResumeLibrary\"");
  });

  it("contains all required categories", () => {
    for (const id of ["education", "body", "checkup", "vehicle", "other"]) {
      expect(source).toContain(`id: "${id}"`);
    }
  });

  it("uses server auth and never stores password in localStorage", () => {
    expect(source).toContain("/auth/session");
    expect(source).toContain("/auth/setup");
    expect(source).toContain("/auth/unlock");
    expect(source).toContain("/auth/lock");
    expect(source).not.toMatch(/localStorage\.[setItem|getItem].*password/i);
  });

  it("implements CRUD refresh and AI selection", () => {
    expect(source).toContain("/records?category=");
    expect(source).toContain('method: "POST"');
    expect(source).toContain('method: "PATCH"');
    expect(source).toContain('method: "DELETE"');
    expect(source).toContain("/ai-advice");
    expect(source).toContain("window.confirm");
  });
});
