import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AudioLines,
  BrainCircuit,
  Check,
  Cloud,
  Database,
  LoaderCircle,
  Mic2,
  RefreshCw,
  Save,
  Server,
} from "lucide-react";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { cn } from "@/lib/utils";
import type { ModelEndpoint, ModelSettingsOverview, ModelTarget } from "@contracts/modelSettings";

const SOURCE_LABEL = {
  configured: "当前配置",
  builtin: "代码候选",
  provider: "厂商同步",
} as const;

function EndpointCard({
  endpoint,
  saving,
  syncing,
  onSave,
  onSync,
}: {
  endpoint: ModelEndpoint;
  saving: boolean;
  syncing: boolean;
  onSave: (target: ModelTarget, model: string) => Promise<void>;
  onSync: (target: ModelTarget) => Promise<void>;
}) {
  const [selected, setSelected] = useState(endpoint.currentModel);
  const [error, setError] = useState("");
  const dirty = selected !== endpoint.currentModel;

  useEffect(() => setSelected(endpoint.currentModel), [endpoint.currentModel]);

  async function save() {
    setError("");
    try {
      await onSave(endpoint.target, selected);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "模型保存失败");
    }
  }

  return (
    <article className="panel-card overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 border-b border-line bg-panel2/45 px-4 py-4 md:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-md border border-live/25 bg-live/10 text-live">
          <BrainCircuit className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-slate-100">{endpoint.title}</h3>
            <Tag tone={endpoint.configured ? "safe" : "warn"}>{endpoint.configured ? "密钥已配置" : "未配置完整"}</Tag>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {endpoint.modules.map(module => <Tag key={module} tone="dim">{module}</Tag>)}
          </div>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider text-dim">{endpoint.target}</span>
      </div>

      <div className="space-y-4 p-4 md:p-5">
        <div>
          <div className="label-tech mb-2">已接入功能</div>
          <ul className="grid gap-1.5 text-[12.5px] leading-5 text-slate-300 sm:grid-cols-2">
            {endpoint.features.map(feature => (
              <li key={feature} className="flex items-start gap-2">
                <Check className="mt-1 size-3 shrink-0 text-safe" aria-hidden />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid gap-3 rounded-md border border-line bg-ink/65 p-3 text-xs sm:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-dim"><Cloud className="size-3.5" />厂商 / 来源</div>
            <div className="font-medium text-slate-200">{endpoint.provider}</div>
          </div>
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-dim"><Server className="size-3.5" />接口协议</div>
            <div className="font-medium text-slate-200">{endpoint.protocol}</div>
          </div>
          <div className="sm:col-span-2">
            <div className="mb-1 text-dim">Base URL（仅显示地址，不返回密钥）</div>
            <code className="block break-all font-mono text-[11px] leading-5 text-slate-300">{endpoint.baseUrl || "尚未配置 Base URL"}</code>
          </div>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={`model-${endpoint.target}`} className="label-tech">生效模型</label>
            <span className="text-[10.5px] text-dim">{endpoint.listSource} · {endpoint.options.length} 个可选项</span>
          </div>
          <select
            id={`model-${endpoint.target}`}
            value={selected}
            disabled={!endpoint.editable || saving || syncing}
            onChange={event => setSelected(event.target.value)}
            className="h-11 w-full cursor-pointer rounded-md border border-line bg-panel px-3 font-mono text-[12px] text-slate-100 outline-none transition-colors hover:border-live/50 focus:border-live disabled:cursor-not-allowed disabled:opacity-55"
          >
            {endpoint.options.map(option => (
              <option key={`${option.source}-${option.id}`} value={option.id} className="bg-white text-[#12141f]">
                {option.name} · {option.id} · {SOURCE_LABEL[option.source]}
              </option>
            ))}
          </select>
          <p className="mt-2 text-[11px] leading-5 text-dim">{endpoint.listNote}</p>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-md border border-crit/30 bg-crit/5 p-3 text-xs text-crit">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />{error}
          </div>
        )}

        <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center">
          <button
            type="button"
            disabled={!dirty || saving || !endpoint.editable}
            onClick={() => void save()}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-sm bg-live px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
            {saving ? "正在保存" : dirty ? "保存并生效" : "当前已生效"}
          </button>
          {endpoint.supportsDiscovery && (
            <button
              type="button"
              disabled={syncing || saving || !endpoint.configured}
              onClick={() => void onSync(endpoint.target)}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-sm border border-line px-3 text-xs text-slate-300 transition-colors hover:border-live/40 hover:text-live disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} />
              {syncing ? "正在读取接口目录" : "检测接口模型列表"}
            </button>
          )}
          <span className="text-[10.5px] leading-4 text-dim sm:ml-auto sm:text-right">保存后写入服务端<br className="hidden sm:block" />下一次请求起生效</span>
        </div>
      </div>
    </article>
  );
}

export default function ModelSettings() {
  const [data, setData] = useState<ModelSettingsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<ModelTarget | "">("");
  const [syncing, setSyncing] = useState<ModelTarget | "">("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (liveTarget?: ModelTarget) => {
    if (liveTarget) setSyncing(liveTarget);
    else setLoading(true);
    setError("");
    try {
      const query = liveTarget ? `?live=${encodeURIComponent(liveTarget)}` : "";
      const response = await fetch(`/api/model-settings${query}`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({})) as ModelSettingsOverview & { error?: string };
      if (!response.ok) throw new Error(payload.error || `模型配置读取失败（HTTP ${response.status}）`);
      setData(payload);
      if (liveTarget) setNotice("已从厂商重新读取模型目录，可选择后保存。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "模型配置暂时无法读取");
    } finally {
      setLoading(false);
      setSyncing("");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function save(target: ModelTarget, model: string) {
    setSaving(target);
    setNotice("");
    try {
      const response = await fetch(`/api/model-settings/${target}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      const payload = await response.json().catch(() => ({})) as { endpoint?: ModelEndpoint; error?: string };
      if (!response.ok || !payload.endpoint) throw new Error(payload.error || "模型保存失败");
      setData(previous => previous ? {
        ...previous,
        endpoints: previous.endpoints.map(item => item.target === target ? payload.endpoint! : item),
      } : previous);
      setNotice(`已保存：${payload.endpoint.title} → ${model}`);
      if ("BroadcastChannel" in window) {
        const channel = new BroadcastChannel("career-model-settings");
        channel.postMessage({ type: "model-changed", target });
        channel.close();
      }
    } finally {
      setSaving("");
    }
  }

  const configuredCount = data?.endpoints.filter(item => item.configured).length || 0;
  const providerCount = new Set(data?.endpoints.map(item => item.provider) || []).size;
  const modelCount = new Set(data?.endpoints.flatMap(item => item.options.map(option => option.id)) || []).size;

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="MODEL OPS // 模型与 API"
        title="模型与 API"
        desc="集中查看哪些业务真正调用了模型、接到哪个厂商，并切换下一次请求使用的模型。密钥始终只保存在服务端。"
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "LLM 配置入口", value: data?.endpoints.length ?? "—", sub: "4 条独立生效配置" },
          { label: "密钥已就绪", value: data ? `${configuredCount}/${data.endpoints.length}` : "—", sub: "不读取或展示密钥内容" },
          { label: "服务来源", value: data ? providerCount : "—", sub: "按真实 Base URL 识别" },
          { label: "当前可选模型", value: data ? modelCount : "—", sub: "代码候选 + 厂商实时目录" },
        ].map(stat => (
          <div key={stat.label} className="panel-card p-4">
            <div className="label-tech mb-2">{stat.label}</div>
            <div className="font-mono text-[22px] font-bold tabular-nums text-slate-100">{stat.value}</div>
            <div className="mt-1 text-[10.5px] leading-4 text-dim">{stat.sub}</div>
          </div>
        ))}
      </div>

      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-safe/30 bg-safe/5 px-4 py-3 text-xs text-safe">
          <StatusDot tone="safe" />{notice}
        </div>
      )}

      {error && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-crit/30 bg-crit/5 px-4 py-3 text-xs text-crit">
          <AlertCircle className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{error}。本地开发若没有 MySQL，读取持久化配置会失败，但不会影响原有模块代码。</span>
          <button type="button" onClick={() => void load()} className="cursor-pointer rounded-sm border border-crit/30 px-3 py-1.5">重试</button>
        </div>
      )}

      {loading && !data ? (
        <div className="panel-card flex items-center justify-center gap-3 py-20 text-sm text-dim">
          <LoaderCircle className="size-5 animate-spin text-live" />正在扫描模型配置…
        </div>
      ) : data && (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            {data.endpoints.map(endpoint => (
              <EndpointCard
                key={endpoint.target}
                endpoint={endpoint}
                saving={saving === endpoint.target}
                syncing={syncing === endpoint.target}
                onSave={save}
                onSync={load}
              />
            ))}
          </div>

          <section className="mt-7">
            <div className="mb-3 flex items-center gap-2">
              <AudioLines className="size-4 text-live" />
              <h3 className="text-[15px] font-semibold text-slate-100">其他模型类 API（非 LLM）</h3>
            </div>
            <div className="panel-card divide-y divide-line">
              {data.supportingServices.map(service => (
                <div key={service.id} className="grid gap-3 p-4 md:grid-cols-[1.2fr_1fr_1.4fr_auto] md:items-center md:px-5">
                  <div className="flex items-start gap-3">
                    {service.id.includes("stt") || service.id.includes("asr")
                      ? <Mic2 className="mt-0.5 size-4 shrink-0 text-dim" />
                      : <AudioLines className="mt-0.5 size-4 shrink-0 text-dim" />}
                    <div>
                      <div className="text-[13px] font-medium text-slate-200">{service.module} · {service.capability}</div>
                      <div className="mt-0.5 text-[11px] text-dim">{service.provider}</div>
                    </div>
                  </div>
                  <code className="break-all font-mono text-[11px] text-slate-300">{service.model}</code>
                  <p className="text-[11px] leading-5 text-dim">{service.note}</p>
                  <div className="justify-self-start md:justify-self-end">
                    <Tag tone={service.configured ? "safe" : "warn"}>{service.configured ? "已配置" : "未配置"}</Tag>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div className="mt-5 flex items-start gap-3 rounded-md border border-line bg-panel2/45 p-4 text-[11px] leading-5 text-dim">
            <Database className="mt-0.5 size-4 shrink-0 text-live" />
            <p>简历与语音的覆盖配置保存于 MySQL <code className="font-mono text-slate-300">model_settings</code> 表；记事本沿用原有 <code className="font-mono text-slate-300">notepad_state</code> 配置。环境变量仍是默认值，面板配置优先级更高，重启后保留。检测时间：{new Date(data.detectedAt).toLocaleString("zh-CN")}</p>
          </div>
        </>
      )}
    </div>
  );
}
