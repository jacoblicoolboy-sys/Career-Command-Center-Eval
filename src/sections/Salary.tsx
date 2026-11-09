import { SectionHeader, StatusDot } from "@/components/chrome";
import { SALARY_ANCHORS, SALARY_BASIS, SALARY_TRAJECTORY } from "@/data/content";
import { cn } from "@/lib/utils";

const MAX = 22;

export default function Salary({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className="animate-fade-up">
      {!embedded && <SectionHeader
        code="PAY // 弹药基数"
        title="薪资锚点"
        desc="12K 是外包结构的折价，不是你的市场价。谈判用峰值 18K 流水 + 外部 offer 做杠杆。"
      />}

      {/* 轨迹图 */}
      <div className="panel-card mb-5 p-5">
        <div className="label-tech mb-5 flex items-center gap-2">
          <StatusDot tone="live" />
          TRAJECTORY · 薪资轨迹（K/月）
        </div>
        <div className="space-y-4">
          {SALARY_TRAJECTORY.map((s, i) => {
            const isTarget = i === SALARY_TRAJECTORY.length - 1;
            const isDip = s.label.includes("腾讯");
            return (
              <div key={s.label}>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <span className="text-sm text-slate-200">
                    {s.label}
                    <span className="ml-2 font-mono text-[11px] text-dim">{s.period}</span>
                  </span>
                  <span
                    className={cn(
                      "font-mono text-lg font-bold tabular-nums",
                      isTarget ? "text-safe" : isDip ? "text-crit" : "text-slate-100"
                    )}
                  >
                    {s.value}K
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-line">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      isTarget
                        ? "bg-safe shadow-[0_0_8px_rgba(5,150,105,0.4)]"
                        : isDip
                          ? "bg-crit/80"
                          : "bg-live/80"
                    )}
                    style={{ width: `${(s.value / MAX) * 100}%` }}
                  />
                </div>
                <div className="mt-1 font-mono text-[11px] text-dim">{s.note}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 谈判锚点 */}
      <div className="mb-5 grid gap-3 lg:grid-cols-3">
        {SALARY_ANCHORS.map((a) => (
          <div key={a.scene} className="panel-card p-4">
            <div className="label-tech mb-2">{a.scene}</div>
            <div className="font-mono text-lg font-bold text-live">{a.open}</div>
            <div className="mt-0.5 font-mono text-xs text-dim">{a.floor}</div>
            <p className="mt-2.5 text-[13px] leading-5 text-slate-300">{a.tip}</p>
          </div>
        ))}
      </div>

      {/* 定价依据 */}
      <div className="panel-card p-5">
        <div className="label-tech mb-4 flex items-center gap-2">
          <StatusDot tone="safe" />
          EVIDENCE · 定价依据
        </div>
        <ul className="space-y-3">
          {SALARY_BASIS.map((b, i) => (
            <li key={b} className="flex gap-3 text-sm leading-6 text-slate-300">
              <span className="font-mono text-xs text-live">{String(i + 1).padStart(2, "0")}</span>
              {b}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
