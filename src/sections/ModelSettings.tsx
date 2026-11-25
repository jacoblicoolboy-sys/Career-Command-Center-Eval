import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Braces, CheckCircle2, Database, Eye, EyeOff, KeyRound, LoaderCircle, RefreshCw, Save, ShieldAlert } from "lucide-react";
import { SectionHeader, StatusDot, Tag } from "@/components/chrome";
import { cn } from "@/lib/utils";
import type { ModelEndpoint, ModelOption, ModelSettingsOverview } from "@contracts/modelSettings";

const INPUT = "h-11 w-full rounded-md border border-line bg-panel px-3 font-mono text-xs text-slate-100 outline-none transition-colors placeholder:text-dim hover:border-live/50 focus:border-live disabled:opacity-50";
const PRIMARY = "inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-sm bg-live px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";
const SECONDARY = "inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-sm border border-line px-3 text-xs text-slate-300 transition-colors hover:border-live/40 hover:text-live disabled:cursor-not-allowed disabled:opacity-45";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

function sourceLabel(source: ModelOption["source"]): string {
  return source === "provider" ? "接口实时目录" : source === "configured" ? "当前配置" : "代码候选";
}

function EndpointCard({ endpoint, onSaved, onNotify }: { endpoint: ModelEndpoint; onSaved: (endpoint: ModelEndpoint) => void; onNotify: (message: string) => void }) {
  const [baseUrl, setBaseUrl] = useState(endpoint.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [model, setModel] = useState(endpoint.currentModel);
  const [options, setOptions] = useState(endpoint.options);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState<"save" | "discover" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setBaseUrl(endpoint.baseUrl);
    setModel(endpoint.currentModel);
    setOptions(endpoint.options);
    setApiKey("");
    setClearApiKey(false);
    setError("");
  }, [endpoint]);

  const addressChanged = baseUrl.trim().replace(/\/+$/, "") !== endpoint.baseUrl;
  const dirty = addressChanged || model !== endpoint.currentModel || Boolean(apiKey) || clearApiKey;

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError("");
    try {
      const result = await request<{ endpoint: ModelEndpoint }>(`/api/model-settings/${endpoint.target}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl, model, ...(apiKey ? { apiKey } : {}), clearApiKey }),
      });
      onSaved(result.endpoint);
      if ("BroadcastChannel" in window) {
        const channel = new BroadcastChannel("career-model-settings");
        channel.postMessage({ type: "model-changed", target: endpoint.target });
        channel.close();
      }
      onNotify(`已保存「${endpoint.functionName}」：${result.endpoint.currentModel}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
    } finally { setBusy(null); }
  }

  async function discover() {
    setBusy("discover");
    setError("");
    try {
      const result = await request<{ options: ModelOption[] }>("/api/model-settings/discover", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: endpoint.target, baseUrl, ...(apiKey ? { apiKey } : {}) }),
      });
      setOptions(result.options);
      if (!result.options.some(option => option.id === model) && result.options[0]) setModel(result.options[0].id);
      onNotify(`${endpoint.functionName}：检测到 ${result.options.length} 个候选模型，请选择后保存`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "模型目录检测失败");
    } finally { setBusy(null); }
  }

  return (
    <form className="panel-card overflow-hidden" onSubmit={save} data-testid={`model-endpoint-${endpoint.target}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-panel2/45 px-4 py-4 md:px-5">
        <div className="min-w-0">
          <div className="label-tech mb-1.5">{endpoint.module}</div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-slate-100">{endpoint.functionName}</h3>
            <Tag tone={endpoint.configured ? "safe" : "warn"}>{endpoint.configured ? "已配置" : "待配置"}</Tag>
          </div>
          <code className="mt-1.5 block break-all text-[10.5px] text-dim">{endpoint.requestRoute}</code>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider text-dim">{endpoint.target}</span>
      </div>

      <div className="space-y-4 p-4 md:p-5">
        <div className="grid gap-3 rounded-md border border-line bg-ink/65 p-3 text-xs sm:grid-cols-2">
          <div><span className="text-dim">API 提供方</span><p className="mt-1 font-medium text-slate-200">{endpoint.provider}</p></div>
          <div><span className="text-dim">协议</span><p className="mt-1 font-medium text-slate-200">{endpoint.protocol}</p></div>
        </div>

        <label className="block">
          <span className="label-tech mb-2 block">Base URL / 完整对话地址 · 此功能独立使用</span>
          <input className={INPUT} value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://api.siliconflow.cn/v1" required />
          <span className="mt-2 block text-[11px] leading-5 text-dim">可填 API 根地址或完整 /chat/completions 地址；只补必要接口路径，不自动添加 /v1。</span>
        </label>

        <label className="block">
          <span className="label-tech mb-2 flex items-center gap-1.5"><KeyRound className="size-3" /> API Key</span>
          <span className="relative block">
            <input className={cn(INPUT, "pr-11")} type={showKey ? "text" : "password"} value={apiKey} disabled={clearApiKey} onChange={event => setApiKey(event.target.value)} placeholder={endpoint.hasApiKey ? "已保存，留空则保留当前 Key" : "输入此功能要使用的 API Key"} autoComplete="new-password" />
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1.5 text-dim hover:bg-panel2 hover:text-live" onClick={() => setShowKey(value => !value)} aria-label={showKey ? "隐藏密钥" : "显示密钥"}>{showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
          </span>
          <span className="mt-2 block text-[11px] leading-5 text-dim">更换厂商时请填写新 Key。密钥只保存到服务端，状态接口不会返回明文。</span>
          {endpoint.hasApiKey && <label className="mt-2 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={clearApiKey} onChange={event => { setClearApiKey(event.target.checked); setApiKey(""); }} />清除此功能已保存的 Key</label>}
        </label>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="label-tech">当前模型 · 无备用模型</span><span className="text-[10.5px] text-dim">{endpoint.listSource} · {options.length} 个候选</span></div>
          <select className={cn(INPUT, "cursor-pointer")} value={model} onChange={event => setModel(event.target.value)} aria-label={`${endpoint.functionName}模型`}>
            {!options.some(option => option.id === model) && <option value={model}>{model}（当前填写）</option>}
            {options.map(option => <option key={option.id} value={option.id} className="bg-white text-[#12141f]">{option.name} · {option.id} · {sourceLabel(option.source)}</option>)}
          </select>
          <p className="mt-2 text-xs leading-5 text-dim">{options.find(option => option.id === model)?.description || "检测当前接口后可从返回目录选择。"}</p>
        </div>

        {addressChanged && <p className="rounded-md border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-warn">Base URL 已修改，请先检测新接口，再选择模型并保存。</p>}
        {error && <p role="alert" className="flex items-start gap-2 rounded-md border border-crit/30 bg-crit/5 px-3 py-2 text-xs leading-5 text-crit"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</p>}

        <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center">
          <button type="button" className={SECONDARY} onClick={discover} disabled={busy !== null || clearApiKey}>{busy === "discover" ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}检测此 API</button>
          <button type="submit" className={PRIMARY} disabled={busy !== null || !dirty || !baseUrl.trim() || !model.trim()}>{busy === "save" ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}保存此功能</button>
          <span className="text-[10.5px] leading-4 text-dim sm:ml-auto sm:text-right">只影响本功能<br className="hidden sm:block" />不会切换备用模型</span>
        </div>
        <p className="text-[11px] leading-5 text-dim">{endpoint.listNote}</p>
      </div>
    </form>
  );
}

export default function ModelSettings() {
  const [data, setData] = useState<ModelSettingsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  async function load() {
    setLoading(true);
    try { setData(await request<ModelSettingsOverview>("/api/model-settings")); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "读取模型配置失败"); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const providers = useMemo(() => new Set(data?.endpoints.map(endpoint => endpoint.provider) || []).size, [data]);
  const configured = data?.endpoints.filter(endpoint => endpoint.configured).length || 0;
  function saved(endpoint: ModelEndpoint) {
    setData(current => current ? { ...current, endpoints: current.endpoints.map(item => item.target === endpoint.target ? endpoint : item), detectedAt: new Date().toISOString() } : current);
  }

  return (
    <div className="animate-fade-up">
      <SectionHeader code="MODEL OPS // 功能级配置" title="模型与 API" desc="每个功能一套独立接口与模型；请求失败直接报错，不再切换备用模型。密钥始终只保存在服务端。" />
      {toast && <div role="status" className="fixed right-5 top-5 z-[70] flex max-w-[calc(100vw-40px)] items-center gap-2 rounded-md border border-safe/40 bg-panel px-4 py-3 text-sm text-safe shadow-xl"><CheckCircle2 className="size-4 shrink-0" />{toast}</div>}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "独立功能", value: data?.endpoints.length ?? "—", sub: "精确到每个真实模型调用" },
          { label: "已配置 API", value: data ? `${configured}/${data.endpoints.length}` : "—", sub: "独立地址、Key、模型" },
          { label: "接口提供方", value: data ? providers : "—", sub: "不同功能可使用不同厂商" },
          { label: "模型兜底", value: "已关闭", sub: "失败返回当前接口错误" },
        ].map(stat => <div key={stat.label} className="panel-card p-4"><div className="label-tech mb-2">{stat.label}</div><div className="font-mono text-[22px] font-bold tabular-nums text-slate-100">{stat.value}</div><div className="mt-1 text-[10.5px] leading-4 text-dim">{stat.sub}</div></div>)}
      </div>

      <div className="mb-5 rounded-md border border-warn/30 bg-warn/5 p-4 text-sm text-slate-300">
        <p className="flex items-center gap-2 font-semibold text-warn"><ShieldAlert className="size-4" />配置规则</p>
        <p className="mt-2 text-xs leading-5 text-dim">修改一张卡只影响对应功能。地址可填 Base URL 或完整 <code>/chat/completions</code>，程序不会自动添加 <code>/v1</code>。新地址或新 Key 可点「检测此 API」，服务端请求对应的 <code>/models</code> 并筛选文本模型；检测成功不代表保存，选择模型后还要点「保存此功能」。</p>
      </div>

      {error && <div className="mb-4 flex items-center gap-3 rounded-md border border-crit/30 bg-crit/5 px-4 py-3 text-xs text-crit"><AlertCircle className="size-4 shrink-0" /><span className="min-w-0 flex-1">{error}</span><button className="cursor-pointer underline" onClick={() => void load()}>重试</button></div>}
      {loading && !data && <div className="panel-card flex items-center justify-center gap-3 py-20 text-sm text-dim"><LoaderCircle className="size-5 animate-spin text-live" />正在读取每个功能的独立配置…</div>}

      {data && <>
        <div className="mb-4 flex items-center justify-between gap-3"><div><div className="label-tech">FUNCTION LEVEL</div><p className="mt-1 text-xs text-dim">一功能一卡，不把多个调用混在同一项配置里</p></div><button type="button" className={SECONDARY} onClick={() => void load()} disabled={loading}><RefreshCw className={cn("size-4", loading && "animate-spin")} />刷新</button></div>
        <div className="grid items-start gap-4">{data.endpoints.map(endpoint => <EndpointCard key={endpoint.target} endpoint={endpoint} onSaved={saved} onNotify={setToast} />)}</div>

        <section className="mt-7"><div className="mb-3"><div className="label-tech">SPEECH SERVICES</div><h3 className="mt-1 text-[15px] font-semibold text-slate-100">语音服务（非 LLM）</h3></div><div className="panel-card divide-y divide-line">{data.supportingServices.map(service => <div key={service.id} className="grid gap-3 p-4 md:grid-cols-[1.2fr_1fr_1.4fr_auto] md:items-center md:px-5"><div><div className="text-[13px] font-medium text-slate-200">{service.module} · {service.capability}</div><div className="mt-0.5 text-[11px] text-dim">{service.provider}</div></div><code className="break-all font-mono text-[11px] text-slate-300">{service.model}</code><p className="text-[11px] leading-5 text-dim">{service.note}</p><div className="justify-self-start md:justify-self-end"><Tag tone={service.configured ? "safe" : "warn"}>{service.configured ? "已配置" : "未配置"}</Tag></div></div>)}</div></section>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-panel2/45 p-4 text-[11px] leading-5 text-dim"><span className="flex items-center gap-1.5"><Database className="size-3.5 text-live" />功能配置保存到 model_settings；Key 仅服务端读取</span><span className="flex items-center gap-1.5"><Braces className="size-3.5 text-live" />实际调用仅使用当前卡片配置</span><span className="flex items-center gap-1.5"><StatusDot tone="safe" />配置读取于 {new Date(data.detectedAt).toLocaleString("zh-CN")}</span></div>
      </>}
    </div>
  );
}
