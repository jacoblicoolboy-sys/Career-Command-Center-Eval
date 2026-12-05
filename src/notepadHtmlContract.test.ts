import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const htmlPath = resolve(here, "../public/projects/notepad/index.html");
const html = readFileSync(htmlPath, "utf8");
const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

describe("notepad acceptance contracts", () => {
  it("contains one syntactically valid inline script", () => {
    expect(inlineScript.length).toBeGreaterThan(1000);
    expect(() => new vm.Script(inlineScript)).not.toThrow();
  });

  it("R2 keeps versioned cache-first refresh and stale-request protection", () => {
    expect(html).toContain("career-ops-notepad-cache-v2");
    expect(html).toContain("readNotepadCache");
    expect(html).toContain("renderCacheStatus('corrupt')");
    expect(html).toContain("loadSequence");
    expect(html).toContain("sequence !== loadSequence");
    expect(html).toContain("dataMutationRevision");
  });

  it("R3 allows touch scrolling and only starts mic after a no-scroll long press", () => {
    expect(html).toContain("touch-action:pan-y");
    expect(html).toMatch(/\.hold-mic\{[\s\S]*touch-action:pan-y/);
    expect(html).toContain("HOLD_TRIGGER_MS = 380");
    expect(html).toContain("verticalScrollIntent");
    expect(html).toContain("cancelPendingPress()");
    expect(html).toContain("pointercancel");
    expect(html).toContain("pagehide");
    expect(html).toContain("{ passive: true }");
  });

  it("R4 only has automatic todo/record assessment placed above the list", () => {
    expect(html).toContain('id="assessmentPanel"');
    expect(html.indexOf('id="assessmentPanel"')).toBeLessThan(html.indexOf('id="list"'));
    expect(html).toContain("career-ops-notepad-assessment-v2");
    expect(html).toContain("ensureAssessmentForBoard");
    expect(html).toContain("scheduleAssessmentRefresh");
    expect(html).toContain("assessmentScopeForBoard");
    expect(html).not.toContain("btnAssessOverview");
    expect(html).not.toContain("btnAssessScope");
    expect(html).not.toContain("assess-bar");
    expect(html).not.toContain("总览评估");
  });

  it("R5 removes preview confirmation and directly saves AI-structured input", () => {
    expect(html).not.toContain("previewOverlay");
    expect(html).not.toContain("openPreview");
    expect(html).not.toContain("/api/ai/structure");
    expect(html).not.toContain("确认保存");
    expect(html).toContain("async function sendAI()");
    expect(html).toContain("api('POST', '/api/ai', { text: text, clientRequestId: submitState.requestId })");
    expect(html).toContain("api('POST', '/api/ai/record-title'");
    expect(html).toContain("api('POST', '/api/items'");
    expect(html).toContain("clientRequestId: submitState.requestId");
  });

  it("R7 exposes dual STT provider configuration", () => {
    expect(html).toContain("cfgSttProvider");
    expect(html).toContain('value="siliconflow"');
    expect(html).toContain('value="funasr-local"');
    expect(html).toContain("http://127.0.0.1:8000/v1");
    expect(html).toContain("sensevoice");
  });
});
