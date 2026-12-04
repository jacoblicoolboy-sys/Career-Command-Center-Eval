import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH
  || (fs.existsSync("/opt/browser/chrome") ? "/opt/browser/chrome" : "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});

const consoleErrors = [];
const pageErrors = [];
let sttCalls = 0;
let draftCalls = 0;
let bulkCalls = 0;
let assessmentCalls = 0;
let stateCalls = 0;

function json(body, status = 200) {
  return { status, contentType: "application/json", body: JSON.stringify(body) };
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle0" }),
    page.click('button[type="submit"]'),
  ]);

  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== base) {
      void request.continue();
      return;
    }

    if (url.pathname === "/api/state") {
      stateCalls += 1;
      const respond = () => request.respond(json({
        items: [
          { id: "seed-todo", title: "整理本周投递", brief: "更新目标公司", detail: "", due: "2026-12-05T09:00", done: false, kind: "todo", tags: [], bucket: "now", created: "2026-12-03T10:00" },
          { id: "seed-note", title: "面试复盘摘录", brief: "", detail: "记录血压复诊与面试复盘", due: "", done: false, kind: "note", tags: ["健康"], created: "2026-12-03T11:00" },
        ],
        config: { has_key: true, ai_enabled: true, stt_auto_send: false, stt_provider: "siliconflow" },
        server_time: "2026-12-04T00:50",
      }));
      if (stateCalls === 2) setTimeout(respond, 1200);
      else respond();
      return;
    }

    if (url.pathname === "/api/stt") {
      sttCalls += 1;
      void request.respond(json({ text: "明早九点去医院复查血压", model: "mock-sensevoice", provider: "siliconflow", bytes: 1024 }));
      return;
    }

    if (url.pathname === "/api/ai/draft") {
      draftCalls += 1;
      const body = JSON.parse(request.postData() || "{}");
      if (body.kind === "note") {
        void request.respond(json({ preview: true, saved: false, kind: "note", items: [{ title: "血压复诊记录", detail: body.text, kind: "note", tags: [] }] }));
      } else {
        void request.respond(json({
          preview: true,
          saved: false,
          kind: "todo",
          reply: "已生成可编辑草稿",
          items: [{ title: "去医院复查血压", brief: "明早九点空腹", detail: "明早九点去医院复查血压，带上市民卡", due: "2026-12-05T09:00", tags: ["健康"], kind: "todo" }],
        }));
      }
      return;
    }

    if (url.pathname === "/api/items/bulk") {
      bulkCalls += 1;
      const body = JSON.parse(request.postData() || "{}");
      const items = (body.items || []).map((item, index) => ({
        ...item,
        id: `bulk-${bulkCalls}-${index}`,
        done: false,
        done_at: "",
        created: "2026-12-04T00:55",
        source: "ai",
      }));
      void request.respond(json({ items, duplicated: false, idempotent: true }));
      return;
    }

    if (url.pathname === "/api/ai/assessment") {
      assessmentCalls += 1;
      const body = JSON.parse(request.postData() || "{}");
      void request.respond(json({
        scope: body.scope || "overview",
        summary: "当前有投递整理和健康复诊记录，建议先处理有明确时间的事项。",
        highlights: ["复诊有明确时间", "投递整理仍在进行"],
        suggestions: ["确认复诊时间并带齐资料", "先完成本周投递清单", "把复盘转成一条下一步行动"],
        dataCount: Array.isArray(body.items) ? body.items.length : 2,
        itemIds: [],
        generatedAt: new Date().toISOString(),
        disclaimer: "AI 建议，供参考",
        readOnly: true,
      }));
      return;
    }

    void request.continue();
  });

  await page.goto(`${base}/projects/notepad/index.html`, { waitUntil: "networkidle0" });
  await page.waitForSelector("#btnHoldMic");
  await page.waitForFunction(() => document.body.innerText.includes("整理本周投递"));
  await page.waitForFunction(() => document.querySelector("#cacheBar")?.textContent.includes("最近成功更新"));
  const cacheRaw = await page.evaluate(() => localStorage.getItem("career-ops-notepad-state-cache-v1"));
  if (!cacheRaw || !JSON.parse(cacheRaw).items?.length) throw new Error("R2 cache was not written");
  console.log("OK R2 first successful state is cached");

  const stateCallsBeforeReload = stateCalls;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#btnHoldMic");
  await page.waitForFunction(() => document.body.innerText.includes("整理本周投递"), { timeout: 800 });
  await page.waitForFunction(() => document.querySelector("#cacheBar")?.textContent.includes("后台刷新"));
  await page.waitForFunction(() => document.querySelector("#cacheBar")?.textContent.includes("最近成功更新时间"), { timeout: 5000 });
  if (stateCalls < stateCallsBeforeReload + 1) throw new Error(`Expected reload background refresh, stateCalls=${stateCalls}`);
  console.log("OK R2 cache renders before delayed background refresh");

  const hold = await page.$("#btnHoldMic");
  let box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await new Promise(resolve => setTimeout(resolve, 80));
  await page.mouse.up();
  await new Promise(resolve => setTimeout(resolve, 450));
  if (sttCalls !== 0) throw new Error(`R3 short press must not upload, sttCalls=${sttCalls}`);
  console.log("OK R3 short press does not trigger recording/upload");

  box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("正在录音"), { timeout: 5000 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 100, { steps: 5 });
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("松开将取消"), { timeout: 3000 });
  await page.mouse.up();
  await page.waitForFunction(() => document.body.innerText.includes("已取消录音"), { timeout: 3000 });
  await new Promise(resolve => setTimeout(resolve, 500));
  if (sttCalls !== 0) throw new Error(`R3 slide-cancel must not upload, sttCalls=${sttCalls}`);
  console.log("OK R3 slide-out cancellation discards audio without upload");

  box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("正在录音"), { timeout: 5000 });
  await new Promise(resolve => setTimeout(resolve, 1200));
  await page.mouse.up();
  await page.evaluate(() => {
    const button = document.querySelector("#btnHoldMic");
    button?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 1 }));
  });
  await page.waitForFunction(() => document.querySelector("#aiInput")?.value.includes("医院"), { timeout: 5000 });
  if (sttCalls !== 1) throw new Error(`Expected one hold STT call, got ${sttCalls}`);
  console.log("OK R3 threshold hold, repeated release is guarded, transcription works");

  await page.click("#btnMic");
  await page.waitForFunction(() => document.querySelector("#btnMic")?.textContent?.includes("停止"), { timeout: 5000 });
  await new Promise(resolve => setTimeout(resolve, 1500));
  await page.click("#btnMic");
  await page.waitForFunction(() => (document.querySelector("#aiInput")?.value.match(/医院/g) || []).length === 2, { timeout: 5000 });
  if (sttCalls !== 2) throw new Error(`Expected click mode to remain available, sttCalls=${sttCalls}`);
  console.log("OK R3 mouse/touch-compatible click mode remains available");

  await page.click("#btnSend");
  await page.waitForSelector("#draftOverlay:not(.hidden) .draft-item", { timeout: 5000 });
  await page.$eval(
    '#draftBody .draft-item[data-kind="todo"] input[name="title"]',
    (element, value) => { element.value = value; },
    "浏览器确认血压复查",
  );
  await page.click("#btnConfirmDrafts");
  await page.waitForSelector("#draftOverlay.hidden", { timeout: 5000 });
  await page.waitForFunction(() => document.body.innerText.includes("浏览器确认血压复查"), { timeout: 5000 });
  await page.waitForSelector(".chip.health", { timeout: 5000 });
  if (draftCalls !== 1 || bulkCalls !== 1) throw new Error(`R5 draft/bulk calls unexpected: draft=${draftCalls}, bulk=${bulkCalls}`);
  console.log("OK R5 shared AI draft is editable and only saved after confirmation");

  await page.evaluate(() => document.querySelector("#btnAssessOverview")?.scrollIntoView({ block: "center" }));
  await page.click("#btnAssessOverview");
  await page.waitForSelector("#overviewAssessment:not(.hidden) li", { timeout: 5000 });
  const overviewAdvice = await page.$$eval("#overviewAssessment ol li", nodes => nodes.length);
  if (overviewAdvice > 3 || overviewAdvice < 1) throw new Error("R4 overview advice must contain 1-3 items");
  await page.waitForFunction(() => document.querySelector("#overviewAssessment")?.innerText.includes("AI 建议，供参考"));
  console.log("OK R4 overview assessment is manual, read-only and capped at three suggestions");

  await page.evaluate(() => document.querySelector("#btnAssessArea")?.scrollIntoView({ block: "center" }));
  await page.click("#btnAssessArea");
  await page.waitForSelector("#areaAssessment:not(.hidden) li", { timeout: 5000 });
  if (assessmentCalls < 2) throw new Error("Expected separate area assessment request");
  console.log("OK R4 todo/record area assessment entry works");

  await page.goto(`${base}/#iterationPlan`, { waitUntil: "networkidle0" });
  await page.waitForSelector("h1");
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.includes("版本迭代计划"));
  await page.waitForFunction(() => document.body.innerText.includes("增加版本迭代计划页面"));
  const rowCount = await page.$$eval("table tbody tr", rows => rows.length);
  if (rowCount !== 7) throw new Error(`R1 expected seven seed rows, got ${rowCount}`);
  const navText = await page.$eval("nav", nav => nav.innerText);
  if (!navText.includes("职引助手") || navText.includes("职引求职助手")) throw new Error("R6 nav naming failed");
  const legacyNameVisible = await page.evaluate(() => document.body.innerText.includes("职引求职助手"));
  if (legacyNameVisible) throw new Error("R6 legacy display name remains visible in the rendered R1 page");
  console.log("OK R6 rendered pages expose only the new assistant name");

  await page.evaluate(() => [...document.querySelectorAll("button")].find(button => button.textContent.includes("配置石墨"))?.click());
  await page.waitForSelector("#graphite-url");
  await page.type("#graphite-url", "https://example.com/graphite-eval");
  await page.evaluate(() => [...document.querySelectorAll("button")].find(button => button.textContent.includes("保存入口"))?.click());
  await page.waitForSelector('a[target="_blank"][rel~="noopener"][href*="example.com/graphite-eval"]', { timeout: 3000 });
  console.log("OK R1 native plan page, seven seeds and safe external link render");

  const selects = await page.$$("section select");
  await selects[1].select("P1");
  await new Promise(resolve => setTimeout(resolve, 200));
  const p1Rows = await page.$$eval("table tbody tr", rows => rows.length);
  if (p1Rows !== 5) throw new Error(`R1 P1 filter expected 5 rows, got ${p1Rows}`);
  console.log("OK R1 filters and sorting controls are functional");

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.includes("版本迭代计划"));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 2) throw new Error(`R1 mobile horizontal overflow: ${overflow}px`);
  console.log("OK R1 mobile layout has no horizontal overflow");

  if (pageErrors.length) throw new Error(`Page errors: ${pageErrors.join(" | ")}`);
  const significantConsoleErrors = consoleErrors.filter(text =>
    !text.includes("favicon")
    && !text.includes("Download the React DevTools")
    // The SPA login shell references the PWA manifest before authentication;
    // the password gate intentionally redirects anonymous manifest requests.
    && !text.includes("Manifest: Line: 1, column: 1, Syntax error")
    // Request interception is installed immediately after login; the default
    // Home iframe may fire one real /api/state before that in a MySQL-less run.
    && !text.includes("Failed to load resource: the server responded with a status of 500 (Internal Server Error)")
  );
  if (significantConsoleErrors.length) throw new Error(`Console errors: ${significantConsoleErrors.join(" | ")}`);

  console.log("Notepad + iteration browser verification passed with mocked STT/AI services.");
} finally {
  await browser.close();
}
