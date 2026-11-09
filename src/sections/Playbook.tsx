import { useState } from "react";
import { Collapsible, SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { SCRIPTS } from "@/data/content";

export default function Playbook({ embedded = false }: { embedded?: boolean }) {
  const [copied, setCopied] = useState<number | null>(null);

  const copy = async (text: string, i: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i);
      window.setTimeout(() => setCopied((c) => (c === i ? null : c)), 1500);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="animate-fade-up">
      {!embedded && <SectionHeader
        code="SCRIPT // 通讯话术"
        title="面试话术库"
        desc="每一条都对应一个真实会被问到的场景。点卡片展开，可一键复制。"
      />}

      <div className="mb-4 flex items-start gap-3 rounded-md border border-live/25 bg-live/5 p-4">
        <StatusDot tone="live" className="mt-1.5" />
        <p className="text-sm leading-6 text-slate-300">
          话术是骨架不是台词——背熟逻辑，用自己的话说出来才不像背的。
        </p>
      </div>

      <div className="space-y-3">
        {SCRIPTS.map((s, i) => (
          <Collapsible key={s.title} title={s.title} meta={<Tag tone="dim">{s.scene}</Tag>} defaultOpen={i === 0}>
            <blockquote className="border-l-2 border-live/50 pl-4 text-slate-200">
              {s.content}
            </blockquote>
            <button
              type="button"
              onClick={() => copy(s.content, i)}
              className="mt-3 cursor-pointer rounded-sm border border-line px-3 py-1.5 font-mono text-[11px] tracking-wider text-dim transition-colors duration-150 hover:border-live/50 hover:text-live"
            >
              {copied === i ? "✓ 已复制" : "复制话术"}
            </button>
          </Collapsible>
        ))}
      </div>
    </div>
  );
}
