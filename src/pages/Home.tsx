import { useCallback, useEffect, useState } from "react";
import {
  AudioLines,
  ChartGantt,
  ChevronDown,
  Compass,
  FlaskConical,
  FolderArchive,
  Github,
  LayoutGrid,
  ListChecks,
  LogOut,
  Map,
  NotebookPen,
  Radar,
  SearchCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { RadarLogo, StatusDot } from "@/components/chrome";
import { SECTIONS, type SectionIcon, type SectionTone } from "@/data/content";
import { cn } from "@/lib/utils";
import Actions from "@/sections/Actions";
import AutoLab from "@/sections/AutoLab";
import CareerCopilot from "@/sections/CareerCopilot";
import GitHubPanel from "@/sections/GitHubPanel";
import Jobs from "@/sections/Jobs";
import Notepad from "@/sections/Notepad";
import Overview from "@/sections/Overview";
import ProjectProgressBoard from "@/sections/ProjectProgressBoard";
import ResumeLibrary from "@/sections/ResumeLibrary";
import Situation from "@/sections/Situation";
import Strategy from "@/sections/Strategy";
import VoiceDialogue from "@/sections/VoiceDialogue";

const SECTION_COMPONENTS: Record<string, React.ComponentType<{ go: (id: string) => void }>> = {
  overview: Overview,
  jobs: Jobs,
  situation: Situation,
  actions: Actions,
  resumes: ResumeLibrary,
  careerCopilot: CareerCopilot,
  autoLab: AutoLab,
  voiceDialogue: VoiceDialogue,
  notepad: Notepad,
  github: GitHubPanel,
  "progress-board": ProjectProgressBoard,
  strategy: Strategy,
  // 兼容旧版导航链接，全部归入求职策略。
  targets: Strategy,
  salary: Strategy,
  discipline: Strategy,
  playbook: Strategy,
};

const SECTION_ICONS: Record<SectionIcon, LucideIcon> = {
  radar: Radar,
  profile: UserRound,
  search: SearchCheck,
  tasks: ListChecks,
  archive: FolderArchive,
  compass: Compass,
  lab: FlaskConical,
  voice: AudioLines,
  notepad: NotebookPen,
  github: Github,
  progress: ChartGantt,
  strategy: Map,
};

const SECTION_COLORS: Record<SectionTone, { base: string; faint: string; tint: string }> = {
  cyan: { base: "#0e7490", faint: "#0e7490b3", tint: "#cffafe" },
  violet: { base: "#6d28d9", faint: "#6d28d9b3", tint: "#f3e8ff" },
  sky: { base: "#0369a1", faint: "#0369a1b3", tint: "#e0f2fe" },
  orange: { base: "#c2410c", faint: "#c2410cb3", tint: "#ffedd5" },
  rose: { base: "#be123c", faint: "#be123cb3", tint: "#ffe4e6" },
  teal: { base: "#0f766e", faint: "#0f766eb3", tint: "#ccfbf1" },
  lime: { base: "#4d7c0f", faint: "#4d7c0fb3", tint: "#ecfccb" },
  indigo: { base: "#4338ca", faint: "#4338cab3", tint: "#e0e7ff" },
  amber: { base: "#92400e", faint: "#92400eb3", tint: "#fef3c7" },
  slate: { base: "#334155", faint: "#334155b3", tint: "#e2e8f0" },
  fuchsia: { base: "#a21caf", faint: "#a21cafb3", tint: "#fae8ff" },
  emerald: { base: "#047857", faint: "#047857b3", tint: "#d1fae5" },
};

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function initialSection(): string {
  // 保留工作台既有的 hash 路由，同时兼容合入包要求的 /progress-board 直达路径。
  const pathname = window.location.pathname.replace(/\/+$/, "");
  if (pathname === "/progress-board") return "progress-board";
  const hash = window.location.hash.replace("#", "");
  return SECTION_COMPONENTS[hash] ? hash : "overview";
}

export default function Home() {
  const [active, setActive] = useState<string>(initialSection);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [platformAuthEnabled, setPlatformAuthEnabled] = useState(false);
  const clock = useClock();

  const go = useCallback((id: string) => {
    if (!SECTION_COMPONENTS[id]) return;
    setActive(id);
    setMobileNavOpen(false);
    window.location.hash = id;
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onHash = () => {
      const id = window.location.hash.replace("#", "");
      if (SECTION_COMPONENTS[id]) setActive(id);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/platform-auth/session", { credentials: "same-origin", cache: "no-store" })
      .then(response => response.json() as Promise<{ enabled?: boolean }>)
      .then(data => {
        if (alive) setPlatformAuthEnabled(Boolean(data.enabled));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  const ActiveSection = SECTION_COMPONENTS[active];
  const currentSection = SECTIONS.find(section => section.id === active) || SECTIONS[0];
  const CurrentIcon = SECTION_ICONS[currentSection.icon];
  const isEmbeddedProject = active === "careerCopilot" || active === "autoLab" || active === "voiceDialogue";

  return (
    <div className="min-h-dvh">
      {/* 顶部状态栏 */}
      <header className="fixed inset-x-0 top-0 z-30 border-b border-line bg-ink/90 backdrop-blur-md">
        <div className="flex h-14 items-center gap-3 px-4 md:px-6">
          <RadarLogo />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-bold tracking-wide text-slate-100">
              职业作战指挥台
            </div>
            <div className="label-tech hidden sm:block">CAREER OPS CONSOLE · v1.0</div>
          </div>
          <div className="ml-auto flex items-center gap-4">
            <span className="hidden font-mono text-sm tabular-nums text-dim md:block">{clock}</span>
            <span className="flex items-center gap-2 rounded-sm border border-safe/40 bg-safe/10 px-2.5 py-1">
              <StatusDot tone="safe" />
              <span className="font-mono text-[11px] tracking-widest text-safe">ONLINE</span>
            </span>
            {platformAuthEnabled && (
              <form method="post" action="/logout">
                <button
                  type="submit"
                  title="退出平台登录"
                  className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-line px-2.5 py-1.5 text-xs text-dim transition-colors hover:text-slate-100"
                >
                  <LogOut className="size-3.5" aria-hidden />
                  <span className="hidden sm:inline">退出</span>
                </button>
              </form>
            )}
          </div>
        </div>
        {/* 移动端导航：保留原顶部高度，以网格一次展示全部板块，避免长距离横向滑动。 */}
        <div className="relative border-t border-line md:hidden">
          <button
            type="button"
            aria-expanded={mobileNavOpen}
            aria-controls="mobile-section-menu"
            onClick={() => setMobileNavOpen(open => !open)}
            className="flex h-12 w-full cursor-pointer items-center gap-2 px-4 text-left text-xs text-slate-200"
          >
            <CurrentIcon className="size-4 shrink-0" style={{ color: SECTION_COLORS[currentSection.tone].base }} aria-hidden />
            <span className="font-medium">{currentSection.name}</span>
            <span className="ml-auto flex items-center gap-1.5 text-dim">
              <LayoutGrid className="size-3.5" aria-hidden />
              全部板块
              <ChevronDown className={cn("size-3.5 transition-transform", mobileNavOpen && "rotate-180")} aria-hidden />
            </span>
          </button>
          {mobileNavOpen && (
            <nav
              id="mobile-section-menu"
              aria-label="全部板块"
              className="absolute inset-x-0 top-full max-h-[calc(100dvh-104px)] overflow-y-auto border-b border-line bg-ink/95 p-3 shadow-xl backdrop-blur-md"
            >
              <div className="grid grid-cols-3 gap-2">
                {SECTIONS.map((s) => {
                  const Icon = SECTION_ICONS[s.icon];
                  const color = SECTION_COLORS[s.tone];
                  const isActive = active === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => go(s.id)}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-sm border px-2 py-2 text-center font-mono text-xs transition-colors duration-150",
                        isActive ? "" : "border-line bg-panel/60 text-dim hover:text-slate-200",
                      )}
                      style={isActive ? { color: color.base, backgroundColor: color.tint, borderColor: color.base } : undefined}
                    >
                      <Icon className="size-3.5 shrink-0" aria-hidden />
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </nav>
          )}
        </div>
      </header>

      <div className="flex pt-[104px] md:pt-14">
        {/* 桌面端侧边栏 */}
        <aside className="fixed bottom-0 left-0 top-14 z-20 hidden w-60 border-r border-line bg-panel/60 md:block">
          <nav aria-label="板块导航" className="flex flex-col gap-0.5 p-3">
            {SECTIONS.map((s) => {
              const isActive = active === s.id;
              const Icon = SECTION_ICONS[s.icon];
              const color = SECTION_COLORS[s.tone];
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => go(s.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex cursor-pointer items-center gap-3 rounded-sm border-l-2 px-3 py-2.5 text-left transition-all duration-150",
                    isActive ? "" : "border-transparent hover:bg-panel2",
                  )}
                  style={isActive ? { borderColor: color.base, backgroundColor: color.tint } : undefined}
                >
                  <Icon
                    className="size-4 shrink-0 transition-colors duration-150"
                    style={{ color: isActive ? color.base : color.faint }}
                    aria-hidden
                  />
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block truncate text-sm transition-colors",
                        isActive ? "font-semibold" : "text-slate-300 group-hover:text-slate-100"
                      )}
                      style={isActive ? { color: color.base } : undefined}
                    >
                      {s.name}
                    </span>
                    <span
                      className="block font-mono text-[10px] tracking-widest text-dim"
                      style={isActive ? { color: color.faint } : undefined}
                    >
                      {s.code}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
          <div className="absolute inset-x-0 bottom-0 border-t border-line p-4">
            <div className="label-tech mb-1.5">OPERATOR</div>
            <div className="text-xs leading-5 text-dim">
              8 年产品 · AI 中台
              <br />
              目标：游戏 × AI
            </div>
          </div>
        </aside>

        {/* 主内容 */}
        <main className={cn(
          "min-w-0 flex-1 md:ml-60",
          isEmbeddedProject ? "px-0 py-0" : "px-4 py-6 md:px-8 md:py-8",
        )}>
          <div className={cn("mx-auto", isEmbeddedProject ? "max-w-none" : "max-w-4xl")}>
            <ActiveSection go={go} />
          </div>
          {!isEmbeddedProject && (
            <footer className="mx-auto mt-10 max-w-4xl border-t border-line pt-4 pb-2">
              <p className="font-mono text-[11px] leading-5 text-dim">
                LOCAL: 勾选与收藏记录保存在本机浏览器
                <br />
                GITHUB: 官方 API 只读连接 · 令牌不写入浏览器存储
              </p>
            </footer>
          )}
        </main>
      </div>
    </div>
  );
}
