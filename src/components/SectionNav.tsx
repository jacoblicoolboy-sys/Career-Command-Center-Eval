import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LayoutGrid, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 板块导航（导航栏板块）
 * - 桌面端：左侧固定竖向列表，一行一个板块，左侧 2px 色条标识当前项
 * - 移动端：顶部保留当前板块触发行，展开为底部抽屉（thumb 区可达，不用横滑）
 * 只在导航范围内生效，不改动各板块内容与接口。
 */

// 站点原来是 JetBrains Mono 打头，本机没装时会退化到等宽兜底字体，
// 正文名称因此显得"原始"。导航内改用系统中文字体栈，编号仍走等宽。
const SANS_STACK =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Segoe UI", Roboto, sans-serif';

// 细滚动条：只写 webkit 规则。Chrome 121+ 一旦同时设置 scrollbar-width / scrollbar-color
// 就会忽略 ::-webkit-scrollbar 定制（滑块退回默认灰条、几乎看不见），所以这里不能混用。
const SCROLLBAR =
  "[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar]:h-2 " +
  "[&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-track]:bg-panel2 " +
  "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#c3cbd9] " +
  "[&::-webkit-scrollbar-thumb:hover]:bg-[#0891b2]/60";

export interface NavItemDef {
  id: string;
  name: string;
  code: string;
  icon: LucideIcon;
  color: { base: string; faint: string; tint: string };
}

export interface NavGroupDef {
  title: string;
  items: NavItemDef[];
}

interface NavProps {
  groups: NavGroupDef[];
  active: string;
  onSelect: (id: string) => void;
}

/* ---------------- 桌面端：左侧竖向列表 ---------------- */

export function DesktopSectionNav({ groups, active, onSelect }: NavProps) {
  const scrollRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // 切换板块后把当前项滚进视野，避免长列表里选中项跑到可视区外
  useEffect(() => {
    const node = itemRefs.current[active];
    if (!node) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const top = node.offsetTop - scroller.clientHeight / 2 + node.clientHeight / 2;
    scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [active]);

  return (
    <aside className="fixed bottom-0 left-0 top-14 z-20 hidden w-60 flex-col border-r border-line bg-panel/70 md:flex">
      <div className="flex items-center justify-between border-b border-line/70 px-4 pb-2.5 pt-4">
        <span className="font-mono text-[10px] tracking-[0.18em] text-dim">SECTIONS</span>
        <span className="font-mono text-[10px] tabular-nums text-dim/70">
          {groups.reduce((n, g) => n + g.items.length, 0)}
        </span>
      </div>

      <nav
        ref={scrollRef}
        aria-label="板块分组导航"
        style={{ fontFamily: SANS_STACK }}
        className={cn(
          "flex-1 overflow-x-hidden overflow-y-auto px-1.5 pb-24 pt-2",
          SCROLLBAR,
        )}
      >
        {groups.map((group, groupIndex) => (
          <section key={group.title} className="mb-3 last:mb-0" data-nav-group={group.title}>
            <h3
              className={cn(
                "mb-1 px-2 font-mono text-[10px] uppercase tracking-[0.16em] text-dim",
                groupIndex > 0 ? "border-t border-line/70 pt-2.5 pb-1" : "pb-1",
              )}
            >
              {group.title}
            </h3>
            <div className="space-y-0.5">
              {group.items.map(item => {
                const isActive = active === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    ref={node => {
                      itemRefs.current[item.id] = node;
                    }}
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-current={isActive ? "page" : undefined}
                    data-nav-id={item.id}
                    className={cn(
                      "group relative flex w-full cursor-pointer items-center gap-2.5 rounded-sm border-l-2 py-[7px] pl-2.5 pr-2 text-left transition-colors duration-150",
                      isActive
                        ? "font-semibold"
                        : "border-transparent hover:bg-panel2/90",
                    )}
                    style={
                      isActive
                        ? { borderLeftColor: item.color.base, backgroundColor: item.color.tint }
                        : undefined
                    }
                  >
                    <Icon
                      className="size-4 shrink-0 transition-colors duration-150"
                      style={{ color: isActive ? item.color.base : item.color.faint }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-[13px] font-medium leading-5 tracking-[0.01em] transition-colors",
                          isActive ? "font-semibold" : "text-[#33415c] group-hover:text-slate-100",
                        )}
                        style={isActive ? { color: item.color.base } : undefined}
                      >
                        {item.name}
                      </span>
                      <span
                        className="mt-px block truncate font-mono text-[9.5px] uppercase tracking-[0.16em] text-[#8b98ad]"
                        style={isActive ? { color: item.color.faint } : undefined}
                      >
                        {item.code}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </nav>

      <div className="absolute inset-x-0 bottom-0 border-t border-line bg-panel/80 px-4 py-3">
        <div className="label-tech mb-1">OPERATOR</div>
        <div className="text-[11px] leading-[1.7] text-dim">
          8 年产品 · AI 中台
          <br />
          目标：游戏 × AI
        </div>
      </div>
    </aside>
  );
}

/* ---------------- 移动端：触发行 + 底部抽屉 ---------------- */

export function MobileSectionNav({ groups, active, onSelect }: NavProps) {
  const [open, setOpen] = useState(false);
  const [entered, setEntered] = useState(false);

  const current =
    groups.flatMap(g => g.items).find(item => item.id === active) ?? groups[0]?.items[0];
  const CurrentIcon = current?.icon;

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    const id = window.requestAnimationFrame(() => setEntered(true));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    // 抽屉打开时锁住背景滚动，关闭后恢复
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const pick = (id: string) => {
    onSelect(id);
    setOpen(false);
  };

  return (
    <>
      {/* 触发行：始终显示当前板块 */}
      <div className="border-t border-line md:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="mobile-section-sheet"
          onClick={() => setOpen(true)}
          className="flex h-12 w-full cursor-pointer items-center gap-2 px-4 text-left"
          style={{ fontFamily: SANS_STACK }}
        >
          {current && CurrentIcon && (
            <>
              <CurrentIcon
                className="size-4 shrink-0"
                style={{ color: current.color.base }}
                aria-hidden
              />
              <span className="text-[13px] font-medium text-slate-200">{current.name}</span>
            </>
          )}
          <span className="ml-auto flex items-center gap-1.5 text-[11px] text-dim">
            <LayoutGrid className="size-3.5" aria-hidden />
            全部板块
            <ChevronDown className="size-3.5" aria-hidden />
          </span>
        </button>
      </div>

      {/* 抽屉通过 createPortal 挂到 body：本组件实际位于带 backdrop-filter 的 header 内，
          该属性会让 fixed 定位相对 header 而非视口，导致抽屉只剩一条边可见 */}
      {open && createPortal(
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-[#12141f]/45 backdrop-blur-[2px]"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <div
            id="mobile-section-sheet"
            role="dialog"
            aria-label="全部板块"
            style={{
              fontFamily: SANS_STACK,
              paddingBottom: "max(16px, env(safe-area-inset-bottom))",
            }}
            className={cn(
              "absolute inset-x-0 bottom-0 flex max-h-[78dvh] flex-col overflow-hidden rounded-t-xl border border-line bg-panel shadow-[0_-10px_40px_rgba(18,20,31,0.18)] transition-transform duration-[250ms] ease-out",
              entered ? "translate-y-0" : "translate-y-full",
            )}
          >
            <div className="flex justify-center pt-2">
              <span className="h-1 w-10 rounded-full bg-[#d5dbe8]" aria-hidden />
            </div>
            <div className="flex items-center justify-between border-b border-line px-4 pb-3 pt-1.5">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-dim">
                  Sections
                </div>
                <div className="mt-0.5 text-[15px] font-semibold text-slate-100">全部板块</div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="关闭"
                className="flex size-8 cursor-pointer items-center justify-center rounded-sm border border-line text-dim transition-colors hover:bg-panel2 hover:text-slate-100"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            {/* flex-1 + min-h-0 让列表区在面板内部滚动，不再依赖写死的高度减法 */}
            <div className={cn("min-h-0 flex-1 overflow-y-auto", SCROLLBAR)}>
              <div className="space-y-4 px-3 pb-4 pt-3">
                {groups.map(group => (
                  <section key={group.title}>
                    <h3 className="mb-1.5 px-1 font-mono text-[10px] uppercase tracking-[0.16em] text-dim">
                      {group.title}
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      {group.items.map(item => {
                        const isActive = active === item.id;
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => pick(item.id)}
                            aria-current={isActive ? "page" : undefined}
                            data-nav-id={item.id}
                            className={cn(
                              "flex min-h-[52px] cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors duration-150",
                              isActive ? "" : "border-line bg-panel/60 active:bg-panel2",
                            )}
                            style={{
                              ...(isActive
                                ? {
                                    borderColor: item.color.base,
                                    backgroundColor: item.color.tint,
                                  }
                                : undefined),
                              borderLeftWidth: 2,
                              borderLeftColor: isActive ? item.color.base : "transparent",
                            }}
                          >
                            <Icon
                              className="size-4 shrink-0"
                              style={{ color: isActive ? item.color.base : item.color.faint }}
                              aria-hidden
                            />
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[12.5px] font-medium leading-5 tracking-[0.01em]",
                                  isActive ? "font-semibold" : "text-[#33415c]",
                                )}
                                style={isActive ? { color: item.color.base } : undefined}
                              >
                                {item.name}
                              </span>
                              <span
                                className="block truncate font-mono text-[9px] uppercase tracking-[0.16em] text-[#8b98ad]"
                                style={isActive ? { color: item.color.faint } : undefined}
                              >
                                {item.code}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
