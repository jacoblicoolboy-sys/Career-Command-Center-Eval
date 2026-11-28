import { useCallback, useEffect, useState, type ComponentType } from "react";
import {
  AudioLines,
  BarChart3,
  Building2,
  ChartGantt,
  Compass,
  Cpu,
  FlaskConical,
  FolderArchive,
  Github,
  History,
  Landmark,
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
import {
  DesktopSectionNav,
  MobileSectionNav,
  type NavGroupDef,
} from "@/components/SectionNav";
import { SECTIONS, type SectionIcon, type SectionTone } from "@/data/content";
import { cn } from "@/lib/utils";
import Actions from "@/sections/Actions";
import AutoLab from "@/sections/AutoLab";
import CareerCopilot from "@/sections/CareerCopilot";
import Changelog from "@/sections/Changelog";
import GitHubPanel from "@/sections/GitHubPanel";
import Jobs from "@/sections/Jobs";
import LoanStatistics from "@/sections/LoanStatistics";
import ModelSettings from "@/sections/ModelSettings";
import Notepad from "@/sections/Notepad";
import Overview from "@/sections/Overview";
import ProjectProgressBoard from "@/sections/ProjectProgressBoard";
import ResumeLibrary from "@/sections/ResumeLibrary";
import Situation from "@/sections/Situation";
import Strategy from "@/sections/Strategy";
import TargetCompanies from "@/sections/TargetCompanies";
import VoiceDialogue from "@/sections/VoiceDialogue";
import XhsData from "@/sections/XhsData";
import { buildSectionHash, readRoute } from "@/features/career-flow/navigation";
import type { GoToSection, RouteParams } from "@/features/career-flow/types";

const SECTION_COMPONENTS: Record<string, ComponentType<{ go: GoToSection }>> = {
  overview: Overview,
  targetCompanies: TargetCompanies,
  jobs: Jobs,
  situation: Situation,
  actions: Actions,
  resumes: ResumeLibrary,
  careerCopilot: CareerCopilot,
  autoLab: AutoLab,
  xhsData: XhsData,
  voiceDialogue: VoiceDialogue,
  notepad: Notepad,
  github: GitHubPanel,
  "progress-board": ProjectProgressBoard,
  loanStatistics: LoanStatistics,
  strategy: Strategy,
  changelog: Changelog,
  modelSettings: ModelSettings,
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
  chart: BarChart3,
  voice: AudioLines,
  notepad: NotebookPen,
  github: Github,
  progress: ChartGantt,
  loan: Landmark,
  strategy: Map,
  history: History,
  cpu: Cpu,
  building: Building2,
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

const DEFAULT_SECTION = "notepad";
const FLOW_SEARCH_KEYS = [
  "company",
  "keyword",
  "targetId",
  "from",
  "returnTo",
  "jobId",
  "resumeId",
  "reportId",
  "dueDate",
];

// 第三轮导航分组：12 个既有板块全部保留，不新增/改名；顺序按用户指定类别组织。
const NAV_GROUPS: Array<{ title: string; ids: string[] }> = [
  { title: "记录与执行", ids: ["notepad", "voiceDialogue", "overview", "actions", "changelog"] },
  // loanStatistics 是第二轮新增并要求保留的既有板块；放在“项目与实验”组末尾，不改变第三轮指定的 12 个板块归属。
  { title: "项目与实验", ids: ["progress-board", "autoLab", "xhsData", "modelSettings", "github", "loanStatistics"] },
  { title: "求职作战", ids: ["situation", "targetCompanies", "jobs", "resumes", "careerCopilot", "strategy"] },
];

const SECTION_MAP = new globalThis.Map(
  SECTIONS.map(section => [section.id, section] as const),
);

function initialSection(): string {
  // 保留工作台既有的 hash 路由，同时兼容合入包要求的 /progress-board 直达路径。
  const pathname = window.location.pathname.replace(/\/+$/, "");
  if (pathname === "/progress-board") return "progress-board";
  const { section } = readRoute(window.location.hash, window.location.search);
  // 无 hash、未知 hash 都默认/回退到记事本；有效模块链接仍由 SECTION_COMPONENTS 放行。
  return SECTION_COMPONENTS[section] ? section : DEFAULT_SECTION;
}

// 导航渲染只吃这份已解析好的数据：板块名、代号、图标、配色
const NAV_GROUP_DEFS: NavGroupDef[] = NAV_GROUPS.map(group => ({
  title: group.title,
  items: group.ids.flatMap(id => {
    const section = SECTION_MAP.get(id);
    if (!section) return [];
    return [
      {
        id: section.id,
        name: section.name,
        code: section.code,
        icon: SECTION_ICONS[section.icon],
        color: SECTION_COLORS[section.tone],
      },
    ];
  }),
}));

function currentLocationSignature(): string {
  return `${window.location.hash}|${window.location.search}`;
}

export default function Home() {
  const [active, setActive] = useState<string>(initialSection);
  const [routeSignature, setRouteSignature] = useState<string>(currentLocationSignature);
  const [platformAuthEnabled, setPlatformAuthEnabled] = useState(false);
  const clock = useClock();

  const go = useCallback<GoToSection>((id, params?: RouteParams) => {
    if (!SECTION_COMPONENTS[id]) return;
    setActive(id);
    const nextHash = buildSectionHash(id, params);

    // 兼容旧的 /?jobId=...#section 链接；模块内跳转后移除已消费的 search 参数，
    // 避免返回或再次进入时旧 jobId/reportId 反复触发。
    const search = new URLSearchParams(window.location.search);
    for (const key of FLOW_SEARCH_KEYS) search.delete(key);
    const cleanSearch = search.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${window.location.hash}`,
    );
    setRouteSignature(`${nextHash}|${cleanSearch ? `?${cleanSearch}` : ""}`);

    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onRouteChange = () => {
      const { section } = readRoute(window.location.hash, window.location.search);
      setActive(SECTION_COMPONENTS[section] ? section : DEFAULT_SECTION);
      setRouteSignature(currentLocationSignature());
    };
    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("popstate", onRouteChange);
    return () => {
      window.removeEventListener("hashchange", onRouteChange);
      window.removeEventListener("popstate", onRouteChange);
    };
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

  const ActiveSection = SECTION_COMPONENTS[active];
  const isEmbeddedProject = active === "careerCopilot" || active === "autoLab" || active === "voiceDialogue" || active === "loanStatistics";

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
        {/* 移动端导航：当前板块触发行 + 底部抽屉，见 components/SectionNav */}
        <MobileSectionNav groups={NAV_GROUP_DEFS} active={active} onSelect={go} />
      </header>

      <div className="flex pt-[104px] md:pt-14">
        {/* 桌面端导航：左侧竖向列表 */}
        <DesktopSectionNav groups={NAV_GROUP_DEFS} active={active} onSelect={go} />

        {/* 主内容 */}
        <main className={cn(
          "min-w-0 flex-1 md:ml-60",
          isEmbeddedProject ? "px-0 py-0" : "px-4 py-6 md:px-8 md:py-8",
        )}>
          <div className={cn("mx-auto", isEmbeddedProject ? "max-w-none" : "max-w-4xl")}>
            <ActiveSection key={`${active}:${routeSignature}`} go={go} />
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
