import { useCallback, useEffect, useState } from "react";
import { RadarLogo, StatusDot } from "@/components/chrome";
import { SECTIONS } from "@/data/content";
import { cn } from "@/lib/utils";
import Actions from "@/sections/Actions";
import AutoLab from "@/sections/AutoLab";
import CareerCopilot from "@/sections/CareerCopilot";
import GitHubPanel from "@/sections/GitHubPanel";
import Jobs from "@/sections/Jobs";
import Notepad from "@/sections/Notepad";
import Overview from "@/sections/Overview";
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
  strategy: Strategy,
  // 兼容旧版导航链接，全部归入求职策略。
  targets: Strategy,
  salary: Strategy,
  discipline: Strategy,
  playbook: Strategy,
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
  const hash = window.location.hash.replace("#", "");
  return SECTION_COMPONENTS[hash] ? hash : "overview";
}

export default function Home() {
  const [active, setActive] = useState<string>(initialSection);
  const clock = useClock();

  const go = useCallback((id: string) => {
    if (!SECTION_COMPONENTS[id]) return;
    setActive(id);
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

  const ActiveSection = SECTION_COMPONENTS[active];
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
          </div>
        </div>
        {/* 移动端导航 */}
        <nav
          aria-label="板块导航"
          className="flex gap-1 overflow-x-auto border-t border-line px-3 py-2 md:hidden"
        >
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => go(s.id)}
              aria-current={active === s.id ? "page" : undefined}
              className={cn(
                "shrink-0 cursor-pointer rounded-sm px-3 py-2 font-mono text-xs transition-colors duration-150",
                active === s.id ? "bg-live/15 text-live" : "text-dim hover:text-slate-200"
              )}
            >
              {s.name}
            </button>
          ))}
        </nav>
      </header>

      <div className="flex pt-[104px] md:pt-14">
        {/* 桌面端侧边栏 */}
        <aside className="fixed bottom-0 left-0 top-14 z-20 hidden w-60 border-r border-line bg-panel/60 md:block">
          <nav aria-label="板块导航" className="flex flex-col gap-0.5 p-3">
            {SECTIONS.map((s) => {
              const isActive = active === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => go(s.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex cursor-pointer items-center gap-3 rounded-sm border-l-2 px-3 py-2.5 text-left transition-all duration-150",
                    isActive
                      ? "border-live bg-live/10"
                      : "border-transparent hover:bg-panel2"
                  )}
                >
                  <StatusDot tone={isActive ? "live" : "off"} />
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block truncate text-sm transition-colors",
                        isActive ? "font-semibold text-live" : "text-slate-300 group-hover:text-slate-100"
                      )}
                    >
                      {s.name}
                    </span>
                    <span className="block font-mono text-[10px] tracking-widest text-dim">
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
