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

  const selectBoard = async (board) => {
    await page.evaluate((value) => {
      document.querySelector(`#boardTabs button[data-board="${value}"]`)?.click();
    }, board);
  };
  let sttCalls = 0;
  let stateCalls = 0;
  let failState = false;
  let outOfOrder = false;
  let outOfOrderCalls = 0;
  let itemSeq = 0;
  const evalCalls = [];
  let aiSaveCalls = 0;
  const mockConfig = {
    has_key: true,
    ai_enabled: true,
    stt_auto_send: false,
    stt_provider: "siliconflow",
    stt_model: "FunAudioLLM/SenseVoiceSmall",
    stt_base_url: "https://api.siliconflow.cn/v1",
    has_stt_key: true,
    has_stt_local_token: false,
  };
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
      if (outOfOrder) {
        outOfOrderCalls += 1;
        const call = outOfOrderCalls;
        const item = call === 1
          ? { ...serverItems[0], id: "slow-old", title: "慢的旧响应" }
          : { ...serverItems[0], id: "fast-new", title: "快的新响应" };
        setTimeout(() => {
          try {
            void request.respond({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({
                items: [item],
                config: { has_key: true, ai_enabled: true, stt_auto_send: false },
                server_time: call === 1 ? "2026-12-04T09:33" : "2026-12-04T09:34",
              }),
            });
          } catch {
            // The first request is intentionally aborted by the second refresh.
          }
        }, call === 1 ? 700 : 50);
        return;
      }
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: serverItems,
          config: mockConfig,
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
    if (url.pathname === "/api/config" && request.method() === "POST") {
      const body = JSON.parse(request.postData() || "{}");
      if (body.stt_provider) mockConfig.stt_provider = body.stt_provider;
      if (body.stt_model) mockConfig.stt_model = body.stt_model;
      if (body.stt_base_url) mockConfig.stt_base_url = body.stt_base_url;
      if (body.stt_local_token) {
        mockConfig.has_stt_local_token = true;
        mockConfig.has_stt_key = false;
      }
      if (body.clear_stt_key) mockConfig.has_stt_key = false;
      if (body.clear_stt_local_token) mockConfig.has_stt_local_token = false;
      if (Object.prototype.hasOwnProperty.call(body, "ai_enabled")) mockConfig.ai_enabled = body.ai_enabled;
      if (Object.prototype.hasOwnProperty.call(body, "stt_auto_send")) mockConfig.stt_auto_send = body.stt_auto_send;
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ config: mockConfig }) });
      return;
    }
    if (url.pathname === "/api/ai/save") {
      aiSaveCalls += 1;
      const body = JSON.parse(request.postData() || "{}");
      if (body.text.includes("失败")) {
        void request.respond({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "mock AI failure" }) });
        return;
      }
      const kind = body.kind === "note" ? "note" : "todo";
      const baseDraft = kind === "note"
        ? { title: "近期睡眠与工作状态", brief: "", detail: body.text, due: "", tags: [] }
        : { title: "去医院复查血压", brief: "明早九点", detail: body.text, due: "", tags: ["健康"] };
      const drafts = body.text.includes("两条")
        ? [baseDraft, { title: "整理材料", brief: "", detail: body.text, due: "", tags: [] }]
        : [baseDraft];
      const items = drafts.map((draft, index) => {
        itemSeq += 1;
        return {
          id: "saved-" + itemSeq,
          title: draft.title,
          brief: draft.brief || "",
          detail: draft.detail || "",
          due: draft.due || "",
          done: false,
          done_at: "",
          created: "2026-12-04T09:32",
          source: body.source || "manual",
          kind,
          tags: Array.isArray(draft.tags) ? draft.tags : [],
          bucket: kind === "note" ? undefined : "now",
          client_key: (body.client_request_id || "batch") + ":" + index,
        };
      });
      serverItems.push(...items);
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ reply: "已直接保存", items, kind, duplicate: false, mode: "ai", notice: "" }),
      });
      return;
    }
    if (url.pathname === "/api/ai/evaluate") {
      const body = JSON.parse(request.postData() || "{}");
      evalCalls.push((body.board || "?") + ":" + (body.filter || "all"));
      const note = body.board === "note";
      void request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          insufficient: false,
          summary: note ? "当前记录主题稳定，睡眠和状态值得继续关注。" : "当前事项整体可控，优先处理健康与逾期事项。",
          focus: note ? "关注近期重复出现的睡眠问题。" : "先处理去医院复查血压，再整理本周复盘。",
          suggestions: note
            ? ["继续记录睡眠变化", "把可行动内容转成待办"]
            : ["确认明早出门时间", "完成后更新状态", "本周结束前复盘"],
          scopeLabel: note ? "当前记录（1 条）" : "当前待办 · 全部（2 条）",
          dataCount: note ? 1 : 2,
          dataSignature: "",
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
  await page.waitForFunction(() => document.querySelector("#evalBoardBody")?.textContent?.includes("当前事项整体可控"), { timeout: 5000 });
  if (await page.$("#btnEvalOverview")) throw new Error("Overview evaluation button still exists");
  if (await page.$("#evalOverviewBody")) throw new Error("Overview evaluation card still exists");
  if (await page.$("#btnEvalBoard")) throw new Error("Manual board evaluation button still exists");
  if (evalCalls.length !== 1) throw new Error(`Expected one initial auto evaluation, got ${evalCalls.join(",")}`);
  const evalCacheRaw = await page.evaluate(() => localStorage.getItem("career-ops-notepad-eval-cache-v1") || "");
  if (!evalCacheRaw.includes("todo:all")) throw new Error("Daily evaluation cache was not written");
  const evalCallsBeforeReload = evalCalls.length;
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelector("#evalBoardBody")?.textContent?.includes("当前事项整体可控"), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (evalCalls.length !== evalCallsBeforeReload) {
    throw new Error("Same-day evaluation cache did not prevent a duplicate model call");
  }
  console.log("OK R4 same-day cache prevents duplicate evaluation after reload");

  // R7: switch to local FunASR and back, verifying fields persist in settings.
  await page.click("#btnSettings");
  await page.waitForSelector("#overlay:not(.hidden)", { timeout: 3000 });
  await page.select("#cfgSttProvider", "funasr-local");
  const localModel = await page.$eval("#cfgStt", (el) => el.value);
  const localBase = await page.$eval("#cfgSttBase", (el) => el.value);
  if (localModel !== "sensevoice" || !localBase.includes("127.0.0.1:8000")) {
    throw new Error(`Local FunASR defaults were not applied: ${localModel} @ ${localBase}`);
  }
  await page.click("#btnSaveCfg");
  await page.waitForFunction(() => document.querySelector("#overlay")?.classList.contains("hidden"), { timeout: 3000 });
  await page.click("#btnSettings");
  await page.waitForSelector("#overlay:not(.hidden)", { timeout: 3000 });
  if (await page.$eval("#cfgSttProvider", (el) => el.value) !== "funasr-local") {
    throw new Error("Local FunASR provider did not persist in settings");
  }
  await page.select("#cfgSttProvider", "siliconflow");
  await page.click("#btnSaveCfg");
  await page.waitForFunction(() => document.querySelector("#overlay")?.classList.contains("hidden"), { timeout: 3000 });
  console.log("OK R7 siliconflow/funasr-local settings switch and persistence");

  // R2: two overlapping refreshes must only apply the newest response.
  outOfOrder = true;
  outOfOrderCalls = 0;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await new Promise((resolve) => setTimeout(resolve, 60));
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  try {
    await page.waitForFunction(() => document.body.textContent?.includes("快的新响应"), { timeout: 5000 });
  } catch (error) {
    console.log("ORDER_DEBUG", await page.evaluate(() => ({
      body: document.body.textContent?.slice(0, 500),
      cache: document.querySelector("#cacheText")?.textContent,
      items: document.querySelectorAll(".item").length,
      board: document.querySelector('#boardTabs button.on')?.getAttribute('data-board')
    })), { outOfOrderCalls, stateCalls });
    throw error;
  }
  await new Promise((resolve) => setTimeout(resolve, 900));
  const outOfOrderText = await page.$eval("#list", (el) => el.textContent || "");
  if (outOfOrderText.includes("慢的旧响应")) throw new Error("Stale request overwrote the newest state");
  outOfOrder = false;
  await page.click("#btnRefreshState");
  await page.waitForFunction(() => !document.body.textContent?.includes("快的新响应"), { timeout: 5000 });
  console.log("OK R2 overlapping refreshes only apply the newest response");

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

  // R3: quick scrolling movement before the threshold must not start recording.
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX, centerY + 36, { steps: 3 });
  await page.mouse.up();
  await new Promise((resolve) => setTimeout(resolve, 450));
  if (sttCalls !== 0) throw new Error(`Quick scroll gesture triggered STT: ${sttCalls}`);
  if (!(await page.$eval("#btnHoldMic", (el) => el.textContent || "")).includes("按住说话")) {
    throw new Error("Quick scroll gesture left hold button in a wrong state");
  }
  console.log("OK R3 quick-scroll prevention does not start recording");

  // R3: slide-up during recording cancels and must not upload.
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("正在录音"), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 350));
  await page.mouse.move(centerX, centerY - 90, { steps: 4 });
  await page.mouse.up();
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (sttCalls !== 0) throw new Error(`Cancelled slide gesture uploaded audio: ${sttCalls}`);

  // R3: pagehide must release the recorder and leave the button reusable.
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector("#btnHoldMic")?.textContent?.includes("正在录音"), { timeout: 5000 });
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.mouse.up();
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (sttCalls !== 0) throw new Error(`Interrupted recording uploaded audio: ${sttCalls}`);
  const idleText = await page.$eval("#btnHoldMic", (el) => el.textContent || "");
  if (!idleText.includes("按住说话")) throw new Error("Interrupted recording left the hold button stuck");
  console.log("OK R3 pagehide interruption releases microphone and resets state");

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

  // R5: manual/voice input goes through AI and saves directly, without a preview dialog.
  const beforeSave = await page.$$eval(".item", (nodes) => nodes.length);
  await page.click("#btnSend");
  await page.waitForSelector(".chip.health", { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector("#aiInput")?.value === "", { timeout: 5000 });
  const afterSave = await page.$$eval(".item", (nodes) => nodes.length);
  if (afterSave <= beforeSave) throw new Error("Direct AI save did not add an item");
  if (await page.$("#draftPanel, #btnConfirmDraft")) throw new Error("Draft confirmation UI still exists");
  if (aiSaveCalls !== 1) throw new Error(`Expected one direct AI save call, got ${aiSaveCalls}`);
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (evalCalls.filter((key) => key.startsWith("todo:")).length < 2) {
    throw new Error("Saving a todo did not trigger an automatic evaluation refresh");
  }
  console.log("OK R5 manual/voice AI input saves directly and evaluation auto-refreshes");

  // R5: record board also saves directly.
  await selectBoard("note");
  await page.type("#aiInput", "最近睡眠不好，工作也有点累");
  await page.click("#btnSend");
  await page.waitForFunction(() => document.body.textContent?.includes("近期睡眠与工作状态"), { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector("#aiInput")?.value === "", { timeout: 5000 });
  if (aiSaveCalls !== 2) throw new Error(`Expected record direct save call, got ${aiSaveCalls}`);
  console.log("OK R5 record input saves directly");

  // R5: AI failure preserves the original text and creates nothing.
  const beforeFailure = await page.$$eval(".item", (nodes) => nodes.length);
  await page.$eval("#aiInput", (el) => {
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.type("#aiInput", "失败测试：这条不要保存");
  await page.click("#btnSend");
  await page.waitForFunction(() => (document.querySelector("#aiMsg")?.textContent || "").includes("失败"), { timeout: 5000 });
  const afterFailure = await page.$$eval(".item", (nodes) => nodes.length);
  const preserved = await page.$eval("#aiInput", (el) => el.value);
  if (afterFailure !== beforeFailure || !preserved.includes("失败测试")) {
    throw new Error("AI failure did not preserve original text / avoid empty item");
  }
  console.log("OK R5 failure preserves original text and creates no item");

  // R4: record evaluation auto-refreshes; switching back uses the daily cache.
  await selectBoard("note");
  try {
    await page.waitForFunction(() => document.querySelector("#boardEvalTitle")?.textContent?.includes("AI 记录评估"), { timeout: 5000 });
  } catch (error) {
    console.log("NOTE_TITLE_DEBUG", await page.evaluate(() => ({
      title: document.querySelector("#boardEvalTitle")?.textContent,
      board: document.querySelector('#boardTabs button.on')?.getAttribute('data-board'),
      active: document.activeElement?.getAttribute("data-board"),
      aiMsg: document.querySelector("#aiMsg")?.textContent
    })));
    throw error;
  }
  try {
    await page.waitForFunction(() => {
      const text = document.querySelector("#evalBoardBody")?.textContent || "";
      return text.includes("当前记录") || text.includes("当前记录主题稳定");
    }, { timeout: 5000 });
  } catch (error) {
    console.log("NOTE_EVAL_DEBUG", await page.evaluate(() => ({
      title: document.querySelector("#boardEvalTitle")?.textContent,
      status: document.querySelector("#evalBoardStatus")?.textContent,
      body: document.querySelector("#evalBoardBody")?.textContent,
      board: document.querySelector('#boardTabs button.on')?.getAttribute('data-board')
    })));
    throw error;
  }
  await selectBoard("todo");
  try {
    await page.waitForFunction(() => {
      const text = document.querySelector("#evalBoardBody")?.textContent || "";
      return text.includes("当前待办") || text.includes("当前事项整体可控");
    }, { timeout: 5000 });
  } catch (error) {
    console.log("TODO_EVAL_DEBUG", await page.evaluate(() => ({
      title: document.querySelector("#boardEvalTitle")?.textContent,
      status: document.querySelector("#evalBoardStatus")?.textContent,
      body: document.querySelector("#evalBoardBody")?.textContent,
      board: document.querySelector('#boardTabs button.on')?.getAttribute('data-board'),
      evalCache: localStorage.getItem("career-ops-notepad-eval-cache-v1")
    })), { evalCalls });
    throw error;
  }
  const evalCacheAfterBoards = await page.evaluate(() => localStorage.getItem("career-ops-notepad-eval-cache-v1") || "");
  if (!evalCacheAfterBoards.includes("note") || !evalCacheAfterBoards.includes("todo:all")) {
    throw new Error("Per-board daily evaluation cache entries were not written");
  }
  console.log("OK R4 both boards auto-evaluate and per-board daily cache is used");

  // R2: cache renders first; refresh failure keeps cached items and shows warning.
  await selectBoard("todo");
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
  await page.evaluate(() => document.querySelector("#btnRefreshState")?.click());
  try {
    await page.waitForFunction(() => (document.querySelector("#cacheBar")?.textContent || "").includes("已同步"), { timeout: 5000 });
  } catch (error) {
    console.log("CACHE_DEBUG", await page.evaluate(() => ({
      cache: document.querySelector("#cacheBar")?.textContent,
      button: document.querySelector("#btnRefreshState")?.textContent,
      disabled: document.querySelector("#btnRefreshState")?.disabled,
      items: document.querySelectorAll(".item").length
    })), { stateCalls });
    throw error;
  }
  console.log("OK R2 cache-first render and refresh-failure fallback");

  console.log("Notepad browser interaction test passed (simulated microphone and mocked AI/STT/state).");
} finally {
  await browser.close();
}
