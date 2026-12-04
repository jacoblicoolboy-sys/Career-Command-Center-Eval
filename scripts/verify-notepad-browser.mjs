import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";
const executablePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
if (!fs.existsSync(executablePath)) throw new Error(`Chrome not found: ${executablePath}`);

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: [
    "--no-sandbox",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});

try {
  const page = await browser.newPage();
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type("#password", password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle0" }),
    page.click('button[type="submit"]'),
  ]);

  let sttCalls = 0;
  let stateCalls = 0;
  let failState = false;
  let itemSeq = 0;
  const serverItems = [
    {
      id: "seed-todo",
      title: "整理本周复盘",
      brief: "",
      detail: "查看本周进展",
      due: "",
      done: false,
      done_at: "",
      created: "2026-12-03T09:00:00",
      source: "manual",
      kind: "todo",
      tags: [],
      bucket: "now",
    },
    {
      id: "seed-note",
      title: "近期状态记录",
      brief: "",
      detail: "最近睡眠不好",
      due: "",
      done: false,
      done_at: "",
      created: "2026-12-03T09:05:00",
      source: "manual",
      kind: "note",
      tags: [],
    },
  ];

  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== base) {
      void request.continue();
      return;
    }
    if (url.pathname === "/api/state") {
      stateCalls += 1;
      if (failState) {
        void request.respond({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "mock refresh failure" }) });
        return;
      }
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: serverItems,
          config: {
            has_key: true,
            ai_enabled: true,
            stt_auto_send: false,
            stt_provider: "siliconflow",
            stt_model: "FunAudioLLM/SenseVoiceSmall",
            stt_base_url: "https://api.siliconflow.cn/v1",
            has_stt_key: true,
          },
          server_time: "2026-12-04T09:30",
        }),
      });
      return;
    }
    if (url.pathname === "/api/stt") {
      sttCalls += 1;
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ text: "明早九点去医院复查血压", model: "mock-sensevoice", provider: "siliconflow", bytes: 1024 }),
      });
      return;
    }
    if (url.pathname === "/api/ai/structure") {
      const body = JSON.parse(request.postData() || "{}");
      const kind = body.kind === "note" ? "note" : "todo";
      const draft = kind === "note"
        ? { title: "近期睡眠与工作状态", brief: "", detail: body.text, due: "", tags: [] }
        : { title: "去医院复查血压", brief: "明早九点", detail: body.text, due: "", tags: ["健康"] };
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ reply: "已生成预览", kind, drafts: [draft], mode: "ai", notice: "" }),
      });
      return;
    }
    if (url.pathname === "/api/ai/evaluate") {
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          insufficient: false,
          summary: "当前事项整体可控，优先处理健康与逾期事项。",
          focus: "先处理去医院复查血压，再整理本周复盘。",
          suggestions: ["确认明早出门时间", "完成后更新状态", "本周结束前复盘"],
          scopeLabel: "全部待办与记录（2 条）",
          dataCount: 2,
          dataSignature: "test-signature",
          generatedAt: "2026-12-04T09:31",
          mode: "ai",
          notice: "AI 建议，供参考",
        }),
      });
      return;
    }
    if (url.pathname === "/api/items" && request.method() === "POST") {
      const body = JSON.parse(request.postData() || "{}");
      itemSeq += 1;
      const item = {
        id: "saved-" + itemSeq,
        title: body.title || "未命名",
        brief: body.brief || "",
        detail: body.detail || "",
        due: body.due || "",
        done: false,
        done_at: "",
        created: "2026-12-04T09:32",
        source: body.source || "manual",
        kind: body.kind === "note" ? "note" : "todo",
        tags: Array.isArray(body.tags) ? body.tags : [],
        bucket: body.kind === "note" ? undefined : "now",
      };
      serverItems.push(item);
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ item, duplicate: false }) });
      return;
    }
    void request.continue();
  });

  await page.goto(`${base}/projects/notepad/index.html`, { waitUntil: "networkidle0" });
  await page.waitForSelector("#btnHoldMic");
  await page.waitForFunction(() => document.querySelectorAll(".item").length >= 1, { timeout: 5000 });
  const initialCacheText = await page.$eval("#cacheBar", (el) => el.textContent || "");
  if (!initialCacheText.includes("已同步")) throw new Error(`Fresh load did not show synced state: ${initialCacheText}`);

  const hold = await page.$("#btnHoldMic");
  const box = await hold.boundingBox();
  if (!box) throw new Error("Hold-to-talk button has no layout box");
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;

  // R3: short press must not start recording or call STT.
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await new Promise((resolve) => setTimeout(resolve, 120));
  await page.mouse.up();
  await new Promise((resolve) => setTimeout(resolve, 450));
  if (sttCalls !== 0) throw new Error(`Short press triggered STT: ${sttCalls}`);

  // R3: slide-up during recording cancels and must not upload.
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("正在录音"), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 350));
  await page.mouse.move(centerX, centerY - 90, { steps: 4 });
  await page.mouse.up();
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (sttCalls !== 0) throw new Error(`Cancelled slide gesture uploaded audio: ${sttCalls}`);

  // R3: threshold-based hold records and releases exactly once.
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("正在录音"), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 1800));
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("#aiInput")?.value.includes("医院"), { timeout: 5000 });
  if (sttCalls !== 1) throw new Error(`Expected one STT call after hold/release, got ${sttCalls}`);
  console.log("OK hold threshold, slide cancel and single release upload");

  await page.click("#btnClear");
  await page.click("#btnMic");
  await page.waitForFunction(() => document.querySelector("#btnMic")?.textContent?.includes("停止"), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await page.click("#btnMic");
  await page.waitForFunction(() => document.querySelector("#aiInput")?.value.includes("医院"), { timeout: 5000 });
  if (sttCalls !== 2) throw new Error(`Expected the original click mode to remain available, STT calls=${sttCalls}`);
  console.log("OK original click-to-record mode still works");

  // R5: manual/voice share the structure preview; only confirm saves.
  await page.click("#btnSend");
  await page.waitForSelector("#draftPanel:not(.hidden)", { timeout: 5000 });
  const beforeSave = await page.$$eval(".item", (nodes) => nodes.length);
  const previewTitle = await page.$eval('#draftList input[data-field="title"]', (el) => el.value);
  if (!previewTitle.includes("医院")) throw new Error("Draft title was not generated");
  await page.click("#btnConfirmDraft");
  await page.waitForSelector(".chip.health", { timeout: 5000 });
  const afterSave = await page.$$eval(".item", (nodes) => nodes.length);
  if (afterSave <= beforeSave) throw new Error("Confirmed preview did not add an item");
  console.log("OK R5 preview, edit surface, confirm-save and health tag");

  // R5: record preview is available on the note board.
  await page.click('#boardTabs button[data-board="note"]');
  await page.type("#aiInput", "最近睡眠不好，工作也有点累");
  await page.click("#btnSend");
  await page.waitForSelector("#draftPanel:not(.hidden)", { timeout: 5000 });
  const noteDraftTitle = await page.$eval('#draftList input[data-field="title"]', (el) => el.value);
  if (!noteDraftTitle.includes("睡眠")) throw new Error("Record title preview was not generated");
  await page.click("#btnConfirmDraft");
  await page.waitForFunction(() => document.body.textContent?.includes("近期睡眠与工作状态"), { timeout: 5000 });
  console.log("OK R5 record preview and save");

  // R4: both evaluation entries are manual and read-only.
  await page.click("#btnEvalOverview");
  await page.waitForFunction(() => document.querySelector("#evalOverviewBody")?.textContent?.includes("当前事项整体可控"), { timeout: 5000 });
  await page.click("#btnEvalBoard");
  await page.waitForFunction(() => document.querySelector("#evalBoardBody")?.textContent?.includes("当前事项整体可控"), { timeout: 5000 });
  console.log("OK R4 overview and board AI evaluations");

  // R2: cache renders first; refresh failure keeps cached items and shows warning.
  await page.click('#boardTabs button[data-board="todo"]');
  const cachedBefore = await page.$$eval(".item", (nodes) => nodes.length);
  if (cachedBefore < 2) throw new Error("Expected items before cache reload");
  failState = true;
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelectorAll(".item").length >= 2, { timeout: 5000 });
  const cacheText = await page.$eval("#cacheBar", (el) => el.textContent || "");
  if (!cacheText.includes("刷新失败") || !cacheText.includes("保留")) {
    throw new Error(`Refresh failure did not preserve cache: ${cacheText}`);
  }
  failState = false;
  await page.click("#btnRefreshState");
  await page.waitForFunction(() => (document.querySelector("#cacheBar")?.textContent || "").includes("已同步"), { timeout: 5000 });
  console.log("OK R2 cache-first render and refresh-failure fallback");

  console.log("Notepad browser interaction test passed (simulated microphone and mocked AI/STT/state).");
} finally {
  await browser.close();
}
