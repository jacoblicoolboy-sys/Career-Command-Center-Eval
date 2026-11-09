import { SectionHeader } from "@/components/chrome";
import { RULES } from "@/data/content";
import { cn } from "@/lib/utils";

const levelStyle = {
  red: {
    border: "border-l-crit",
    badge: "border-crit/40 bg-crit/10 text-crit",
    label: "红线 · 违反代价极大",
  },
  amber: {
    border: "border-l-warn",
    badge: "border-warn/40 bg-warn/10 text-warn",
    label: "警戒 · 踩了会掉价",
  },
} as const;

export default function Discipline({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className="animate-fade-up">
      {!embedded && <SectionHeader
        code="RULES // 交战规则"
        title="纪律红线"
        desc="这张清单上的每一条，都是前面聊过的坑里提炼出来的。情绪上头的时候回来看一眼。"
      />}

      <div className="space-y-3">
        {RULES.map((r) => {
          const s = levelStyle[r.level];
          return (
            <article
              key={r.title}
              className={cn("panel-card border-l-[3px] p-4 pl-5", s.border)}
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={cn(
                    "rounded-sm border px-2 py-0.5 font-mono text-[10px] tracking-widest",
                    s.badge
                  )}
                >
                  {r.level === "red" ? "RED LINE" : "CAUTION"}
                </span>
                <span className="font-mono text-[11px] text-dim">{s.label}</span>
              </div>
              <h3 className="mt-2.5 text-[15px] font-bold text-slate-100">{r.title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-slate-300">{r.detail}</p>
            </article>
          );
        })}
      </div>
    </div>
  );
}
