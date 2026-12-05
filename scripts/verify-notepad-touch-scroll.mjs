import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH || "/opt/browser/chrome";
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  const errors = [];
  const sttCalls = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const client = await page.target().createCDPSession();

  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click('button[type="submit"]')]);

  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === base && url.pathname === "/api/state") {
      const items = Array.from({ length: 36 }, (_, index) => ({
        id: `scroll-todo-${index}`,
        kind: "todo",
        title: `可滚动待办 ${index + 1}`,
        brief: "",
        detail: "用于验证触摸滚动不触发长按麦克风",
        due: "",
        done: false,
        tags: [],
        bucket: "now",
      }));
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items, config: { has_key: true, ai_enabled: true, stt_auto_send: false } }),
      });
      return;
    }
    if (url.origin === base && url.pathname === "/api/stt") {
      sttCalls.push(request.url());
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ text: "不应发生" }) });
      return;
    }
    void request.continue();
  });

  await page.goto(`${base}/projects/notepad/index.html`, { waitUntil: "networkidle0" });
  await page.waitForSelector("#btnHoldMic");
  await page.waitForSelector('.item[data-id="scroll-todo-30"]', { timeout: 5000 });
  const beforeScroll = await page.evaluate(() => ({ y: window.scrollY, height: document.scrollingElement.scrollHeight }));
  const box = await page.$eval("#btnHoldMic", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });

  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x, y: box.y }] });
  for (let i = 1; i <= 8; i += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: box.x + (i % 2 === 0 ? 3 : -3), y: box.y - i * 18 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise((resolve) => setTimeout(resolve, 450));

  const after = await page.evaluate(() => ({
    y: window.scrollY,
    active: document.querySelector("#btnHoldMic")?.textContent || "",
    recording: Boolean(document.querySelector("#btnHoldMic.rec")),
  }));
  if (after.y <= beforeScroll.y + 20) throw new Error(`Expected touch scroll, scrollY ${beforeScroll.y} -> ${after.y}`);
  if (after.recording || after.active.includes("正在录音")) throw new Error(`Touch scroll started recording: ${after.active}`);
  if (sttCalls.length) throw new Error(`Scroll gesture triggered STT ${sttCalls.length} times`);
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(`OK touch scroll moved scrollY to ${Math.round(after.y)} without microphone/STT`);
} finally {
  await browser.close();
}
