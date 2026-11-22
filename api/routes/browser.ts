import { existsSync } from "node:fs";
import puppeteer, { type Browser } from "puppeteer-core";

const BASE_ARGS = [
  "--no-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-extensions",
  "--mute-audio",
];

type PathOptions = {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (path: string) => boolean;
};

export function findChromiumExecutable(options: PathOptions = {}): string | undefined {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const exists = options.exists || existsSync;
  const candidates: Array<string | undefined> = [
    env.CHROMIUM_PATH,
    env.PUPPETEER_EXECUTABLE_PATH,
  ];

  if (platform === "linux") {
    candidates.push(
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/opt/google/chrome/chrome",
      "/snap/bin/chromium",
    );
  } else if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else if (platform === "win32") {
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA];
    for (const root of roots) {
      if (!root) continue;
      candidates.push(
        `${root}\\Google\\Chrome\\Application\\chrome.exe`,
        `${root}\\Chromium\\Application\\chrome.exe`,
      );
    }
  }

  return candidates.find((path): path is string => Boolean(path && exists(path)));
}

let browserPromise: Promise<Browser> | null = null;

async function launchBrowser(): Promise<Browser> {
  const executablePath = findChromiumExecutable();
  if (executablePath) {
    return puppeteer.launch({ headless: true, executablePath, args: BASE_ARGS });
  }

  if (process.platform === "linux") {
    const { default: chromium } = await import("@sparticuz/chromium");
    chromium.setGraphicsMode = false;
    return puppeteer.launch({
      headless: true,
      executablePath: await chromium.executablePath(),
      args: [...new Set([...chromium.args, ...BASE_ARGS])],
    });
  }

  throw new Error(
    "未找到可用的 Chrome/Chromium。请安装浏览器，或将 CHROMIUM_PATH 配置为浏览器可执行文件的完整路径。",
  );
}

async function getBrowser() {
  if (!browserPromise) {
    const promise = launchBrowser();
    browserPromise = promise;
    promise
      .then((browser) => {
        browser.on("disconnected", () => {
          // 浏览器崩溃/被系统回收后，不能继续复用已经 resolve 的失效单例。
          if (browserPromise === promise) browserPromise = null;
        });
      })
      .catch(() => {
        if (browserPromise === promise) browserPromise = null;
      });
  }
  return browserPromise;
}

export type CapturedJobResponse = {
  url: string;
  status: number;
  json: unknown;
};

export type RenderDiagnostics = {
  attempts: number;
  waitedMs: number;
  networkIdle: "idle" | "timeout" | "error";
  selectorHit: boolean;
  scrollSteps: number;
  xhrCount: number;
  jobResponseCount: number;
};

export type RenderedPage = {
  html: string;
  finalUrl: string;
  xhrResponses: CapturedJobResponse[];
  diagnostics: RenderDiagnostics;
};

const JOB_URL_PATTERN = /job|position|post|recruit|career|search|opening|talent|zhaopin|hire|employment/i;
const JOB_CARD_SELECTOR = [
  "[data-job-id]",
  "[data-position-id]",
  "[data-post-id]",
  "[class*='job-item' i]",
  "[class*='position-item' i]",
  "[class*='job-card' i]",
  "[class*='job-list' i] a[href]",
  "a[href*='job' i]",
  "a[href*='position' i]",
].join(",");

export async function renderPageHtml(url: string): Promise<RenderedPage> {
  const startedAt = Date.now();
  const browser = await getBrowser();
  const page = await browser.newPage();
  const xhrResponses: CapturedJobResponse[] = [];
  let networkIdle: RenderDiagnostics["networkIdle"] = "timeout";
  let selectorHit = false;
  let scrollSteps = 0;
  let attempts = 1;

  page.on("response", (response) => {
    try {
      const request = response.request();
      const resourceType = request.resourceType();
      const responseUrl = response.url();
      if (resourceType !== "xhr" && resourceType !== "fetch") return;
      const contentType = (response.headers()["content-type"] || "").toLowerCase();
      if (!contentType.includes("json") && !JOB_URL_PATTERN.test(responseUrl)) return;
      if (xhrResponses.length >= 30) return;
      void response
        .json()
        .then((json) => {
          xhrResponses.push({ url: responseUrl, status: response.status(), json });
        })
        .catch(() => {
          // 非 JSON 或 body 已释放：忽略，DOM 解析仍可作为兜底。
        });
    } catch {
      // 监听器不能影响主抓取流程。
    }
  });

  try {
    await page.setUserAgent(
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    );
    await page.setViewport({ width: 1440, height: 1000 });

    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    } catch (firstError) {
      // 部分招聘站首次 goto 因长连接/慢资源超时，但 DOM 可能已可用；做一次有限重试。
      attempts = 2;
      await new Promise((resolve) => setTimeout(resolve, 500));
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
      void firstError;
    }

    // 同时等待“岗位卡片选择器出现”和“网络短暂空闲”；长轮询站点可能无法 networkidle，
    // 因此不用严格 networkidle0 作为唯一门槛。
    const selectorWait = page
      .waitForSelector(JOB_CARD_SELECTOR, { timeout: 7_000 })
      .then(() => true)
      .catch(() => false);
    const idleWait = page
      .waitForNetworkIdle({ idleTime: 500, timeout: 6_000 })
      .then(() => "idle" as const)
      .catch(() => "timeout" as const);

    [selectorHit, networkIdle] = await Promise.all([selectorWait, idleWait]);

    // 缓慢滚动触发懒加载/分页卡片；每一步都给 XHR 一点返回时间。
    for (let step = 0; step < 4; step += 1) {
      await page.evaluate("window.scrollBy(0, 720)").catch(() => {});
      scrollSteps += 1;
      await new Promise((resolve) => setTimeout(resolve, 320));
    }
    await new Promise((resolve) => setTimeout(resolve, 500));

    return {
      html: await page.content(),
      finalUrl: page.url(),
      xhrResponses,
      diagnostics: {
        attempts,
        waitedMs: Date.now() - startedAt,
        networkIdle,
        selectorHit,
        scrollSteps,
        xhrCount: xhrResponses.length,
        jobResponseCount: xhrResponses.filter((item) => JOB_URL_PATTERN.test(item.url)).length,
      },
    };
  } finally {
    await page.close().catch(() => {});
  }
}
