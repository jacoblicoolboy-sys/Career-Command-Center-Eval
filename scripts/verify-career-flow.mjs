import assert from "node:assert/strict";
import { chmod, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer-core";

const baseUrl = process.env.CAREER_FLOW_BASE_URL || "http://127.0.0.1:3000";
const chromePath = process.env.CHROME_PATH || "/usr/local/bin/chromium";
const artifacts = process.env.CAREER_FLOW_ARTIFACTS || "/tmp/career-flow-artifacts";
const flow = process.argv[2] === "B" ? "B" : "A";
await mkdir(artifacts, { recursive: true });
const downloads = path.join(artifacts, `downloads-${Date.now()}`);
await mkdir(downloads, { recursive: true });
if (process.env.CAREER_FLOW_BROWSER_URL) {
  await chmod(artifacts, 0o777).catch(() => undefined);
  await chmod(downloads, 0o777).catch(() => undefined);
}

const browserUrl = process.env.CAREER_FLOW_BROWSER_URL || "";
const ownsBrowser = !browserUrl;
const browser = ownsBrowser
  ? await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    })
  : await puppeteer.connect({ browserURL: browserUrl, defaultViewport: null });
const evidence = [];
const pageErrors = [];
let markdownFiles = [];

function record(text) {
  evidence.push(text);
  console.log(`STEP ${text}`);
}

function watch(page, name) {
  page.on("pageerror", error => pageErrors.push(`${name}: ${error.message}`));
  page.on("crash", () => console.log(`PAGE CRASH ${name}`));
  page.on("close", () => console.log(`PAGE CLOSE ${name}`));
}

async function open(page, hash) {
  await page.goto(`${baseUrl}/${hash}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  try {
    await page.waitForSelector("header", { timeout: 30000 });
  } catch (error) {
    console.error("Browser open failed", {
      url: page.url(),
      body: await page.evaluate(() => document.body.innerText.slice(0, 1000)),
      pageErrors,
      session: await page.evaluate(async () => {
        const response = await fetch("/api/platform-auth/session", { cache: "no-store" });
        return { status: response.status, body: await response.text() };
      }),
    });
    await screenshot(page, "open-failure.png");
    throw error;
  }
}

async function resetEvalStorage(page) {
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("header", { timeout: 30000 });
}

async function waitText(page, text, timeout = 30000) {
  await page.waitForFunction(
    value => document.body.innerText.includes(value),
    { timeout },
    text,
  );
}

async function clickText(page, text, selector = "button") {
  const clicked = await page.evaluate(({ text, selector }) => {
    const element = [...document.querySelectorAll(selector)].find(node =>
      node.getClientRects().length > 0 &&
      (node.textContent || "").replace(/\s+/g, " ").includes(text),
    );
    if (!element) return false;
    element.click();
    return true;
  }, { text, selector });
  assert.equal(clicked, true, `Expected clickable ${selector} containing: ${text}`);
}

async function replaceInput(page, selector, value) {
  await page.waitForSelector(selector);
  await page.click(selector, { clickCount: 3 });
  await page.keyboard.press("Backspace");
  if (value) await page.type(selector, value);
}

async function setNativeValue(page, selector, value) {
  await page.waitForSelector(selector);
  await page.$eval(selector, (element, next) => {
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, next);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function noBodyOverflow(page, label) {
  const size = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(size.document <= size.viewport + 1, `${label}: document overflow ${JSON.stringify(size)}`);
  assert.ok(size.body <= size.viewport + 1, `${label}: body overflow ${JSON.stringify(size)}`);
  return size;
}

async function screenshot(page, name) {
  await new Promise(resolve => setTimeout(resolve, 800));
  await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
}

async function cardByCompany(page, company) {
  const cards = await page.$$("article[data-target-id]");
  for (const card of cards) {
    const text = await card.evaluate(element => element.textContent || "");
    if (text.includes(company)) return card;
  }
  throw new Error(`Target card not found for ${company}`);
}

async function clickCardButton(page, company, text) {
  const card = await cardByCompany(page, company);
  for (const button of await card.$$("button")) {
    const label = await button.evaluate(element => element.textContent || "");
    if (label.includes(text)) {
      await button.click();
      return;
    }
  }
  throw new Error(`Button ${text} not found in ${company} card`);
}

try {
  const contextA = ownsBrowser ? await browser.createBrowserContext() : browser.defaultBrowserContext();
  const page = await contextA.newPage();
  watch(page, "path-a");
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });

  if (flow === "A") {
  // Path A: known company, direct job search without adding it to the target list.
  await open(page, "#companies?view=discover");
  await resetEvalStorage(page);
  await page.waitForSelector('input[aria-label="搜索本地公司目录"]');
  await page.type('input[aria-label="搜索本地公司目录"]', "米哈游");
  await page.waitForSelector('[data-company-id="mihoyo"]');
  await page.click('[aria-label="去 米哈游 职位检索"]');
  await page.waitForFunction(() => location.hash.startsWith("#jobs?"));
  assert.equal(await page.$eval("#job-company", element => element.value), "米哈游");
  assert.ok(page.url().includes("from=companies"));
  record("A1 known company fills job search and keeps return context");

  await clickText(page, "加载本地评测岗位");
  await waitText(page, "以下 3 个岗位是可维护的虚构 fixture");
  await clickText(page, "选择简历评估");
  await page.waitForFunction(() => location.hash.startsWith("#resumes?"));
  await waitText(page, "正在为此岗位选择简历");
  assert.ok(page.url().includes("jobId="));
  await clickText(page, "选择用于匹配");
  await clickText(page, "确认用于此岗位匹配");
  await page.waitForFunction(() => location.hash.startsWith("#careerCopilot?"));
  await waitText(page, "确认本次匹配输入");
  assert.ok(page.url().includes("resumeId=resume-"));
  record("A2 jobId and resumeId are carried into assistant");

  await clickText(page, "生成确定性匹配报告");
  await waitText(page, "四维计分依据");
  await waitText(page, "已保存历史报告");
  const reportUrl = page.url();
  const reportId = new URL(reportUrl).hash.split("reportId=")[1]?.split("&")[0];
  assert.ok(reportId);
  await page.type('textarea[aria-label="定制摘要"]', " 浏览器验证：保留真实项目证据。");
  await page.type('textarea[aria-label="定制补充说明"]', "浏览器验证补充说明。");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitText(page, "四维计分依据");
  assert.ok((await page.$eval('textarea[aria-label="定制摘要"]', element => element.value)).includes("浏览器验证"));
  record("A3 deterministic report, editable summary and supplement survive refresh");
  await screenshot(page, "path-a-report.png");

  const cdp = await page.createCDPSession();
  await cdp.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await cdp.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
    eventsEnabled: true,
    ...(contextA.id ? { browserContextId: contextA.id } : {}),
  });
  await clickText(page, "导出 Markdown");
  markdownFiles = [];
  for (let attempt = 0; attempt < 50; attempt += 1) {
    markdownFiles = (await readdir(downloads)).filter(name => name.endsWith(".md"));
    if (markdownFiles.length) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(markdownFiles.length, 1, "Markdown download was not created");
  const markdown = await readFile(path.join(downloads, markdownFiles[0]), "utf8");
  assert.ok(markdown.includes("匹配总分"));
  assert.ok(markdown.includes("浏览器验证补充说明"));
  assert.ok(markdown.includes("## 定制事项"));
  record(`A4 Markdown downloaded with report and supplement (${markdownFiles[0]})`);

  await clickText(page, "创建投递跟进");
  await page.waitForFunction(() => location.hash.startsWith("#actions?"));
  await waitText(page, "从报告预填跟进事项");
  assert.ok(page.url().includes("reportId="));
  assert.ok(page.url().includes("jobId="));
  assert.ok(page.url().includes("resumeId="));
  const title = await page.$eval('input[aria-label="新跟进事项内容"]', element => element.value);
  assert.ok(title.includes("跟进投递：米哈游"));
  await setNativeValue(page, 'input[aria-label="新跟进日期"]', "2026-12-15");
  await page.type('textarea[aria-label="新跟进备注"]', " 浏览器验证备注");
  await clickText(page, "创建跟进待办");
  try {
    await waitText(page, "跟进待办已创建并保存在当前浏览器");
  } catch (error) {
    console.error("Follow-up creation did not succeed", {
      body: await page.evaluate(() => document.body.innerText.slice(-5000)),
      pageErrors,
      dueDate: await page.$eval('input[aria-label="新跟进日期"]', element => element.value).catch(() => "missing"),
    });
    await screenshot(page, "followup-failure.png");
    throw error;
  }
  await page.waitForFunction(() =>
    [...document.querySelectorAll('textarea[aria-label^="编辑跟进备注"]')]
      .some(element => element.value.includes("浏览器验证备注")),
  );
  record("A5 follow-up prefill, valid date, notes and creation succeed");

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitText(page, "全部关联任务");
  await waitText(page, "跟进投递：米哈游");
  await waitText(page, "这份报告已有跟进任务，不能重复创建");
  record("A6 follow-up survives refresh and duplicate creation is blocked with feedback");

  await clickText(page, "匹配报告");
  await waitText(page, "四维计分依据");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitText(page, "四维计分依据");
  assert.ok(page.url().includes(`reportId=${reportId}`));
  record("A7 task-to-report deep link and direct report refresh work");

  await open(page, "#careerCopilot?reportId=missing-report");
  await waitText(page, "找不到 reportId");
  await open(page, "#jobs?jobId=missing-job");
  await waitText(page, "岗位 ID 不存在");
  await open(page, "#resumes?jobId=missing-job");
  await waitText(page, "jobId 缺失或对应岗位不存在");
  await open(page, "#actions?reportId=missing-report&jobId=missing-job&resumeId=missing-resume");
  await waitText(page, "找不到 reportId 对应的匹配报告");
  record("edge cases: missing report/job/resume IDs show explicit recovery messages");
  await open(page, "#jobs?jobId=");
  await waitText(page, "岗位链接缺少 jobId");
  await open(page, "#jobs?targetId=");
  await waitText(page, "目标公司链接缺少 targetId");
  await open(page, "#resumes?jobId=");
  await waitText(page, "jobId 缺失或对应岗位不存在");
  await open(page, "#careerCopilot?reportId=");
  await waitText(page, "找不到 reportId");
  record("edge cases: empty jobId, targetId and reportId parameters are explained");

  await open(page, "#companies?view=discover");
  const customName = "本地未知评测公司";
  await page.type('input[aria-label="搜索本地公司目录"]', customName);
  await page.waitForSelector('section[aria-label="创建自定义公司"]');
  await clickText(page, "创建并加入名单");
  await waitText(page, `已创建「${customName}」并加入名单`);
  await clickText(page, "我的名单");
  await page.type(`textarea[aria-label="${customName} 个人备注"]`, "自定义公司的独立备注");
  await clickText(page, "发现公司");
  await clickText(page, "补充／编辑公共信息");
  await replaceInput(page, 'input[aria-label="编辑自定义公司行业"]', "人工智能与大模型");
  await page.select('select[aria-label="编辑自定义公司方向"]', "AI／大模型");
  await page.select('select[aria-label="编辑自定义公司类型"]', "growth");
  await page.type('textarea[aria-label="编辑自定义公司收录理由"]', "仅作为本地职业观察样本，不构成发展结论。");
  await clickText(page, "保存公共信息");
  await waitText(page, `已补充「${customName}」的公共目录信息`);
  await clickText(page, "我的名单");
  await page.waitForFunction(name => document
    .querySelector(`textarea[aria-label="${name} 个人备注"]`)?.value === "自定义公司的独立备注", {}, customName);
  record("custom company: name-only creation, later public-info completion and independent personal notes work");
  }

  if (flow === "B") {
  // Path B starts from a fresh browser process and empty temporary profile.
  const listPage = page;
  watch(listPage, "path-b");
  await listPage.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  console.log("STEP B0 opening company discovery");
  await open(listPage, "#companies?view=discover");
  await resetEvalStorage(listPage);
  console.log("STEP B0 header visible");
  await listPage.waitForSelector('select[aria-label="按职业方向筛选公司"]');
  console.log("STEP B0 filters visible");
  await setNativeValue(listPage, 'select[aria-label="按职业方向筛选公司"]', "AI／大模型");
  await listPage.select('select[aria-label="按公司类型筛选"]', "growth");
  await listPage.waitForSelector('[data-company-id="moonshot-ai"]');
  await listPage.waitForSelector('[data-company-id="deepseek"]');
  await listPage.click('[aria-label="将 月之暗面 加入目标名单"]');
  await listPage.click('[aria-label="将 深度求索 加入目标名单"]');
  await waitText(listPage, "已将「深度求索」加入目标名单");
  await clickText(listPage, "我的名单");
  await waitText(listPage, "月之暗面");
  await waitText(listPage, "深度求索");

  await cardByCompany(listPage, "月之暗面");
  await cardByCompany(listPage, "深度求索");
  await listPage.select(`select[aria-label="月之暗面 优先级"]`, "high");
  await listPage.select(`select[aria-label="深度求索 优先级"]`, "low");
  await listPage.type(`textarea[aria-label="月之暗面 个人备注"]`, "路径 B：优先核对 AI 产品团队与真实招聘页。");
  await listPage.type(`textarea[aria-label="深度求索 个人备注"]`, "路径 B：保持观察，逐家检索后返回。");
  await listPage.type(`input[aria-label="月之暗面 自定义标签"]`, "重点, AI 应用");
  await listPage.keyboard.press("Enter");
  await listPage.type(`input[aria-label="深度求索 自定义标签"]`, "观察");
  await listPage.keyboard.press("Enter");
  await listPage.select('select[aria-label="按行业筛选名单"]', "人工智能与大模型");
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 2);
  await listPage.reload({ waitUntil: "domcontentloaded" });
  await waitText(listPage, "我的名单");
  await listPage.waitForFunction(() =>
    document.querySelector('textarea[aria-label="月之暗面 个人备注"]')?.value.includes("路径 B：优先核对") &&
    document.querySelector('textarea[aria-label="深度求索 个人备注"]')?.value.includes("路径 B：保持观察"),
  );
  assert.equal(await listPage.$eval('select[aria-label="月之暗面 优先级"]', element => element.value), "high");
  assert.equal(await listPage.$eval('select[aria-label="深度求索 优先级"]', element => element.value), "low");
  assert.equal(await listPage.$eval('select[aria-label="按行业筛选名单"]', element => element.value), "人工智能与大模型");
  await listPage.type('input[aria-label="按标签筛选名单"]', "重点");
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 1);
  assert.ok(await listPage.evaluate(() => {
    const cards = [...document.querySelectorAll("article[data-target-id]")];
    return cards.length === 1 && cards[0].textContent.includes("月之暗面");
  }));
  await listPage.reload({ waitUntil: "domcontentloaded" });
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 1);
  assert.equal(await listPage.$eval('input[aria-label="按标签筛选名单"]', element => element.value), "重点");
  await replaceInput(listPage, 'input[aria-label="按标签筛选名单"]', "");
  await listPage.select('select[aria-label="按最近检索时间筛选名单"]', "never");
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 2);
  await listPage.select('select[aria-label="按最近检索时间筛选名单"]', "all");
  record("B1 two filtered companies, priorities, notes, tags, tag filtering and never-searched filtering survive refresh");
  await screenshot(listPage, "path-b-list.png");

  // First return uses browser back, exercising history and hash context.
  await clickCardButton(listPage, "月之暗面", "去职位检索");
  await listPage.waitForFunction(() => location.hash.startsWith("#jobs?"));
  assert.equal(await listPage.$eval("#job-company", element => element.value), "月之暗面");
  await clickText(listPage, "加载本地评测岗位");
  await waitText(listPage, "已加载本地评测 fixture");
  await listPage.goBack({ waitUntil: "domcontentloaded" });
  await listPage.waitForFunction(() =>
    document.querySelector('textarea[aria-label="月之暗面 个人备注"]')?.value.includes("路径 B：优先核对"),
  );
  assert.ok(listPage.url().includes("#companies?"));
  record("B2 first target search and browser-back restore list and notes");

  await listPage.select('select[aria-label="按最近检索时间筛选名单"]', "7d");
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 1);
  assert.ok(await listPage.evaluate(() => {
    const cards = [...document.querySelectorAll("article[data-target-id]")];
    return cards.length === 1 && cards[0].textContent.includes("月之暗面");
  }));
  await listPage.select('select[aria-label="按最近检索时间筛选名单"]', "all");
  await listPage.type('input[aria-label="按标签筛选名单"]', "观察");
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 1);

  // Second return uses the explicit return button.
  const deepCardAgain = await cardByCompany(listPage, "深度求索");
  const searchButton = await deepCardAgain.$("button");
  assert.ok(searchButton);
  const buttons = await deepCardAgain.$$("button");
  let clickedSearch = false;
  for (const button of buttons) {
    const text = await button.evaluate(element => element.textContent || "");
    if (text.includes("去职位检索")) {
      await button.click();
      clickedSearch = true;
      break;
    }
  }
  assert.ok(clickedSearch);
  await listPage.waitForFunction(() => location.hash.startsWith("#jobs?"));
  assert.equal(await listPage.$eval("#job-company", element => element.value), "深度求索");
  await clickText(listPage, "加载本地评测岗位");
  await waitText(listPage, "已加载本地评测 fixture");
  await clickText(listPage, "返回目标名单");
  await listPage.waitForFunction(() =>
    document.querySelector('textarea[aria-label="深度求索 个人备注"]')?.value.includes("路径 B：保持观察"),
  );
  assert.ok(listPage.url().includes("view=list"));
  assert.ok(new URL(listPage.url()).hash.includes("listIndustry="));
  assert.equal(await listPage.$eval('input[aria-label="按标签筛选名单"]', element => element.value), "观察");
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 1);
  await replaceInput(listPage, 'input[aria-label="按标签筛选名单"]', "");

  await setNativeValue(listPage, 'input[aria-label="月之暗面 最近检索时间"]', "2026-11-28T09:30");
  await listPage.reload({ waitUntil: "domcontentloaded" });
  await listPage.waitForFunction(() => document.querySelector('input[aria-label="月之暗面 最近检索时间"]')?.value === "2026-11-28T09:30");
  await listPage.select('select[aria-label="按最近检索时间筛选名单"]', "7d");
  await listPage.waitForFunction(() => document.querySelectorAll("article[data-target-id]").length === 2);
  record("B3 second search return preserves tag context; manual search-time edit and time filter survive refresh");

  await listPage.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  const listOverflow = await noBodyOverflow(listPage, "mobile company list");
  await screenshot(listPage, "mobile-companies.png");
  await clickText(listPage, "去职位检索");
  await listPage.waitForFunction(() => location.hash.startsWith("#jobs?"));
  const jobsOverflow = await noBodyOverflow(listPage, "mobile jobs");
  await screenshot(listPage, "mobile-jobs.png");
  await clickText(listPage, "加载本地评测岗位");
  await waitText(listPage, "以下 3 个岗位是可维护的虚构 fixture");
  await clickText(listPage, "选择简历评估");
  await waitText(listPage, "正在为此岗位选择简历");
  const resumeOverflow = await noBodyOverflow(listPage, "mobile resumes");
  await clickText(listPage, "选择用于匹配");
  await listPage.waitForFunction(() => [...document.querySelectorAll("button")].some(button =>
    button.textContent.includes("确认用于此岗位匹配") && !button.disabled,
  ));
  await clickText(listPage, "确认用于此岗位匹配");
  await waitText(listPage, "确认本次匹配输入");
  await clickText(listPage, "生成确定性匹配报告");
  await waitText(listPage, "四维计分依据");
  const reportOverflow = await noBodyOverflow(listPage, "mobile report");
  await screenshot(listPage, "mobile-report.png");
  await clickText(listPage, "创建投递跟进");
  await waitText(listPage, "从报告预填跟进事项");
  const actionsOverflow = await noBodyOverflow(listPage, "mobile actions");
  await screenshot(listPage, "mobile-actions.png");
  await clickText(listPage, "创建跟进待办");
  await waitText(listPage, "跟进待办已创建并保存在当前浏览器");
  record(`mobile 390px: full job → resume → report → follow-up flow completed without body overflow (${listOverflow.document}/${jobsOverflow.document}/${resumeOverflow.document}/${reportOverflow.document}/${actionsOverflow.document}px)`);
  }

  assert.deepEqual(pageErrors, [], `Browser page errors: ${pageErrors.join("\n")}`);
  const result = {
    ok: true,
    flow,
    baseUrl,
    evidence,
    pageErrors,
    artifacts,
    markdownFiles,
  };
  await writeFile(path.join(artifacts, `verification-${flow}.json`), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally {
  if (ownsBrowser) await browser.close().catch(() => undefined);
  else browser.disconnect();
}
