import { useEffect, useMemo, useRef, useState } from "react";
import { RadarCheckbox } from "@/components/RadarCheckbox";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import FollowUpTasks from "@/components/career-flow/FollowUpTasks";
import { ACTION_PHASES } from "@/data/content";
import { isRecord } from "@/features/career-flow/storage";
import type { GoToSection } from "@/features/career-flow/types";

const STORAGE_KEY = "ops-checklist-v1";

function loadChecked(): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (!isRecord(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => typeof value === "boolean"),
    ) as Record<string, boolean>;
  } catch {
    return {};
  }
}

const phaseTone = { live: "live", warn: "warn", safe: "safe" } as const;

export default function Actions({ go }: { go: GoToSection }) {
  const [checked, setChecked] = useState<Record<string, boolean>>(loadChecked);
  const firstWrite = useRef(true);

  useEffect(() => {
    if (firstWrite.current) {
      firstWrite.current = false;
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(checked));
    } catch {
      // 勾选仍保留在当前页面；不影响关联跟进任务的独立存储。
    }
  }, [checked]);

  const total = useMemo(() => ACTION_PHASES.reduce((n, p) => n + p.items.length, 0), []);
  const doneCount = useMemo(
    () => ACTION_PHASES.reduce((n, p) => n + p.items.filter((i) => checked[i.id]).length, 0),
    [checked]
  );
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="OPS // 作战序列"
        title="行动待办"
        desc="跟进任务与阶段清单都只保存在这台设备的浏览器里，清缓存会重置。按阶段推进，别跳步。"
      />

      <FollowUpTasks go={go} />

      <div className="mb-3 mt-8 border-t border-line pt-5">
        <h2 className="text-lg font-bold text-slate-100">原有阶段清单</h2>
        <p className="mt-1 text-xs text-dim">固定阶段勾选与上方投递跟进分开统计，互不复制数据。</p>
      </div>

      {/* 进度条 */}
      <div className="panel-card mb-5 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="label-tech flex items-center gap-2">
            <StatusDot tone="live" />
            PROGRESS · 完成度
          </div>
          <div className="font-mono text-sm tabular-nums text-live">
            {doneCount}/{total} · {pct}%
          </div>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
          <div
            className="h-full rounded-full bg-live transition-[width] duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        {doneCount > 0 && (
          <button
            type="button"
            onClick={() => setChecked({})}
            className="mt-3 cursor-pointer font-mono text-[11px] tracking-wider text-dim underline-offset-4 transition-colors hover:text-crit hover:underline"
          >
            重置全部勾选
          </button>
        )}
      </div>

      <div className="space-y-4">
        {ACTION_PHASES.map((phase) => {
          const phaseDone = phase.items.filter((i) => checked[i.id]).length;
          return (
            <section key={phase.phase} className="panel-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel2/60 px-4 py-3">
                <div className="flex items-center gap-3">
                  <StatusDot tone={phaseTone[phase.tone]} />
                  <span className="text-[15px] font-bold text-slate-100">{phase.phase}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Tag tone={phaseTone[phase.tone]}>{phase.range}</Tag>
                  <Tag tone="dim">
                    {phaseDone}/{phase.items.length}
                  </Tag>
                </div>
              </div>
              <div className="divide-y divide-line/60 px-1">
                {phase.items.map((item) => (
                  <RadarCheckbox
                    key={item.id}
                    checked={!!checked[item.id]}
                    onChange={(v) => setChecked((prev) => ({ ...prev, [item.id]: v }))}
                    label={item.text}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
