import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { findChromiumExecutable } from "./browser";
import {
  extractJobsFromCapturedResponses,
  extractJobsFromRenderedHtml,
  searchGenericCompany,
} from "./companySearch";

const dynamicHtml = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>本地模拟招聘官网 · 动态岗位</title></head>
<body>
<main>
  <h1>示例科技社会招聘</h1>
  <div class="table-main" id="job-list"><div class="loading">岗位加载中…</div></div>
</main>
<script>
fetch('/api/jobs?keyword=' + encodeURIComponent('产品经理'))
  .then(function (r) { return r.json(); })
  .then(function (payload) {
    var root = document.getElementById('job-list');
    root.innerHTML = payload.data.map(function (job) {
      return '<div class="job-row" data-position-id="' + job.positionId + '">'
        + '<span class="post ta-l" title="' + job.positionNameOpen + '">' + job.positionNameOpen + '</span>'
        + '<span class="city">' + job.workCity + '</span>'
        + '<button class="apply-btn" data-id="' + job.positionId + '">立即申请</button>'
        + '</div>';
    }).join('');
  });
</script>
</body></html>`;

const jobsPayload = {
  code: 0,
  data: [
    {
      positionId: "J1001",
      positionNameOpen: "高级产品经理",
      workCity: "北京",
      workContent: "负责招聘官网与岗位检索产品设计，协同研发完成动态页面数据接入。",
      qualification: "5 年以上 B 端产品经验，熟悉招聘系统与数据看板。",
    },
    {
      positionId: "J1002",
      positionNameOpen: "产品经理（平台方向）",
      workCity: "上海",
      workContent: "负责职位聚合、搜索筛选与推荐策略产品化。",
      qualification: "有招聘或 HR SaaS 经验者优先。",
    },
  ],
};

describe("dynamic recruitment page reproduction", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = req.url || "/";
      res.setHeader("Access-Control-Allow-Origin", "*");
      if (url.startsWith("/api/jobs")) {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(jobsPayload));
        return;
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(dynamicHtml);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("failed to bind test server");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const browserAvailable = Boolean(findChromiumExecutable());

  it.runIf(browserAvailable)(
    "renders XHR-driven non-anchor job rows instead of returning dynamic-unreadable",
    async () => {
      const result = await searchGenericCompany("本地示例科技", "产品经理", `${baseUrl}/career`);
      // 调试输出会出现在 Vitest 输出中，用于记录修复前后的 parser/status/total。
      console.log("dynamic fixture result", {
        status: result.status,
        parser: result.parser,
        total: result.total,
        warnings: result.warnings,
        titles: result.jobs.map((job) => job.title),
      });
      expect(result.total).toBeGreaterThan(0);
      expect(result.jobs.some((job) => job.title.includes("产品经理"))).toBe(true);
      expect(/XHR|动态网页|岗位卡片/.test(result.parser)).toBe(true);
      expect(result.status).not.toBe("dynamic-unreadable");
    },
    60_000
  );
});

describe("generic dynamic job extractors", () => {
  it("从 XHR JSON 的非标准岗位数组中提取岗位并生成稳定列表页链接", () => {
    const jobs = extractJobsFromCapturedResponses(
      "示例公司",
      [{
        url: "https://jobs.example.com/web/job/list",
        json: {
          code: 0,
          result: [{
            positionId: "P-1001",
            positionNameOpen: "产品经理（平台）",
            workCity: "深圳",
            workContent: "负责岗位聚合与搜索。",
            qualification: "三年以上经验。",
          }],
        },
      }],
      "https://jobs.example.com/web/job_info_list"
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toContain("产品经理");
    expect(jobs[0].location).toBe("深圳");
    expect(jobs[0].description).toContain("岗位聚合");
    expect(jobs[0].requirement).toContain("三年");
    expect(jobs[0].url).toContain("jobId=P-1001");
  });

  it("识别没有详情锚点的 div/span/button 岗位行", () => {
    const html = `
      <div class="job-list">
        <div class="job-row" data-position-id="ROW-2">
          <span class="post title" title="高级产品经理">高级产品经理</span>
          <span class="city">北京</span>
          <button class="apply-btn">申请</button>
        </div>
      </div>`;
    const jobs = extractJobsFromRenderedHtml("示例公司", html, "https://example.com/careers");
    expect(jobs.some((job) => job.title === "高级产品经理")).toBe(true);
    const job = jobs.find((item) => item.title === "高级产品经理");
    expect(job?.id).toContain("ROW-2");
    expect(job?.location).toBe("北京");
  });

  it("从 JSON-LD JobPosting 提取岗位", () => {
    const html = `
      <script type="application/ld+json">
      {"@type":"JobPosting","title":"数据产品经理","description":"负责数据产品规划","url":"https://example.com/jobs/9","jobLocation":{"address":{"addressLocality":"杭州"}}}
      </script>`;
    const jobs = extractJobsFromRenderedHtml("示例公司", html, "https://example.com/careers");
    expect(jobs.some((job) => job.title === "数据产品经理" && job.location === "杭州")).toBe(true);
    expect(jobs.find((job) => job.title === "数据产品经理")?.url).toBe("https://example.com/jobs/9");
  });
});
