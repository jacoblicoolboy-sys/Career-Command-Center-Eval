import { cn } from "@/lib/utils";

/**
 * 雷达节点勾选框：圆形外环 + 激活时的辉光内点
 */
export function RadarCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="group flex w-full cursor-pointer items-start gap-3.5 rounded-sm px-3 py-3 text-left transition-colors duration-150 hover:bg-panel2"
    >
      <span
        aria-hidden
        className={cn(
          "relative mt-1 inline-block size-[18px] shrink-0 rounded-full border transition-all duration-200",
          checked
            ? "border-live shadow-[0_0_10px_rgba(34,211,238,0.5)]"
            : "border-line group-hover:border-dim"
        )}
      >
        <span
          className={cn(
            "absolute left-1/2 top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-200",
            checked ? "scale-100 bg-live shadow-[0_0_6px_rgba(34,211,238,0.9)]" : "scale-0 bg-transparent"
          )}
        />
      </span>
      <span
        className={cn(
          "text-[15px] leading-6 transition-colors duration-200",
          checked ? "text-dim line-through decoration-live/50" : "text-slate-200"
        )}
      >
        {label}
      </span>
    </button>
  );
}
