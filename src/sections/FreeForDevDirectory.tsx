import { useEffect, useMemo, useState } from "react";
import { ExternalLink, LoaderCircle, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/chrome";

type FreeService = {
  name: string;
  url: string;
  brief_zh?: string;
  desc_zh?: string;
  description?: string;
};

type FreeCategory = {
  category: string;
  anchor: string;
  items: FreeService[];
};

type FreeForDevData = {
  category_count: number;
  service_count: number;
  categories: FreeCategory[];
};

const PAGE_SIZE = 60;

export default function FreeForDevDirectory() {
  const [data, setData] = useState<FreeForDevData | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [visible, setVisible] = useState(PAGE_SIZE);

  useEffect(() => {
    let active = true;
    fetch("/data/free-for-dev-data.json")
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<FreeForDevData>;
      })
      .then(payload => {
        if (active) setData(payload);
      })
      .catch(() => {
        if (active) setError("免费服务目录暂时加载失败，请稍后重试。");
      });
    return () => { active = false; };
  }, []);

  const rows = useMemo(() => {
    if (!data) return [];
    const keyword = query.trim().toLowerCase();
    const result: Array<FreeService & { category: string; anchor: string }> = [];
    for (const group of data.categories) {
      if (category !== "all" && group.anchor !== category) continue;
      for (const item of group.items) {
        if (keyword) {
          const haystack = `${item.name} ${item.brief_zh || ""} ${item.desc_zh || ""} ${item.description || ""} ${group.category}`.toLowerCase();
          if (!haystack.includes(keyword)) continue;
        }
        result.push({ ...item, category: group.category, anchor: group.anchor });
      }
    }
    return result;
  }, [data, query, category]);

  const shown = rows.slice(0, visible);

  return (
    <section aria-label="开发者免费服务目录">
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h3 className="font-bold text-slate-100">开发者免费服务</h3>
          <p className="mt-1 text-xs leading-5 text-dim">
            {data ? `${data.category_count} 个分类 · ${data.service_count} 条服务` : "57 个分类 · 1382 条服务"}，点击服务名直达官网。
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" />
            <Input
              aria-label="搜索免费服务"
              value={query}
              onChange={event => { setQuery(event.target.value); setVisible(PAGE_SIZE); }}
              placeholder="搜索名称、用途、分类…"
              className="h-11 bg-white pl-9"
            />
          </div>
          <select
            aria-label="按分类浏览"
            value={category}
            onChange={event => { setCategory(event.target.value); setVisible(PAGE_SIZE); }}
            className="h-11 min-w-0 rounded-md border border-input bg-white px-3 text-sm text-slate-900 sm:w-56"
          >
            <option value="all">全部分类</option>
            {data?.categories.map(group => (
              <option key={group.anchor} value={group.anchor}>{group.category}（{group.items.length}）</option>
            ))}
          </select>
        </div>
      </div>

      {error && <p role="alert" className="py-10 text-center text-sm text-crit">{error}</p>}
      {!data && !error && (
        <p className="flex min-h-40 items-center justify-center text-sm text-dim">
          <LoaderCircle className="mr-2 size-4 animate-spin" />正在加载服务目录
        </p>
      )}
      {data && (
        <>
          <p className="mb-2 font-mono text-xs text-dim">匹配 {rows.length} 条{rows.length > shown.length ? ` · 当前显示 ${shown.length} 条` : ""}</p>
          <div className="border-y border-line">
            {shown.map(item => (
              <article key={`${item.anchor}-${item.name}-${item.url}`} className="border-b border-line px-2 py-4 last:border-b-0 hover:bg-panel2/45">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-live hover:underline">
                        {item.name}<ExternalLink className="size-3.5 shrink-0" />
                      </a>
                      {item.brief_zh && <Tag tone="safe">{item.brief_zh}</Tag>}
                    </div>
                    {(item.desc_zh || item.description) && (
                      <p className="mt-1.5 text-sm leading-6 text-dim">{item.desc_zh || item.description}</p>
                    )}
                    <p className="mt-1 font-mono text-[11px] text-dim">{item.category}</p>
                  </div>
                </div>
              </article>
            ))}
            {!rows.length && <p className="py-12 text-center text-sm text-dim">没有匹配的服务，换个关键词或分类试试。</p>}
          </div>
          {rows.length > shown.length && (
            <div className="mt-5 text-center">
              <Button variant="outline" className="min-h-11" onClick={() => setVisible(value => value + PAGE_SIZE)}>
                再显示 {Math.min(PAGE_SIZE, rows.length - shown.length)} 条
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
