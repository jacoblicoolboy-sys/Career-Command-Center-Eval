import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { CAREER, RISKS, STRENGTHS } from "@/data/content";

const identityTone = {
  正编: "safe",
  子公司正编: "live",
  外包: "warn",
} as const;

export default function Situation() {
  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="SITREP // 态势报告"
        title="我的现状"
        desc="8 年产品经验：一段子公司正编 + 三段外包。能力叙事完整，身份是最大短板。"
      />

      {/* 履历时间线 */}
      <div className="panel-card mb-5 p-5">
        <div className="label-tech mb-4 flex items-center gap-2">
          <StatusDot tone="live" />
          SERVICE RECORD · 履历时间线
        </div>
        <ol className="relative space-y-6 border-l border-line pl-6">
          {CAREER.map((c) => (
            <li key={c.company} className="relative">
              <span
                aria-hidden
                className="absolute -left-[31px] top-1.5 size-2.5 rounded-full border border-live bg-panel shadow-[0_0_8px_rgba(8,145,178,0.4)]"
              />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="text-[15px] font-bold text-slate-100">{c.company}</span>
                <Tag tone={identityTone[c.identity]}>{c.identity}</Tag>
                {c.salary && <Tag tone="dim">{c.salary}</Tag>}
              </div>
              <div className="mt-1 font-mono text-xs text-dim">
                {c.role} · {c.period}
              </div>
              <p className="mt-2 max-w-[70ch] text-sm leading-6 text-slate-300">{c.note}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {c.tags.map((t) => (
                  <Tag key={t} tone="dim">
                    {t}
                  </Tag>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* 战力 / 风险 */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="panel-card p-5">
          <div className="label-tech mb-4 flex items-center gap-2">
            <StatusDot tone="safe" />
            FIREPOWER · 战力
          </div>
          <ul className="space-y-3">
            {STRENGTHS.map((s) => (
              <li key={s} className="flex gap-3 text-sm leading-6 text-slate-300">
                <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-safe" />
                {s}
              </li>
            ))}
          </ul>
        </div>
        <div className="panel-card p-5">
          <div className="label-tech mb-4 flex items-center gap-2">
            <StatusDot tone="crit" />
            THREATS · 风险
          </div>
          <ul className="space-y-3">
            {RISKS.map((s) => (
              <li key={s} className="flex gap-3 text-sm leading-6 text-slate-300">
                <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-crit" />
                {s}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
