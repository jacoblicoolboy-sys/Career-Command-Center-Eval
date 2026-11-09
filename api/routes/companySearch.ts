import { createDecipheriv } from "node:crypto";
import * as cheerio from "cheerio";
import type { OfficialJob } from "@contracts/jobs";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const THIRD_PARTY = [
  "zhipin.com",
  "bosszhipin",
  "liepin.com",
  "51job.com",
  "zhaopin.com",
  "lagou.com",
  "kanzhun.com",
  "jobui.com",
  "baike.",
  "baidu.com",
  "zhihu.com",
  "woshipm.com",
  "csdn.net",
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
];

type SearchLink = { title: string; url: string; snippet: string; score: number };
type GenericResult = { officialUrl: string; jobs: OfficialJob[]; notice?: string };

async function fetchText(url: string): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = url;
  const cookies = new Map<string, string>();

  // 部分招聘官网依赖重定向时写入的 Cookie；自动跟随不会保留它们，会反复跳转。
  for (let redirects = 0; redirects <= 6; redirects += 1) {
    const response = await fetch(currentUrl, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml",
        ...(cookies.size ? { Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; ") } : {}),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(16000),
    });

    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";", 1)[0];
      const separator = pair.indexOf("=");
      if (separator > 0) cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
    }

    if (![301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.ok) throw new Error(`页面返回 ${response.status}`);
      const text = await response.text();
      return { text, finalUrl: currentUrl };
    }
    if (redirects === 6) throw new Error("官网重定向次数过多");

    const location = response.headers.get("location");
    if (!location) throw new Error("官网返回了无效重定向");
    const nextUrl = new URL(location, currentUrl);
    if (!["http:", "https:"].includes(nextUrl.protocol)) throw new Error("官网重定向协议不受支持");
    // 跨站跳转不携带原站 Cookie。
    if (nextUrl.origin !== new URL(currentUrl).origin) cookies.clear();
    currentUrl = nextUrl.toString();
  }

  throw new Error("官网重定向次数过多");
}

function normalizeCompany(name: string): string {
  return name
    .trim()
    .replace(/(有限责任公司|股份有限公司|有限公司|集团|科技|创新)$/g, "")
    .replace(/\s/g, "")
    .toLowerCase();
}

function eligibleLink(url: string): boolean {
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol) &&
      !THIRD_PARTY.some((domain) => parsed.hostname.includes(domain));
  } catch {
    return false;
  }
}

async function bingSearch(query: string, company: string): Promise<SearchLink[]> {
  const params = new URLSearchParams({ q: query, count: "10" });
  const { text } = await fetchText(`https://cn.bing.com/search?${params}`);
  const $ = cheerio.load(text);
  const key = normalizeCompany(company);
  const results: SearchLink[] = [];
  $("li.b_algo").each((_, element) => {
    const anchor = $(element).find("h2 a").first();
    const url = anchor.attr("href") || "";
    if (!eligibleLink(url)) return;
    const title = anchor.text().trim();
    const snippet = $(element).find(".b_caption p").first().text().trim();
    const haystack = `${title} ${snippet}`.toLowerCase().replace(/\s/g, "");
    let score = 0;
    if (key && haystack.includes(key)) score += 6;
    if (/招聘|诚聘|人才|加入我们|career|jobs|join us/i.test(haystack)) score += 5;
    if (/career|jobs|join|recruit|apply|zhaopin|talent|^hr\./i.test(new URL(url).hostname)) score += 7;
    if (/social|job|career|recruit|join|position/i.test(new URL(url).pathname)) score += 4;
    if (/social|社会招聘/i.test(haystack)) score += 4;
    if (/campus|校园/i.test(haystack) && !/social|社会/i.test(haystack)) score -= 10;
    if (/新闻|投资者|产品介绍|售后服务/.test(haystack)) score -= 3;
    results.push({ title, url, snippet, score });
  });
  return results;
}

async function discoverOfficial(company: string): Promise<SearchLink> {
  // 中文公司名不加引号时，搜索引擎可能只按首字分词，返回大量无关结果。
  const queries = [`"${company}" 招聘`, `"${company}" 官方 社会招聘`];
  const groups = await Promise.all(queries.map((query) => bingSearch(query, company)));
  const unique = new Map<string, SearchLink>();
  for (const item of groups.flat()) {
    const previous = unique.get(item.url);
    if (!previous || item.score > previous.score) unique.set(item.url, item);
  }
  const candidates = [...unique.values()]
    .filter((item) => item.score >= 8)
    .sort((a, b) => b.score - a.score);
  if (!candidates.length) {
    throw new Error("暂时无法确认这家公司的官方招聘网站。可尝试输入完整公司名，例如“大疆创新”。");
  }
  // 求职检索优先社会招聘入口，避免被搜索排名更高的校招页面截走。
  const nonCampus = candidates.filter((item) =>
    !/campus|校园/i.test(`${item.url} ${item.title}`),
  );
  return nonCampus[0] || candidates[0];
}

function decryptMoka(payload: JsonRecord, ivText: string): JsonRecord {
  const encrypted = str(payload.data);
  const key = str(payload.necromancer);
  if (!encrypted || !key || !ivText) return payload;
  const decipher = createDecipheriv("aes-128-cbc", Buffer.from(key), Buffer.from(ivText));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encrypted, "base64")), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8")) as JsonRecord;
}

type JsonRecord = Record<string, unknown>;
function obj(value: unknown): JsonRecord {
  return value && typeof value === "object" ? (value as JsonRecord) : {};
}
function list(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? (value as JsonRecord[]) : [];
}
function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value);
}
function plainText(html: string): string {
  const $ = cheerio.load(html || "");
  $("p,div,li,br").each((_, el) => {
    if (el.tagName === "br") $(el).replaceWith("\n");
    else $(el).append("\n");
  });
  return $.root().text().replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
function splitJobText(text: string): { description: string; requirement: string } {
  const match = /(?:任职要求|职位要求|岗位要求|任职资格|任职条件|工作要求)[：:\s]*/.exec(text);
  if (!match || match.index == null) return { description: text, requirement: "" };
  return {
    description: text.slice(0, match.index).replace(/^(?:工作职责|职位职责|岗位职责|岗位描述)[：:\s]*/, "").trim(),
    requirement: text.slice(match.index + match[0].length).trim(),
  };
}

async function searchMoka(
  company: string,
  keyword: string,
  html: string,
  pageUrl: string,
): Promise<OfficialJob[] | null> {
  const $ = cheerio.load(html);
  const initValue = $("#init-data").attr("value");
  if (!initValue || !html.includes("TurboApply")) return null;
  const init = JSON.parse(initValue) as JsonRecord;
  const org = obj(init.org);
  const orgId = str(org.id);
  const siteId = Number(org.siteId || init.siteId);
  const iv = str(init.aesIv);
  if (!orgId || !siteId || !iv) return null;
  const origin = new URL(pageUrl).origin;
  const response = await fetch(`${origin}/api/outer/ats-apply/website/jobs/v2`, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/json",
      Accept: "application/json",
      Referer: pageUrl,
    },
    body: JSON.stringify({
      orgId,
      siteId,
      limit: 12,
      offset: 0,
      needStat: true,
      keyword,
      site: "social",
      locale: "zh-CN",
    }),
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw new Error("官网岗位接口暂时不可用");
  const encrypted = obj(await response.json());
  const decrypted = decryptMoka(encrypted, iv);
  const data = obj(obj(decrypted.data).jobs ? decrypted.data : obj(decrypted.data).data);
  const jobs = list(data.jobs);
  const base = pageUrl.split("#")[0].replace(/\/$/, "");
  return jobs.map((raw) => {
    const id = str(raw.id);
    const descriptionText = plainText(str(raw.jobDescription) || str(raw.description));
    const parts = splitJobText(descriptionText);
    const locations = list(raw.locations)
      .map((location) => str(location.cityName) || str(location.provinceName))
      .filter(Boolean);
    return {
      id,
      companyId: "custom",
      company,
      title: str(raw.title),
      location: [...new Set(locations)].join(" / ") || "地点见官网",
      category: str(obj(raw.zhineng).name) || "社会招聘",
      updatedAt: str(raw.updatedAt || raw.publishedAt).slice(0, 10) || undefined,
      description: parts.description,
      requirement: parts.requirement,
      url: `${base}/#/job/${id}`,
    } satisfies OfficialJob;
  });
}

async function searchStatic(
  company: string,
  keyword: string,
  html: string,
  pageUrl: string,
): Promise<OfficialJob[]> {
  if (!keyword) return [];
  const $ = cheerio.load(html);
  const originHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  const candidates = new Map<string, { title: string; url: string }>();
  $("a[href]").each((_, element) => {
    const anchor = $(element);
    const title = anchor.text().replace(/\s+/g, " ").trim();
    const context = anchor.parent().text().replace(/\s+/g, " ").trim();
    if (!title.includes(keyword) || title.length > 100) return;
    try {
      const url = new URL(anchor.attr("href") || "", pageUrl).toString();
      const host = new URL(url).hostname.replace(/^www\./, "");
      if (!eligibleLink(url) || (host !== originHost && !host.endsWith(`.${originHost}`))) return;
      candidates.set(url, { title, url });
    } catch {
      // 忽略无效链接。
    }
  });
  const selected = [...candidates.values()].slice(0, 10);
  return Promise.all(selected.map(async ({ title, url }) => {
    let text = "";
    try {
      const detail = await fetchText(url);
      const detail$ = cheerio.load(detail.text);
      detail$("script,style,nav,header,footer,svg").remove();
      text = (detail$("main").text() || detail$("body").text())
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 16000);
    } catch {
      // 列表链接仍可访问。
    }
    const parts = splitJobText(text);
    return {
      id: url,
      companyId: "custom",
      company,
      title,
      location: "地点见官网",
      category: "社会招聘",
      description: parts.description.slice(0, 6000),
      requirement: parts.requirement.slice(0, 6000),
      url,
    } satisfies OfficialJob;
  }));
}

export async function searchGenericCompany(company: string, keyword: string): Promise<GenericResult> {
  const official = await discoverOfficial(company);
  const page = await fetchText(official.url);
  const mokaJobs = await searchMoka(company, keyword, page.text, page.finalUrl);
  if (mokaJobs) {
    return {
      officialUrl: page.finalUrl,
      jobs: mokaJobs,
      notice: mokaJobs.length ? undefined : "已确认官方招聘网站，但没有找到匹配该关键词的岗位。",
    };
  }
  const jobs = await searchStatic(company, keyword, page.text, page.finalUrl);
  return {
    officialUrl: page.finalUrl,
    jobs,
    notice: jobs.length
      ? "该企业使用通用官网解析，详情完整度以官网页面为准。"
      : "已找到官方招聘入口，但该页面的岗位由动态程序加载，暂时无法自动读取。可打开官网继续查询。",
  };
}
