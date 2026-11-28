import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
const executablePath = process.env.CHROME_PATH || ["/usr/local/bin/chromium", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(candidate => fs.existsSync(candidate));
if (!executablePath) throw new Error("未找到 Chromium；可通过 CHROME_PATH 指定本地浏览器。");
const evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), "career-flow-evidence-"));
const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-proxy-server"] });
const pageErrors = [];

function log(message) {
  console.log(`[career-flow] ${message}`);
}

async function setupPage(viewport) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(viewport);
  await page.setRequestInterception(true);
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin === base && url.pathname === "/api/jobs/search") {
      const companyId = url.searchParams.get("company") || "custom";
      const companyName = url.searchParams.get("companyName") || companyId;
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          company: { id: companyId, name: companyName, aliases: [], home: "" },
          keyword: url.searchParams.get("keyword") || "",
          total: 0,
          jobs: [],
          keywordGroups: [],
          status: "no-jobs",
          fetchedAt: "2026-11-28T02:00:00.000Z",
          cacheExpiresAt: "2026-11-28T02:10:00.000Z",
          notice: "浏览器验证明确模拟官网空结果；下方 fixture 不是官网返回。",
        }),
      }).catch(() => undefined);
      return;
    }
    void request.continue().catch(() => undefined);
  });
  return { context, page };
}

async function waitTest(page, id) {
  return page.waitForSelector(`[data-testid="${id}"]`, { visible: true, timeout: 20000 });
}

async function clickTest(page, id) {
  await waitTest(page, id);
  await page.$eval(`[data-testid="${id}"]`, element => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await new Promise(resolve => setTimeout(resolve, 50));
  try {
    await page.click(`[data-testid="${id}"]`);
  } catch (error) {
    const details = await page.$eval(`[data-testid="${id}"]`, element => {
      const rect = element.getBoundingClientRect();
      return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, viewport: { width: innerWidth, height: innerHeight }, scroll: { x: scrollX, y: scrollY }, documentWidth: document.documentElement.scrollWidth };
    }).catch(() => null);
    await page.screenshot({ path: path.join(evidenceDir, `click-failure-${id}.png`), fullPage: false }).catch(() => undefined);
    throw new Error(`点击 ${id} 失败：${JSON.stringify(details)}`, { cause: error });
  }
}

async function fill(page, selector, value) {
  await page.waitForSelector(selector, { visible: true });
  const inputType = await page.$eval(selector, element => element.getAttribute("type"));
  if (inputType === "date") {
    await page.$eval(selector, (element, nextValue) => {
      const input = element;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(input, nextValue);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
    return;
  }
  await page.focus(selector);
  await page.keyboard.down("Control");
  await page.keyboard.press("A");
  await page.keyboard.up("Control");
  await page.keyboard.press("Backspace");
  if (value) await page.type(selector, value);
}

async function assertNoOverflow(page, label) {
  const expectedWidth = page.viewport()?.width || 0;
  const dimensions = await page.evaluate(() => ({ width: window.innerWidth, client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(dimensions.scroll <= expectedWidth + 1 && dimensions.width <= expectedWidth + 1, `${label} 横向溢出或移动自动缩放：${JSON.stringify({ ...dimensions, expectedWidth })}`);
}

async function screenshot(page, name) {
  await new Promise(resolve => setTimeout(resolve, 500));
  await assertNoOverflow(page, name);
  await page.screenshot({ path: path.join(evidenceDir, `${name}.png`), fullPage: true });
}

async function waitForFile(directory, predicate, timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const file = fs.readdirSync(directory).find(name => predicate(name) && !name.endsWith(".crdownload"));
    if (file) return path.join(directory, file);
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error("等待浏览器下载文件超时");
}

async function open(page, hash) {
  await page.goto(`${base}/${hash}`, { waitUntil: "domcontentloaded", timeout: 60000 });
}

try {
  // 路径 A：桌面端已知公司名 -> 空官网结果 + fixture -> 原件能力 -> 报告 -> 跟进。
  const { context: contextA, page: a } = await setupPage({ width: 1440, height: 1000 });
  const downloadsA = path.join(evidenceDir, "downloads-a");
  fs.mkdirSync(downloadsA);
  const cdp = await a.createCDPSession();
  await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloadsA, eventsEnabled: true });
  await cdp.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloadsA });
  await open(a, "#companies");
  await fill(a, '[data-testid="company-search"]', "腾讯");
  await waitTest(a, "company-card-tencent");
  await clickTest(a, "search-company-tencent");
  await a.waitForFunction(() => window.location.hash.startsWith("#jobs?") && document.querySelector("#job-company")?.value === "腾讯");
  await waitTest(a, "local-job-fixtures");
  assert.match(await a.$eval('[data-testid="local-job-fixtures"]', element => element.textContent || ""), /非官网结果/);
  await screenshot(a, "path-a-jobs-desktop");
  log("A1 已知公司自动填入并发起检索；官网空结果后保留名单入口和明确 fixture");

  await clickTest(a, "evaluate-job-fixture-tencent-ai-product");
  await waitTest(a, "resume-job-context");
  assert.match(await a.$eval('[data-testid="resume-job-context"]', element => element.textContent || ""), /腾讯.*AI 产品经理/s);
  await fill(a, '[aria-label="搜索简历"]', "通用版");
  await waitTest(a, "use-resume-resume-005");
  await clickTest(a, "preview-resume-resume-005");
  await a.waitForSelector('[role="dialog"] canvas', { visible: true, timeout: 30000 });
  await a.keyboard.press("Escape");
  await a.waitForSelector('[role="dialog"]', { hidden: true });
  await clickTest(a, "download-resume-resume-005");
  const originalDownload = await waitForFile(downloadsA, name => name === "2025-06-05_通用版_陈明远.pdf");
  const originalHash = createHash("sha256").update(fs.readFileSync(originalDownload)).digest("hex");
  assert.equal(originalHash, "579599de63d97036e886cc089a83e4f862e1f65bfd933dea0a695cc5fca30bd7");
  log("A2 岗位上下文、简历搜索、真实 PDF 预览和原件 SHA-256 下载均通过");

  await clickTest(a, "use-resume-resume-005");
  await waitTest(a, "report-confirmation");
  await clickTest(a, "generate-report");
  await waitTest(a, "match-report");
  assert.equal(await a.$eval('[data-testid="match-score"]', element => element.textContent), "100");
  assert.equal(await a.$$eval('[data-testid^="dimension-"]', elements => elements.length), 4);
  await fill(a, '[data-testid="custom-summary"]', "路径 A：人工核对后的本地匹配摘要");
  const firstItem = await a.$eval('[data-testid^="custom-item-"]', element => element.value);
  await fill(a, '[data-testid^="custom-item-"]', `${firstItem}（路径 A 已编辑）`);
  await a.click('[data-testid^="custom-check-"]');
  await fill(a, '[data-testid="custom-notes"]', "路径 A 补充说明：仅用于本地评测");
  await clickTest(a, "save-customization");
  await clickTest(a, "export-markdown");
  const markdownFile = await waitForFile(downloadsA, name => name.endsWith(".md"));
  const markdown = fs.readFileSync(markdownFile, "utf8");
  assert.match(markdown, /腾讯/);
  assert.match(markdown, /resume-005/);
  assert.match(markdown, /路径 A：人工核对后的本地匹配摘要/);
  assert.match(markdown, /路径 A 补充说明：仅用于本地评测/);
  assert.match(markdown, /- \[x\]/);
  await screenshot(a, "path-a-report-desktop");
  log("A3 生成 100 分四维报告；定制编辑、勾选、保存和真实 Markdown 下载通过");

  await clickTest(a, "create-followup");
  await waitTest(a, "followup-create-form");
  await fill(a, '[data-testid="followup-title"]', "路径 A：周五前确认投递反馈");
  await fill(a, '[data-testid="followup-due-date"]', "");
  await clickTest(a, "save-followup");
  assert.match(await a.$eval('[data-testid="followup-create-form"]', element => element.textContent || ""), /请选择下次跟进日期/);
  await fill(a, '[data-testid="followup-due-date"]', "2026-12-15");
  await fill(a, '[data-testid="followup-notes"]', "路径 A 跟进备注");
  await clickTest(a, "save-followup");
  await a.waitForSelector('[data-testid^="followup-task-"]', { visible: true });
  const taskId = await a.$eval('[data-testid^="followup-task-"]', element => element.getAttribute("data-testid").replace("followup-task-", ""));
  const taskSelector = `[data-testid="followup-task-${taskId}"]`;
  assert.equal(await a.$eval(`${taskSelector} input[type="date"]`, element => element.value), "2026-12-15");
  await a.reload({ waitUntil: "domcontentloaded" });
  await waitTest(a, `followup-task-${taskId}`);
  assert.equal(await a.$eval(`${taskSelector} input[type="date"]`, element => element.value), "2026-12-15");
  assert.equal(await a.$eval(`[aria-label="跟进事项 ${taskId}"]`, element => element.value), "路径 A：周五前确认投递反馈");
  await screenshot(a, "path-a-followup-desktop");
  log("A4 非法空日期有反馈；跟进任务、日期和备注刷新后恢复");

  await clickTest(a, `task-job-${taskId}`);
  await waitTest(a, "linked-job-detail");
  assert.match(await a.$eval('[data-testid="linked-job-detail"]', element => element.textContent || ""), /腾讯/);
  await a.goBack({ waitUntil: "domcontentloaded" });
  await waitTest(a, `followup-task-${taskId}`);
  await clickTest(a, `task-report-${taskId}`);
  await waitTest(a, "match-report");
  assert.equal(await a.$eval('[data-testid="match-score"]', element => element.textContent), "100");
  assert.equal(await a.$eval('[data-testid="custom-summary"]', element => element.value), "路径 A：人工核对后的本地匹配摘要");
  await a.reload({ waitUntil: "domcontentloaded" });
  await waitTest(a, "match-report");
  assert.equal(await a.$eval('[data-testid="match-score"]', element => element.textContent), "100");
  log("A5 待办可回岗位和原报告；报告、定制及历史评分刷新后保持一致");

  await clickTest(a, "create-followup");
  await waitTest(a, "followup-create-form");
  assert.match(await a.$eval('[data-testid="followup-create-form"]', element => element.textContent || ""), /已存在同一岗位、简历和报告/);
  await clickTest(a, "save-followup");
  const countAfterDuplicate = await a.evaluate(() => JSON.parse(localStorage.getItem("career-follow-ups-v1") || "{}").tasks.length);
  assert.equal(countAfterDuplicate, 1);
  await clickTest(a, `complete-followup-${taskId}`);
  assert.match(await a.$eval(taskSelector, element => element.textContent || ""), /已完成/);
  await open(a, "#careerCopilot");
  await a.waitForSelector('iframe[title="职引 Career Copilot 求职助手"]', { visible: true });
  await contextA.close();
  log("A6 重复创建被阻止且仍只有 1 条；完成状态可用；原独立助手 iframe 保持可用");

  // 路径 B：移动端组合筛选 -> 多家公司 -> 编辑/刷新 -> 逐家检索并返回。
  const { context: contextB, page: b } = await setupPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await open(b, "#companies");
  await waitTest(b, "company-search");
  await b.select('[aria-label="公司行业"]', "游戏互动娱乐");
  await b.select('[aria-label="公司方向"]', "游戏互动娱乐");
  await waitTest(b, "company-card-netease");
  await waitTest(b, "company-card-mihoyo");
  await clickTest(b, "add-company-netease");
  await clickTest(b, "add-company-mihoyo");
  await clickTest(b, "view-list");
  const targetIds = await b.evaluate(() => JSON.parse(localStorage.getItem("career-flow-company-state-v1") || "{}").targets.map(target => ({ id: target.id, companyId: target.companyId })));
  assert.equal(targetIds.length, 2);
  const netease = targetIds.find(target => target.companyId === "netease");
  const mihoyo = targetIds.find(target => target.companyId === "mihoyo");
  assert.ok(netease && mihoyo);
  await waitTest(b, `target-${netease.id}`);
  await b.select(`[data-testid="priority-${netease.id}"]`, "high");
  await fill(b, `[data-testid="note-${netease.id}"]`, "路径 B：重点核对游戏 AI 方向");
  await fill(b, `[data-testid="tags-${netease.id}"]`, "重点, AI");
  await b.keyboard.press("Tab");
  await b.select(`[data-testid="priority-${mihoyo.id}"]`, "low");
  await b.reload({ waitUntil: "domcontentloaded" });
  await waitTest(b, `target-${netease.id}`);
  assert.equal(await b.$eval(`[data-testid="priority-${netease.id}"]`, element => element.value), "high");
  assert.equal(await b.$eval(`[data-testid="note-${netease.id}"]`, element => element.value), "路径 B：重点核对游戏 AI 方向");
  assert.equal(await b.$eval(`[data-testid="tags-${netease.id}"]`, element => element.value), "重点, AI");
  assert.equal(await b.$eval('[aria-label="名单行业"]', element => element.value), "游戏互动娱乐");
  await screenshot(b, "path-b-list-mobile-restored");
  log("B1 移动端行业+方向筛选两家公司；优先级、备注、标签在刷新后恢复，筛选上下文保留");

  for (const [index, target] of [netease, mihoyo].entries()) {
    await clickTest(b, `target-search-${target.id}`);
    await waitTest(b, "local-job-fixtures");
    const companyValue = await b.$eval("#job-company", element => element.value);
    assert.equal(companyValue, target.companyId === "netease" ? "网易" : "米哈游");
    const stored = await b.evaluate(id => JSON.parse(localStorage.getItem("career-flow-company-state-v1") || "{}").targets.find(item => item.id === id), target.id);
    assert.equal(stored.status, "started");
    assert.ok(stored.lastSearchAt);
    if (target.id === netease.id) assert.equal(stored.note, "路径 B：重点核对游戏 AI 方向");
    await screenshot(b, `path-b-search-${index + 1}-mobile`);
    await clickTest(b, "return-target-list");
    await waitTest(b, `target-${target.id}`);
    assert.equal(await b.$eval('[aria-label="名单行业"]', element => element.value), "游戏互动娱乐");
    assert.equal(await b.$eval(`[data-testid="priority-${target.id}"]`, element => element.value), target.id === netease.id ? "high" : "low");
  }
  log("B2 逐家进入岗位检索并返回；两家公司均为已发起检索，个人备注/优先级和名单筛选未丢失");

  await clickTest(b, "view-discover");
  await waitTest(b, "company-search");
  await b.select('[aria-label="公司行业"]', "all");
  await b.select('[aria-label="公司方向"]', "all");
  const customName = "CustomCompanyWithVeryLongUnbrokenName0123456789012345678901234567890123456789评测";
  await fill(b, '[data-testid="company-search"]', customName);
  await clickTest(b, "create-custom-company");
  await assertNoOverflow(b, "custom-company-mobile");
  const customTarget = await b.evaluate(() => JSON.parse(localStorage.getItem("career-flow-company-state-v1") || "{}").targets.find(target => target.companyId.startsWith("custom-company-")));
  assert.ok(customTarget);
  await clickTest(b, `search-company-${customTarget.companyId}`);
  await b.waitForSelector('[data-testid^="evaluate-job-fixture-custom-"]', { visible: true });
  await assertNoOverflow(b, "custom-jobs-mobile");
  const customEvaluationButton = await b.$eval('[data-testid^="evaluate-job-fixture-custom-"]', element => element.getAttribute("data-testid"));
  await clickTest(b, customEvaluationButton);
  await waitTest(b, "resume-job-context");
  assert.match(await b.$eval('[data-testid="resume-job-context"]', element => element.textContent || ""), /CustomCompanyWithVeryLongUnbrokenName/);
  await clickTest(b, "use-resume-resume-001");
  await clickTest(b, "generate-report");
  await waitTest(b, "match-report");
  assert.equal(await b.$eval('[data-testid="match-score"]', element => element.textContent), "13");
  for (const key of ["experience", "salary", "location"]) {
    assert.match(await b.$eval(`[data-testid="dimension-${key}"]`, element => element.textContent || ""), /信息不足/);
  }
  await screenshot(b, "path-b-custom-low-information-report-mobile");
  log("B3 自定义长名称公司无横向溢出；动态 fixture 快照可进入简历选择，缺失经验/薪资/地点均明确计 0");

  await open(b, "#careerCopilot?jobId=missing&resumeId=resume-005");
  await waitTest(b, "report-error");
  await open(b, "#resumes?jobId=missing");
  await b.waitForSelector('[role="alert"]', { visible: true });
  assert.match(await b.$eval('[role="alert"]', element => element.textContent || ""), /找不到岗位关联/);
  await open(b, "#actions?create=followup&reportId=missing");
  await b.waitForSelector('[role="alert"]', { visible: true });
  assert.match(await b.$eval('[role="alert"]', element => element.textContent || ""), /找不到报告/);
  await b.evaluate(() => localStorage.setItem("career-flow-company-state-v1", "not-json"));
  await open(b, "#companies?view=list");
  await b.waitForSelector('[role="status"]', { visible: true });
  assert.match(await b.$eval('[role="status"]', element => element.textContent || ""), /无法读取/);
  await assertNoOverflow(b, "corrupt-storage-mobile");
  log("B4 未知 jobId/reportId、缺失关联、损坏 JSON 均有明确反馈和返回路径，移动页无横向溢出");

  await open(b, "#careerCopilot");
  await b.waitForSelector('iframe[title="职引 Career Copilot 求职助手"]', { visible: true });
  await b.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("评测模拟配额不足", "QuotaExceededError"); };
    window.location.hash = "#careerCopilot?jobId=fixture-tencent-ai-product&resumeId=resume-004";
  });
  await waitTest(b, "report-confirmation");
  await clickTest(b, "generate-report");
  await waitTest(b, "match-report");
  assert.match(await b.$eval('[role="alert"]', element => element.textContent || ""), /当前会话.*刷新或关闭后会丢失/);
  await contextB.close();
  log("B5 模拟存储配额失败后，新报告仍可跨本次页面跳转读取，并明确提示刷新会丢失");

  assert.deepEqual(pageErrors, [], `浏览器页面异常：${pageErrors.join(" | ")}`);
  log(`全部完成。截图与下载证据目录：${evidenceDir}`);
} catch (error) {
  console.error(`[career-flow] 验证失败；已保留现场：${evidenceDir}`);
  throw error;
} finally {
  await browser.close();
}
