import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH || "/opt/browser/chrome";
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const errors = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept());

  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click('button[type="submit"]')]);

  let unlocked = false;
  let records = [];
  await page.setRequestInterception(true);
  page.on("request", req => {
    const url = new URL(req.url());
    if (!url.pathname.startsWith("/api/library")) return req.continue();
    const path = url.pathname.replace("/api/library", "");
    const json = (body, status = 200) => req.respond({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.startsWith("/api/resumes/")) return json({ files: [] });
    if (path === "/status") return json({ configured: true, encryptionConfigured: true, unlocked, expiresIn: 900 });
    if (path === "/setup" || path === "/login") {
      unlocked = true;
      return json({ ok: true, unlocked: true });
    }
    if (path === "/lock" || path === "/logout") {
      unlocked = false;
      return json({ ok: true, unlocked: false });
    }
    if (!unlocked) return json({ error: "locked", code: "LIBRARY_LOCKED" }, 401);
    if (path === "/records" && req.method() === "GET") return json({ records });
    if (path === "/records" && req.method() === "POST") {
      const body = JSON.parse(req.postData() || "{}");
      const record = { id: `lib_${records.length + 1}`, type: body.type, data: body.data, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), attachments: [] };
      records.unshift(record);
      return json({ record });
    }
    const idMatch = path.match(/^\/records\/([^/]+)$/);
    if (idMatch && req.method() === "PUT") {
      const body = JSON.parse(req.postData() || "{}");
      records = records.map(r => r.id === idMatch[1] ? { ...r, data: body.data, updatedAt: new Date().toISOString() } : r);
      return json({ record: records.find(r => r.id === idMatch[1]) });
    }
    if (idMatch && req.method() === "DELETE") {
      records = records.filter(r => r.id !== idMatch[1]);
      return json({ ok: true });
    }
    if (path === "/ai/suggest" && req.method() === "POST") {
      return json({ suggestion: "测试建议：保持规律作息并复查。", disclaimer: "AI 输出仅为信息整理，不构成诊断。", sentFields: [] });
    }
    return json({ error: "not found" }, 404);
  });

  await page.goto(`${base}/#resumes`, { waitUntil: "networkidle0" });
  await page.waitForSelector('input[type="password"]', { timeout: 8000 });
  await page.type('.max-w-md input[type="password"]', "library-pass-2026");
  await page.click('.max-w-md button.bg-emerald-700');
  await page.waitForSelector('[data-library-tab="resume"]', { timeout: 8000 });
  const tabs = await page.$$eval("[data-library-tab]", nodes => nodes.map(n => n.textContent.trim()));
  for (const expected of ["简历库", "教育信息", "身体信息", "体检报告", "车辆信息", "其他资料"]) {
    if (!tabs.some(t => t.includes(expected))) throw new Error(`missing tab ${expected}: ${tabs.join("|")}`);
  }
  await page.waitForFunction(() => document.body.innerText.includes("简历") || document.body.innerText.includes("上传"), { timeout: 8000 });
  console.log("OK unlock and original resume subpanel mounted");

  await page.click('[data-library-tab="education"]');
  await page.waitForFunction(() => document.body.innerText.includes("还没有教育经历"));
  await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.includes("新增"))?.click());
  await page.waitForSelector('div[role="dialog"] input');
  await page.type('div[role="dialog"] input', "测试大学");
  await page.click('div[role="dialog"] button[type="button"].bg-emerald-700');
  await page.waitForFunction(() => document.body.innerText.includes("测试大学"));
  console.log("OK education create and refresh render");

  await page.click('button[aria-label="编辑"]');
  await page.waitForSelector('div[role="dialog"] input');
  await page.click('div[role="dialog"] input');
  await page.keyboard.press("End");
  await page.type('div[role="dialog"] input', "（已编辑）");
  await page.click('div[role="dialog"] button.bg-emerald-700');
  await page.waitForFunction(() => document.body.innerText.includes("测试大学（已编辑）"));
  console.log("OK education edit");

  await page.click('input[aria-label="选择用于 AI"]');
  await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.includes("获取 AI 建议"))?.click());
  await page.waitForFunction(() => document.body.innerText.includes("不构成诊断"));
  console.log("OK selected-record AI suggestion");

  await page.click('button[aria-label="删除"]');
  await page.waitForFunction(() => document.body.innerText.includes("还没有教育经历"));
  console.log("OK delete with confirm and empty state");

  for (const tab of ["body", "medical", "vehicle", "other"]) {
    await page.click(`[data-library-tab="${tab}"]`);
    await page.waitForSelector(".grid, .rounded-lg");
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 2) throw new Error(`mobile overflow ${overflow}px`);

  await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.includes("主动锁定"))?.click());
  await page.waitForSelector('input[type="password"]');
  console.log("OK tabs, mobile layout and active lock");

  if (errors.length) throw new Error(errors.join(" | "));
  console.log("Personal library browser regression passed with mocked library API.");
} finally {
  await browser.close();
}
