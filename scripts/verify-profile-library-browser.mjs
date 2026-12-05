import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
const items = { education: [], body: [], checkup: [], vehicle: [], other: [] };
let status = { hasPassword: false, unlocked: false, expiresAt: null, lockedUntil: null, sessionMinutes: 15 };
let seq = 0;

function titleFor(type, data) {
  if (type === "education") return [data.school, data.major, data.degree].filter(Boolean).join(" · ");
  if (type === "body") return `身体记录 ${data.measuredAt}`;
  if (type === "checkup") return data.reportName;
  if (type === "vehicle") return data.vehicleName;
  return `${data.category} · ${String(data.body || "").slice(0, 24)}`;
}

try {
  const page = await browser.newPage();
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click('button[type="submit"]')]);

  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== base) { void request.continue(); return; }
    if (url.pathname === "/api/profile-library/status") {
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify(status) });
      return;
    }
    if (url.pathname === "/api/profile-library/password") {
      status = { ...status, hasPassword: true, unlocked: true, expiresAt: new Date(Date.now() + 900_000).toISOString(), lockedUntil: null };
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, ...status }) });
      return;
    }
    if (url.pathname === "/api/profile-library/unlock") {
      status = { ...status, unlocked: true, expiresAt: new Date(Date.now() + 900_000).toISOString() };
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, ...status }) });
      return;
    }
    if (url.pathname === "/api/profile-library/lock") {
      status = { ...status, unlocked: false, expiresAt: null };
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, unlocked: false }) });
      return;
    }
    if (url.pathname === "/api/profile-library/items" && request.method() === "GET") {
      if (!status.unlocked) { void request.respond({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "locked" }) }); return; }
      const type = url.searchParams.get("type");
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ items: type ? items[type] || [] : Object.values(items).flat() }) });
      return;
    }
    if (url.pathname === "/api/profile-library/items" && request.method() === "POST") {
      if (!status.unlocked) { void request.respond({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "locked" }) }); return; }
      const body = JSON.parse(request.postData() || "{}");
      seq += 1;
      const item = {
        id: `item-${seq}`, type: body.type, title: titleFor(body.type, body.data || {}),
        data: body.data || {}, attachments: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      items[body.type].unshift(item);
      void request.respond({ status: 201, contentType: "application/json", body: JSON.stringify({ item }) });
      return;
    }
    if (url.pathname.startsWith("/api/profile-library/items/") && request.method() === "PATCH") {
      const id = url.pathname.split("/").pop();
      const body = JSON.parse(request.postData() || "{}");
      let found = null;
      for (const type of Object.keys(items)) found = found || items[type].find((item) => item.id === id);
      if (!found) { void request.respond({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not found" }) }); return; }
      found.data = body.data;
      found.title = titleFor(found.type, found.data);
      found.updatedAt = new Date().toISOString();
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ item: found }) });
      return;
    }
    if (url.pathname.startsWith("/api/profile-library/items/") && request.method() === "DELETE") {
      const id = url.pathname.split("/").pop();
      for (const type of Object.keys(items)) items[type] = items[type].filter((item) => item.id !== id);
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
      return;
    }
    if (url.pathname === "/api/profile-library/ai/advice") {
      void request.respond({
        status: 200, contentType: "application/json",
        body: JSON.stringify({ advice: { summary: "所选资料整体稳定。", keyPoints: ["持续记录变化"], suggestions: ["按同一日期节点继续记录"], disclaimer: "信息整理建议，不构成医疗诊断", model: "mock-model", generatedAt: new Date().toISOString() } }),
      });
      return;
    }
    if (url.pathname === "/api/resumes/files") {
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ files: [] }) });
      return;
    }
    void request.continue();
  });

  await page.goto(`${base}/#profileLibrary`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.textContent?.includes("首次设置资料库访问密码"), { timeout: 5000 });
  await page.type('input[name="profile-password"]', "profile-pass-123");
  await page.type('input[name="profile-password-confirm"]', "profile-pass-123");
  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("设置并解锁"))?.click());
  await page.waitForFunction(() => document.querySelectorAll('button[role="tab"]').length > 0, { timeout: 5000 });
  await page.waitForFunction(() => document.body.textContent?.includes("2022-03-15_产品运营_陈明远.docx"), { timeout: 5000 });
  console.log("OK profile library first-use password unlock and original resume list retained");

  await page.evaluate(() => Array.from(document.querySelectorAll('button[role="tab"]')).find((button) => button.textContent?.includes("教育信息"))?.click());
  await page.waitForFunction(() => document.body.textContent?.includes("教育信息"), { timeout: 5000 });
  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("新增教育信息"))?.click());
  await page.waitForSelector('form input[name="school"]', { timeout: 3000 });
  await page.type('input[name="school"]', "示例大学");
  await page.type('input[name="major"]', "产品设计");
  await page.type('input[name="degree"]', "本科");
  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("保存资料"))?.click());
  await page.waitForFunction(() => document.body.textContent?.includes("示例大学"), { timeout: 5000 });
  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.trim() === "编辑")?.click());
  await page.waitForSelector('form input[name="school"]', { timeout: 3000 });
  await page.click('input[name="school"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.type('input[name="school"]', "更新后的示例大学");
  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("保存资料"))?.click());
  try {
    await page.waitForFunction(() => document.body.textContent?.includes("更新后的示例大学"), { timeout: 5000 });
  } catch (error) {
    console.log("EDU_DEBUG", await page.evaluate(() => ({
      body: document.body.textContent?.slice(-600),
      form: document.querySelector('section[aria-label*="教育"]')?.textContent,
      school: document.querySelector('input[name="school"]')?.value,
      alerts: Array.from(document.querySelectorAll('[role="alert"]')).map((el) => el.textContent)
    })));
    throw error;
  }
  console.log("OK education create/edit persists through API");

  items.body.push({
    id: "body-seed",
    type: "body",
    title: "身体记录 2026-12-05",
    data: { measuredAt: "2026-12-05", heightCm: "175", weightKg: "68.5", notes: "仿真历史" },
    attachments: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  await page.evaluate(() => Array.from(document.querySelectorAll('button[role="tab"]')).find((button) => button.textContent?.includes("身体信息"))?.click());
  await page.waitForFunction(() => document.body.textContent?.includes("身体记录 2026-12-05"), { timeout: 5000 });
  await page.click('article input[type="checkbox"]');
  const adviceButton = await page.evaluateHandle(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("获取所选记录 AI 建议")));
  await adviceButton.click();
  await page.waitForFunction(() => document.body.textContent?.includes("所选资料整体稳定"), { timeout: 5000 });
  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("新增身体信息"))?.click());
  await page.waitForSelector('input[name="measuredAt"]', { timeout: 3000 });
  await page.$eval('input[name="measuredAt"]', (el) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, "2026-12-06");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.type('input[name="heightCm"]', "170");
  await page.type('input[name="weightKg"]', "70.5");
  await page.click('section[aria-label*="身体"] button[type="submit"]');
  await page.waitForFunction(() => document.body.textContent?.includes("身体记录 2026-12-06"), { timeout: 5000 });
  console.log("OK body history and selected AI advice plus decimal-weight create");

  await page.evaluate(() => window.location.hash = "#resumes?jobId=job-1");
  await page.waitForFunction(() => document.body.textContent?.includes("简历库"), { timeout: 5000 });
  console.log("OK legacy resumes deep link still enters resume subtab");

  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("主动锁定"))?.click());
  await page.waitForFunction(() => document.body.textContent?.includes("解锁个人资料库"), { timeout: 5000 });
  await page.type('input[name="profile-password"]', "profile-pass-123");
  await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("解锁资料库"))?.click());
  await page.waitForFunction(() => document.body.textContent?.includes("已解锁"), { timeout: 5000 });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) throw new Error("Profile library has horizontal overflow on mobile");
  console.log("OK profile library lock/unlock and mobile layout");

  console.log("Personal profile library browser test passed (mocked API/storage; no real cloud data).");
} finally {
  await browser.close();
}
