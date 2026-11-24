import { Hono } from "hono";
import { z } from "zod";
import {
  MODEL_TARGET_IDS,
  SILICONFLOW_MODEL_CANDIDATES,
  modelShortName,
  type ModelEndpoint,
  type ModelOption,
  type ModelSettingsOverview,
  type ModelTarget,
} from "@contracts/modelSettings";
import { loadState, saveState, withNotepadLock, type LegacyConfig } from "../lib/notepadStore";
import { getModelOverride, loadModelSettings, saveModelSetting } from "../lib/modelSettingsStore";
import { aiConfig, modelOptions } from "./ai";
import { config as voiceConfig, configured as voiceConfigured } from "./voice";

export const modelSettingsRoutes = new Hono();

const saveSchema = z.object({ model: z.string().trim().min(1).max(160) });
const discovered = new Map<ModelTarget, ModelOption[]>();
const discoveryCache = new Map<string, { at: number; options: ModelOption[] }>();
const DISCOVERY_TTL = 5 * 60_000;

function safeBaseUrl(raw: string): string {
  if (!raw) return "";
  try {
    const url = new URL(raw);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "地址格式无效";
  }
}

function isSiliconFlow(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === "api.siliconflow.cn";
  } catch {
    return false;
  }
}

function providerName(baseUrl: string, company = false): string {
  if (company) return "公司内部模型服务";
  try {
    const host = new URL(baseUrl).hostname;
    if (host === "api.siliconflow.cn") return "SiliconFlow · 硅基流动";
    if (host.endsWith("volces.com")) return "火山引擎 · 方舟";
    if (host === "api.openai.com") return "OpenAI";
    if (host === "api.deepseek.com") return "DeepSeek";
    if (host === "api.moonshot.cn") return "Moonshot AI · Kimi";
    if (host === "open.bigmodel.cn") return "智谱 AI";
    if (host.includes("aliyuncs.com")) return "阿里云 · 百炼";
    return host ? `自定义服务 · ${host}` : "尚未配置";
  } catch {
    return "自定义模型服务";
  }
}

function mergeOptions(...groups: ModelOption[][]): ModelOption[] {
  const byId = new Map<string, ModelOption>();
  for (const group of groups) {
    for (const option of group) {
      if (!byId.has(option.id)) byId.set(option.id, option);
    }
  }
  return [...byId.values()];
}

function currentOption(id: string, description = "当前服务端实际配置"): ModelOption {
  return { id, name: modelShortName(id), source: "configured", description };
}

function staticOptions(current: string, baseUrl: string, target: ModelTarget): ModelOption[] {
  const existing = current ? [currentOption(current)] : [];
  const builtin = isSiliconFlow(baseUrl) ? SILICONFLOW_MODEL_CANDIDATES : [];
  return mergeOptions(existing, builtin, discovered.get(target) || []);
}

function endpointListSource(options: ModelOption[], supportsDiscovery: boolean): ModelEndpoint["listSource"] {
  const live = options.some(option => option.source === "provider");
  const configured = options.some(option => option.source !== "provider");
  if (live && configured) return "厂商实时目录 + 代码配置";
  if (live) return "厂商实时目录";
  return supportsDiscovery ? "代码配置" : "代码配置";
}

type EndpointBuild = { endpoint: ModelEndpoint; apiKey: string };

function resumeEndpoint(): EndpointBuild {
  const current = aiConfig();
  const configuredOptions: ModelOption[] = modelOptions().map(option => ({
    id: option.id,
    name: option.name,
    source: "configured",
    description: option.description,
  }));
  const options = mergeOptions(
    configuredOptions,
    staticOptions(current.model, current.baseUrl, "resume"),
  );
  return {
    apiKey: current.apiKey,
    endpoint: {
      target: "resume",
      title: "简历定制模型",
      modules: ["职引求职助手"],
      features: ["简历与 JD 匹配分析", "简历摘要与经历改写", "面试准备建议"],
      provider: providerName(current.baseUrl),
      protocol: "OpenAI 兼容 · /chat/completions",
      baseUrl: safeBaseUrl(current.baseUrl),
      currentModel: current.model,
      configured: Boolean(current.apiKey),
      editable: options.length > 0,
      supportsDiscovery: Boolean(current.baseUrl && current.apiKey),
      listSource: endpointListSource(options, Boolean(current.baseUrl && current.apiKey)),
      listNote: isSiliconFlow(current.baseUrl)
        ? "默认列出代码内候选；点“检测接口模型列表”可读取该 Key 当前可见的文本模型。"
        : "自定义接口默认只列出已声明模型；可主动检测其 /models 目录，不支持时不会影响现有配置。",
      options,
    },
  };
}

async function notepadEndpoint(existing?: LegacyConfig): Promise<EndpointBuild> {
  const config = existing || await withNotepadLock(async () => (await loadState()).config);
  const options = staticOptions(config.model, config.base_url, "notepad");
  return {
    apiKey: config.api_key,
    endpoint: {
      target: "notepad",
      title: "记事与看板共享模型",
      modules: ["AI 记事本", "项目进度看板", "语音记录标题"],
      features: ["语音内容整理为待办", "语音生成项目 / 模块草稿", "记录短标题生成", "长标题智能整理"],
      provider: providerName(config.base_url),
      protocol: "OpenAI 兼容 · /chat/completions",
      baseUrl: safeBaseUrl(config.base_url),
      currentModel: config.model,
      configured: Boolean(config.api_key && config.base_url && config.ai_enabled !== false),
      editable: options.length > 0,
      supportsDiscovery: Boolean(config.base_url && config.api_key),
      listSource: endpointListSource(options, Boolean(config.base_url && config.api_key)),
      listNote: "这套模型由记事本、项目看板和记录标题共用；在这里修改会写入原记事本配置，不会拆成互不一致的多份设置。",
      options,
    },
  };
}

function voiceEndpoint(kind: "company" | "fallback"): EndpointBuild {
  const target: ModelTarget = kind === "company" ? "voice-company" : "voice-fallback";
  const cfg = voiceConfig();
  const company = kind === "company";
  const baseUrl = company ? cfg.llmBaseUrl : cfg.fallbackBaseUrl;
  const model = company ? cfg.llmModel : cfg.fallbackModel;
  const apiKey = company ? cfg.llmApiKey : cfg.fallbackApiKey;
  const options = staticOptions(model, baseUrl, target);
  const discoverable = Boolean(baseUrl && apiKey);
  return {
    apiKey,
    endpoint: {
      target,
      title: company ? "语音对话 · 公司主模型" : "语音对话 · 免费备用模型",
      modules: ["语音对话"],
      features: company
        ? ["流式对话回复", "联网搜索增强", "自动模式优先调用"]
        : ["公司接口不可用时自动回退", "可手动选择免费备用", "流式对话回复"],
      provider: providerName(baseUrl, company),
      protocol: "OpenAI 兼容 · /chat/completions",
      baseUrl: safeBaseUrl(baseUrl),
      currentModel: model,
      configured: Boolean(baseUrl && apiKey),
      editable: options.length > 0,
      supportsDiscovery: discoverable,
      listSource: endpointListSource(options, discoverable),
      listNote: company
        ? "公司内部接口未声明公开模型目录，因此默认只显示实际配置模型；可主动检测 /models，不支持时不会影响当前配置。"
        : "备用接口可读取硅基流动实时模型目录，也可使用代码内候选。",
      options,
    },
  };
}

async function buildOverview(): Promise<{ overview: ModelSettingsOverview; builds: Map<ModelTarget, EndpointBuild> }> {
  await loadModelSettings();
  const resume = resumeEndpoint();
  const notepadConfig = await withNotepadLock(async () => (await loadState()).config);
  const notepad = await notepadEndpoint(notepadConfig);
  const company = voiceEndpoint("company");
  const fallback = voiceEndpoint("fallback");
  const builds = new Map<ModelTarget, EndpointBuild>([
    ["resume", resume],
    ["notepad", notepad],
    ["voice-company", company],
    ["voice-fallback", fallback],
  ]);
  const cfg = voiceConfig();
  const flags = voiceConfigured(cfg);
  const overview: ModelSettingsOverview = {
    endpoints: [...builds.values()].map(item => item.endpoint),
    supportingServices: [
      {
        id: "notepad-stt",
        module: "AI 记事本 / 项目看板",
        capability: "语音转写",
        provider: providerName(notepadConfig.stt_base_url),
        model: notepadConfig.stt_model,
        configured: Boolean(notepadConfig.stt_api_key),
        note: "语音模型，不属于 LLM；仍沿用记事本原配置页修改。",
      },
      {
        id: "voice-asr",
        module: "语音对话",
        capability: "实时语音识别",
        provider: "腾讯云 ASR",
        model: "16k_zh",
        configured: flags.asr,
        note: "引擎固定在服务端签名参数中，不与大语言模型混用。",
      },
      {
        id: "voice-tts",
        module: "语音对话",
        capability: "语音播报",
        provider: "腾讯云 TTS",
        model: `音色 ID ${cfg.voiceType}`,
        configured: flags.tts,
        note: "音色由 TENCENT_VOICE_TYPE 配置，不是聊天模型。",
      },
    ],
    detectedAt: new Date().toISOString(),
    persistence: "database",
  };
  return { overview, builds };
}

/** 对 OpenAI 兼容 /models 做服务端发现；Key 不经过浏览器。 */
async function discover(build: EndpointBuild): Promise<ModelOption[]> {
  const { endpoint, apiKey } = build;
  if (!endpoint.supportsDiscovery) throw new Error("该接口没有可安全识别的公开模型目录");
  if (!apiKey) throw new Error("该接口尚未配置 API Key，无法读取厂商模型目录");
  const cacheKey = `${endpoint.target}:${endpoint.baseUrl}`;
  const cached = discoveryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DISCOVERY_TTL) {
    discovered.set(endpoint.target, cached.options);
    return cached.options;
  }
  const response = await fetch(`${endpoint.baseUrl}/models`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`厂商模型目录返回 HTTP ${response.status}`);
  const payload = await response.json() as { data?: unknown };
  if (!Array.isArray(payload.data)) throw new Error("厂商模型目录格式无法识别");
  const excluded = /embed|bge-|rerank|whisper|sensevoice|audio|tts|kolors|flux|stable-diffusion|hunyuanvideo|cosyvoice|fish-speech|paddle|ocr|\bvl\b|vision|llava/i;
  const options = payload.data.flatMap((item): ModelOption[] => {
    if (!item || typeof item !== "object") return [];
    const id = String((item as Record<string, unknown>).id || "").trim();
    if (!id || id.length > 160 || excluded.test(id)) return [];
    return [{ id, name: modelShortName(id), source: "provider", description: "厂商实时目录返回" }];
  }).sort((a, b) => a.id.localeCompare(b.id)).slice(0, 120);
  if (!options.length) throw new Error("厂商目录中没有识别到文本生成模型");
  discoveryCache.set(cacheKey, { at: Date.now(), options });
  discovered.set(endpoint.target, options);
  return options;
}

modelSettingsRoutes.get("/", async c => {
  try {
    const live = c.req.query("live") as ModelTarget | undefined;
    let { overview, builds } = await buildOverview();
    if (live) {
      if (!MODEL_TARGET_IDS.includes(live)) return c.json({ error: "未知模型入口" }, 400);
      const build = builds.get(live)!;
      await discover(build);
      ({ overview } = await buildOverview());
    }
    return c.json(overview);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "模型配置读取失败" }, 503);
  }
});

modelSettingsRoutes.put("/:target", async c => {
  const target = c.req.param("target") as ModelTarget;
  if (!MODEL_TARGET_IDS.includes(target)) return c.json({ error: "未知模型入口" }, 404);
  const parsed = saveSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "请提供有效的模型 ID" }, 400);
  try {
    const { builds } = await buildOverview();
    const current = builds.get(target)!;
    if (!current.endpoint.options.some(option => option.id === parsed.data.model)) {
      return c.json({ error: "模型不在此接口的候选列表中，请先同步厂商目录" }, 400);
    }
    if (target === "notepad") {
      await withNotepadLock(async () => {
        const state = await loadState();
        state.config.model = parsed.data.model;
        await saveState(state);
      });
    } else {
      await saveModelSetting(target, parsed.data.model);
    }
    await loadModelSettings(true);
    const { builds: refreshed } = await buildOverview();
    return c.json({ endpoint: refreshed.get(target)!.endpoint });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "模型保存失败" }, 503);
  }
});
