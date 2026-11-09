import { useMemo } from "react";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { CURRENT_PHASE, MILESTONES, POSITIONING, STAT_CARDS } from "@/data/content";
import { cn } from "@/lib/utils";

function useCountdown() {
  return useMemo(() => {
    const start = new Date(MILESTONES.tencentStart + "T00:00:00").getTime();
    const end = new Date(MILESTONES.fullTwoYears + "T00:00:00").getTime();
    const now = Date.now();
    const total = end - start;
    const done = Math.min(Math.max(now - start, 0), total);
    const daysLeft = Math.max(0, Math.ceil((end - now) / 86400000));
    const pct = Math.round((done / total) * 100);
    return { daysLeft, pct };
  }, []);
}

const toneText = {
  live: "text-live",
  safe: "text-safe",
  warn: "text-warn",
  crit: "text-crit",
} as const;

export default function Overview({ go }: { go: (id: string) => void }) {
  const { daysLeft, pct } = useCountdown();

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="MISSION // 任务总览"
        title="当前战役：用两年把身份洗成正编"
        desc="腾讯这段是门票也是弹药库。蹲满、挖数字、拿 offer、谈转正——四件事并行。"
      />

      {/* 倒计时仪表 */}
      <div className="panel-card relative mb-5 overflow-hidden p-5 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="label-tech mb-2 flex items-center gap-2">
              <StatusDot tone="warn" />
              COUNTDOWN · 距离满两年
            </div>
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-5xl font-bold tabular-nums text-warn md:text-6xl">
                {daysLeft}
              </span>
              <span className="text-sm text-dim">天 · {MILESTONES.fullTwoYears} 解锁自由身</span>
            </div>
          </div>
          <div className="text-right">
            <div className="font-mono text-2xl font-bold tabular-nums text-live">{pct}%</div>
            <div className="label-tech mt-1">已服役进度</div>
          </div>
        </div>
        <div
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="腾讯任职满两年进度"
          className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-line"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-live to-safe transition-[width] duration-700"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between font-mono text-[11px] text-dim">
          <span>{MILESTONES.tencentStart} 入职</span>
          <span>{MILESTONES.fullTwoYears} 满两年</span>
        </div>
      </div>

      {/* 指标卡 */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {STAT_CARDS.map((s) => (
          <div key={s.label} className="panel-card p-4">
            <div className="label-tech mb-2 flex items-center gap-2">
              <StatusDot tone={s.tone} />
              {s.label}
            </div>
            <div className={cn("font-mono text-2xl font-bold tabular-nums md:text-[26px]", toneText[s.tone])}>
              {s.value}
            </div>
            <div className="mt-1.5 text-xs leading-5 text-dim">{s.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {/* 当前阶段 */}
        <div className="panel-card p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="label-tech flex items-center gap-2">
              <StatusDot tone="live" />
              CURRENT PHASE · 当前阶段
            </div>
            <Tag tone="live">{CURRENT_PHASE.range}</Tag>
          </div>
          <div className="mb-2 text-lg font-bold text-slate-100">{CURRENT_PHASE.name}</div>
          <p className="text-sm leading-6 text-slate-300">{CURRENT_PHASE.brief}</p>
          <button
            type="button"
            onClick={() => go("actions")}
            className="mt-4 cursor-pointer rounded-sm border border-live/50 bg-live/10 px-4 py-2 font-mono text-xs tracking-wider text-live transition-colors duration-150 hover:bg-live/20"
          >
            查看行动待办 →
          </button>
        </div>

        {/* 定位 */}
        <div className="panel-card p-5">
          <div className="label-tech mb-3 flex items-center gap-2">
            <StatusDot tone="safe" />
            POSITIONING · 核心定位
          </div>
          <div className="mb-1 font-mono text-lg font-bold text-safe">{POSITIONING.title}</div>
          <div className="mb-2 text-[15px] font-semibold text-slate-100">
            「{POSITIONING.statement}」
          </div>
          <p className="text-sm leading-6 text-slate-300">{POSITIONING.detail}</p>
          <button
            type="button"
            onClick={() => go("strategy")}
            className="mt-4 cursor-pointer rounded-sm border border-line px-4 py-2 font-mono text-xs tracking-wider text-dim transition-colors duration-150 hover:border-safe/50 hover:text-safe"
          >
            查看投递方向 →
          </button>
        </div>
      </div>
    </div>
  );
}
