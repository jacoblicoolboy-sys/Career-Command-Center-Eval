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
    browserPromise = launchBrowser();
    browserPromise.catch(() => {
      browserPromise = null;
    });
  }
  return browserPromise;
}

export type RenderedPage = {
  html: string;
  finalUrl: string;
};

export async function renderPageHtml(url: string): Promise<RenderedPage> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setUserAgent(
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    );
    await page.setViewport({ width: 1440, height: 1000 });
    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    });
    // 招聘站通常在首屏后继续请求岗位接口；等待一个短窗口，避免慢轮询拖住检索。
    await page
      .waitForNetworkIdle({ idleTime: 500, timeout: 5_000 })
      .catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 600));
    return {
      html: await page.content(),
      finalUrl: page.url(),
    };
  } finally {
    await page.close().catch(() => {});
  }
}
