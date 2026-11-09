import { useState } from "react";
import { SectionHeader } from "@/components/chrome";
import { cn } from "@/lib/utils";
import Targets from "./Targets";
import Salary from "./Salary";
import Discipline from "./Discipline";
import Playbook from "./Playbook";

const TABS = [
  { id: "targets", name: "投递方向", hint: "岗位必须带 AI" },
  { id: "salary", name: "薪资锚点", hint: "12K 折价与 18–25K 目标" },
  { id: "discipline", name: "纪律红线", hint: "不再用外包换方向" },
  { id: "playbook", name: "面试话术", hint: "转正、外包、薪资与游戏动机" },
] as const;

export default function Strategy() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("targets");
  const current = TABS.find((item) => item.id === tab)!;
  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="PLAN // 求职策略"
        title="求职策略"
        desc="投递方向、薪资锚点、纪律红线与面试话术合并在这里。先看方向，再定价格，用纪律防止走偏，最后把故事讲清。"
      />
      <div className="mb-6 grid grid-cols-2 gap-2 lg:grid-cols-4" role="tablist" aria-label="求职策略分类">
        {TABS.map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              "cursor-pointer rounded-md border px-3 py-3 text-left transition-colors",
              tab === item.id ? "border-live/45 bg-live/10" : "border-line bg-panel2 hover:border-live/25",
            )}
          >
            <span className={cn("block text-sm font-semibold", tab === item.id ? "text-live" : "text-slate-200")}>{item.name}</span>
            <span className="mt-1 block text-[11px] leading-4 text-dim">{item.hint}</span>
          </button>
        ))}
      </div>
      <div className="mb-5 border-l-2 border-live/40 pl-3">
        <h2 className="text-lg font-bold text-slate-100">{current.name}</h2>
      </div>
      {tab === "targets" && <Targets embedded />}
      {tab === "salary" && <Salary embedded />}
      {tab === "discipline" && <Discipline embedded />}
      {tab === "playbook" && <Playbook embedded />}
    </div>
  );
}
