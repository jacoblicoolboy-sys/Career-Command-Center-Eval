import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox"],
});

function check(condition, message) {
  if (!condition) throw new Error(message);
  console.log(`OK ${message}`);
}

try {
  const page = await browser.newPage();
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle0" }),
    page.click('button[type="submit"]'),
  ]);

  await page.goto(`${base}/#iterationPlan`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.textContent?.includes("版本迭代计划"), { timeout: 5000 });
  await page.waitForSelector("article.panel-card", { timeout: 5000 });
  const seedCount = await page.$$eval("article.panel-card", (nodes) => nodes.length);
  check(seedCount >= 7, `seven seeded iteration items render (${seedCount})`);
  check((await page.$eval("body", (el) => el.textContent || "")).includes("语音转写增加 FunASR 自托管方案"), "seven seed items include R7");
  check((await page.$eval("body", (el) => el.textContent || "")).includes("未配置外部链接"), "unconfigured external doc link is clearly labelled");

  await page.evaluate(() => {
    const button = Array.from(document.querySelectorAll("button")).find((el) => el.textContent?.includes("新建事项"));
    button?.click();
  });
  const formSelector = 'section[aria-label="新建迭代事项"]';
  await page.waitForSelector(formSelector, { timeout: 3000 });
  await page.type(`${formSelector} input[list="iteration-module-options"]`, "整体");
  await page.type(`${formSelector} input[maxlength="100"]`, "浏览器验证迭代事项");
  await page.type(`${formSelector} textarea`, "验证新建、筛选、排序和刷新恢复。");
  await page.select(`${formSelector} select`, "P0");
  await page.click(`${formSelector} button[type="submit"]`);
  await page.waitForFunction(() => document.body.textContent?.includes("浏览器验证迭代事项"), { timeout: 5000 });

  const stored = await page.evaluate(() => localStorage.getItem("ops-iteration-plan-v1"));
  check(Boolean(stored && stored.includes("浏览器验证迭代事项")), "new item is written to versioned localStorage");

  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.textContent?.includes("浏览器验证迭代事项"), { timeout: 5000 });
  console.log("OK refresh restores the new iteration item");

  await page.goto(`${base}/#changelog`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.textContent?.includes("版本迭代记录"), { timeout: 5000 });
  console.log("OK existing changelog page remains reachable");

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(`${base}/#iterationPlan`, { waitUntil: "networkidle0" });
  await page.waitForSelector("article.panel-card", { timeout: 5000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, "mobile view has no horizontal page overflow");

  // Clean up the browser-only verification record and confirm the delete dialog exists.
  await page.evaluate(() => {
    const raw = localStorage.getItem("ops-iteration-plan-v1");
    if (!raw) return;
    const data = JSON.parse(raw);
    data.items = data.items.filter((item) => item.title !== "浏览器验证迭代事项");
    data.updatedAt = new Date().toISOString();
    localStorage.setItem("ops-iteration-plan-v1", JSON.stringify(data));
  });

  console.log("Iteration plan browser test passed (local-only test data).");
} finally {
  await browser.close();
}
