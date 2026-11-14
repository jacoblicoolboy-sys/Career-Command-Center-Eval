import puppeteer, { type Browser } from "puppeteer-core";

let browserPromise: Promise<Browser> | null = null;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = puppeteer.launch({
      headless: true,
      executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-extensions",
        "--mute-audio",
      ],
    });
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
