import { useEffect, useState } from "react";
import { ClipboardCheck, Sparkles } from "lucide-react";
import ProjectFrame from "./ProjectFrame";
import MatchAssessment from "@/components/career-flow/MatchAssessment";
import { replaceHashParams, routeKey, useRouteParams } from "@/features/career-flow/navigation";
import type { GoToSection } from "@/features/career-flow/types";
import { cn } from "@/lib/utils";

type CopilotMode = "assistant" | "match";

export default function CareerCopilot({ go }: { go: GoToSection }) {
  const params = useRouteParams();
  const routeSignature = routeKey(params);
  const hasFlowContext = Boolean(params.get("reportId") || params.get("jobId") || params.get("resumeId"));
  const [mode, setMode] = useState<CopilotMode>(
    hasFlowContext || params.get("view") === "match" ? "match" : "assistant",
  );

  useEffect(() => {
    if (params.get("reportId") || params.get("jobId") || params.get("resumeId") || params.get("view") === "match") {
      setMode("match");
    } else if (params.get("view") === "assistant") {
      setMode("assistant");
    }
    // 只响应路由变化；本地切换标签时会用 replaceState 清理上下文，避免循环。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSignature]);

  function switchMode(next: CopilotMode) {
    setMode(next);
    replaceHashParams("careerCopilot", { view: next });
  }

  return (
    <div>
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line bg-ink px-3 py-2 md:px-5" role="tablist" aria-label="求职助手模式">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "match"}
          onClick={() => switchMode("match")}
          className={cn(
            "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors",
            mode === "match" ? "bg-live/15 text-live" : "text-dim hover:text-slate-200",
          )}
        >
          <ClipboardCheck className="size-4" />岗位匹配评估
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "assistant"}
          onClick={() => switchMode("assistant")}
          className={cn(
            "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors",
            mode === "assistant" ? "bg-live/15 text-live" : "text-dim hover:text-slate-200",
          )}
        >
          <Sparkles className="size-4" />AI 求职助手
        </button>
        <span className="ml-auto hidden shrink-0 px-2 text-[11px] text-dim sm:block">
          {mode === "match" ? "确定性规则 · 本地快照" : "原有模型流程 · 需真实模型配置"}
        </span>
      </div>

      {mode === "match" ? (
        <MatchAssessment
          key={`${params.get("reportId") || ""}|${params.get("jobId") || ""}|${params.get("resumeId") || ""}`}
          go={go}
        />
      ) : (
        <ProjectFrame
          title="职引 Career Copilot 求职助手"
          src="/projects/career-copilot/index.html?v=20261126-flagship-resume"
          className="h-[calc(100dvh-153px)] md:h-[calc(100dvh-105px)]"
        />
      )}
    </div>
  );
}
