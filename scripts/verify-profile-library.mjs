import assert from "node:assert/strict";
import { writeFileSync, rmSync } from "node:fs";
import puppeteer from "puppeteer-core";

const baseUrl = process.env.BROWSER_BASE_URL || "http://127.0.0.1:3000";
const executablePath = process.env.CHROMIUM_PATH;
if (!executablePath) throw new Error("Set CHROMIUM_PATH to an installed Chromium executable");
const fixturePath = "/tmp/profile-library-fixture.pdf";
writeFileSync(fixturePath, Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]));
const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const password = "profile-browser-password";
let initialized = false;
let unlocked = false;
let expiresAt = null;
let counter = 0;
const items = [];
const aiRequests = [];

function json(request, data, status = 200, unlockCookie = false) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (unlockCookie) headers["Set-Cookie"] = "career_profile_unlock=browser-mock; Path=/; Max-Age=900; HttpOnly; SameSite=Lax";
  return request.respond({ status, headers, body: JSON.stringify(data) });
}

function title(item) {
  if (item.type === "body") return `${item.payload.heightCm} cm / ${item.payload.weightKg} kg`;
  return item.payload.school || item.payload.name || item.payload.title || "未命名资料";
}

async function clickText(page, selector, text) {
  await page.waitForFunction((query, expected) => [...document.querySelectorAll(query)].some(value => value.textContent?.trim() === expected), { timeout: 10000 }, selector, text);
  const clicked = await page.evaluate((query, expected) => {
    const element = [...document.querySelectorAll(query)].find(value => value.textContent?.trim() === expected);
    if (!(element instanceof HTMLElement)) return false;
    element.click();
    return true;
  }, selector, text);
  if (!clicked) console.error("Available elements", await page.$$eval(selector, elements => elements.map(element => element.textContent)));
  assert.equal(clicked, true, `Missing ${selector}: ${text}`);
}

async function waitText(page, text) {
  await page.waitForFunction(expected => document.body.innerText.includes(expected), { timeout: 10000 }, text);
}

async function setField(page, selector, index, value, textarea = false) {
  await page.evaluate((query, position, nextValue, isTextarea) => {
    const elements = [...document.querySelectorAll(query)].filter(element => isTextarea ? element instanceof HTMLTextAreaElement : element instanceof HTMLInputElement && element.type !== "file");
    const element = elements[position];
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) throw new Error(`Missing field ${query}[${position}]`);
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, nextValue);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, selector, index, value, textarea);
}

async function unlockIfNeeded(page) {
  await waitText(page, "解锁个人资料库");
  await setField(page, 'input[type="password"]', 0, password);
  await clickText(page, "button", "解锁");
  await page.waitForFunction(() => document.querySelector('nav[aria-label="个人资料库子板块"]'));
}

const cases = [
  { type: "education", label: "教育信息", inputs: ["仿真大学", "计算机科学", "本科", "学士", "2020-09-01", "2024-06-30"], areas: ["教育备注"], payload: { school: "仿真大学", major: "计算机科学", degree: "本科", diploma: "学士", startDate: "2020-09-01", endDate: "2024-06-30", note: "教育备注" }, attachment: true },
  { type: "body", label: "身体信息", inputs: ["172", "65", "2026-12-01"], areas: ["身体备注"], payload: { heightCm: 172, weightKg: 65, measuredAt: "2026-12-01", note: "身体备注" } },
  { type: "medical", label: "体检报告", inputs: ["年度体检", "2026-11-01", "仿真体检中心"], areas: ["收缩压｜120｜mmHg｜90-120", "体检备注"], payload: { name: "年度体检", checkedAt: "2026-11-01", organization: "仿真体检中心", metrics: [{ name: "收缩压", value: "120", unit: "mmHg", reference: "90-120" }], note: "体检备注" } },
  { type: "vehicle", label: "车辆信息", inputs: ["仿真车型", "2024-01-01", "2026-01-01", "2026-06-01"], areas: ["车辆备注"], payload: { name: "仿真车型", purchasedAt: "2024-01-01", insuredAt: "2026-01-01", inspectionAt: "2026-06-01", note: "车辆备注" } },
  { type: "other", label: "其他资料", inputs: ["仿真资料", "测试分类"], areas: ["其他备注"], payload: { title: "仿真资料", category: "测试分类", detail: "其他备注" } },
];

try {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(60000);
  await page.setViewport({ width: 1280, height: 900 });
  await page.setRequestInterception(true);
  page.on("dialog", dialog => dialog.accept());
  page.on("request", async request => {
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === "/api/platform-auth/session") return json(request, { authenticated: true, enabled: false });
    if (path === "/api/resumes/files") return json(request, { files: [] });
    if (path === "/api/profile/status") return json(request, { initialized, unlocked, expiresAt, lockedUntil: null });
    if (path === "/api/profile/setup" || path === "/api/profile/unlock") {
      initialized = true;
      unlocked = true;
      expiresAt = Date.now() + 900_000;
      return json(request, { ok: true, unlocked: true, expiresAt }, 200, true);
    }
    if (path === "/api/profile/lock") { unlocked = false; expiresAt = null; return json(request, { ok: true, unlocked: false }); }
    if (path === "/api/profile/ai/advice") {
      const body = JSON.parse(request.postData() || "{}");
      aiRequests.push(body);
      return json(request, { summary: "所选仿真资料的一般性建议", advice: ["咨询专业人员"], generatedAt: new Date().toISOString(), model: "fixture-model" });
    }
    const attachmentMatch = path.match(/^\/api\/profile\/attachments\/([^/]+)\/url$/);
    if (attachmentMatch) return json(request, { url: `https://storage.test/signed/${attachmentMatch[1]}?expires=60`, expireTime: new Date(Date.now() + 60_000).toISOString() });
    const itemMatch = path.match(/^\/api\/profile\/items\/(education|body|medical|vehicle|other)(?:\/([^/]+))?$/);
    if (itemMatch) {
      const type = itemMatch[1];
      const id = itemMatch[2];
      if (request.method() === "GET") return json(request, { items: items.filter(item => item.type === type) });
      if (request.method() === "POST" && !id) {
        const body = JSON.parse(request.postData() || "{}");
        const duplicate = items.find(item => item.requestId === body.requestId);
        if (duplicate) return json(request, { item: duplicate, deduplicated: true });
        const item = { id: `browser-item-${++counter}`, type, payload: body.payload, requestId: body.requestId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), attachments: [] };
        items.unshift(item);
        return json(request, { item, deduplicated: false }, 201);
      }
      const item = items.find(value => value.id === id && value.type === type);
      if (!item) return json(request, { error: "资料不存在" }, 404);
      if (request.method() === "PATCH") {
        item.payload = JSON.parse(request.postData() || "{}").payload;
        item.updatedAt = new Date().toISOString();
        return json(request, { item });
      }
      if (request.method() === "DELETE") {
        items.splice(items.indexOf(item), 1);
        return json(request, { ok: true });
      }
    }
    const uploadMatch = path.match(/^\/api\/profile\/items\/(education|body|medical|vehicle|other)\/([^/]+)\/attachments$/);
    if (uploadMatch && request.method() === "POST") {
      const item = items.find(value => value.id === uploadMatch[2]);
      const attachment = { id: `attachment-${item.attachments.length + 1}`, itemId: item.id, name: "fixture.pdf", contentType: "application/pdf", size: 5, createdAt: new Date().toISOString() };
      item.attachments.push(attachment);
      return json(request, { attachment }, 201);
    }
    return request.continue();
  });

  await page.goto(`${baseUrl}/#resumes`, { waitUntil: "domcontentloaded" });
  await waitText(page, "首次设置访问密码");
  const passwordInputs = await page.$$('input[type="password"]');
  await passwordInputs[0].type(password);
  await passwordInputs[1].type(password);
  await clickText(page, "button", "设置密码并解锁");
  await page.waitForSelector('nav[aria-label="个人资料库子板块"]');
  await waitText(page, "上传新简历");
  assert.equal(await page.evaluate(() => location.hash.startsWith("#resumes")), true);
  console.log("PASS setup unlock and original resume library remains default");

  await clickText(page, "button", "立即锁定");
  await unlockIfNeeded(page);
  console.log("PASS active lock and password unlock");
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });

  for (const testCase of cases) {
    await clickText(page, 'nav[aria-label="个人资料库子板块"] button', testCase.label);
    await clickText(page, "button", `新增${testCase.label}`);
    for (let index = 0; index < testCase.inputs.length; index += 1) await setField(page, "form input", index, testCase.inputs[index]);
    for (let index = 0; index < testCase.areas.length; index += 1) await setField(page, "form textarea", index, testCase.areas[index], true);
    if (testCase.attachment) await (await page.$("form input[type=file]")).uploadFile(fixturePath);
    await clickText(page, "button", "保存");
    const expectedTitle = title({ type: testCase.type, payload: testCase.payload });
    await waitText(page, expectedTitle);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitText(page, expectedTitle);
    if (testCase.attachment) await waitText(page, "短时链接");
    await page.click(`button[aria-label="编辑 ${expectedTitle}"]`);
    const lastArea = testCase.areas.length - 1;
    await setField(page, "form textarea", lastArea, "更新备注", true);
    await clickText(page, "button", "保存");
    await waitText(page, "更新备注");
    await page.click(`button[aria-label="删除 ${expectedTitle}"]`);
    await waitText(page, `暂无${testCase.label}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    console.log(`PASS ${testCase.label} mobile create/edit/delete/refresh`);
  }

  await clickText(page, 'nav[aria-label="个人资料库子板块"] button', "身体信息");
  for (const suffix of ["1", "2"]) {
    await clickText(page, "button", "新增身体信息");
    await setField(page, "form input", 0, "172");
    await setField(page, "form input", 1, "65");
    await setField(page, "form input", 2, `2026-12-0${suffix}`);
    await clickText(page, "button", "保存");
    await waitText(page, "172 cm / 65 kg");
  }
  await page.$$eval('input[type="checkbox"][aria-label^="选择 "]', elements => elements.forEach(element => element.click()));
  await clickText(page, "button", "获取所选历史 AI 建议");
  await waitText(page, "所选仿真资料的一般性建议");
  assert.equal(aiRequests.at(-1).itemIds.length, 2);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => /password|unlock/i.test(key))), false);
  console.log("PASS selected-body AI request and no password/unlock state in localStorage");
  await page.close();
} finally {
  await browser.close();
  rmSync(fixturePath, { force: true });
}
