import { Collapsible, SectionHeader, StatusDot, Tag } from "@/components/chrome";
import {
  CAREER,
  PERSONAL,
  RESUME_ADVANTAGES,
  RESUME_EXPECT,
  RESUME_JOBS,
  RESUME_SKILLS,
  RISKS,
  STRENGTHS,
} from "@/data/content";

const identityTone = {
  正编: "safe",
  子公司正编: "live",
  外包: "warn",
} as const;

function resumeIdentityTone(identity: string): "safe" | "live" | "warn" {
  if (identity.includes("子公司")) return "live";
  if (identity.includes("外包")) return "warn";
  return "safe";
}

export default function Situation() {
  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="SITREP // 态势报告"
        title="我的现状"
        desc="概况 + 完整简历档案。这里同时是信息储存区：简历全文、个人信息都在，随时增补。"
      />

      {/* 个人档案 */}
      <div className="panel-card mb-5 p-5">
        <div className="label-tech mb-4 flex items-center gap-2">
          <StatusDot tone="live" />
          PROFILE · 个人档案
        </div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-xl font-bold tracking-wide text-slate-100">{PERSONAL.name}</span>
          <span className="font-mono text-xs text-dim">
            {PERSONAL.age} · {PERSONAL.degree} · {PERSONAL.expYears}
          </span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { k: "籍贯", v: PERSONAL.hometown },
            { k: "现居", v: PERSONAL.residence },
            { k: "活动区域", v: PERSONAL.activeAreas },
            { k: "当前状态", v: PERSONAL.status },
          ].map((it) => (
            <div key={it.k} className="rounded-md border border-line bg-panel2 px-3.5 py-3">
              <div className="font-mono text-[11px] uppercase tracking-wider text-dim">{it.k}</div>
              <div className="mt-1 text-sm font-semibold text-slate-100">{it.v}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 border-t border-line pt-3 font-mono text-xs text-dim">
          当前任职：{PERSONAL.current}
        </div>
      </div>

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
      <div className="mb-5 grid gap-3 lg:grid-cols-2">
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

      {/* 完整简历档案 */}
      <div className="label-tech mb-3 flex items-center gap-2">
        <StatusDot tone="warn" />
        FULL ARCHIVE · 完整简历档案
      </div>

      <div className="mb-3 grid gap-3 lg:grid-cols-2">
        <div className="panel-card p-5">
          <div className="label-tech mb-3">个人优势</div>
          <ul className="space-y-3">
            {RESUME_ADVANTAGES.map((s, i) => (
              <li key={i} className="flex gap-3 text-sm leading-6 text-slate-300">
                <span className="shrink-0 font-mono text-xs text-live">{String(i + 1).padStart(2, "0")}</span>
                {s}
              </li>
            ))}
          </ul>
        </div>
        <div className="panel-card p-5">
          <div className="label-tech mb-3">求职期望</div>
          <dl className="space-y-2.5">
            {RESUME_EXPECT.map((e) => (
              <div key={e.k} className="flex items-baseline gap-3">
                <dt className="w-20 shrink-0 font-mono text-xs text-dim">{e.k}</dt>
                <dd className="text-sm font-semibold text-slate-100">{e.v}</dd>
              </div>
            ))}
          </dl>
          <div className="label-tech mb-3 mt-5">技能</div>
          <dl className="space-y-2.5">
            {RESUME_SKILLS.map((e) => (
              <div key={e.k} className="flex items-baseline gap-3">
                <dt className="w-20 shrink-0 font-mono text-xs text-dim">{e.k}</dt>
                <dd className="text-sm leading-6 text-slate-300">{e.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className="space-y-3">
        {RESUME_JOBS.map((job) => (
          <Collapsible
            key={job.company}
            title={`${job.company} · ${job.role}`}
            defaultOpen={job.company === "腾讯"}
            meta={
              <span className="flex items-center gap-2">
                <Tag tone={resumeIdentityTone(job.identity)}>{job.identity}</Tag>
                <span className="hidden font-mono text-xs text-dim sm:inline">{job.period}</span>
              </span>
            }
          >
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-dim">
              <span>{job.period}</span>
              {job.dept && <span>· {job.dept}</span>}
              {job.salary && <span className="text-warn">· {job.salary}</span>}
            </div>
            {job.intro && (
              <p className="mb-4 border-l-2 border-live/50 pl-3 text-sm leading-6 text-slate-300">
                {job.intro}
              </p>
            )}
            <div className="space-y-4">
              {job.groups.map((g) => (
                <div key={g.title}>
                  <div className="mb-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-live">
                    {g.title}
                  </div>
                  <ul className="space-y-1.5">
                    {g.bullets.map((b, i) => (
                      <li key={i} className="flex gap-2.5 text-sm leading-6 text-slate-300">
                        <span aria-hidden className="mt-2.5 size-1 shrink-0 rounded-full bg-dim" />
                        {b}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {job.tags.map((t) => (
                <Tag key={t} tone="dim">
                  {t}
                </Tag>
              ))}
            </div>
          </Collapsible>
        ))}
      </div>
    </div>
  );
}
