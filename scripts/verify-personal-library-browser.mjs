import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const executablePath = process.env.CHROME_PATH || "/opt/browser/chrome";
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);
const browser = await puppeteer.launch({ executablePath, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage"] });

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => { errors.push(String(error)); console.log("PAGEERROR", String(error)); });
  page.on("dialog", (dialog) => dialog.accept());
  await page.setViewport({ width: 390, height: 844, isMobile: true });

  await page.goto(`${base}/#resumes`, { waitUntil: "networkidle0" });
  await page.waitForSelector("form", { timeout: 10000 });
  await page.type('input[autocomplete="current-password"]', "library-pass-123");
  await page.type('input[autocomplete="new-password"]', "library-pass-123");
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/library/auth/setup") && r.ok()),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForSelector('button[role="tab"]', { timeout: 10000 });
  const resumeTab = await page.evaluate(() => document.body.innerText.includes("简历库"));
  if (!resumeTab) throw new Error("resume sub-tab missing");
  await page.waitForSelector("iframe, article, button", { timeout: 5000 });
  console.log("OK library unlock and resume sub-board mounted");

  await page.evaluate(() => [...document.querySelectorAll('button[role="tab"]')].find((b) => b.textContent.includes("教育信息"))?.click());
  await page.waitForSelector('button:not([disabled])', { timeout: 5000 });
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("新增教育信息"))?.click());
  await page.waitForSelector('[role="dialog"], form', { timeout: 5000 });
  await page.type(".fixed input[required]", "软件工程本科");
  await page.type('input[placeholder="示例大学"]', "示例大学");
  await page.type('input[placeholder="软件工程"]', "软件工程");
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/library/records") && r.request().method() === "POST" && r.ok()),
    page.evaluate(() => [...document.querySelectorAll("form button")].find((b) => b.textContent.trim() === "保存")?.click()),
  ]);
  await page.waitForFunction(() => document.body.innerText.includes("软件工程本科"), { timeout: 5000 });
  console.log("OK education record created");

  await page.goto(`${base}/#resumes?tab=education`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.innerText.includes("软件工程本科"), { timeout: 8000 });
  console.log("OK refresh recovery");

  await page.evaluate(() => [...document.querySelectorAll("article button")].find((b) => b.textContent.includes("编辑"))?.click());
  await page.waitForSelector(".fixed input", { timeout: 5000 });
  const major = await page.$('input[placeholder="软件工程"]');
  await major.click({ clickCount: 3 });
  await major.type("计算机科学");
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/library/records/") && r.request().method() === "PATCH" && r.ok()),
    page.evaluate(() => [...document.querySelectorAll("form button")].find((b) => b.textContent.trim() === "保存")?.click()),
  ]);
  await page.waitForFunction(() => document.body.innerText.includes("计算机科学"), { timeout: 5000 });
  console.log("OK edit");

  await page.evaluate(() => [...document.querySelectorAll("article button")].find((b) => b.textContent.includes("删除"))?.click());
  await page.waitForFunction(() => !document.body.innerText.includes("软件工程本科"), { timeout: 5000 });
  console.log("OK delete with confirmation");

  await page.goto(`${base}/#resumes?tab=education`, { waitUntil: "networkidle0" });
  await page.waitForSelector('button[role="tab"]', { timeout: 10000 });
  await page.waitForFunction(() => document.body.innerText.includes("当前分类还没有资料"), { timeout: 10000 });
  console.log("OK empty-state refresh before lock");

  const lockButton = await page.waitForSelector('button[aria-label="立即锁定资料库"]', { visible: true, timeout: 10000 });
  await new Promise((resolve) => setTimeout(resolve, 500));
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/library/auth/lock") && r.ok(), { timeout: 10000 }),
    lockButton.click(),
  ]);
  await page.goto(`${base}/#resumes?tab=education`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.innerText.includes("解锁个人资料库"), { timeout: 10000 });
  await page.waitForSelector('input[autocomplete="current-password"]', { visible: true, timeout: 10000 });
  await page.type('input[autocomplete="current-password"]', "library-pass-123");
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/library/auth/unlock") && r.ok(), { timeout: 10000 }),
    page.click('form button[type="submit"]'),
  ]);
  await page.waitForFunction(() => document.body.innerText.includes("简历库"), { timeout: 10000 });
  console.log("OK lock and unlock");

  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  await browser.close();
}
