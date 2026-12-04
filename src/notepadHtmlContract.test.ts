import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const htmlPath = resolve(here, "../public/projects/notepad/index.html");
const html = readFileSync(htmlPath, "utf8");
const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

describe("notepad baseline page iteration contracts", () => {
  it("contains one syntactically valid inline script", () => {
    expect(inlineScript.length).toBeGreaterThan(1000);
    expect(() => new vm.Script(inlineScript)).not.toThrow();
  });

  it("R2 cache-first refresh handles version corrupt JSON and request ordering", () => {
    expect(html).toContain("career-ops-notepad-cache-v2");
    expect(html).toContain("NOTEPAD_CACHE_VERSION = 2");
    expect(html).toContain("readNotepadCache");
    expect(html).toContain("renderCacheStatus('corrupt')");
    expect(html).toContain("loadSequence");
    expect(html).toContain("sequence !== loadSequence");
    expect(html).toContain("dataMutationRevision");
    expect(html).toContain("mutationRefetch");
    expect(html).toContain("cacheStatus");
  });

  it("R3 long press has threshold release slide-cancel and interruption cleanup", () => {
    expect(html).toContain("HOLD_TRIGGER_MS = 380");
    expect(html).toContain("cancelPendingPress");
    expect(html).toContain("updateHoldCancelGesture");
    expect(html).toContain("pointercancel");
    expect(html).toContain("lostpointercapture");
    expect(html).toContain("stopHold(true)");
    expect(html).toContain("mic.stopRequested");
    expect(html).toMatch(/window\.addEventListener\(['"]pagehide['"]/);
    expect(html).toContain("getTracks().forEach");
  });

  it("R4 has two manual read-only assessment entry points", () => {
    expect(html).toContain("btnAssessOverview");
    expect(html).toContain("btnAssessScope");
    expect(html).toContain("/api/ai/assessment");
    expect(html).toContain("assessmentPanel");
    expect(html).toContain("结果只读");
    expect(html).toContain("refreshAssessmentIfVisible");
  });

  it("R5 uses structure preview edit confirm flow instead of direct AI save", () => {
    expect(html).toContain("previewOverlay");
    expect(html).toContain("previewForm");
    expect(html).toContain("/api/ai/structure");
    expect(html).toContain("openPreview");
    expect(html).toContain("previewConfirm");
    expect(html).toContain("previewState.requestId");
    expect(html).toContain("clientRequestId");
    expect(html).toContain("await api('POST', '/api/items', payload)");
    expect(html).toContain("保存失败：");
  });

  it("R7 exposes dual STT provider configuration in the notepad page", () => {
    expect(html).toContain("cfgSttProvider");
    expect(html).toContain('value="siliconflow"');
    expect(html).toContain('value="funasr-local"');
    expect(html).toContain("http://127.0.0.1:8000/v1");
    expect(html).toContain("sensevoice");
    expect(html).toContain("本地失败不会自动切换云端");
  });
});
