import { useMemo, useState } from "react";
import { Collapsible, SectionHeader, StatusDot, Tag } from "@/components/chrome";

/* ============================================================
 * 机会检索 · 数据存在浏览器 localStorage
 * 自动采集架构：本地跑采集器（如 boss-zhipin-scraper）→ 导出 JSON
 * → 粘贴到本页「JSON 导入」→ 这里做状态管理和展示
 * ============================================================ */

type Source = "boss" | "official" | "other";

type JobItem = {
  id: string;
  company: string;
  title: string;
  url?: string;
  source: Source;
  addedAt: string; // YYYY-MM-DD
  active: boolean; // false = 已失效（划掉）
  note?: string;
};

const JOBS_KEY = "ops-jobs-v1";
const COMPANIES_KEY = "ops-target-companies-v1";

const SOURCE_LABEL: Record<Source, string> = {
  boss: "Boss直聘",
  official: "官网",
  other: "其他",
};
const SOURCE_TONE: Record<Source, "live" | "safe" | "dim"> = {
  boss: "live",
  official: "safe",
  other: "dim",
};

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function uid() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

/** 宽松字段映射：兼容常见采集器输出（jobName/brandName/salary 等） */
function normalizeRecord(r: Record<string, unknown>): JobItem | null {
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = r[k];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  };
  const title = pick("title", "jobName", "name", "position", "positionName");
  const company = pick("company", "brandName", "companyName", "brand");
  if (!title && !company) return null;
  const url = pick("url", "jobUrl", "link", "href");
  const salary = pick("salary", "salaryDesc", "pay");
  const note = pick("note", "remark");
  const srcRaw = pick("source", "src").toLowerCase();
  const source: Source =
    srcRaw === "boss" || srcRaw.includes("boss") || srcRaw.includes("zhipin")
      ? "boss"
      : srcRaw === "official" || srcRaw.includes("官网") || srcRaw.includes("official")
        ? "official"
        : "other";
  const addedAt = pick("addedAt", "date", "crawledAt") || today();
  return {
    id: uid(),
    company,
    title,
    url: url || undefined,
    source,
    addedAt: addedAt.slice(0, 10),
    active: true,
    note: [salary, note].filter(Boolean).join(" · ") || undefined,
  };
}

const JSON_EXAMPLE = `[
  {
    "company": "网易",
    "title": "AI 产品经理（游戏方向）",
    "url": "https://...",
    "source": "official",
    "note": "20-35K·广州"
  }
]`;

export default function Jobs() {
  const [jobs, setJobs] = useState<JobItem[]>(() =>
    load<JobItem[]>(JOBS_KEY, [])
  );
  const [companies, setCompanies] = useState<string[]>(() =>
    load<string[]>(COMPANIES_KEY, ["腾讯", "网易", "米哈游", "莉莉丝", "三七互娱", "字节跳动"])
  );
  const [filter, setFilter] = useState<"all" | "active" | "expired">("all");
  const [srcFilter, setSrcFilter] = useState<"all" | Source>("all");

  // 添加岗位表单
  const [fCompany, setFCompany] = useState("");
  const [fTitle, setFTitle] = useState("");
  const [fUrl, setFUrl] = useState("");
  const [fSource, setFSource] = useState<Source>("boss");
  const [fNote, setFNote] = useState("");

  // 目标公司输入
  const [newCompany, setNewCompany] = useState("");

  // JSON 导入
  const [jsonText, setJsonText] = useState("");
  const [importMsg, setImportMsg] = useState("");

  const commit = (next: JobItem[]) => {
    setJobs(next);
    save(JOBS_KEY, next);
  };
  const commitCompanies = (next: string[]) => {
    setCompanies(next);
    save(COMPANIES_KEY, next);
  };

  const stats = useMemo(() => {
    const active = jobs.filter((j) => j.active).length;
    return { total: jobs.length, active, expired: jobs.length - active };
  }, [jobs]);

  const visible = useMemo(
    () =>
      jobs.filter(
        (j) =>
          (filter === "all" || (filter === "active" ? j.active : !j.active)) &&
          (srcFilter === "all" || j.source === srcFilter)
      ),
    [jobs, filter, srcFilter]
  );

  function addJob() {
    if (!fCompany.trim() || !fTitle.trim()) return;
    const item: JobItem = {
      id: uid(),
      company: fCompany.trim(),
      title: fTitle.trim(),
      url: fUrl.trim() || undefined,
      source: fSource,
      addedAt: today(),
      active: true,
      note: fNote.trim() || undefined,
    };
    commit([item, ...jobs]);
    setFCompany("");
    setFTitle("");
    setFUrl("");
    setFNote("");
  }

  function toggleJob(id: string) {
    commit(jobs.map((j) => (j.id === id ? { ...j, active: !j.active } : j)));
  }

  function removeJob(id: string) {
    commit(jobs.filter((j) => j.id !== id));
  }

  function addCompany() {
    const v = newCompany.trim();
    if (!v || companies.includes(v)) return;
    commitCompanies([...companies, v]);
    setNewCompany("");
  }

  function importJson() {
    setImportMsg("");
    try {
      const parsed = JSON.parse(jsonText);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const items = arr
        .filter((r) => r && typeof r === "object")
        .map((r) => normalizeRecord(r as Record<string, unknown>))
        .filter((x): x is JobItem => x !== null);
      if (!items.length) {
        setImportMsg("没有解析到有效记录，检查 JSON 格式（需要 company / title 字段）。");
        return;
      }
      const key = (j: JobItem) => `${j.company}::${j.title}`.toLowerCase();
      const existing = new Set(jobs.map(key));
      const fresh = items.filter((j) => !existing.has(key(j)));
      commit([...fresh, ...jobs]);
      setImportMsg(
        `导入完成：新增 ${fresh.length} 条${items.length - fresh.length > 0 ? `，跳过重复 ${items.length - fresh.length} 条` : ""}。`
      );
      setJsonText("");
    } catch {
      setImportMsg("JSON 解析失败，检查是不是完整的数组格式。");
    }
  }

  const inputCls =
    "w-full rounded-md border border-line bg-panel2 px-3 py-2 text-sm text-slate-100 placeholder:text-dim/60 outline-none transition-colors focus:border-live";

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="INTEL // 情报检索"
        title="机会检索"
        desc="岗位情报的展示与状态管理：在招 / 失效一目了然。自动采集靠本地采集器，结果走 JSON 导入。"
      />

      {/* 架构说明 */}
      <Collapsible
        title="自动采集怎么接？"
        meta={<Tag tone="warn">必读</Tag>}
      >
        <div className="space-y-3 text-sm leading-6">
          <p>
            Boss直聘反爬很强（登录墙 + 验证码 + 封号风险），网页前端做不了自动抓取。可行架构是
            <b className="text-slate-100">「本地采集器 → 本看板展示」</b>：
          </p>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              在你自己电脑上跑采集器（GitHub 项目{" "}
              <span className="font-mono text-live">eatmoreduck/boss-zhipin-scraper</span>
              ：挂你已登录的 Chrome 查岗位，输出 JSON/CSV，自带新岗位 diff 标记）。
            </li>
            <li>企业官网岗位暂时没有现成聚合工具，先按下方「目标公司」清单人工巡查，把链接录进来。</li>
            <li>采集结果粘贴到下方「JSON 导入」，每天跑一次、导一次，即完成「每日更新」。</li>
            <li>看到岗位下线 / 招满，点状态按钮标记「失效」，整行自动划掉留档。</li>
          </ol>
          <p className="font-mono text-xs text-dim">
            兼容字段：title/jobName、company/brandName、url/jobUrl、salary、source（boss/official）。
          </p>
        </div>
      </Collapsible>

      {/* 目标公司 */}
      <div className="panel-card my-5 p-5">
        <div className="label-tech mb-3 flex items-center gap-2">
          <StatusDot tone="live" />
          TARGETS · 目标公司清单
        </div>
        <div className="flex flex-wrap gap-2">
          {companies.map((c) => (
            <span
              key={c}
              className="group inline-flex items-center gap-1.5 rounded-sm border border-line bg-panel2 px-2.5 py-1 font-mono text-xs text-slate-100"
            >
              {c}
              <button
                onClick={() => commitCompanies(companies.filter((x) => x !== c))}
                className="text-dim transition-colors hover:text-crit"
                aria-label={`移除 ${c}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <input
            className={inputCls + " max-w-xs"}
            placeholder="添加目标公司…"
            value={newCompany}
            onChange={(e) => setNewCompany(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addCompany()}
          />
          <button
            onClick={addCompany}
            className="shrink-0 whitespace-nowrap rounded-md border border-live/40 bg-live/10 px-4 py-2 font-mono text-xs text-live transition-colors hover:bg-live/20"
          >
            + 添加
          </button>
        </div>
      </div>

      {/* 统计 + 筛选 */}
      <div className="panel-card mb-3 flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
        <div className="flex items-center gap-5 font-mono text-xs">
          <span className="text-dim">
            总计 <b className="text-sm text-slate-100">{stats.total}</b>
          </span>
          <span className="text-dim">
            在招 <b className="text-sm text-safe">{stats.active}</b>
          </span>
          <span className="text-dim">
            失效 <b className="text-sm text-crit">{stats.expired}</b>
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "全部"],
              ["active", "在招"],
              ["expired", "已失效"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`rounded-sm border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                filter === k
                  ? "border-live/50 bg-live/15 text-live"
                  : "border-line bg-panel2 text-dim hover:text-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
          <span className="mx-1 hidden w-px self-stretch bg-line sm:block" />
          {(
            [
              ["all", "全部来源"],
              ["boss", "Boss直聘"],
              ["official", "官网"],
              ["other", "其他"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setSrcFilter(k)}
              className={`rounded-sm border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                srcFilter === k
                  ? "border-safe/50 bg-safe/15 text-safe"
                  : "border-line bg-panel2 text-dim hover:text-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 手动录入 */}
      <div className="panel-card mb-5 p-5">
        <div className="label-tech mb-3 flex items-center gap-2">
          <StatusDot tone="safe" />
          ADD · 录入岗位
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            className={inputCls}
            placeholder="公司 *"
            value={fCompany}
            onChange={(e) => setFCompany(e.target.value)}
          />
          <input
            className={inputCls}
            placeholder="岗位名称 *"
            value={fTitle}
            onChange={(e) => setFTitle(e.target.value)}
          />
          <input
            className={inputCls}
            placeholder="链接（选填）"
            value={fUrl}
            onChange={(e) => setFUrl(e.target.value)}
          />
          <input
            className={inputCls}
            placeholder="备注（薪资 / 城市 / 要求，选填）"
            value={fNote}
            onChange={(e) => setFNote(e.target.value)}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(["boss", "official", "other"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setFSource(s)}
              className={`rounded-sm border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                fSource === s
                  ? "border-live/50 bg-live/15 text-live"
                  : "border-line bg-panel2 text-dim hover:text-slate-100"
              }`}
            >
              {SOURCE_LABEL[s]}
            </button>
          ))}
          <button
            onClick={addJob}
            disabled={!fCompany.trim() || !fTitle.trim()}
            className="ml-auto rounded-md border border-live/40 bg-live/10 px-5 py-2 font-mono text-xs text-live transition-colors hover:bg-live/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            + 录入
          </button>
        </div>
      </div>

      {/* 岗位列表 */}
      <div className="space-y-2">
        {visible.length === 0 && (
          <div className="panel-card px-5 py-8 text-center font-mono text-xs text-dim">
            {jobs.length === 0
              ? "// 还没有岗位记录。手动录入一条，或从采集器导入 JSON。"
              : "// 当前筛选条件下没有记录。"}
          </div>
        )}
        {visible.map((j) => (
          <div
            key={j.id}
            className={`panel-card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-opacity ${
              j.active ? "" : "opacity-60"
            }`}
          >
            <button
              onClick={() => toggleJob(j.id)}
              title={j.active ? "标记为失效" : "恢复为在招"}
              className={`flex shrink-0 items-center gap-1.5 rounded-sm border px-2 py-1 font-mono text-[11px] transition-colors ${
                j.active
                  ? "border-safe/40 bg-safe/10 text-safe hover:border-crit/40 hover:bg-crit/10 hover:text-crit"
                  : "border-crit/40 bg-crit/10 text-crit hover:border-safe/40 hover:bg-safe/10 hover:text-safe"
              }`}
            >
              <StatusDot tone={j.active ? "safe" : "crit"} />
              {j.active ? "在招" : "失效"}
            </button>
            <div className="min-w-0 flex-1">
              <div
                className={`flex flex-wrap items-baseline gap-x-2 text-sm font-semibold ${
                  j.active ? "text-slate-100" : "text-dim line-through decoration-crit/60"
                }`}
              >
                <span>{j.company}</span>
                <span className="font-normal">· {j.title}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-dim">
                <span>{j.addedAt}</span>
                {j.note && (
                  <span className={j.active ? "" : "line-through decoration-crit/40"}>{j.note}</span>
                )}
              </div>
            </div>
            <Tag tone={SOURCE_TONE[j.source]}>{SOURCE_LABEL[j.source]}</Tag>
            {j.url && (
              <a
                href={j.url}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 font-mono text-[11px] text-live underline-offset-2 hover:underline"
              >
                打开 ↗
              </a>
            )}
            <button
              onClick={() => removeJob(j.id)}
              className="shrink-0 font-mono text-[11px] text-dim transition-colors hover:text-crit"
              aria-label="删除"
            >
              删除
            </button>
          </div>
        ))}
      </div>

      {/* JSON 导入 */}
      <div className="mt-5">
        <Collapsible title="JSON 导入（采集器对接口）" meta={<Tag tone="live">批量</Tag>}>
          <p className="mb-2 font-mono text-xs text-dim">格式示例：</p>
          <pre className="mb-3 overflow-x-auto rounded-md border border-line bg-panel2 p-3 font-mono text-[11px] leading-5 text-dim">
            {JSON_EXAMPLE}
          </pre>
          <textarea
            className="h-32 w-full rounded-md border border-line bg-panel2 p-3 font-mono text-xs text-slate-100 placeholder:text-dim/60 outline-none focus:border-live"
            placeholder="把采集器输出的 JSON 数组粘贴到这里…"
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
          />
          <div className="mt-2 flex items-center gap-3">
            <button
              onClick={importJson}
              disabled={!jsonText.trim()}
              className="rounded-md border border-live/40 bg-live/10 px-5 py-2 font-mono text-xs text-live transition-colors hover:bg-live/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              导入
            </button>
            {importMsg && <span className="font-mono text-xs text-dim">{importMsg}</span>}
          </div>
        </Collapsible>
      </div>
    </div>
  );
}
