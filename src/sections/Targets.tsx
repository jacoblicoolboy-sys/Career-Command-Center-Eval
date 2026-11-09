import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { TARGETS } from "@/data/content";

export default function Targets({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className="animate-fade-up">
      {!embedded && <SectionHeader
        code="TARGETS // 目标清单"
        title="投递方向"
        desc="纪律只有一条：游戏公司可以进，但岗位必须带 AI。纯内容/发行岗会把门票扔了。"
      />}

      <div className="space-y-3">
        {TARGETS.map((t) => (
          <article key={t.title} className="panel-card p-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Tag tone={t.tone}>{t.priority}</Tag>
              <h3 className="text-base font-bold text-slate-100">{t.title}</h3>
            </div>
            <dl className="mt-3 space-y-2.5 text-sm leading-6">
              <div className="flex gap-3">
                <dt className="label-tech mt-1 w-16 shrink-0">岗位</dt>
                <dd className="text-slate-200">{t.roles}</dd>
              </div>
              <div className="flex gap-3">
                <dt className="label-tech mt-1 w-16 shrink-0">目标</dt>
                <dd className="text-slate-200">{t.companies}</dd>
              </div>
              <div className="flex gap-3">
                <dt className="label-tech mt-1 w-16 shrink-0">逻辑</dt>
                <dd className="text-slate-300">{t.why}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <div className="panel-card mt-4 flex items-start gap-3 border-warn/30 bg-warn/5 p-4">
        <StatusDot tone="warn" className="mt-1.5" />
        <p className="text-sm leading-6 text-slate-300">
          <span className="font-semibold text-warn">提醒：</span>
          出海岗面试是真用英语面的。简历上写了「能作为工作语言」，从现在开始每周一次英文模拟面试，别等面试官替你检验。
        </p>
      </div>
    </div>
  );
}
