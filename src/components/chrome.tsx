import { cn } from "@/lib/utils";

/** 状态灯（呼吸脉冲） */
export function StatusDot({
  tone = "live",
  className,
}: {
  tone?: "live" | "safe" | "warn" | "crit" | "off";
  className?: string;
}) {
  const color = {
    live: "bg-live shadow-[0_0_8px_rgba(34,211,238,0.9)]",
    safe: "bg-safe shadow-[0_0_8px_rgba(52,211,153,0.9)]",
    warn: "bg-warn shadow-[0_0_8px_rgba(251,191,36,0.9)]",
    crit: "bg-crit shadow-[0_0_8px_rgba(248,113,113,0.9)]",
    off: "bg-line",
  }[tone];
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 rounded-full",
        color,
        tone !== "off" && "animate-pulse-dot",
        className
      )}
    />
  );
}

/** 雷达 Logo（旋转扫描） */
export function RadarLogo({ size = 34 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className="relative inline-block rounded-full border border-live/50"
      style={{ width: size, height: size }}
    >
      <span className="absolute inset-[22%] rounded-full border border-live/30" />
      <span className="absolute inset-[42%] rounded-full border border-live/20" />
      <span
        className="absolute inset-0 animate-radar-sweep rounded-full"
        style={{
          background:
            "conic-gradient(from 0deg, rgba(34,211,238,0.55), transparent 70deg, transparent 360deg)",
        }}
      />
      <span className="absolute left-1/2 top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-live" />
    </span>
  );
}

/** 板块标题 */
export function SectionHeader({
  code,
  title,
  desc,
}: {
  code: string;
  title: string;
  desc?: string;
}) {
  return (
    <div className="mb-6">
      <div className="label-tech mb-1 flex items-center gap-2">
        <StatusDot tone="live" />
        {code}
      </div>
      <h2 className="text-xl font-bold tracking-wide text-slate-100 md:text-2xl">{title}</h2>
      {desc && <p className="mt-1 max-w-[70ch] text-sm text-dim">{desc}</p>}
    </div>
  );
}

/** 状态标签 */
export function Tag({
  tone = "live",
  children,
}: {
  tone?: "live" | "safe" | "warn" | "crit" | "dim";
  children: React.ReactNode;
}) {
  const cls = {
    live: "border-live/40 bg-live/10 text-live",
    safe: "border-safe/40 bg-safe/10 text-safe",
    warn: "border-warn/40 bg-warn/10 text-warn",
    crit: "border-crit/40 bg-crit/10 text-crit",
    dim: "border-line bg-panel2 text-dim",
  }[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-[11px] leading-5",
        cls
      )}
    >
      {children}
    </span>
  );
}

/** 可折叠面板 */
export function Collapsible({
  title,
  meta,
  children,
  defaultOpen = false,
}: {
  title: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      className="panel-card group overflow-hidden transition-colors open:border-live/40"
      open={defaultOpen}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-panel2 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-3">
          <span className="font-mono text-live transition-transform duration-200 group-open:rotate-90">
            ▸
          </span>
          <span className="truncate text-[15px] font-semibold text-slate-100">{title}</span>
        </span>
        {meta && <span className="shrink-0">{meta}</span>}
      </summary>
      <div className="hairline-t px-4 py-4 text-[15px] leading-7 text-slate-300">{children}</div>
    </details>
  );
}
