import { useState } from "react";
import { SectionHeader, Tag } from "@/components/chrome";
import PwaInstallButton from "@/components/PwaInstallButton";
import {
  ALL_PULL_REQUESTS,
  CHANGE_KIND_META,
  CHANGELOG_AGENTS,
  RELEASES,
  formatMergeTime,
  type PullRequestRecord,
  type ReleaseRecord,
} from "@/data/changelog";
import { cn } from "@/lib/utils";

const DOT_BG: Record<string, string> = {
  live: "bg-live",
  safe: "bg-safe",
  warn: "bg-warn",
  crit: "bg-crit",
  dim: "bg-line",
};

/* ---------------- 单个 PR 记录卡 ---------------- */

function PrCard({ pr }: { pr: PullRequestRecord }) {
  const meta = CHANGE_KIND_META[pr.kind];
  const isDirect = pr.number === 0;

  return (
    <article className="rounded-md border border-line bg-panel/70 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          className={cn(
            "inline-flex items-center rounded-sm border px-2 py-0.5 font-mono text-[11px] tracking-wide transition-colors",
            isDirect
              ? "border-warn/50 bg-warn/10 text-warn"
              : "border-live/40 bg-live/10 text-live hover:bg-live/20",
          )}
        >
          {isDirect ? "直推 main" : `#${pr.number}`}
        </a>
        <Tag tone="dim">{pr.agent}</Tag>
        <Tag tone={meta.tone}>{pr.kind.toUpperCase()}</Tag>
        <span className="ml-auto font-mono text-[10.5px] tabular-nums text-dim">
          {formatMergeTime(pr.mergedAt)}
        </span>
      </div>

      <h4 className="mt-2.5 text-[13px] font-semibold leading-5 text-slate-200">{pr.title}</h4>

      <ul className="mt-2 space-y-1.5">
        {pr.changes.map((change, i) => {
          const kindMeta = CHANGE_KIND_META[change.kind];
          return (
            <li key={i} className="flex items-start gap-2 text-[12.5px] leading-5 text-slate-300">
              <span className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", DOT_BG[kindMeta.tone])} aria-hidden />
              <span className="mt-px shrink-0 font-mono text-[9.5px] uppercase tracking-[0.12em] text-dim">
                {change.kind}
              </span>
              <span className="min-w-0">{change.text}</span>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/* ---------------- 板块主体 ---------------- */

export default function Changelog() {
  const [agentFilter, setAgentFilter] = useState<string>("ALL");

  const filtered: ReleaseRecord[] = RELEASES.map(release => ({
    ...release,
    prs: release.prs.filter(pr => agentFilter === "ALL" || pr.agent === agentFilter),
  })).filter(release => release.prs.length > 0);

  const latest = RELEASES[RELEASES.length - 1];
  const stats = [
    { label: "当前版本", value: latest.version, sub: latest.title },
    { label: "版本记录", value: String(RELEASES.length), sub: "语义化版本号" },
    { label: "PR 记录", value: String(ALL_PULL_REQUESTS.length), sub: "含 1 次直推 main" },
    { label: "参与 AI", value: String(CHANGELOG_AGENTS.length), sub: CHANGELOG_AGENTS.join(" · ") },
  ];

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="CHANGELOG // 版本迭代记录"
        title="版本迭代记录"
        desc="每个合入主干的 PR 都在这里留痕：版本号、归属 AI、改动内容与时间线，按语义化版本（1.2.1）组织，不再用 v1/v2 的粗粒度编号。"
      />

      <PwaInstallButton />

      {/* 摘要统计 */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(s => (
          <div key={s.label} className="panel-card p-4">
            <div className="label-tech mb-2">{s.label}</div>
            <div className="font-mono text-[22px] font-bold tabular-nums text-slate-100">{s.value}</div>
            <div className="mt-1 truncate text-[11px] text-dim" title={s.sub}>{s.sub}</div>
          </div>
        ))}
      </div>

      {/* AI 归属筛选 */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <span className="label-tech mr-1">按 AI 筛选</span>
        <button
          type="button"
          onClick={() => setAgentFilter("ALL")}
          className={cn(
            "cursor-pointer rounded-sm border px-3 py-1 font-mono text-[11px] transition-colors",
            agentFilter === "ALL"
              ? "border-live bg-live/15 text-live"
              : "border-line text-dim hover:bg-panel2",
          )}
        >
          全部
        </button>
        {CHANGELOG_AGENTS.map(agent => (
          <button
            key={agent}
            type="button"
            onClick={() => setAgentFilter(agent)}
            className={cn(
              "cursor-pointer rounded-sm border px-3 py-1 font-mono text-[11px] transition-colors",
              agentFilter === agent
                ? "border-live bg-live/15 text-live"
                : "border-line text-dim hover:bg-panel2",
            )}
          >
            {agent}
          </button>
        ))}
      </div>

      {/* 时间线 */}
      <div className="relative">
        <span
          className="absolute bottom-2 left-[7px] top-2 w-px bg-gradient-to-b from-live/70 via-line to-line"
          aria-hidden
        />
        <div className="space-y-7">
          {filtered.map((release, idx) => {
            const isLatest = release.version === latest.version;
            return (
              <div key={release.version} className="relative pl-9">
                <span
                  className={cn(
                    "absolute left-0 top-1.5 grid size-4 place-items-center rounded-full border-2 bg-panel",
                    isLatest ? "border-live" : "border-line",
                  )}
                  aria-hidden
                >
                  {isLatest && <span className="size-1.5 animate-pulse-dot rounded-full bg-live" />}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[15px] font-bold tabular-nums text-slate-100">
                    v{release.version}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-dim">{release.date}</span>
                  <Tag tone={release.status === "released" ? "safe" : "warn"}>
                    {release.status === "released" ? "已发布" : "待发布"}
                  </Tag>
                </div>
                <h3 className="mt-1 text-[14px] font-semibold text-slate-200">{release.title}</h3>

                <div className="mt-3 space-y-3">
                  {release.prs.map(pr => (
                    <PrCard key={`${pr.agent}-${pr.number}-${pr.title}`} pr={pr} />
                  ))}
                </div>
                {idx < filtered.length - 1 && <div className="sr-only">下一个版本</div>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
