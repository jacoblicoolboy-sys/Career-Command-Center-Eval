import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const baseUrl = process.env.BROWSER_BASE_URL || "http://127.0.0.1:3000";
const executablePath = process.env.CHROMIUM_PATH;
if (!executablePath) throw new Error("Set CHROMIUM_PATH to an installed Chromium executable");

const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
function pause(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function respond(request, data, status = 200) {
  await request.respond({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(data) });
}

async function clickText(page, selector, text) {
  const clicked = await page.evaluate((query, expected) => {
    const element = [...document.querySelectorAll(query)].find(value => value.textContent?.trim() === expected);
    if (!(element instanceof HTMLElement)) return false;
    element.click();
    return true;
  }, selector, text);
  assert.equal(clicked, true, `Missing clickable ${selector}: ${text}`);
}

async function waitText(page, text) {
  try {
    await page.waitForFunction(expected => document.body.innerText.includes(expected), { timeout: 8000 }, text);
  } catch (error) {
    console.error(`Missing text: ${text}`);
    console.error((await page.evaluate(() => document.body.innerText)).slice(0, 4000));
    throw error;
  }
}

try {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(60000);
  await page.setViewport({ width: 1280, height: 900 });
  await page.setRequestInterception(true);
  page.on("request", request => {
    if (request.url().includes("/api/platform-auth/session")) return respond(request, { authenticated: true, enabled: false });
    return request.continue();
  });
  await page.goto(`${baseUrl}/#iterationPlans`, { waitUntil: "domcontentloaded" });
  await waitText(page, "版本迭代计划");
  assert.equal(await page.$$eval("article", elements => elements.length), 7);
  await clickText(page, "button", "新建迭代");
  await page.type("form input[required]", "浏览器验证事项");
  await page.type("form textarea[required]", "验证新建、保存、刷新恢复和移动端布局。");
  await clickText(page, "button", "保存");
  await waitText(page, "浏览器验证事项");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitText(page, "浏览器验证事项");
  await page.setViewport({ width: 390, height: 844 });
  await page.reload({ waitUntil: "domcontentloaded" });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.evaluate(() => localStorage.setItem("career-ops-iteration-source-url-v1", "https://example.test/document"));
  await page.reload({ waitUntil: "domcontentloaded" });
  const sourceLink = await page.$eval('a[href="https://example.test/document"]', element => ({ target: element.target, rel: element.rel }));
  assert.deepEqual(sourceLink, { target: "_blank", rel: "noopener noreferrer" });
  console.log("PASS R1 desktop create/persist, safe source link and mobile layout");
  await page.goto(`${baseUrl}/#careerCopilot?view=match&reportId=legacy-report`, { waitUntil: "domcontentloaded" });
  await waitText(page, "职引助手");
  assert.equal(await page.evaluate(() => location.hash.startsWith("#careerCopilot")), true);
  console.log("PASS R6 legacy careerCopilot deep link");
  await page.close();

  const notepad = await browser.newPage();
  notepad.setDefaultNavigationTimeout(60000);
  notepad.on("pageerror", error => console.error("Notepad page error:", error.message));
  await notepad.setViewport({ width: 1100, height: 900 });
  await notepad.setRequestInterception(true);
  let stateCalls = 0;
  let failRefresh = false;
  let failNextConfirm = false;
  let delayNextAi = false;
  let confirmCalls = 0;
  let sttCalls = 0;
  const latestItem = { id: "latest", title: "最新待办", brief: "", detail: "", due: "", done: false, done_at: "", created: "2026-12-04T08:00", source: "manual", kind: "todo", tags: [], bucket: "now" };
  notepad.on("request", async request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/state") {
      stateCalls += 1;
      if (stateCalls === 1) await pause(700);
      if (failRefresh) return respond(request, { error: "mock refresh failure" }, 500);
      return respond(request, { items: [latestItem], config: { has_key: true, ai_enabled: true, stt_provider: "siliconflow", stt_auto_send: false }, server_time: "2026-12-04T08:00" });
    }
    if (url.pathname === "/api/ai") {
      if (delayNextAi) { delayNextAi = false; await pause(500); }
      return respond(request, { reply: "预览", items: [{ title: "AI 草稿", brief: "", detail: "原始内容", due: "", kind: "todo", tags: [], client_token: "draft-browser-check" }] });
    }
    if (url.pathname === "/api/items/confirm") {
      if (failNextConfirm) { failNextConfirm = false; return respond(request, { error: "mock save failure" }, 500); }
      confirmCalls += 1;
      const body = JSON.parse(request.postData() || "{}");
      const draft = body.items[0];
      return respond(request, { items: [{ ...latestItem, ...draft, id: "saved-draft" }] });
    }
    if (url.pathname === "/api/ai/assess") {
      const body = JSON.parse(request.postData() || "{}");
      return respond(request, { summary: body.scope === "overview" ? "总览总结" : "待办总结", focus: "重点关注", advice: ["第一步"], generated_at: new Date().toISOString(), count: 1, readonly: true });
    }
    if (url.pathname === "/api/stt") {
      sttCalls += 1;
      return respond(request, { text: "语音转写内容", model: "FunAudioLLM/SenseVoiceSmall", provider: "siliconflow" });
    }
    return request.continue();
  });
  await notepad.evaluateOnNewDocument(() => {
    const cached = { id: "cached", title: "缓存待办", brief: "", detail: "", due: "", done: false, done_at: "", created: "2026-12-03T08:00", source: "manual", kind: "todo", tags: [], bucket: "now" };
    localStorage.setItem("career-ops-notepad-success-v1", JSON.stringify({ version: 1, savedAt: "2026-12-03T08:00:00.000Z", items: [cached], config: { has_key: true, ai_enabled: true } }));
    window.__micCalls = 0;
    window.__trackStops = 0;
    const track = { stop() { window.__trackStops += 1; }, addEventListener(type, callback) { if (type === "ended") this.onended = callback; } };
    window.__endTrack = () => track.onended?.();
    window.__delayNextMic = false;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { async getUserMedia() {
      window.__micCalls += 1;
      if (window.__delayNextMic) { window.__delayNextMic = false; await new Promise(resolve => setTimeout(resolve, 500)); }
      return { getTracks: () => [track] };
    } } });
    class FakeRecorder {
      constructor(stream, options) { this.stream = stream; this.mimeType = options?.mimeType || "audio/webm"; this.state = "inactive"; }
      static isTypeSupported() { return true; }
      start() { this.state = "recording"; }
      stop() {
        if (this.state === "inactive") return;
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob([new Uint8Array(1024)], { type: this.mimeType }) });
        queueMicrotask(() => this.onstop?.(new Event("stop")));
      }
    }
    window.MediaRecorder = FakeRecorder;
  });
  await notepad.goto(`${baseUrl}/projects/notepad/index.html`, { waitUntil: "domcontentloaded" });
  await waitText(notepad, "缓存待办");
  await waitText(notepad, "最新待办");
  failRefresh = true;
  await notepad.click("#btnRefresh");
  await waitText(notepad, "后台刷新失败");
  await waitText(notepad, "最新待办");
  console.log("PASS R2 cache-first, background refresh and failure retention");

  await notepad.type("#aiInput", "手动输入内容");
  await notepad.click("#btnSend");
  await notepad.waitForSelector("#draftPanel:not(.hidden)");
  await notepad.click("#draftFields input");
  await notepad.keyboard.down("Control");
  await notepad.keyboard.press("A");
  await notepad.keyboard.up("Control");
  await notepad.type("#draftFields input", "编辑后的草稿");
  failNextConfirm = true;
  await notepad.click("#btnConfirmDraft");
  await waitText(notepad, "保存失败");
  assert.equal(await notepad.$eval("#aiInput", element => element.value), "手动输入内容");
  await notepad.waitForSelector("#draftPanel:not(.hidden)");
  await notepad.click("#btnConfirmDraft");
  await waitText(notepad, "已确认保存");
  assert.equal(confirmCalls, 1);
  await waitText(notepad, "编辑后的草稿");
  await notepad.$eval('[data-assess="overview"]', element => element.click());
  await waitText(notepad, "总览总结");
  await notepad.$eval('[data-assess="board"]', element => element.click());
  await waitText(notepad, "待办总结");
  console.log("PASS R4 two read-only assessments and R5 editable confirmed draft");

  await notepad.type("#aiInput", "第一次生成");
  await notepad.click("#btnSend");
  await notepad.waitForSelector("#draftPanel:not(.hidden)");
  delayNextAi = true;
  await notepad.click("#btnSend");
  await notepad.click("#btnCancelDraft");
  await notepad.waitForFunction(() => !document.querySelector("#btnSend")?.disabled);
  await pause(600);
  assert.equal(await notepad.$eval("#draftPanel", element => element.classList.contains("hidden")), true);
  await notepad.click("#btnClear");
  console.log("PASS R5 save-failure retention and pending-generation cancellation");

  async function holdButton() {
    const rect = await notepad.$eval("#btnHoldMic", element => {
      const box = element.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, left: box.left };
    });
    await notepad.mouse.move(rect.x, rect.y);
    return rect;
  }
  let rect = await holdButton();
  await notepad.mouse.down();
  await pause(100);
  await notepad.mouse.up();
  await pause(100);
  assert.equal(await notepad.evaluate(() => window.__micCalls), 0);
  rect = await holdButton();
  await notepad.mouse.down();
  await pause(450);
  await notepad.mouse.move(rect.left - 60, rect.y);
  await notepad.mouse.up();
  await pause(200);
  assert.equal(await notepad.evaluate(() => window.__micCalls), 1);
  assert.equal(sttCalls, 0);
  rect = await holdButton();
  await notepad.mouse.down();
  await pause(1600);
  await notepad.mouse.up();
  await notepad.waitForFunction(() => document.querySelector("#aiInput")?.value.includes("语音转写内容"), { timeout: 5000 });
  assert.equal(sttCalls, 1);
  assert.equal(await notepad.evaluate(() => window.__trackStops), 2);
  console.log("PASS R3 short press, slide-out cancel, release upload and track cleanup");

  await notepad.click("#btnMic");
  await pause(1200);
  await notepad.click("#btnMic");
  await notepad.waitForFunction(() => (document.querySelector("#aiInput")?.value.match(/语音转写内容/g) || []).length === 2, { timeout: 5000 });
  assert.equal(sttCalls, 2);
  assert.equal(await notepad.evaluate(() => window.__trackStops), 3);
  console.log("PASS original click-to-record mode");

  rect = await holdButton();
  await notepad.mouse.down();
  await pause(1200);
  await notepad.evaluate(() => window.dispatchEvent(new Event("blur")));
  await notepad.mouse.up();
  await pause(200);
  assert.equal(sttCalls, 2);
  assert.equal(await notepad.evaluate(() => window.__trackStops), 4);
  rect = await holdButton();
  await notepad.mouse.down();
  await pause(1200);
  await notepad.$eval("#btnHoldMic", element => element.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true })));
  await notepad.mouse.up();
  await pause(200);
  assert.equal(sttCalls, 2);
  assert.equal(await notepad.evaluate(() => window.__trackStops), 5);
  rect = await holdButton();
  await notepad.mouse.down();
  await pause(1200);
  await notepad.$eval("#btnHoldMic", element => element.dispatchEvent(new Event("lostpointercapture")));
  await notepad.mouse.up();
  await pause(200);
  assert.equal(sttCalls, 2);
  assert.equal(await notepad.evaluate(() => window.__trackStops), 6);
  await notepad.click("#btnMic");
  await notepad.waitForFunction(() => document.querySelector("#btnMic")?.textContent?.includes("停止"));
  await pause(1200);
  await notepad.evaluate(() => window.__endTrack());
  await pause(200);
  assert.equal(sttCalls, 2);
  assert.equal(await notepad.evaluate(() => window.__trackStops), 7);
  await notepad.evaluate(() => { window.__delayNextMic = true; });
  await notepad.click("#btnMic");
  await notepad.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await pause(700);
  assert.equal(sttCalls, 2);
  assert.equal(await notepad.evaluate(() => window.__trackStops), 8);
  console.log("PASS R3 blur, pointercancel, lostpointercapture, track interruption and pending pagehide cleanup");

  failRefresh = false;
  await notepad.setViewport({ width: 390, height: 844 });
  await notepad.reload({ waitUntil: "domcontentloaded" });
  await waitText(notepad, "最新待办");
  assert.equal(await notepad.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  console.log("PASS notepad mobile layout");
  await notepad.close();
} finally {
  await browser.close();
}
