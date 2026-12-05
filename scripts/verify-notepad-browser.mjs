import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH
  || (fs.existsSync("/opt/browser/chrome") ? "/opt/browser/chrome" : "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const pageErrors = [];
const consoleErrors = [];
const apiCalls = [];
const assessmentCalls = { todo: 0, note: 0 };
let sttCalls = 0;

function json(body, status = 200) {
  return { status, contentType: "application/json", body: JSON.stringify(body) };
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("dialog", dialog => dialog.accept());

  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle0" }),
    page.click('button[type="submit"]'),
  ]);

  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== base) return request.continue();

    if (url.pathname === "/api/state") {
      const todos = Array.from({ length: 8 }, (_, i) => ({
        id: `todo-${i}`,
        title: `种子待办 ${i + 1}`,
        brief: "旧简介兼容数据",
        detail: i === 1 ? "已有详情" : "",
        due: i === 0 ? "" : `2026-12-0${(i % 5) + 1}T09:00`,
        done: false,
        kind: "todo",
        tags: i === 0 ? ["健康"] : [],
        bucket: "now",
        created: "2026-12-03T10:00",
      }));
      const notes = Array.from({ length: 3 }, (_, i) => ({
        id: `note-${i}`,
        title: `种子记录 ${i + 1}`,
        brief: "",
        detail: `记录详情 ${i + 1}`,
        due: "",
        done: false,
        kind: "note",
        tags: i === 1 ? ["健康"] : [],
        created: "2026-12-03T11:00",
      }));
      return request.respond(json({ items: [...todos, ...notes], config: { has_key: true, ai_enabled: true, stt_auto_send: false, stt_provider: "siliconflow" }, server_time: "2026-12-05T00:50" }));
    }

    if (url.pathname === "/api/stt") {
      sttCalls += 1;
      return request.respond(json({ text: "明早九点去医院复查血压", model: "mock-sensevoice", provider: "siliconflow", bytes: 1024 }));
    }

    if (url.pathname === "/api/ai") {
      const body = JSON.parse(request.postData() || "{}");
      apiCalls.push(body);
      if (body.kind === "note") {
        return request.respond(json({
          reply: "已保存记录：浏览器直接保存记录",
          kind: "note",
          items: [{ id: `ai-note-${apiCalls.length}`, title: "浏览器直接保存记录", detail: body.text, kind: "note", tags: [], created: "2026-12-05T01:00" }],
        }));
      }
      return request.respond(json({
        reply: "已直接保存待办",
        kind: "todo",
        items: [{ id: `ai-todo-${apiCalls.length}`, title: "浏览器直接保存待办", brief: "", detail: body.text, due: "2026-12-05T09:00", kind: "todo", tags: ["健康"], bucket: "now", created: "2026-12-05T01:00" }],
      }));
    }

    if (url.pathname === "/api/ai/assessment") {
      const body = JSON.parse(request.postData() || "{}");
      const scope = body.scope === "note" ? "note" : "todo";
      assessmentCalls[scope] += 1;
      return request.respond(json({
        scope,
        summary: scope === "note" ? "记录区域近期主题集中在复诊和血压。" : "待办区域有明确复诊时间和健康标签。",
        highlights: ["时间字段已紧凑展示", "健康标签集中在元信息行"],
        suggestions: ["优先完成复诊准备", "补充血压记录", "复盘后转为下一步行动"],
        dataCount: Array.isArray(body.items) ? body.items.length : 0,
        generatedAt: new Date().toISOString(),
        disclaimer: "AI 建议，供参考",
        readOnly: true,
      }));
    }

    return request.continue();
  });

  await page.goto(`${base}/projects/notepad/index.html`, { waitUntil: "networkidle0" });
  await page.waitForSelector("#btnHoldMic");
  await page.waitForFunction(() => document.body.innerText.includes("种子待办 1"));
  await page.waitForSelector(".meta-row .chip", { timeout: 5000 });

  if (await page.$("#overviewAssessment")) throw new Error("overview assessment container still exists");
  if (await page.$("#btnAssessOverview")) throw new Error("overview assessment button still exists");
  if (await page.$("#draftOverlay")) throw new Error("draft confirmation overlay still exists");
  if (await page.$(".brief")) throw new Error("brief list element should be removed");

  await page.waitForFunction(() => {
    const el = document.querySelector("#areaAssessment");
    return el && !el.classList.contains("hidden") && el.innerText.includes("总结") && el.innerText.includes("待办区域");
  }, { timeout: 9000 });
  if (assessmentCalls.todo < 1) throw new Error("todo assessment was not auto-requested");
  const borderColor = await page.$eval("#areaAssessment", el => getComputedStyle(el).borderColor);
  if (borderColor.includes("221, 214, 254") || borderColor.includes("196, 181, 253")) {
    throw new Error(`assessment still uses old purple theme: ${borderColor}`);
  }
  console.log("OK todo area auto assessment, overview/draft/brief removed, green theme");

  await page.click("#aiInput");
  await page.type("#aiInput", "明天上午复诊并带血压记录", { delay: 4 });
  await page.click("#btnSend");
  await page.waitForFunction(() => document.body.innerText.includes("浏览器直接保存待办"), { timeout: 6000 });
  if (apiCalls.length !== 1 || apiCalls[0].submitToken == null) throw new Error("direct AI save/idempotency token missing");
  console.log("OK manual input saves directly without draft confirmation");

  const hold = await page.$("#btnHoldMic");
  let box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await new Promise(resolve => setTimeout(resolve, 80));
  await page.mouse.up();
  await new Promise(resolve => setTimeout(resolve, 350));
  if (sttCalls !== 0) throw new Error(`short press triggered STT: ${sttCalls}`);

  box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent.includes("正在录音"), { timeout: 5000 });
  await new Promise(resolve => setTimeout(resolve, 1600));
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("#aiInput")?.value.includes("医院"), { timeout: 6000 });
  if (sttCalls !== 1) throw new Error(`expected one STT call, got ${sttCalls}`);
  await page.waitForFunction(() => !document.querySelector("#btnSend")?.disabled, { timeout: 5000 });
  await page.$eval("#btnSend", el => el.click());
  await page.waitForFunction(() => (document.body.innerText.match(/浏览器直接保存待办/g) || []).length >= 2, { timeout: 8000 });
  console.log("OK hold gesture and voice transcript direct-save path");

  await page.click('button[data-board="note"]');
  await page.waitForFunction(() => document.body.innerText.includes("种子记录 1"));
  await page.waitForFunction(() => {
    const el = document.querySelector("#areaAssessment");
    return el && el.innerText.includes("记录区域") && el.innerText.includes("总结");
  }, { timeout: 9000 });
  if (assessmentCalls.note < 1) throw new Error("note assessment was not auto-requested");
  await page.click("#aiInput");
  await page.type("#aiInput", "记录今天的血压复测结果", { delay: 4 });
  await page.click("#btnSend");
  await page.waitForFunction(() => document.body.innerText.includes("浏览器直接保存记录"), { timeout: 6000 });
  console.log("OK note area auto assessment and direct note save");

  await page.goto(`${base}/#iterationPlan`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.includes("版本迭代计划"));
  await page.waitForFunction(() => document.body.innerText.includes("增加版本迭代计划页面"));
  const rowCount = await page.$$eval("table tbody tr", rows => rows.length);
  if (rowCount !== 7) throw new Error(`expected 7 R1 rows, got ${rowCount}`);
  const bodyText = await page.evaluate(() => document.body.innerText);
  if (!bodyText.includes("求职助手")) throw new Error("new assistant name missing");
  if (bodyText.includes("职引助手") || bodyText.includes("职引求职助手")) throw new Error("legacy assistant name remains visible");
  console.log("OK R1 regression and R6 rename");

  await page.click('tbody tr:first-child button[aria-label="查看"]');
  await page.waitForSelector('div[role="dialog"]');
  await page.waitForFunction(() => document.querySelector('div[role="dialog"]')?.innerText.includes("详细说明"));
  await page.click('button[aria-label="关闭弹窗"]');
  await page.waitForSelector('div[role="dialog"]', { hidden: true });

  await page.click('tbody tr:first-child button[aria-label="编辑"]');
  await page.waitForSelector('div[role="dialog"] input');
  await page.click('div[role="dialog"] input');
  await page.keyboard.press("End");
  await page.type('div[role="dialog"] input', "（回归）");
  await page.click('div[role="dialog"] button[type="submit"]');
  await page.waitForFunction(() => document.querySelector("tbody tr")?.innerText.includes("（回归）"));

  await page.click('tbody tr:first-child button[aria-label="归档"]');
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 6);
  await page.evaluate(() => {
    const checkbox = [...document.querySelectorAll('input[type="checkbox"]')]
      .find(input => input.closest("label")?.textContent.includes("含归档"));
    if (checkbox && !checkbox.checked) checkbox.click();
  });
  await page.waitForFunction(() => document.body.innerText.includes("已归档"));
  await page.evaluate(() => {
    const row = [...document.querySelectorAll("tbody tr")].find(tr => tr.innerText.includes("已归档"));
    row?.querySelector('button[aria-label="取消归档"]')?.click();
  });
  await new Promise(resolve => setTimeout(resolve, 200));
  await page.evaluate(() => {
    const checkbox = [...document.querySelectorAll('input[type="checkbox"]')]
      .find(input => input.closest("label")?.textContent.includes("含归档"));
    if (checkbox?.checked) checkbox.click();
  });
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 7);

  await page.evaluate(() => [...document.querySelectorAll("button")].find(button => button.textContent.includes("新建迭代事项"))?.click());
  await page.waitForSelector('div[role="dialog"] input');
  await page.type('div[role="dialog"] input', "回归删除项");
  await page.click('div[role="dialog"] button[type="submit"]');
  await page.waitForFunction(() => document.body.innerText.includes("回归删除项"));
  await page.evaluate(() => {
    const row = [...document.querySelectorAll("tbody tr")].find(tr => tr.innerText.includes("回归删除项"));
    row?.querySelector('button[aria-label="删除"]')?.click();
  });
  await page.waitForFunction(() => !document.body.innerText.includes("回归删除项"));
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 7);
  console.log("OK R1 detail/edit/archive/delete interactions");

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.includes("版本迭代计划"));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 2) throw new Error(`mobile horizontal overflow: ${overflow}px`);
  console.log("OK mobile iteration plan layout");

  if (pageErrors.length) throw new Error(`Page errors: ${pageErrors.join(" | ")}`);
  const significant = consoleErrors.filter(text =>
    !text.includes("Manifest: Line")
    && !text.includes("favicon")
    // 本机未提供 MySQL；登录后默认 Home 中的记事本 iframe 可能在拦截器安装前请求一次真实 /api/state。
    && !text.includes("Failed to load resource: the server responded with a status of 500")
  );
  if (significant.length) throw new Error(`Console errors: ${significant.join(" | ")}`);

  console.log("Desktop/mobile browser regression passed with mocked AI/STT services.");
} finally {
  await browser.close();
}
