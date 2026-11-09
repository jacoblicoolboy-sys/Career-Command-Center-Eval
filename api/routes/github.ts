import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type {
  GitHubBilling,
  GitHubOverview,
  GitHubProject,
  GitHubRepository,
  GitHubUsageItem,
  GitHubUser,
} from "@contracts/github";

type JsonRecord = Record<string, unknown>;
type Session = {
  token: string;
  user: GitHubUser;
  expiresAt: number;
  cached?: { at: number; value: GitHubOverview };
};

const COOKIE_NAME = "ops_github_session";
const SESSION_TTL = 2 * 60 * 60 * 1000;
const CACHE_TTL = 5 * 60 * 1000;
const sessions = new Map<string, Session>();

class GitHubError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function obj(value: unknown): JsonRecord {
  return value && typeof value === "object" ? (value as JsonRecord) : {};
}

function list(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value as JsonRecord[] : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mapUser(value: unknown): GitHubUser {
  const user = obj(value);
  return {
    login: str(user.login),
    name: str(user.name) || str(user.login),
    avatarUrl: str(user.avatar_url),
    profileUrl: str(user.html_url) || `https://github.com/${str(user.login)}`,
    publicRepos: num(user.public_repos),
    ownedPrivateRepos: num(user.owned_private_repos),
    followers: num(user.followers),
  };
}

async function githubRequest<T = unknown>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path.startsWith("http") ? path : `https://api.github.com${path}`, {
      ...init,
      signal: AbortSignal.timeout(18000),
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "Career-Ops-Console",
        "X-GitHub-Api-Version": "2026-03-10",
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new GitHubError(502, "暂时无法连接 GitHub，请稍后重试");
  }

  const data = await response.json().catch(() => ({})) as unknown;
  if (!response.ok) {
    const upstream = str(obj(data).message);
    const message = response.status === 401
      ? "GitHub 令牌无效或已过期"
      : response.status === 403
        ? "GitHub 拒绝访问，请检查令牌权限或稍后重试"
        : upstream || `GitHub 接口返回 ${response.status}`;
    throw new GitHubError(response.status, message);
  }
  return data as T;
}

function mapRepository(value: JsonRecord): GitHubRepository {
  return {
    id: num(value.id),
    name: str(value.name),
    fullName: str(value.full_name),
    url: str(value.html_url),
    description: str(value.description),
    isPrivate: Boolean(value.private),
    isFork: Boolean(value.fork),
    language: str(value.language),
    stars: num(value.stargazers_count),
    forks: num(value.forks_count),
    openIssues: num(value.open_issues_count),
    updatedAt: str(value.updated_at),
    pushedAt: str(value.pushed_at),
    defaultBranch: str(value.default_branch),
  };
}

async function readProjects(token: string): Promise<{ projects: GitHubProject[]; notice?: string }> {
  const query = `query {
    viewer {
      projectsV2(first: 30, orderBy: {field: UPDATED_AT, direction: DESC}) {
        nodes { id title number url closed updatedAt shortDescription }
      }
    }
  }`;
  try {
    const result = await githubRequest<JsonRecord>(token, "/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    const errors = list(result.errors);
    if (errors.length) {
      return { projects: [], notice: "未读取到 Projects，请确认令牌具有 Projects 只读权限。" };
    }
    const nodes = list(obj(obj(obj(result.data).viewer).projectsV2).nodes);
    return {
      projects: nodes.map(project => ({
        id: str(project.id),
        title: str(project.title),
        number: num(project.number),
        url: str(project.url),
        closed: Boolean(project.closed),
        updatedAt: str(project.updatedAt),
        description: str(project.shortDescription),
      })),
    };
  } catch (error) {
    return {
      projects: [],
      notice: error instanceof GitHubError && error.status === 401
        ? "GitHub 令牌已失效，请重新连接。"
        : "Projects 暂不可读，可能是令牌未授权；仓库数据不受影响。",
    };
  }
}

function usageItems(value: unknown, source: GitHubUsageItem["source"]): GitHubUsageItem[] {
  return list(obj(value).usageItems).map(item => ({
    product: str(item.product),
    sku: str(item.sku),
    model: str(item.model),
    unitType: str(item.unitType),
    quantity: num(item.quantity ?? item.netQuantity),
    netAmount: num(item.netAmount),
    source,
  })).filter(item => item.product || item.sku);
}

async function readBilling(token: string, username: string): Promise<GitHubBilling> {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const query = `year=${year}&month=${month}`;
  const base = `/users/${encodeURIComponent(username)}/settings/billing`;
  const requests = [
    { source: "usage" as const, path: `${base}/usage?${query}` },
    { source: "premium_request" as const, path: `${base}/premium_request/usage?${query}` },
    { source: "ai_credit" as const, path: `${base}/ai_credit/usage?${query}` },
  ];
  const results = await Promise.allSettled(requests.map(item => githubRequest(token, item.path)));
  const items: GitHubUsageItem[] = [];
  let available = 0;
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      available += 1;
      items.push(...usageItems(result.value, requests[index].source));
    }
  });
  const notices: string[] = [];
  if (!available) {
    notices.push("当前没有可读取的用量数据。可能需要令牌的 Plan 只读权限、账户启用增强账单，或账户本身没有相关用量。");
  } else if (available < requests.length) {
    notices.push("部分用量接口不可用，以下仅展示 GitHub 实际返回的数据。");
  }
  if (!items.length && available) notices.push("本月接口没有返回用量明细。");
  notices.push("用量金额不等于最终扣款；订阅、发票和支付记录请在 GitHub 账单页核对。");
  return { status: available ? "ok" : "unavailable", year, month, items, notices };
}

async function buildOverview(session: Session): Promise<GitHubOverview> {
  const [userValue, repoValue] = await Promise.all([
    githubRequest(session.token, "/user"),
    githubRequest(session.token, "/user/repos?visibility=all&affiliation=owner,collaborator,organization_member&sort=updated&direction=desc&per_page=100&page=1"),
  ]);
  const user = mapUser(userValue);
  session.user = user;
  const [{ projects, notice }, billing] = await Promise.all([
    readProjects(session.token),
    readBilling(session.token, user.login),
  ]);
  return {
    user,
    repositories: list(repoValue).map(mapRepository),
    projects,
    projectNotice: notice,
    billing,
    fetchedAt: new Date().toISOString(),
    fromCache: false,
  };
}

function cleanSessions() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(id);
  }
  while (sessions.size >= 50) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
}

export const githubRoutes = new Hono();

githubRoutes.post("/connect", bodyLimit({ maxSize: 4096 }), async c => {
  const body = await c.req.json().catch(() => ({}));
  const token = str(obj(body).token).slice(0, 300);
  if (token.length < 20) return c.json({ error: "请粘贴完整的 GitHub 只读令牌。" }, 400);
  const user = mapUser(await githubRequest(token, "/user"));
  if (!user.login) return c.json({ error: "GitHub 未返回有效账号，请检查令牌。" }, 502);

  cleanSessions();
  const id = crypto.randomUUID() + crypto.randomUUID();
  sessions.set(id, { token, user, expiresAt: Date.now() + SESSION_TTL });
  setCookie(c, COOKIE_NAME, id, {
    httpOnly: true,
    sameSite: "Strict",
    secure: new URL(c.req.url).protocol === "https:",
    path: "/api/github",
    maxAge: SESSION_TTL / 1000,
  });
  return c.json({ user });
});

githubRoutes.get("/status", c => {
  const id = getCookie(c, COOKIE_NAME) || "";
  const session = sessions.get(id);
  if (!session || session.expiresAt <= Date.now()) {
    if (id) sessions.delete(id);
    return c.json({ connected: false });
  }
  return c.json({ connected: true, user: session.user });
});

githubRoutes.get("/overview", async c => {
  const id = getCookie(c, COOKIE_NAME) || "";
  const session = sessions.get(id);
  if (!session || session.expiresAt <= Date.now()) {
    if (id) sessions.delete(id);
    deleteCookie(c, COOKIE_NAME, { path: "/api/github" });
    return c.json({ error: "GitHub 连接已失效，请重新连接。", code: "NOT_CONNECTED" }, 401);
  }
  session.expiresAt = Date.now() + SESSION_TTL;
  const forceRefresh = c.req.query("refresh") === "1";
  if (!forceRefresh && session.cached && Date.now() - session.cached.at < CACHE_TTL) {
    return c.json({ ...session.cached.value, fromCache: true });
  }
  const value = await buildOverview(session);
  session.cached = { at: Date.now(), value };
  return c.json(value);
});

githubRoutes.post("/disconnect", c => {
  const id = getCookie(c, COOKIE_NAME) || "";
  if (id) sessions.delete(id);
  deleteCookie(c, COOKIE_NAME, { path: "/api/github" });
  return c.json({ connected: false });
});

githubRoutes.onError((error, c) => {
  if (error instanceof GitHubError) {
    if (error.status === 401) {
      const id = getCookie(c, COOKIE_NAME);
      if (id) sessions.delete(id);
      deleteCookie(c, COOKIE_NAME, { path: "/api/github" });
    }
    const status = error.status === 401 || error.status === 403 ? error.status : 502;
    return c.json({ error: error.message }, status);
  }
  return c.json({ error: "GitHub 数据暂时无法读取，请稍后重试。" }, 502);
});
