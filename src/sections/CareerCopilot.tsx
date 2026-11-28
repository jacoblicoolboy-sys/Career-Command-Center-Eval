import ProjectFrame from "./ProjectFrame";
import CareerFlowReport from "./CareerFlowReport";
import { hasReportContext } from "@/features/career-flow/hashRoute";
import type { SectionRoute } from "@/features/career-flow/types";

export default function CareerCopilot({ go, route }: { go: (id: string) => void; route: SectionRoute }) {
  // 原独立助手保持可用；只有显式关联岗位／简历／报告时进入本地规则流程。
  if (!hasReportContext(route)) {
    return <ProjectFrame title="职引 Career Copilot 求职助手" src="/projects/career-copilot/index.html?v=20261126-flagship-resume" />;
  }
  return <CareerFlowReport key={route.raw} go={go} route={route} />;
}
