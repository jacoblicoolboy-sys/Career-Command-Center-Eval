import { Hono } from "hono";
import {
  JOB_COMPANIES,
  jobKeywordGroups,
  type CompanyId,
  type JobKeywordGroup,
  type JobSearchResult,
  type OfficialJob,
} from "@contracts/jobs";
import { discoverOfficial, searchGenericCompany } from "./companySearch";

type JsonRecord = Record<string, unknown>;

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const RESULT_LIMIT = 12;
const cache = new Map<string, { at: number; value: JobSearchResult }>();
const discoveryCache = new Map<
  string,
  { at: number; value: Awaited<ReturnType<typeof discoverOfficial>> }
>();

async function cachedDiscovery(companyName: string) {
  const key = companyName.trim().toLowerCase();
  const cached = discoveryCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.value;
  const value = await discoverOfficial(companyName);
  discoveryCache.set(key, { at: Date.now(), value });
  if (discoveryCache.size > 100)
    discoveryCache.delete(discoveryCache.keys().next().value!);
  return value;
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function list<T = JsonRecord>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function obj(value: unknown): JsonRecord {
  return value && typeof value === "object" ? (value as JsonRecord) : {};
}

function dateFromMs(value: unknown): string | undefined {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return new Date(n).toISOString().slice(0, 10);
}

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(18000),
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      ...(init.headers || {}),
    },
  });
  if (!response.ok) throw new Error(`官网接口返回 ${response.status}`);
  return (await response.json()) as T;
}

function companyName(id: CompanyId): string {
  return JOB_COMPANIES.find(c => c.id === id)?.name || id;
}

function baseJob(
  companyId: CompanyId,
  id: string,
  title: string,
  url: string
): OfficialJob {
  return {
    id,
    companyId,
    company: companyName(companyId),
    title,
    location: "地点见官网",
    category: "社会招聘",
    description: "",
    requirement: "",
    url,
  };
}

async function searchTencent(
  keyword: string,
  detailLimit = RESULT_LIMIT
): Promise<OfficialJob[]> {
  const params = new URLSearchParams({
    timestamp: String(Date.now()),
    keyword,
    pageIndex: "1",
    pageSize: String(RESULT_LIMIT),
    language: "zh-cn",
    area: "cn",
  });
  const data = await fetchJson<JsonRecord>(
    `https://careers.tencent.com/tencentcareer/api/post/Query?${params}`
  );
  const posts = list(obj(obj(data.Data).Posts));
  return Promise.all(
    posts
      .slice(0, Math.max(1, Math.min(RESULT_LIMIT, detailLimit)))
      .map(async raw => {
        const p = obj(raw);
        const postId = str(p.PostId) || String(p.RecruitPostId || "");
        const url = `https://careers.tencent.com/jobdesc.html?postId=${postId}`;
        let requirement = "";
        try {
          const detail = await fetchJson<JsonRecord>(
            `https://careers.tencent.com/tencentcareer/api/post/ByPostId?postId=${encodeURIComponent(postId)}&language=zh-cn`
          );
          requirement = str(obj(detail.Data).Requirement);
        } catch {
          // 列表已有职责，详情失败时仍保留官网跳转。
        }
        return {
          ...baseJob("tencent", postId, str(p.RecruitPostName), url),
          location: str(p.LocationName),
          category: str(p.CategoryName),
          department: [str(p.BGName), str(p.ProductName)]
            .filter(Boolean)
            .join(" · "),
          updatedAt: str(p.LastUpdateTime),
          description: str(p.Responsibility),
          requirement,
        };
      })
  );
}

async function searchNetease(
  keyword: string,
  detailLimit = RESULT_LIMIT
): Promise<OfficialJob[]> {
  const data = await fetchJson<JsonRecord>(
    "https://hr.163.com/api/hr163/position/queryPage",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json;charset=UTF-8",
        Referer: "https://hr.163.com/job-list.html",
      },
      body: JSON.stringify({
        currentPage: 1,
        pageSize: Math.max(1, Math.min(RESULT_LIMIT, detailLimit)),
        keyword,
      }),
    }
  );
  return list(obj(obj(data.data).list)).map(raw => {
    const p = obj(raw);
    const id = String(p.id || "");
    return {
      ...baseJob(
        "netease",
        id,
        str(p.name),
        `https://hr.163.com/job-detail.html?id=${id}`
      ),
      location: list<string>(p.workPlaceNameList).join(" / "),
      category: str(p.firstPostTypeName),
      department: [str(p.productName), str(p.firstDepName)]
        .filter(Boolean)
        .join(" · "),
      updatedAt: dateFromMs(p.updateTime),
      description: str(p.description),
      requirement: str(p.requirement),
    };
  });
}

type AtsOptions = {
  base: string;
  companyId: "bytedance" | "lilith";
  portalType: number;
  websitePath: string;
  portalChannel: string;
  detailPath: (id: string) => string;
};

async function searchAts(
  keyword: string,
  options: AtsOptions,
  detailLimit = RESULT_LIMIT
): Promise<OfficialJob[]> {
  const commonHeaders = {
    "User-Agent": UA,
    Accept: "application/json, text/plain, */*",
    Referer: `${options.base}/${options.websitePath === "career" ? "career" : "experienced/position"}`,
    Origin: options.base,
    "website-path": options.websitePath,
    "portal-channel": options.portalChannel,
    "portal-platform": "pc",
    env: "undefined",
  };
  const csrfResponse = await fetch(`${options.base}/api/v1/csrf/token`, {
    method: "POST",
    headers: commonHeaders,
    signal: AbortSignal.timeout(18000),
  });
  if (!csrfResponse.ok) throw new Error("官网安全校验失败");
  const csrf = obj(await csrfResponse.json());
  const token = str(obj(csrf.data).token);
  const cookie = csrfResponse.headers.get("set-cookie")?.split(";")[0] || "";
  const limit = Math.max(1, Math.min(RESULT_LIMIT, detailLimit));
  const body = {
    keyword,
    limit,
    offset: 0,
    job_category_id_list: [],
    tag_id_list: [],
    location_code_list: [],
    subject_id_list: [],
    recruitment_id_list: [],
    portal_type: options.portalType,
    job_function_id_list: [],
    storefront_id_list: [],
    portal_entrance: 1,
  };
  const params = new URLSearchParams({
    keyword,
    limit: String(limit),
    offset: "0",
    portal_type: String(options.portalType),
    portal_entrance: "1",
  });
  const data = await fetchJson<JsonRecord>(
    `${options.base}/api/v1/search/job/posts?${params}`,
    {
      method: "POST",
      headers: {
        ...commonHeaders,
        "Content-Type": "application/json",
        "x-csrf-token": token,
        Cookie: cookie,
      },
      body: JSON.stringify(body),
    }
  );
  if (Number(data.code) !== 0)
    throw new Error(str(data.message) || "官网检索失败");
  return list(obj(obj(data.data).job_post_list)).map(raw => {
    const p = obj(raw);
    const id = str(p.id);
    const category = obj(p.job_category);
    const jobFunction = obj(p.job_function);
    const recruitType = obj(p.recruit_type);
    const cities = list(p.city_list)
      .map(c => str(obj(c).name))
      .filter(Boolean);
    const city = str(obj(p.city_info).name);
    return {
      ...baseJob(
        options.companyId,
        id,
        str(p.title),
        `${options.base}${options.detailPath(id)}`
      ),
      location: cities.join(" / ") || city,
      category:
        str(category.name) || str(jobFunction.name) || str(recruitType.name),
      updatedAt: dateFromMs(p.publish_time),
      description: str(p.description),
      requirement: str(p.requirement),
    };
  });
}

async function searchMihoyo(
  keyword: string,
  detailLimit = RESULT_LIMIT
): Promise<OfficialJob[]> {
  const headers = {
    "Content-Type": "application/json",
    Referer: "https://jobs.mihoyo.com/",
    Origin: "https://jobs.mihoyo.com",
    "current-request": "request",
    "release-tag": "v26.9.0-260805",
  };
  const data = await fetchJson<JsonRecord>(
    "https://ats.openout.mihoyo.com/ats-portal/v1/job/list",
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        pageNo: 1,
        pageSize: RESULT_LIMIT,
        channelDetailIds: [1],
        hireType: 0,
        jobName: keyword,
      }),
    }
  );
  const jobs = list(obj(obj(data.data).list)).slice(
    0,
    Math.max(1, Math.min(RESULT_LIMIT, detailLimit))
  );
  return Promise.all(
    jobs.map(async raw => {
      const p = obj(raw);
      const id = str(p.id);
      let description = str(p.jobSummary);
      let requirement = "";
      try {
        const detail = await fetchJson<JsonRecord>(
          "https://ats.openout.mihoyo.com/ats-portal/v1/job/info",
          {
            method: "POST",
            headers,
            body: JSON.stringify({ id, channelDetailIds: [1], hireType: 0 }),
          }
        );
        const d = obj(detail.data);
        description = str(d.description) || description;
        requirement = str(d.jobRequire);
      } catch {
        // 保留列表信息，并允许用户跳转官网查看完整岗位。
      }
      return {
        ...baseJob(
          "mihoyo",
          id,
          str(p.title),
          `https://jobs.mihoyo.com/#/position/${id}`
        ),
        location: list(p.addressDetailList)
          .map(a => str(obj(a).addressDetail))
          .filter(Boolean)
          .join(" / "),
        category: str(p.competencyType) || str(p.jobNature),
        department: str(p.projectName),
        description,
        requirement,
      };
    })
  );
}

async function search37(
  keyword: string,
  detailLimit = RESULT_LIMIT
): Promise<OfficialJob[]> {
  const params = new URLSearchParams({
    m: "Home",
    c: "society",
    a: "getIndexPage",
    category: "",
    key: keyword,
    post_type: "",
    place_type: "",
    page: "1",
  });
  const data = await fetchJson<JsonRecord>(
    `https://zhaopin.37.com/index.php?${params}`,
    { headers: { Referer: "https://zhaopin.37.com/" } }
  );
  return list(obj(obj(data.data).list))
    .slice(0, Math.max(1, Math.min(RESULT_LIMIT, detailLimit)))
    .map(raw => {
      const p = obj(raw);
      const path = str(p.url);
      const id =
        new URLSearchParams(path.split("?")[1] || "").get("id") || path;
      return {
        ...baseJob("37", id, str(p.name), `https://zhaopin.37.com${path}`),
        location: str(p.work_place),
        category: str(p.pname) || str(p.cate_name),
        description: str(p.duty),
        requirement: "完整任职要求请打开官网岗位详情查看。",
      };
    });
}

async function search(
  companyId: CompanyId,
  keyword: string,
  detailLimit = RESULT_LIMIT
): Promise<OfficialJob[]> {
  switch (companyId) {
    case "tencent":
      return searchTencent(keyword, detailLimit);
    case "netease":
      return searchNetease(keyword, detailLimit);
    case "mihoyo":
      return searchMihoyo(keyword, detailLimit);
    case "lilith":
      return searchAts(
        keyword,
        {
          base: "https://lilithgames.jobs.feishu.cn",
          companyId: "lilith",
          portalType: 6,
          websitePath: "career",
          portalChannel: "saas-career",
          detailPath: id => `/career/position/${id}/detail`,
        },
        detailLimit
      );
    case "37":
      return search37(keyword, detailLimit);
    case "bytedance":
      return searchAts(
        keyword,
        {
          base: "https://jobs.bytedance.com",
          companyId: "bytedance",
          portalType: 2,
          websitePath: "society",
          portalChannel: "office",
          detailPath: id => `/experienced/position/${id}/detail`,
        },
        detailLimit
      );
  }
}

function normalizeTerm(value: string): string {
  return value.trim().toLowerCase().replace(/\s/g, "");
}

function assignJobsToGroups(
  jobs: OfficialJob[],
  groups: JobKeywordGroup[]
): JobKeywordGroup[] {
  const output = groups.map(group => ({ ...group, jobs: [] as OfficialJob[] }));
  const seen = new Set<string>();
  for (const job of jobs) {
    if (!job.url || seen.has(job.url)) continue;
    const title = normalizeTerm(job.title);
    const groupIndex = groups.findIndex(group =>
      group.terms.length
        ? group.terms.some(term => title.includes(normalizeTerm(term)))
        : true
    );
    if (groupIndex < 0) continue;
    seen.add(job.url);
    output[groupIndex].jobs.push(job);
  }
  return output.map(group => ({ ...group, total: group.jobs.length }));
}

async function searchKnownCompany(
  companyId: CompanyId,
  keyword: string
): Promise<JobKeywordGroup[]> {
  const groups = jobKeywordGroups(keyword).map(group => ({
    ...group,
    jobs: [],
  }));
  const primary = search(companyId, keyword.trim(), RESULT_LIMIT);
  const expanded = (groups[1]?.terms || [])
    .slice(0, 5)
    .map(term => search(companyId, term, 4));
  const settled = await Promise.allSettled([primary, ...expanded]);
  const primaryResult = settled[0];
  const jobs: OfficialJob[] = [];

  if (primaryResult.status === "fulfilled") jobs.push(...primaryResult.value);
  for (const result of settled.slice(1)) {
    if (result.status === "fulfilled") jobs.push(...result.value);
  }
  if (primaryResult.status === "rejected" && !jobs.length)
    throw primaryResult.reason;

  return assignJobsToGroups(jobs, groups);
}

export const jobsRoutes = new Hono();

jobsRoutes.get("/search", async c => {
  const companyId = str(c.req.query("company")) as CompanyId | "custom";
  const companyName = str(c.req.query("companyName")).slice(0, 60);
  const keyword = str(c.req.query("keyword")).slice(0, 50);
  const requestedOfficialUrl = str(c.req.query("officialUrl")).slice(0, 500);
  const knownCompany = JOB_COMPANIES.find(item => item.id === companyId);
  const isCustom = companyId === "custom" && companyName.length >= 2;
  if (!knownCompany && !isCustom) {
    return c.json(
      { error: "请输入至少两个字的企业名称，或选择常用公司。" },
      400
    );
  }

  let selectedOfficialUrl = "";
  if (isCustom) {
    const discovery = await cachedDiscovery(companyName);
    if (!requestedOfficialUrl) {
      const now = new Date();
      return c.json({
        company: {
          id: "custom" as const,
          name: companyName,
          aliases: [companyName],
          home: discovery.selected.url,
        },
        keyword,
        total: 0,
        jobs: [],
        keywordGroups: jobKeywordGroups(keyword),
        status: "not-confirmed" as const,
        candidates: discovery.candidates,
        requiresSelection: true,
        fetchedAt: now.toISOString(),
        cacheExpiresAt: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
        fromCache: false,
        notice: "先确认哪一个才是你要找的公司招聘入口，确认后再读取岗位。",
      } satisfies JobSearchResult);
    }

    const selected = discovery.candidates.find(
      item => item.url === requestedOfficialUrl
    );
    if (!selected) {
      return c.json(
        { error: "这个官方入口候选已过期，请重新检索并再次选择。" },
        400
      );
    }
    selectedOfficialUrl = selected.url;
  }

  const cacheKey = `${companyId}::${companyName}::${keyword}::${selectedOfficialUrl}`;
  const cached = cache.get(cacheKey);
  const forceRefresh = c.req.query("refresh") === "1";
  if (!forceRefresh && cached && Date.now() - cached.at < 10 * 60 * 1000) {
    return c.json({ ...cached.value, fromCache: true });
  }

  let value: JobSearchResult;
  const fetchedAt = new Date();
  const cacheExpiresAt = new Date(
    fetchedAt.getTime() + 10 * 60 * 1000
  ).toISOString();
  if (isCustom) {
    const result = await searchGenericCompany(
      companyName,
      keyword,
      selectedOfficialUrl
    );
    value = {
      company: {
        id: "custom",
        name: companyName,
        aliases: [companyName],
        home: result.officialUrl,
      },
      keyword,
      total: result.total,
      jobs: result.jobs,
      keywordGroups: result.keywordGroups,
      status: result.status,
      parser: result.parser,
      selectedOfficialUrl: result.officialUrl,
      fetchedAt: fetchedAt.toISOString(),
      cacheExpiresAt,
      fromCache: false,
      notice: result.notice,
      warnings: result.warnings,
    };
  } else {
    const keywordGroups = await searchKnownCompany(
      companyId as CompanyId,
      keyword
    );
    const jobs = keywordGroups.flatMap(group => group.jobs);
    value = {
      company: knownCompany!,
      keyword,
      total: jobs.length,
      jobs: keywordGroups[0]?.jobs || [],
      keywordGroups,
      status: jobs.length ? "ok" : "no-jobs",
      parser: "官网接口",
      selectedOfficialUrl: knownCompany!.home,
      fetchedAt: fetchedAt.toISOString(),
      cacheExpiresAt,
      fromCache: false,
      notice: jobs.length
        ? undefined
        : "官网接口返回了 0 个匹配结果。这不等同于公司没有招聘，可能只是关键词未覆盖相近岗位名称。",
    };
  }
  cache.set(cacheKey, { at: Date.now(), value });
  return c.json(value);
});

jobsRoutes.onError((error, c) => {
  const message = error instanceof Error ? error.message : "官网检索暂时失败";
  return c.json({ error: message || "官网检索暂时失败，请稍后重试。" }, 502);
});
