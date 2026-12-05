import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const browserURL = process.env.BROWSER_URL || process.env.BROWSER_WS_ENDPOINT || "";
const executablePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
if (!browserURL && !fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = browserURL
  ? await puppeteer.connect({ browserURL })
  : await puppeteer.launch({
      executablePath,
      headless: true,
      args: [
        "--no-sandbox",
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
      ],
    });
const shouldCloseBrowser = !browserURL;

try {
  const page = await browser.newPage();
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle0" }),
    page.click('button[type="submit"]'),
  ]);

  let sttCalls = 0;
  const stateItems = [];
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === base && url.pathname === "/api/state") {
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: stateItems,
          config: { has_key: true, ai_enabled: true, stt_auto_send: false },
          server_time: "2026-11-17T23:40",
        }),
      });
      return;
    }
    if (url.origin === base && url.pathname === "/api/stt") {
      sttCalls += 1;
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ text: "明早九点去医院复查血压", model: "fake-stt", bytes: 1024 }),
      });
      return;
    }
    if (url.origin === base && url.pathname === "/api/ai/assessment" && request.method() === "POST") {
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          summary: "自动区域评估",
          highlights: ["重点一"],
          suggestions: ["建议一", "建议二"],
          readOnly: true,
        }),
      });
      return;
    }
    if (url.origin === base && url.pathname === "/api/ai") {
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          reply: "已记下健康事项",
          mode: "ai",
          items: [{
            id: "health-demo",
            title: "去医院复查血压",
            brief: "明早九点",
            detail: "明早九点去医院复查血压",
            due: "",
            done: false,
            done_at: "",
            created: "2026-11-17T23:40",
            source: "ai",
            kind: "todo",
            tags: ["健康"],
          }],
        }),
      });
      return;
    }
    void request.continue();
  });

  await page.goto(`${base}/projects/notepad/index.html`, { waitUntil: "networkidle0" });
  await page.waitForSelector("#btnHoldMic");
  const hold = await page.$("#btnHoldMic");
  const box = await hold.boundingBox();
  if (!box) throw new Error("Hold-to-talk button has no layout box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("正在录音"), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 1600));
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("#aiInput")?.value.includes("医院"), { timeout: 5000 });
  if (sttCalls !== 1) throw new Error(`Expected one STT call after hold/release, got ${sttCalls}`);
  console.log("OK hold starts recording and release stops/transcribes");

  await page.click("#btnMic");
  await page.waitForFunction(() => document.querySelector("#btnMic")?.textContent?.includes("停止"), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await page.click("#btnMic");
  await page.waitForFunction(() => (document.querySelector("#aiInput")?.value.match(/医院/g) || []).length === 2, { timeout: 5000 });
  if (sttCalls !== 2) throw new Error(`Expected the original click mode to remain available, STT calls=${sttCalls}`);
  console.log("OK original click-to-record mode still works");

  await page.click("#btnSend");
  await page.waitForSelector(".chip.health", { timeout: 10000 });
  const healthLabel = await page.$eval(".chip.health", (element) => element.textContent);
  if (healthLabel !== "健康") throw new Error("Health tag did not render after direct AI save");
  if (await page.$("#draftOverlay")) throw new Error("Draft confirmation flow should be removed");
  await page.waitForSelector('[data-testid="board-assessment-panel"] .assessment-section', { timeout: 10000 });
  console.log("OK direct AI save renders health tag and automatic area assessment");

  console.log("Notepad browser interaction test passed (simulated microphone and mocked AI/STT).");
} finally {
  if (shouldCloseBrowser) await browser.close();
  else await browser.disconnect();
}
