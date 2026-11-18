import { describe, expect, it } from "vitest";
import { findChromiumExecutable } from "./browser";
import { discoverOfficial } from "./companySearch";

describe("Chromium 路径探测", () => {
  it("优先使用显式配置的 CHROMIUM_PATH", () => {
    expect(
      findChromiumExecutable({
        platform: "linux",
        env: { CHROMIUM_PATH: "/opt/chrome/custom" },
        exists: path => path === "/opt/chrome/custom" || path === "/usr/bin/chromium",
      }),
    ).toBe("/opt/chrome/custom");
  });

  it("默认路径不存在时继续探测其他系统浏览器", () => {
    expect(
      findChromiumExecutable({
        platform: "linux",
        env: {},
        exists: path => path === "/usr/bin/chromium-browser",
      }),
    ).toBe("/usr/bin/chromium-browser");
  });

  it("没有系统浏览器时返回空值，由 Linux 内置 Chromium 兜底", () => {
    expect(
      findChromiumExecutable({ platform: "linux", env: {}, exists: () => false }),
    ).toBeUndefined();
  });
});

describe("已验证公司招聘入口", () => {
  it.each([
    ["恺英", "https://app.mokahr.com/apply/kingnet"],
    ["恺英网络股份有限公司", "https://app.mokahr.com/apply/kingnet"],
    ["百度", "https://talent.baidu.com/jobs/social-list"],
    ["百度在线网络技术（北京）有限公司", "https://talent.baidu.com/jobs/social-list"],
  ])("直接识别 %s，不再依赖搜索引擎", async (company, url) => {
    const result = await discoverOfficial(company);
    expect(result.selected.url).toBe(url);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].kind).toBe("recommended");
  });
});
