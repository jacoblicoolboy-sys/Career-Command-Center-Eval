import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ExternalLink,
  Eye,
  EyeOff,
  FolderGit2,
  GitFork,
  Github,
  Globe2,
  Kanban,
  KeyRound,
  LoaderCircle,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  WalletCards,
} from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  GitHubBilling,
  GitHubOverview,
  GitHubProject,
  GitHubRepository,
} from "@contracts/github";
import { cn } from "@/lib/utils";

type Tab = "repositories" | "projects" | "billing";

async function readJson(response: Response) {
  return response.json().catch(() => ({})) as Promise<Record<string, unknown>>;
}

function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("zh-CN");
}

function RepositoryTable({ repositories }: { repositories: GitHubRepository[] }) {
  const [query, setQuery] = useState("");
  const filtered = repositories.filter(repo =>
    `${repo.fullName} ${repo.description} ${repo.language}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section aria-label="GitHub 仓库">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-bold text-slate-100">最近仓库</h3>
          <p className="mt-1 text-xs text-dim">按 GitHub 最近更新排序，最多读取前 100 个</p>
        </div>
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" />
          <Input
            aria-label="筛选仓库"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="筛选名称、语言…"
            className="h-11 bg-white pl-9"
          />
        </div>
      </div>
      <div className="overflow-hidden border-y border-line">
        <div className="hidden grid-cols-[minmax(0,1fr)_90px_70px_70px_92px] gap-3 border-b border-line bg-panel2/60 px-3 py-2.5 font-mono text-[11px] tracking-wider text-dim md:grid">
          <span>仓库</span><span>语言</span><span>Star</span><span>Fork</span><span>更新日期</span>
        </div>
        {filtered.map(repo => (
          <article
            key={repo.id}
            className="grid gap-3 border-b border-line px-2 py-4 last:border-b-0 transition-colors hover:bg-panel2/45 md:grid-cols-[minmax(0,1fr)_90px_70px_70px_92px] md:items-center md:px-3"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={repo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-live hover:underline"
                >
                  <span className="break-all">{repo.fullName || repo.name}</span>
                  <ExternalLink className="size-3.5 shrink-0" />
                </a>
                <Tag tone="dim">{repo.isPrivate ? <Lock className="size-3" /> : <Globe2 className="size-3" />}{repo.isPrivate ? "私有" : "公开"}</Tag>
                {repo.isFork && <Tag tone="dim">Fork</Tag>}
              </div>
              {repo.description && <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-dim">{repo.description}</p>}
              <div className="mt-2 flex gap-4 font-mono text-xs text-dim md:hidden">
                <span>{repo.language || "未标注"}</span>
                <span className="inline-flex items-center gap-1"><Star className="size-3" />{repo.stars}</span>
                <span className="inline-flex items-center gap-1"><GitFork className="size-3" />{repo.forks}</span>
                <span>{formatDate(repo.updatedAt)}</span>
              </div>
            </div>
            <span className="hidden truncate text-xs text-slate-300 md:block">{repo.language || "—"}</span>
            <span className="hidden items-center gap-1 font-mono text-xs text-slate-300 md:flex"><Star className="size-3.5 text-dim" />{repo.stars}</span>
            <span className="hidden items-center gap-1 font-mono text-xs text-slate-300 md:flex"><GitFork className="size-3.5 text-dim" />{repo.forks}</span>
            <span className="hidden font-mono text-xs text-dim md:block">{formatDate(repo.updatedAt)}</span>
          </article>
        ))}
        {!filtered.length && (
          <div className="py-12 text-center text-sm text-dim">
            {repositories.length ? "没有匹配这个关键词的仓库。" : "当前令牌没有读取到仓库。"}
          </div>
        )}
      </div>
    </section>
  );
}

function ProjectsList({ projects, notice, profileUrl }: { projects: GitHubProject[]; notice?: string; profileUrl: string }) {
  return (
    <section aria-label="GitHub Projects">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-100">Projects</h3>
          <p className="mt-1 text-xs text-dim">项目标题与状态来自 GitHub GraphQL API</p>
        </div>
        <a
          href={`${profileUrl}?tab=projects`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-live hover:underline"
        >在 GitHub 打开 <ExternalLink className="size-3.5" /></a>
      </div>
      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-warn/25 bg-warn/5 p-3 text-sm leading-6 text-warn">
          <AlertCircle className="mt-1 size-4 shrink-0" />{notice}
        </div>
      )}
      <div className="border-y border-line">
        {projects.map(project => (
          <a
            key={project.id}
            href={project.url}
            target="_blank"
            rel="noreferrer"
            className="group flex min-h-16 items-center gap-3 border-b border-line px-2 py-4 last:border-b-0 hover:bg-panel2/45"
          >
            <Kanban className="size-5 shrink-0 text-dim" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold text-slate-100 group-hover:text-live">
                {project.title}<Tag tone={project.closed ? "dim" : "safe"}>{project.closed ? "已关闭" : "进行中"}</Tag>
              </span>
              {project.description && <span className="mt-1 block truncate text-sm text-dim">{project.description}</span>}
            </span>
            <span className="shrink-0 text-right font-mono text-xs text-dim">#{project.number}<br />{formatDate(project.updatedAt)}</span>
            <ExternalLink className="size-4 shrink-0 text-dim" />
          </a>
        ))}
        {!projects.length && !notice && <p className="py-12 text-center text-sm text-dim">账号里还没有读取到 Projects。</p>}
      </div>
    </section>
  );
}

function BillingPanel({ billing }: { billing: GitHubBilling }) {
  return (
    <section aria-label="GitHub 用量与账单">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="font-bold text-slate-100">{billing.year} 年 {billing.month} 月用量</h3>
          <p className="mt-1 text-xs text-dim">只展示 GitHub 账单接口实际返回的明细</p>
        </div>
        <Button asChild variant="outline" className="min-h-11">
          <a href="https://github.com/settings/billing" target="_blank" rel="noreferrer">
            查看完整 GitHub 账单 <ExternalLink />
          </a>
        </Button>
      </div>
      <div className="space-y-2">
        {billing.notices.map((notice, index) => (
          <div key={index} className="flex items-start gap-2 rounded-md border border-line bg-panel2/50 p-3 text-sm leading-6 text-dim">
            <AlertCircle className="mt-1 size-4 shrink-0" />{notice}
          </div>
        ))}
      </div>
      {billing.items.length > 0 && (
        <div className="mt-5 border-y border-line">
          <div className="hidden grid-cols-[minmax(0,1fr)_150px_140px] gap-3 border-b border-line bg-panel2/60 px-3 py-2.5 font-mono text-[11px] text-dim sm:grid">
            <span>产品 / SKU</span><span>用量</span><span>净用量金额</span>
          </div>
          {billing.items.map((item, index) => (
            <div key={`${item.source}-${item.product}-${item.sku}-${item.model}-${index}`} className="grid gap-2 border-b border-line px-2 py-4 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_150px_140px] sm:items-center sm:px-3">
              <div className="min-w-0">
                <div className="font-semibold text-slate-100">{item.product || "GitHub 用量"}</div>
                <div className="mt-1 break-all text-xs text-dim">{[item.sku, item.model].filter(Boolean).join(" · ") || "未提供 SKU"}</div>
              </div>
              <div className="font-mono text-xs text-slate-300">{item.quantity.toLocaleString("zh-CN")} {item.unitType}</div>
              <div className="font-mono text-sm font-semibold text-slate-100">USD {item.netAmount.toFixed(2)}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function GitHubPanel() {
  const [checking, setChecking] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [overview, setOverview] = useState<GitHubOverview | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("repositories");

  const loadOverview = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/github/overview${refresh ? "?refresh=1" : ""}`);
      const payload = await readJson(response);
      if (!response.ok) {
        if (response.status === 401) setOverview(null);
        throw new Error(typeof payload.error === "string" ? payload.error : "读取 GitHub 数据失败");
      }
      setOverview(payload as unknown as GitHubOverview);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "读取 GitHub 数据失败");
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/github/status").then(async response => {
      const payload = await readJson(response);
      if (active && payload.connected) await loadOverview();
      else if (active) setChecking(false);
    }).catch(() => {
      if (active) {
        setError("暂时无法检查 GitHub 连接状态。你仍可以尝试重新连接。");
        setChecking(false);
      }
    });
    return () => { active = false; };
  }, [loadOverview]);

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!token.trim()) {
      setError("请先粘贴 GitHub 只读令牌。");
      return;
    }
    setConnecting(true);
    setError("");
    try {
      const response = await fetch("/api/github/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const payload = await readJson(response);
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "GitHub 连接失败");
      setToken("");
      setShowToken(false);
      await loadOverview(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "GitHub 连接失败");
    } finally {
      setConnecting(false);
    }
  }

  async function disconnect() {
    setLoading(true);
    try {
      await fetch("/api/github/disconnect", { method: "POST" });
    } finally {
      setOverview(null);
      setError("");
      setLoading(false);
      setTab("repositories");
    }
  }

  const totalStars = useMemo(() => overview?.repositories.reduce((sum, repo) => sum + repo.stars, 0) || 0, [overview]);
  const tabs = [
    { id: "repositories" as const, name: "仓库", count: overview?.repositories.length || 0, icon: FolderGit2 },
    { id: "projects" as const, name: "Projects", count: overview?.projects.length || 0, icon: Kanban },
    { id: "billing" as const, name: "用量与账单", count: overview?.billing.items.length || 0, icon: WalletCards },
  ];

  return (
    <div>
      <SectionHeader
        code="GITHUB"
        title="GitHub 面板"
        desc="通过官方 API 只读查看账号、仓库、Projects 与可用用量。不嵌入 GitHub 登录页，不保存账号密码。"
      />

      <div className="panel-card mb-5 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h3 className="font-bold text-slate-100">开发者免费服务目录</h3>
          <p className="mt-1 text-xs leading-5 text-dim">57 个分类 · 1382 条服务 · 独立原版页面，无需连接 GitHub</p>
        </div>
        <Button asChild className="min-h-11 shrink-0">
          <a href="/projects/free-for-dev/index.html" target="_blank" rel="noreferrer">
            <Globe2 />打开免费服务目录<ExternalLink />
          </a>
        </Button>
      </div>

      {checking ? (
        <div className="panel-card flex min-h-56 items-center justify-center text-sm text-dim">
          <LoaderCircle className="mr-2 size-5 animate-spin text-live" />正在检查连接状态
        </div>
      ) : !overview ? (
        <div className="panel-card overflow-hidden">
          <div className="grid lg:grid-cols-[0.9fr_1.1fr]">
            <div className="border-b border-line bg-panel2/45 p-6 lg:border-b-0 lg:border-r lg:p-8">
              <Github className="mb-5 size-9 text-slate-100" />
              <h3 className="text-lg font-bold text-slate-100">连接你的 GitHub 账号</h3>
              <p className="mt-3 text-sm leading-7 text-dim">用只读令牌代替账号密码。连接后只发起读取请求，不创建、修改或删除仓库和项目。</p>
              <div className="mt-6 space-y-3 text-sm text-slate-300">
                <p className="flex items-start gap-2"><ShieldCheck className="mt-1 size-4 shrink-0 text-safe" />令牌仅保留在当前服务端会话，不写入 localStorage</p>
                <p className="flex items-start gap-2"><KeyRound className="mt-1 size-4 shrink-0 text-live" />建议仓库 Metadata 只读；需要用量时增加 Plan 只读</p>
              </div>
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
                className="mt-6 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-live hover:underline"
              >去 GitHub 创建只读令牌 <ExternalLink className="size-4" /></a>
            </div>
            <form onSubmit={connect} className="p-6 lg:p-8">
              <label htmlFor="github-token" className="mb-2 block text-sm font-semibold text-slate-100">Personal Access Token</label>
              <div className="relative">
                <Input
                  id="github-token"
                  type={showToken ? "text" : "password"}
                  value={token}
                  onChange={event => setToken(event.target.value)}
                  placeholder="粘贴令牌，连接后立即清空输入框"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-12 bg-white pr-12 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowToken(value => !value)}
                  aria-label={showToken ? "隐藏令牌" : "显示令牌"}
                  className="absolute right-0 top-0 flex size-12 cursor-pointer items-center justify-center text-dim hover:text-live"
                >{showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
              </div>
              <p className="mt-3 text-xs leading-5 text-dim">令牌有效期最长 2 小时；断开连接或服务重启后会立即清除。不要把令牌发到聊天里。</p>
              {error && (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-md border border-crit/25 bg-crit/5 p-3 text-sm leading-6 text-crit">
                  <AlertCircle className="mt-1 size-4 shrink-0" />{error}
                </div>
              )}
              <Button type="submit" disabled={connecting} className="mt-6 h-11 w-full">
                {connecting ? <LoaderCircle className="animate-spin" /> : <Github />}
                {connecting ? "正在验证 GitHub 令牌" : "只读连接 GitHub"}
              </Button>
            </form>
          </div>
        </div>
      ) : (
        <div>
          <div className="panel-card mb-5 p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <img src={overview.user.avatarUrl} alt="" className="size-12 rounded-full border border-line bg-panel2" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={overview.user.profileUrl} target="_blank" rel="noreferrer" className="truncate text-lg font-bold text-slate-100 hover:text-live">{overview.user.name}</a>
                  <Tag tone="safe">只读已连接</Tag>
                </div>
                <p className="mt-1 font-mono text-xs text-dim">@{overview.user.login} · {overview.fromCache ? "5 分钟内缓存" : "刚刚从 GitHub 获取"} · {formatDate(overview.fetchedAt)}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => loadOverview(true)} disabled={loading} className="min-h-11 flex-1 sm:flex-none">
                  <RefreshCw className={loading ? "animate-spin" : ""} />刷新
                </Button>
                <Button variant="ghost" onClick={disconnect} disabled={loading} className="min-h-11 flex-1 sm:flex-none">
                  <LogOut />断开
                </Button>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 border-t border-line pt-4 md:grid-cols-4">
              {[
                ["已读取仓库", overview.repositories.length],
                ["Projects", overview.projects.length],
                ["仓库 Star", totalStars],
                ["Followers", overview.user.followers],
              ].map(([label, value]) => (
                <div key={label} className="border-r border-line px-3 py-2 first:pl-0 last:border-r-0 md:text-center">
                  <div className="font-mono text-xl font-bold tabular-nums text-slate-100">{value}</div>
                  <div className="mt-1 text-xs text-dim">{label}</div>
                </div>
              ))}
            </div>
          </div>

          {error && (
            <div role="alert" className="mb-5 flex items-start gap-2 rounded-md border border-crit/25 bg-crit/5 p-3 text-sm text-crit">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />{error}
            </div>
          )}

          <div className="panel-card p-4 sm:p-5">
            <div role="tablist" aria-label="GitHub 数据类型" className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
              {tabs.map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    role="tab"
                    aria-selected={tab === item.id}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "flex min-h-11 shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 text-sm transition-colors",
                      tab === item.id ? "border-live font-semibold text-live" : "border-transparent text-dim hover:text-slate-100",
                    )}
                  >
                    <Icon className="size-4" />{item.name}<span className="font-mono text-xs">{item.count}</span>
                  </button>
                );
              })}
            </div>
            <div className={cn("transition-opacity", loading && "pointer-events-none opacity-55")} aria-busy={loading}>
              {tab === "repositories" && <RepositoryTable repositories={overview.repositories} />}
              {tab === "projects" && <ProjectsList projects={overview.projects} notice={overview.projectNotice} profileUrl={overview.user.profileUrl} />}
              {tab === "billing" && <BillingPanel billing={overview.billing} />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
