import { createDecipheriv } from "node:crypto";
import * as cheerio from "cheerio";
import {
  jobKeywordGroups,
  type JobCandidate,
  type JobKeywordGroup,
  type JobSearchStatus,
  type OfficialJob,
} from "@contracts/jobs";
import { renderPageHtml } from "./browser";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const VERIFIED_OFFICIALS: Array<{
  aliases: string[];
  title: string;
  url: string;
  snippet: string;
}> = [
  {
    aliases: ["恺英", "恺英网络", "恺英网络股份有限公司", "kingnet"],
    title: "恺英网络股份有限公司 - 社会招聘",
    url: "https://app.mokahr.com/apply/kingnet",
    snippet: "恺英网络官方 Moka 社会招聘入口",
  },
  {
    aliases: ["百度", "百度公司", "百度集团", "百度在线网络技术", "百度在线网络技术北京", "baidu"],
    title: "百度招聘 - 社会招聘",
    url: "https://talent.baidu.com/jobs/social-list",
    snippet: "百度官方社会招聘入口",
  },
];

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

type JsonRecord = Record<string, unknown>;

type SearchLink = {
  title: string;
  url: string;
  snippet: string;
  score: number;
};

export type OfficialDiscovery = {
  selected: SearchLink;
  candidates: JobCandidate[];
};

export type GenericSearchResult = {
  officialUrl: string;
  keywordGroups: JobKeywordGroup[];
  total: number;
  jobs: OfficialJob[];
  status: JobSearchStatus;
  parser: string;
  notice?: string;
  warnings: string[];
};

type QueryPlanItem = {
  groupIndex: number;
  term: string;
  detailLimit: number;
};

type ParsedPage = {
  groups: JobKeywordGroup[];
  parser: string;
};

function obj(value: unknown): JsonRecord {
  return value && typeof value === "object" ? (value as JsonRecord) : {};
}

function list(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? (value as JsonRecord[]) : [];
}

function str(value: unknown): string {
  return typeof value === "string"
    ? value.trim()
    : value == null
      ? ""
      : String(value);
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s/g, "");
}

async function fetchText(
  url: string
): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = url;
  const cookies = new Map<string, string>();

  // 部分招聘官网依赖重定向时写入的 Cookie；自动跟随不会保留它们，会反复跳转。
  for (let redirects = 0; redirects <= 6; redirects += 1) {
    const response = await fetch(currentUrl, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml",
        ...(cookies.size
          ? {
              Cookie: [...cookies]
                .map(([key, value]) => `${key}=${value}`)
                .join("; "),
            }
          : {}),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(16_000),
    });

    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";", 1)[0];
      const separator = pair.indexOf("=");
      if (separator > 0)
        cookies.set(
          pair.slice(0, separator).trim(),
          pair.slice(separator + 1).trim()
        );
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
    if (!["http:", "https:"].includes(nextUrl.protocol))
      throw new Error("官网重定向协议不受支持");
    if (nextUrl.origin !== new URL(currentUrl).origin) cookies.clear();
    currentUrl = nextUrl.toString();
  }

  throw new Error("官网重定向次数过多");
}

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(18_000),
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      ...(init.headers || {}),
    },
  });
  if (!response.ok) throw new Error(`接口返回 ${response.status}`);
  return (await response.json()) as T;
}

function normalizeCompany(name: string): string {
  return name
    .trim()
    .replace(/(有限责任公司|股份有限公司|有限公司|集团|科技|创新)$/g, "")
    .replace(/\s/g, "")
    .toLowerCase();
}

function verifiedOfficial(company: string): SearchLink | null {
  const key = normalizeCompany(company).replace(/[（）()]/g, "");
  const entry = VERIFIED_OFFICIALS.find(item =>
    item.aliases.some(alias => {
      const normalized = normalizeCompany(alias).replace(/[（）()]/g, "");
      return key === normalized || (normalized.length >= 4 && key.includes(normalized));
    })
  );
  if (!entry) return null;
  return {
    title: entry.title,
    url: entry.url,
    snippet: entry.snippet,
    score: 100,
  };
}

function eligibleLink(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      ["http:", "https:"].includes(parsed.protocol) &&
      !THIRD_PARTY.some(domain => parsed.hostname.includes(domain))
    );
  } catch {
    return false;
  }
}

async function bingSearch(
  query: string,
  company: string
): Promise<SearchLink[]> {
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
    if (/招聘|诚聘|人才|加入我们|career|jobs|join us/i.test(haystack))
      score += 5;
    if (
      /career|jobs|join|recruit|apply|zhaopin|talent|^hr\./i.test(
        new URL(url).hostname
      )
    )
      score += 7;
    if (/social|job|career|recruit|join|position/i.test(new URL(url).pathname))
      score += 4;
    if (/social|社会招聘/i.test(haystack)) score += 4;
    if (/campus|校园/i.test(haystack) && !/social|社会/i.test(haystack))
      score -= 10;
    if (/新闻|投资者|产品介绍|售后服务/.test(haystack)) score -= 3;
    results.push({ title, url, snippet, score });
  });
  return results;
}

export async function discoverOfficial(
  company: string
): Promise<OfficialDiscovery> {
  const verified = verifiedOfficial(company);
  if (verified) {
    return {
      selected: verified,
      candidates: [{ ...verified, kind: "recommended" }],
    };
  }
  // 中文公司名不加引号时，搜索引擎可能只按首字分词，返回大量无关结果。
  const queries = [`"${company}" 招聘`, `"${company}" 官方 社会招聘`];
  const groups = await Promise.all(
    queries.map(query => bingSearch(query, company))
  );
  const unique = new Map<string, SearchLink>();
  for (const item of groups.flat()) {
    const previous = unique.get(item.url);
    if (!previous || item.score > previous.score) unique.set(item.url, item);
  }
  const ranked = [...unique.values()].sort((a, b) => b.score - a.score);
  const confirmed = ranked.filter(item => item.score >= 8);
  if (!confirmed.length) {
    throw new Error(
      "暂时无法确认这家公司的官方招聘网站。可尝试输入完整公司名，例如“大疆创新”。"
    );
  }

  // 求职检索优先社会招聘入口，避免被搜索排名更高的校招页面截走。
  const selected =
    confirmed.find(item => !/campus|校园/i.test(`${item.url} ${item.title}`)) ||
    confirmed[0];
  const candidates = ranked
    .filter(item => item.score >= 5)
    .slice(0, 6)
    .map(item => ({
      title: item.title,
      url: item.url,
      snippet: item.snippet,
      score: item.score,
      kind:
        item.url === selected.url
          ? ("recommended" as const)
          : ("alternative" as const),
    }));

  return { selected, candidates };
}

function buildQueryPlan(keyword: string): {
  groups: JobKeywordGroup[];
  plan: QueryPlanItem[];
} {
  const groups = jobKeywordGroups(keyword).map(group => ({
    ...group,
    jobs: [],
    total: 0,
  }));
  if (!keyword.trim())
    return { groups, plan: [{ groupIndex: 0, term: "", detailLimit: 12 }] };

  return {
    groups,
    plan: groups.flatMap((group, groupIndex) =>
      (group.terms.length ? group.terms : [""])
        .slice(0, groupIndex === 0 ? 1 : 5)
        .map(term => ({
          groupIndex,
          term,
          detailLimit: groupIndex === 0 ? 12 : 4,
        }))
    ),
  };
}

function classifyJobs(
  jobs: OfficialJob[],
  groups: JobKeywordGroup[]
): JobKeywordGroup[] {
  const output = groups.map(group => ({
    ...group,
    jobs: [] as OfficialJob[],
    total: 0,
  }));
  const seen = new Set<string>();
  for (const job of jobs) {
    const key = job.url || `${job.companyId}:${job.id}:${job.title}`;
    if (!key || seen.has(key)) continue;
    const title = normalizeText(job.title);
    const groupIndex = groups.findIndex(group => {
      if (!group.terms.length) return true;
      return group.terms.some(term => title.includes(normalizeText(term)));
    });
    if (groupIndex < 0) continue;
    seen.add(key);
    output[groupIndex].jobs.push(job);
  }
  return output.map(group => ({ ...group, total: group.jobs.length }));
}

function mergeGroups(
  current: JobKeywordGroup[],
  incoming: JobKeywordGroup[]
): JobKeywordGroup[] {
  const output = current.map(group => ({ ...group, jobs: [...group.jobs] }));
  const seen = new Set(output.flatMap(group => group.jobs.map(job => job.url)));
  incoming.forEach((group, index) => {
    for (const job of group.jobs) {
      if (seen.has(job.url)) continue;
      seen.add(job.url);
      output[index]?.jobs.push(job);
    }
  });
  return output.map(group => ({ ...group, total: group.jobs.length }));
}

function plainText(html: string): string {
  const $ = cheerio.load(html || "");
  $("p,div,li,br").each((_, el) => {
    if (el.tagName === "br") $(el).replaceWith("\n");
    else $(el).append("\n");
  });
  return $.root()
    .text()
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function splitJobText(text: string): {
  description: string;
  requirement: string;
} {
  const match =
    /(?:任职要求|职位要求|岗位要求|任职资格|任职条件|工作要求)[：:\s]*/.exec(
      text
    );
  if (!match || match.index == null)
    return { description: text, requirement: "" };
  return {
    description: text
      .slice(0, match.index)
      .replace(/^(?:工作职责|职位职责|岗位职责|岗位描述)[：:\s]*/, "")
      .trim(),
    requirement: text.slice(match.index + match[0].length).trim(),
  };
}

function dateOnly(value: unknown): string | undefined {
  const text = str(value);
  if (!text) return undefined;
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return text.slice(0, 10);
}

function decryptMoka(payload: JsonRecord, ivText: string): JsonRecord {
  const encrypted = str(payload.data);
  const key = str(payload.necromancer);
  if (!encrypted || !key || !ivText) return payload;
  const decipher = createDecipheriv(
    "aes-128-cbc",
    Buffer.from(key),
    Buffer.from(ivText)
  );
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8")) as JsonRecord;
}

async function searchMokaQueries(
  company: string,
  html: string,
  pageUrl: string,
  plan: QueryPlanItem[]
): Promise<OfficialJob[]> {
  const $ = cheerio.load(html);
  const initValue = $("#init-data").attr("value");
  if (!initValue || !html.includes("TurboApply")) return [];
  const init = JSON.parse(initValue) as JsonRecord;
  const org = obj(init.org);
  const orgId = str(org.id);
  const siteId = Number(org.siteId || init.siteId);
  const iv = str(init.aesIv);
  if (!orgId || !siteId || !iv) return [];
  const origin = new URL(pageUrl).origin;
  const base = pageUrl.split("#")[0].replace(/\/$/, "");

  const sets = await Promise.all(
    plan.map(async query => {
      const response = await fetch(
        `${origin}/api/outer/ats-apply/website/jobs/v2`,
        {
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
            limit: query.detailLimit,
            offset: 0,
            needStat: true,
            keyword: query.term,
            site: "social",
            locale: "zh-CN",
          }),
          signal: AbortSignal.timeout(18_000),
        }
      );
      if (!response.ok) throw new Error("Moka 岗位接口暂时不可用");
      const encrypted = obj(await response.json());
      const decrypted = decryptMoka(encrypted, iv);
      const data = obj(
        obj(decrypted.data).jobs ? decrypted.data : obj(decrypted.data).data
      );
      return list(data.jobs).map((raw): OfficialJob => {
        const descriptionText = plainText(
          str(raw.jobDescription) || str(raw.description)
        );
        const parts = splitJobText(descriptionText);
        const locations = list(raw.locations)
          .map(
            location =>
              str(obj(location).cityName) || str(obj(location).provinceName)
          )
          .filter(Boolean);
        return {
          id: str(raw.id),
          companyId: "custom",
          company,
          title: str(raw.title),
          location: [...new Set(locations)].join(" / ") || "地点见官网",
          category: str(obj(raw.zhineng).name) || "社会招聘",
          updatedAt:
            str(raw.updatedAt || raw.publishedAt).slice(0, 10) || undefined,
          description: parts.description,
          requirement: parts.requirement,
          url: `${base}/#/job/${str(raw.id)}`,
        };
      });
    })
  );

  return sets.flat();
}

function workdaySitePath(url: string): { tenant: string; site: string } | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (
      !/(^|\.)myworkdayjobs\.com$/.test(host) &&
      !/(^|\.)myworkdaysite\.com$/.test(host)
    )
      return null;
    const segments = parsed.pathname.split("/").filter(Boolean);
    const localeIndex = segments.findIndex(segment =>
      /^[a-z]{2}-[A-Z]{2}$/.test(segment)
    );
    const site = segments[localeIndex >= 0 ? localeIndex + 1 : 0];
    if (!site) return null;
    return { tenant: parsed.hostname, site };
  } catch {
    return null;
  }
}

async function searchWorkday(
  company: string,
  pageUrl: string,
  plan: QueryPlanItem[]
): Promise<OfficialJob[]> {
  const target = workdaySitePath(pageUrl);
  if (!target) return [];
  const origin = new URL(pageUrl).origin;
  const listUrl = `${origin}/wday/cxs/${encodeURIComponent(target.tenant)}/${encodeURIComponent(target.site)}/jobs`;
  const sets = await Promise.all(
    plan.map(async query => {
      const data = await fetchJson<JsonRecord>(listUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Referer: pageUrl,
        },
        body: JSON.stringify({
          appliedFacets: {},
          limit: query.detailLimit,
          offset: 0,
          searchText: query.term,
        }),
      });
      const postings = list(obj(data).jobPostings);
      return Promise.all(
        postings
          .slice(0, query.detailLimit)
          .map(async (raw): Promise<OfficialJob> => {
            const posting = obj(raw);
            const externalPath = str(posting.externalPath);
            let description = "";
            let requirement = "";
            try {
              const detail = await fetchJson<JsonRecord>(
                `${origin}/wday/cxs/${encodeURIComponent(target.tenant)}/${encodeURIComponent(target.site)}/job${externalPath}`,
                {
                  headers: { Referer: pageUrl },
                }
              );
              const info = obj(obj(detail).jobPostingInfo);
              const text = plainText(str(info.description));
              const parts = splitJobText(text);
              description = parts.description;
              requirement = parts.requirement;
            } catch {
              description = "完整岗位详情请打开官网查看。";
            }
            return {
              id: externalPath || str(obj(posting.bulletFields).jobReqId),
              companyId: "custom",
              company,
              title: str(posting.title),
              location: str(posting.locationsText) || str(posting.location),
              category: str(obj(posting.timeType).name) || "社会招聘",
              updatedAt: dateOnly(posting.postedOn),
              description,
              requirement,
              url: `${origin}${externalPath}`,
            };
          })
      );
    })
  );
  return sets.flat();
}

function findAvatureEntry(html: string, pageUrl: string): string | null {
  try {
    const originHost = new URL(pageUrl).hostname;
    if (/\.avature\.(cn|com|net)$/i.test(originHost)) return pageUrl;
    const $ = cheerio.load(html);
    const links: string[] = [];
    $("a[href]").each((_, element) => {
      try {
        const url = new URL($(element).attr("href") || "", pageUrl).toString();
        if (/\.avature\.(cn|com|net)$/i.test(new URL(url).hostname))
          links.push(url);
      } catch {
        // 忽略无效链接。
      }
    });
    return (
      links.find(url => /\/SearchJobs\/?$/i.test(url)) ||
      links.find(url => /\/careers\/?$/i.test(url)) ||
      links[0] ||
      null
    );
  } catch {
    return null;
  }
}

async function searchAvature(
  company: string,
  entryUrl: string,
  plan: QueryPlanItem[]
): Promise<OfficialJob[]> {
  const entry = new URL(entryUrl);
  const basePath = entry.pathname.replace(/\/+$/, "");
  const searchPath = /\/SearchJobs$/i.test(basePath)
    ? basePath
    : `${basePath}/SearchJobs`;
  const searchUrl = `${entry.origin}${searchPath}`;

  const pages = await Promise.all(
    plan.map(async query => {
      if (!query.term) {
        const response = await fetch(searchUrl, {
          headers: { "User-Agent": UA, Referer: entryUrl },
          signal: AbortSignal.timeout(18_000),
        });
        if (!response.ok) throw new Error("Avature 岗位接口暂时不可用");
        return response.text();
      }
      const response = await fetch(searchUrl, {
        method: "POST",
        headers: {
          "User-Agent": UA,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "text/html,application/xhtml+xml",
          Referer: entryUrl,
        },
        body: new URLSearchParams({ search: query.term }),
        signal: AbortSignal.timeout(18_000),
      });
      if (!response.ok) throw new Error("Avature 岗位接口暂时不可用");
      return response.text();
    })
  );

  const cards = new Map<
    string,
    {
      title: string;
      url: string;
      location: string;
      category: string;
      updatedAt?: string;
      detailLimit: number;
    }
  >();
  for (const [index, html] of pages.entries()) {
    const query = plan[index];
    const $ = cheerio.load(html);
    $("article.article--result").each((_, element) => {
      const titleAnchor = $(element).find("h3 a[href*='JobDetail/']").first();
      const title = titleAnchor.text().replace(/\s+/g, " ").trim();
      const url = titleAnchor.attr("href") || "";
      if (!title || !url || cards.has(url)) return;
      const info = $(element).find(".article__header__text__info span");
      cards.set(url, {
        title,
        url: new URL(url, searchUrl).toString(),
        location: info.first().text().trim() || "地点见官网",
        category:
          $(element)
            .find(".article__header__text__subtitle")
            .first()
            .text()
            .replace(/\s+/g, " ")
            .trim() || "社会招聘",
        updatedAt: info.eq(1).text().trim() || undefined,
        detailLimit: query.detailLimit,
      });
    });
  }

  const selected = [...cards.values()].slice(0, 30);
  return Promise.all(
    selected.map(async (card): Promise<OfficialJob> => {
      let text = "";
      try {
        const detail = await fetchText(card.url);
        const detail$ = cheerio.load(detail.text);
        detail$("script,style,nav,header,footer,svg").remove();
        text = (
          detail$(".article--details").text() ||
          detail$("main").text() ||
          detail$("body").text()
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, card.detailLimit <= 4 ? 10_000 : 16_000);
      } catch {
        // 列表卡片仍可打开官网详情。
      }
      const parts = splitJobText(text);
      return {
        id: card.url,
        companyId: "custom",
        company,
        title: card.title,
        location: card.location,
        category: card.category,
        updatedAt: card.updatedAt,
        description: parts.description.slice(0, 6000),
        requirement: parts.requirement.slice(0, 6000),
        url: card.url,
      };
    })
  );
}

function adapterBoard(url: string): { name: string; value: string } | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const first = parsed.pathname.split("/").filter(Boolean)[0] || "";
    if (host === "boards.greenhouse.io" && first)
      return { name: "greenhouse", value: first };
    if (host === "jobs.lever.co" && first)
      return { name: "lever", value: first };
    if (host === "jobs.smartrecruiters.com" && first)
      return { name: "smartrecruiters", value: first };
    if (host.endsWith(".recruitee.com") && first !== "jobs")
      return { name: "recruitee", value: parsed.hostname };
    return null;
  } catch {
    return null;
  }
}

async function searchGreenhouse(
  company: string,
  board: string
): Promise<OfficialJob[]> {
  const data = await fetchJson<unknown[]>(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`
  );
  return (Array.isArray(data) ? data : []).map((raw): OfficialJob => {
    const job = obj(raw);
    const id = str(job.id);
    const content = plainText(str(job.content));
    const parts = splitJobText(content);
    return {
      id,
      companyId: "custom",
      company,
      title: str(job.title),
      location: str(obj(job.location).name) || "地点见官网",
      category: "社会招聘",
      updatedAt: dateOnly(job.updated_at),
      description: parts.description,
      requirement: parts.requirement,
      url:
        str(job.absolute_url) ||
        `https://boards.greenhouse.io/${board}/jobs/${id}`,
    };
  });
}

async function searchLever(
  company: string,
  board: string
): Promise<OfficialJob[]> {
  const data = await fetchJson<unknown[]>(
    `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`
  );
  return (Array.isArray(data) ? data : []).map((raw): OfficialJob => {
    const job = obj(raw);
    const id = str(job.id);
    return {
      id,
      companyId: "custom",
      company,
      title: str(job.text),
      location: str(obj(job.categories).location) || "地点见官网",
      category:
        str(obj(job.categories).team) ||
        str(obj(job.categories).commitment) ||
        "社会招聘",
      department: str(obj(job.categories).team) || undefined,
      updatedAt: dateOnly(job.createdAt),
      description:
        plainText(str(job.descriptionPlain) || str(job.description)) ||
        "完整岗位详情请打开官网查看。",
      requirement: "",
      url: str(job.hostedUrl) || `https://jobs.lever.co/${board}/${id}`,
    };
  });
}

async function searchSmartRecruiters(
  company: string,
  board: string
): Promise<OfficialJob[]> {
  const data = await fetchJson<JsonRecord>(
    `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(board)}/postings?limit=100`
  );
  return list(obj(data).content || obj(data).postings).map(
    (raw): OfficialJob => {
      const job = obj(raw);
      const id = str(job.id || job.ref);
      const sections = obj(job.jobAd).sections;
      const section = obj(sections);
      const descriptionText = plainText(
        str(section.jobDescription) || str(job.description)
      );
      const parts = splitJobText(descriptionText);
      return {
        id,
        companyId: "custom",
        company,
        title: str(job.name),
        location:
          [str(obj(job.location).city), str(obj(job.location).country)]
            .filter(Boolean)
            .join(" / ") || "地点见官网",
        category: str(job.type) || "社会招聘",
        updatedAt: dateOnly(job.releasedDate),
        description: parts.description,
        requirement:
          plainText(str(section.qualifications) || str(job.requirements)) ||
          parts.requirement,
        url:
          str(job.applyUrl) ||
          str(obj(job).url) ||
          `https://jobs.smartrecruiters.com/${board}/${id}`,
      };
    }
  );
}

async function searchRecruitee(
  company: string,
  host: string
): Promise<OfficialJob[]> {
  const data = await fetchJson<unknown[]>(`https://${host}/api/offers/`);
  return (Array.isArray(data) ? data : []).map((raw): OfficialJob => {
    const job = obj(raw);
    const id = str(job.id);
    return {
      id,
      companyId: "custom",
      company,
      title: str(job.title),
      location:
        str(obj(job.location).city || obj(job.location).name) ||
        str(job.location) ||
        "地点见官网",
      category: str(obj(job.department).name) || "社会招聘",
      department: str(obj(job.department).name) || undefined,
      updatedAt: dateOnly(job.created_at || job.published_at),
      description:
        plainText(str(job.description)) || "完整岗位详情请打开官网查看。",
      requirement: plainText(str(job.requirements)),
      url:
        str(job.career_url) || str(obj(job).url) || `https://${host}/o/${id}`,
    };
  });
}

const JOB_TITLE_KEYS = [
  "positionNameOpen",
  "positionName",
  "jobTitle",
  "postName",
  "positionNameZh",
  "title",
  "name",
];
const JOB_ID_KEYS = [
  "positionId",
  "recruitPostId",
  "jobId",
  "postId",
  "requirementId",
  "id",
];
const JOB_URL_KEYS = [
  "jobUrl",
  "positionUrl",
  "detailUrl",
  "jobDetailUrl",
  "h5Url",
  "pcUrl",
  "url",
  "link",
];

function firstJobField(record: JsonRecord, keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value != null && value !== "") return value;
  }
  return undefined;
}

function jobListUrlWithId(pageUrl: string, id: string): string {
  try {
    const url = new URL(pageUrl);
    url.searchParams.set("jobId", id);
    url.hash = `job-${encodeURIComponent(id)}`;
    return url.toString();
  } catch {
    return pageUrl;
  }
}

function extractJobLocation(record: JsonRecord): string {
  const locationValue =
    record.workCity ??
    record.city ??
    record.cityName ??
    record.workPlace ??
    record.locationName ??
    record.location ??
    record.cityList ??
    record.jobLocation;

  const formatOne = (value: unknown): string => {
    if (!value) return "";
    if (typeof value === "string") return value.trim();
    if (typeof value === "object") {
      const item = value as JsonRecord;
      if (typeof item.address === "string") return item.address.trim();
      if (item.address && typeof item.address === "object") {
        const address = item.address as JsonRecord;
        return str(address.addressLocality || address.addressRegion || "");
      }
      return str(item.name || item.cityName || item.city || "");
    }
    return "";
  };

  if (Array.isArray(locationValue)) {
    const text = locationValue.map(formatOne).filter(Boolean).join(" / ");
    return text || "地点见官网";
  }
  const text = formatOne(locationValue).replace(/,/g, " / ");
  return text || "地点见官网";
}

function mapCapturedJob(
  company: string,
  rawRecord: unknown,
  responseUrl: string,
  pageUrl: string
): OfficialJob | null {
  if (!rawRecord || typeof rawRecord !== "object") return null;
  const record = rawRecord as JsonRecord;
  const title = str(firstJobField(record, JOB_TITLE_KEYS));
  if (!title || title.length > 160) return null;

  const idValue = firstJobField(record, JOB_ID_KEYS);
  const id = str(idValue) || title;
  const rawUrl = str(firstJobField(record, JOB_URL_KEYS));
  let url = "";
  if (rawUrl) {
    try {
      const resolved = new URL(rawUrl, responseUrl || pageUrl).toString();
      if (eligibleLink(resolved)) url = resolved;
    } catch {
      url = "";
    }
  }
  if (!url) url = jobListUrlWithId(pageUrl, id);

  const descriptionSource =
    record.workContent ??
    record.description ??
    record.jobDescription ??
    record.responsibility ??
    record.duty ??
    record.content ??
    "";
  const requirementSource =
    record.qualification ??
    record.requirement ??
    record.requirements ??
    record.jobRequire ??
    record.require ??
    "";
  const description = plainText(str(descriptionSource));
  const requirement = plainText(str(requirementSource));
  if (!idValue && !rawUrl && description.length < 20) return null;

  return {
    id: `${id}`.slice(0, 160),
    companyId: "custom",
    company,
    title,
    location: extractJobLocation(record),
    category: str(record.category || record.jobType || record.recruitType || record.employmentType) || "社会招聘",
    description: description.slice(0, 6000),
    requirement: requirement.slice(0, 6000),
    url,
    department: str(record.department || record.bgShortName || record.orgName || record.deptName) || undefined,
  };
}

function walkCapturedJson(
  value: unknown,
  responseUrl: string,
  pageUrl: string,
  company: string,
  jobs: OfficialJob[],
  seen: Set<string>,
  budget: { count: number }
): void {
  if (budget.count > 8000) return;
  budget.count += 1;

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 120)) {
      walkCapturedJson(item, responseUrl, pageUrl, company, jobs, seen, budget);
    }
    return;
  }
  if (!value || typeof value !== "object") return;

  const job = mapCapturedJob(company, value, responseUrl, pageUrl);
  if (job) {
    const key = `${job.title}|${job.id}|${job.url}`;
    if (!seen.has(key)) {
      seen.add(key);
      jobs.push(job);
    }
  }

  for (const child of Object.values(value as JsonRecord)) {
    if (child && typeof child === "object") {
      walkCapturedJson(child, responseUrl, pageUrl, company, jobs, seen, budget);
    }
  }
}

export function extractJobsFromCapturedResponses(
  company: string,
  responses: Array<{ json?: unknown; url?: string } | undefined>,
  pageUrl: string
): OfficialJob[] {
  const jobs: OfficialJob[] = [];
  const seen = new Set<string>();
  const budget = { count: 0 };
  for (const response of responses || []) {
    if (!response?.json) continue;
    walkCapturedJson(response.json, response.url || pageUrl, pageUrl, company, jobs, seen, budget);
  }
  return jobs.slice(0, 80);
}

function mapJsonLdJob(company: string, raw: unknown, pageUrl: string): OfficialJob | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as JsonRecord;
  const type = String(record["@type"] || "");
  if (!/JobPosting/i.test(type)) return null;
  const location = extractJobLocation(record);
  const description = plainText(str(record.description));
  const title = str(record.title || record.name);
  if (!title) return null;
  const id = str(record.identifier ?? record.id) || title;
  let url = str(record.url);
  try {
    url = url ? new URL(url, pageUrl).toString() : jobListUrlWithId(pageUrl, id);
  } catch {
    url = jobListUrlWithId(pageUrl, id);
  }
  return {
    id: id.slice(0, 160),
    companyId: "custom",
    company,
    title,
    location,
    category: "社会招聘",
    description: description.slice(0, 6000),
    requirement: "",
    url,
  };
}

export function extractJobsFromRenderedHtml(
  company: string,
  html: string,
  pageUrl: string
): OfficialJob[] {
  const $ = cheerio.load(html || "");
  const jobs: OfficialJob[] = [];
  const seen = new Set<string>();
  const pushJob = (job: OfficialJob | null) => {
    if (!job) return;
    const key = `${job.title}|${job.url}`;
    if (seen.has(key)) return;
    seen.add(key);
    jobs.push(job);
  };

  $('script[type="application/ld+json"]').each((_, element) => {
    const text = $(element).contents().text().trim();
    if (!text) return;
    try {
      const parsed = JSON.parse(text) as unknown;
      const graph = (parsed as JsonRecord)?.["@graph"];
      const candidates = Array.isArray(graph) ? graph : Array.isArray(parsed) ? parsed : [parsed];
      for (const item of candidates) {
        if (Array.isArray(item)) item.forEach((child) => pushJob(mapJsonLdJob(company, child, pageUrl)));
        else pushJob(mapJsonLdJob(company, item, pageUrl));
      }
    } catch {
      // 页面可能把非标准 JSON 放在 ld+json 中，忽略即可。
    }
  });

  const cardSelector = [
    "[data-job-id]",
    "[data-position-id]",
    "[data-post-id]",
    ".job-item",
    ".position-item",
    ".job-card",
    ".job-list-item",
    ".job-row",
    "article",
    "li",
    "tr",
  ].join(",");

  $(cardSelector).each((_, element) => {
    const card = $(element);
    const classAttr = card.attr("class") || "";
    const dataId =
      card.attr("data-position-id") ||
      card.attr("data-job-id") ||
      card.attr("data-post-id") ||
      card.find("[data-position-id],[data-job-id],[data-post-id],[data-id]").first().attr("data-position-id") ||
      card.find("[data-id]").first().attr("data-id") ||
      "";
    const anchor = card
      .find("a[href]")
      .filter((__, anchorElement) => {
        const href = $(anchorElement).attr("href") || "";
        return !/^(javascript:|#|mailto:|tel:)/i.test(href.trim());
      })
      .first();
    const href = anchor.attr("href") || "";
    const jobLikeClass = /job|position|post|career|zhaopin|recruit|hire/i.test(classAttr);
    const jobLikeHref = /job|position|detail|post|career|zhaopin/i.test(href);
    if (!dataId && !jobLikeClass && !jobLikeHref) return;

    const titleCandidates = card
      .find("[class*='title'],[class*='name'],a[href],[title]")
      .map((__, node) => {
        const current = $(node);
        return (current.attr("title") || current.text() || "").replace(/\s+/g, " ").trim();
      })
      .get();
    const title = titleCandidates.find((candidate) => candidate.length >= 2 && candidate.length <= 100 && !/^(立即申请|申请|投递|查看|详情)$/.test(candidate));
    if (!title) return;

    let url = "";
    if (href) {
      try {
        const resolved = new URL(href, pageUrl).toString();
        if (eligibleLink(resolved)) url = resolved;
      } catch {
        url = "";
      }
    }
    if (!url) url = jobListUrlWithId(pageUrl, dataId || title);

    const cardText = card.text().replace(/\s+/g, " ").trim();
    const parts = splitJobText(cardText.slice(0, 4000));
    const locationText = card.find("[class*='city'],[class*='location'],[class*='place']").first().text().trim();
    pushJob({
      id: (dataId || url || title).slice(0, 160),
      companyId: "custom",
      company,
      title,
      location: locationText.slice(0, 80) || "地点见官网",
      category: "社会招聘",
      description: (parts.description || cardText).slice(0, 6000),
      requirement: parts.requirement.slice(0, 6000),
      url,
    });
  });

  return jobs.slice(0, 60);
}

async function searchStaticQueries(
  company: string,
  plan: QueryPlanItem[],
  html: string,
  pageUrl: string
): Promise<OfficialJob[]> {
  const $ = cheerio.load(html);
  const originHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  const candidates = new Map<
    string,
    { title: string; url: string; detailLimit: number }
  >();

  for (const query of plan) {
    // 空关键词表示“浏览当前页全部岗位”；不能直接跳过，否则通用官网空词检索必然为 0。
    const term = normalizeText(query.term || "");
    $("a[href]").each((_, element) => {
      const anchor = $(element);
      const title = anchor.text().replace(/\s+/g, " ").trim();
      if (!title || title.length > 120 || !normalizeText(title).includes(term))
        return;
      const rawHref = anchor.attr("href") || "";
      if (!term) {
        // 空关键词浏览模式下，导航栏也会命中“任意文本”；过滤通用导航标题，只保留岗位链接。
        const navTitle = /^(首页|主页|社会招聘|校园招聘|实习生招聘|招聘官网|关于我们|加入我们|登录|注册|更多)$/;
        const jobLikeHref = /job|position|detail|post|career|zhaopin|recruit|opening/i.test(rawHref);
        if (navTitle.test(title) || !jobLikeHref) return;
      }
      try {
        const url = new URL(rawHref, pageUrl).toString();
        const host = new URL(url).hostname.replace(/^www\./, "");
        if (
          !eligibleLink(url) ||
          (host !== originHost && !host.endsWith(`.${originHost}`))
        )
          return;
        const previous = candidates.get(url);
        if (!previous || query.detailLimit > previous.detailLimit) {
          candidates.set(url, { title, url, detailLimit: query.detailLimit });
        }
      } catch {
        // 忽略无效链接。
      }
    });
  }

  const selected = [...candidates.values()].slice(0, 30);
  const jobs = await Promise.all(
    selected.map(async ({ title, url, detailLimit }): Promise<OfficialJob> => {
      let text = "";
      try {
        const detail = await fetchText(url);
        const detail$ = cheerio.load(detail.text);
        detail$("script,style,nav,header,footer,svg").remove();
        text = (detail$("main").text() || detail$("body").text())
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, detailLimit <= 4 ? 10_000 : 16_000);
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
      };
    })
  );
  return jobs;
}

async function searchBaiduQueries(
  company: string,
  plan: QueryPlanItem[]
): Promise<OfficialJob[]> {
  const sets = await Promise.all(
    plan.map(async query => {
      const data = await fetchJson<JsonRecord>(
        "https://talent.baidu.com/httservice/getPostListNew",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
            Referer: "https://talent.baidu.com/jobs/social-list",
          },
          body: new URLSearchParams({
            recruitType: "SOCIAL",
            workPlace: "",
            pageSize: String(query.detailLimit),
            keyWord: query.term,
            postType: "",
            curPage: "1",
            projectType: "",
          }),
        }
      );
      if (str(data.status) !== "ok") {
        throw new Error(str(data.message) || "百度官网岗位接口暂时不可用");
      }
      return list(obj(data.data).list).map((raw): OfficialJob => {
        const postId = str(raw.postId);
        return {
          id: postId,
          companyId: "custom",
          company,
          title: str(raw.name),
          location: str(raw.workPlace).replace(/,/g, " / ") || "地点见官网",
          category: str(raw.postType) || "社会招聘",
          department: str(raw.bgShortName) || str(raw.orgName) || undefined,
          updatedAt: str(raw.updateDate || raw.publishDate) || undefined,
          description: str(raw.workContent),
          requirement: str(raw.serviceCondition),
          url: `https://talent.baidu.com/jobs/detail/SOCIAL/${postId}`,
        };
      });
    })
  );
  return sets.flat();
}

async function parseGenericPage(
  company: string,
  keyword: string,
  html: string,
  pageUrl: string
): Promise<ParsedPage> {
  const { groups, plan } = buildQueryPlan(keyword);

  const mokaJobs = await searchMokaQueries(company, html, pageUrl, plan);
  if (html.includes("TurboApply")) {
    return { groups: classifyJobs(mokaJobs, groups), parser: "Moka" };
  }

  if (new URL(pageUrl).hostname === "talent.baidu.com") {
    const baiduJobs = await searchBaiduQueries(company, plan);
    return { groups: classifyJobs(baiduJobs, groups), parser: "百度官网接口" };
  }

  const avatureEntry = findAvatureEntry(html, pageUrl);
  if (avatureEntry) {
    const jobs = await searchAvature(company, avatureEntry, plan);
    return { groups: classifyJobs(jobs, groups), parser: "Avature" };
  }

  if (workdaySitePath(pageUrl)) {
    const jobs = await searchWorkday(company, pageUrl, plan);
    return { groups: classifyJobs(jobs, groups), parser: "Workday" };
  }

  const board = adapterBoard(pageUrl);
  if (board?.name === "greenhouse") {
    const jobs = await searchGreenhouse(company, board.value);
    return { groups: classifyJobs(jobs, groups), parser: "Greenhouse" };
  }
  if (board?.name === "lever") {
    const jobs = await searchLever(company, board.value);
    return { groups: classifyJobs(jobs, groups), parser: "Lever" };
  }
  if (board?.name === "smartrecruiters") {
    const jobs = await searchSmartRecruiters(company, board.value);
    return { groups: classifyJobs(jobs, groups), parser: "SmartRecruiters" };
  }
  if (board?.name === "recruitee") {
    const jobs = await searchRecruitee(company, board.value);
    return { groups: classifyJobs(jobs, groups), parser: "Recruitee" };
  }

  const staticJobs = await searchStaticQueries(company, plan, html, pageUrl);
  // 很多 SPA 的岗位行不是 <a href>（span 标题 + button 申请），再用卡片/JSON-LD 兜底一次。
  const cardJobs = extractJobsFromRenderedHtml(company, html, pageUrl);
  return {
    groups: classifyJobs([...staticJobs, ...cardJobs], groups),
    parser: "静态网页",
  };
}

function primaryCount(groups: JobKeywordGroup[]): number {
  return groups[0]?.total || 0;
}

function totalCount(groups: JobKeywordGroup[]): number {
  return groups.reduce((sum, group) => sum + group.total, 0);
}

export async function searchGenericCompany(
  company: string,
  keyword: string,
  officialUrl: string
): Promise<GenericSearchResult> {
  const warnings: string[] = [];
  const emptyGroups = () =>
    jobKeywordGroups(keyword).map(group => ({ ...group, jobs: [], total: 0 }));

  let pageUrl = officialUrl;
  let groups: JobKeywordGroup[] = emptyGroups();
  let parser = "静态网页";
  let initialError: Error | null = null;
  let renderAttempted = false;
  let rawExtractedCount = 0;

  try {
    const page = await fetchText(officialUrl);
    pageUrl = page.finalUrl;
    const parsed = await parseGenericPage(company, keyword, page.text, page.finalUrl);
    groups = parsed.groups;
    parser = parsed.parser;
  } catch (error) {
    initialError = error instanceof Error ? error : new Error(String(error));
    warnings.push(
      `静态抓取或结构化适配器失败，改用浏览器渲染兜底：${initialError.message}`.slice(0, 240)
    );
  }

  // 静态 0 条、首次 fetch 失败、或适配器异常时，都尝试真实浏览器渲染 + XHR/卡片兜底。
  if (initialError || totalCount(groups) === 0 || (!keyword.trim() && parser === "静态网页")) {
    renderAttempted = true;
    try {
      const dynamicPage = await renderPageHtml(pageUrl);
      pageUrl = dynamicPage.finalUrl;

      let dynamicParsed: ParsedPage | null = null;
      try {
        dynamicParsed = await parseGenericPage(
          company,
          keyword,
          dynamicPage.html,
          dynamicPage.finalUrl
        );
      } catch (parseError) {
        warnings.push(
          `动态页面适配器解析失败，继续使用 XHR/岗位卡片兜底：${
            parseError instanceof Error ? parseError.message : String(parseError)
          }`.slice(0, 240)
        );
      }

      const xhrJobs = extractJobsFromCapturedResponses(
        company,
        dynamicPage.xhrResponses,
        dynamicPage.finalUrl
      );
      const cardJobs = extractJobsFromRenderedHtml(
        company,
        dynamicPage.html,
        dynamicPage.finalUrl
      );
      const extractedGroups = classifyJobs([...xhrJobs, ...cardJobs], emptyGroups());
      rawExtractedCount = xhrJobs.length + cardJobs.length;

      if (dynamicParsed) groups = mergeGroups(groups, dynamicParsed.groups);
      groups = mergeGroups(groups, extractedGroups);

      if (xhrJobs.length > 0) {
        parser = "XHR 岗位数据";
      } else if (cardJobs.length > 0) {
        parser = "动态网页 · 岗位卡片";
      } else if (dynamicParsed && totalCount(dynamicParsed.groups) > 0) {
        parser =
          dynamicParsed.parser === "静态网页"
            ? "动态网页"
            : `${dynamicParsed.parser} · 动态渲染`;
      }

      if (totalCount(groups) === 0) {
        const d = dynamicPage.diagnostics;
        warnings.push(
          `动态渲染诊断：XHR ${d.xhrCount} 个（岗位相关 ${d.jobResponseCount}），岗位选择器命中=${d.selectorHit}，网络空闲=${d.networkIdle}，等待 ${d.waitedMs}ms。`
        );
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `动态渲染失败：${error.message}`
          : "动态渲染失败，当前环境可能不可用。"
      );
    }
  }

  const total = totalCount(groups);
  const exact = primaryCount(groups);
  let status: JobSearchStatus = "ok";
  let notice: string | undefined;

  if (!total) {
    if (rawExtractedCount > 0) {
      status = "no-exact-matches";
      notice =
        "动态页面与岗位接口已读取，但当前关键词没有匹配岗位；可清空关键词查看该入口的近期岗位，或更换相近词。";
    } else if (renderAttempted) {
      status = "dynamic-unreadable";
      notice =
        "已尝试静态解析与浏览器动态渲染，但仍未识别岗位卡片或岗位接口；可打开官网核对，或稍后点“刷新官网”重试。";
    } else if (
      parser === "Moka" ||
      parser === "Avature" ||
      parser === "Workday" ||
      parser === "Greenhouse" ||
      parser === "Lever" ||
      parser === "SmartRecruiters" ||
      parser === "Recruitee" ||
      parser === "百度官网接口"
    ) {
      status = "no-jobs";
      notice =
        "官网岗位接口返回了 0 个匹配结果。这不等同于公司没有招聘，可能只是该入口未覆盖全部地区或岗位。";
    } else {
      status = "no-exact-matches";
      notice =
        "页面已读取，但没有找到主关键词或相近词匹配的岗位链接；这可能受静态解析能力限制。";
    }
  } else if (!exact) {
    notice = `没有找到完全包含「${keyword}」的岗位，当前展示的是相近岗位结果。`;
  } else if (parser === "静态网页") {
    notice = "该企业使用通用官网解析，详情完整度以官网页面为准。";
  }

  return {
    officialUrl: pageUrl,
    keywordGroups: groups,
    total,
    jobs: groups[0]?.jobs || [],
    status,
    parser,
    notice,
    warnings,
  };
}
