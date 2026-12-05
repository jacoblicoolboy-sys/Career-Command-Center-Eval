import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH || "/opt/browser/chrome";
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--enable-features=TouchEvents", "--use-fake-ui-for-media-stream"],
});
let sttCalls = 0;
const pageErrors = [];

try {
  const page = await browser.newPage();
  const client = await page.target().createCDPSession();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click('button[type="submit"]')]);

  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== base) return request.continue();
    if (url.pathname === "/api/state") {
      const items = Array.from({ length: 30 }, (_, i) => ({
        id: `touch-todo-${i}`, title: `可滚动种子待办 ${i + 1}`, brief: "旧简介", detail: "详情", due: "",
        done: false, kind: "todo", tags: [], bucket: "now", created: "2026-12-05T01:00",
      }));
      return request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ items, config: { has_key: true, ai_enabled: true } }) });
    }
    if (url.pathname === "/api/ai/assessment") {
      return request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ scope: "todo", summary: "ok", highlights: [], suggestions: [], dataCount: 30, readOnly: true }) });
    }
    if (url.pathname === "/api/stt") {
      sttCalls += 1;
      return request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ text: "不应在滚动时触发", model: "mock" }) });
    }
    return request.continue();
  });

  await page.goto(`${base}/projects/notepad/index.html`, { waitUntil: "networkidle0" });
  await page.waitForSelector("#btnHoldMic");
  await page.waitForFunction(() => document.body.innerText.includes("可滚动种子待办 1"));
  await page.evaluate(() => window.scrollTo(0, 0));
  await new Promise(resolve => setTimeout(resolve, 300));

  const beforeY = await page.evaluate(() => window.scrollY);
  const box = await (await page.$("#btnHoldMic")).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await new Promise(resolve => setTimeout(resolve, 50));
  for (let i = 1; i <= 8; i += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + (i % 2 === 0 ? 2 : -1), y: y - i * 12 }],
    });
    await new Promise(resolve => setTimeout(resolve, 16));
  }
  await new Promise(resolve => setTimeout(resolve, 120));
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise(resolve => setTimeout(resolve, 600));

  const afterY = await page.evaluate(() => window.scrollY);
  const recording = await page.evaluate(() => document.querySelector("#btnHoldMic")?.textContent.includes("正在录音"));
  if (recording) throw new Error("vertical touch scroll started recording");
  if (sttCalls !== 0) throw new Error(`scroll gesture triggered STT: ${sttCalls}`);
  if (!(afterY > beforeY + 20)) {
    throw new Error(`touch vertical scroll did not move page: before=${beforeY}, after=${afterY}`);
  }
  console.log(`OK touch vertical scroll wins over hold gesture (scrollY ${beforeY} -> ${afterY})`);

  // A clean tap still must not start recording because long-press threshold is not reached.
  const tapBox = await (await page.$("#btnHoldMic")).boundingBox();
  await page.touchscreen.tap(tapBox.x + tapBox.width / 2, tapBox.y + tapBox.height / 2);
  await new Promise(resolve => setTimeout(resolve, 450));
  if (sttCalls !== 0) throw new Error(`tap triggered STT: ${sttCalls}`);
  console.log("OK touch tap below threshold does not upload");

  if (pageErrors.length) throw new Error(pageErrors.join(" | "));
  console.log("Touch gesture regression passed with CDP touch simulation.");
} finally {
  await browser.close();
}
