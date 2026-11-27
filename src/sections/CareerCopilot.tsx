import { useState } from "react";
import ProjectFrame from "./ProjectFrame";
import CareerMatch from "./CareerMatch";
import { cn } from "@/lib/utils";
import type { SectionProps } from "./types";

export default function CareerCopilot({ go, params }: SectionProps) {
  const hasMatchContext = ["reportId", "jobId", "resumeId"].some(key => params.has(key));
  const [tab, setTab] = useState<"assistant" | "match">(hasMatchContext ? "match" : "assistant");

  return (
    <div className="min-h-[calc(100dvh-104px)] bg-panel md:min-h-[calc(100dvh-56px)]">
      <div className="border-b border-line bg-panel px-4 py-3 md:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-100">职引求职助手</h2>
            <p className="mt-0.5 text-[11px] text-dim">保留原有简历定制工具；新增跨模块确定性匹配与历史报告。</p>
          </div>
          <div className="flex w-fit rounded-md border border-line bg-panel2 p-1" role="tablist" aria-label="求职助手工具">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "assistant"}
              onClick={() => setTab("assistant")}
              className={cn("min-h-9 rounded px-3 text-xs font-medium", tab === "assistant" ? "bg-white text-slate-900 shadow-sm" : "text-dim hover:text-slate-100")}
            >
              原有简历定制助手
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "match"}
              onClick={() => setTab("match")}
              className={cn("min-h-9 rounded px-3 text-xs font-medium", tab === "match" ? "bg-white text-slate-900 shadow-sm" : "text-dim hover:text-slate-100")}
            >
              岗位匹配与报告
            </button>
          </div>
        </div>
      </div>

      {tab === "assistant" ? (
        <ProjectFrame
          title="职引 Career Copilot 求职助手"
          src="/projects/career-copilot/index.html?v=20261126-flagship-resume"
          className="h-[calc(100dvh-181px)] min-h-[560px] md:h-[calc(100dvh-125px)]"
        />
      ) : (
        <div className="px-4 py-6 md:px-8 md:py-8">
          <div className="mx-auto max-w-4xl">
            <CareerMatch go={go} params={params} />
          </div>
        </div>
      )}
    </div>
  );
}
