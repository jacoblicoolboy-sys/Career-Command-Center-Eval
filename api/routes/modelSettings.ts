import { Hono } from "hono";
import { z } from "zod";
import { aiConfig } from "./ai";
import { loadState } from "../lib/notepadStore";
import { config as voiceConfig, configured } from "./voice";
import {
  MODEL_TARGET_IDS,
  SILICONFLOW_MODEL_CANDIDATES,
  resolveModelListUrl,
  modelShortName,
  type FeatureApiConfig,
  type ModelEndpoint,
  type ModelOption,
  type ModelSettingsOverview,
  type ModelTarget,
  type SupportingModelService,
} from "@contracts/modelSettings";
import { getFeatureConfig, loadModelSettings, saveFeatureConfig } from "../lib/modelSettingsStore";

export const modelSettingsRoutes = new Hono();
const discovered = new Map<string, ModelOption[]>();
const targetSchema = z.enum(MODEL_TARGET_IDS);
const baseUrlSchema = z.string().trim().min(1).max(300).refine(value => {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch { return false; }
}, "Base URL 必须是有效的 HTTP(S) 地址");

const definitions: Record<ModelTarget, Pick<ModelEndpoint, "module" | "functionName" | "requestRoute">> = {
  "resume-tailor": { module: "职引助手", functionName: "简历定制生成（分析与改写）", requestRoute: "POST /api/ai/resume" },
  "notepad-todo": { module: "AI 记事本", functionName: "记事转待办", requestRoute: "POST /api/ai（默认场景）" },
  "notepad-record-title": { module: "AI 记事本", functionName: "语音记录标题生成", requestRoute: "POST /api/ai/record-title" },
  "progress-project": { module: "项目进度看板", functionName: "语音生成项目草稿", requestRoute: "POST /api/ai（progress-project）" },
  "progress-module": { module: "项目进度看板", functionName: "语音生成模块草稿", requestRoute: "POST /api/ai（progress-module）" },
  "voice-chat": { module: "AI 语音对话", functionName: "语音对话回答", requestRoute: "POST /api/voice/llm-stream" },
};

type EffectiveConfig = FeatureApiConfig;
type Builder = (notepad: Awaited<ReturnType<typeof loadState>>) => EffectiveConfig;

function legacyFeature(target: ModelTarget, notepad: Awaited<ReturnType<typeof loadState>>): EffectiveConfig {
  return getFeatureConfig(target) || {
    baseUrl: notepad.config.base_url,
    model: notepad.config.model,
    apiKey: notepad.config.api_key,
  };
}

const builders: Record<ModelTarget, Builder> = {
  "resume-tailor": () => {
    const cfg = aiConfig();
    return { baseUrl: cfg.baseUrl, model: cfg.model, apiKey: cfg.apiKey };
  },
  "notepad-todo": notepad => legacyFeature("notepad-todo", notepad),
  "notepad-record-title": notepad => legacyFeature("notepad-record-title", notepad),
  "progress-project": notepad => legacyFeature("progress-project", notepad),
  "progress-module": notepad => legacyFeature("progress-module", notepad),
  "voice-chat": () => {
    const cfg = voiceConfig();
    return { baseUrl: cfg.llmBaseUrl, model: cfg.llmModel, apiKey: cfg.llmApiKey };
  },
};

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function providerName(baseUrl: string): string {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    if (host.includes("siliconflow")) return "SiliconFlow（硅基流动）";
    if (host === "api.openai.com") return "OpenAI";
    if (host.includes("deepseek")) return "DeepSeek";
    if (host.includes("moonshot")) return "Moonshot AI（月之暗面）";
    if (host.includes("dashscope")) return "阿里云百炼";
    return "自定义 OpenAI 兼容接口";
  } catch { return "未配置接口"; }
}

function cacheKey(target: ModelTarget, baseUrl: string): string {
  return `${target}|${normalizeBaseUrl(baseUrl)}`;
}

function mergeOptions(...groups: ModelOption[][]): ModelOption[] {
  const map = new Map<string, ModelOption>();
  for (const option of groups.flat()) if (option.id.trim()) map.set(option.id.trim(), option);
  return [...map.values()];
}

function optionsFor(target: ModelTarget, cfg: EffectiveConfig, includeCurrent = true): ModelOption[] {
  const baseUrl = normalizeBaseUrl(cfg.baseUrl);
  const current: ModelOption[] = includeCurrent && cfg.model ? [{
    id: cfg.model,
    name: modelShortName(cfg.model),
    source: "configured",
    description: "此功能当前保存的模型",
  }] : [];
  const builtin = baseUrl.includes("siliconflow") ? SILICONFLOW_MODEL_CANDIDATES : [];
  return mergeOptions(current, discovered.get(cacheKey(target, baseUrl)) || [], builtin);
}

function isTextModel(item: Record<string, unknown>): boolean {
  const id = String(item.id || "").toLowerCase();
  if (!id) return false;
  const type = String(item.type || item.model_type || item.object || "").toLowerCase();
  const modes = Array.isArray(item.modes) ? item.modes.join(" ") : Array.isArray(item.modalities) ? item.modalities.join(" ") : "";
  const capabilities = typeof item.capabilities === "object" && item.capabilities ? JSON.stringify(item.capabilities) : "";
  const metadata = `${type} ${modes} ${capabilities}`.toLowerCase();
  if (/\b(embedding|rerank|tts|text-to-speech|speech|transcription|audio|image-generation|video)\b/.test(metadata)) return false;
  if (metadata.includes("image") && !/\b(chat|completion|text|language|multimodal)\b/.test(metadata)) return false;
  if (/(^|\/)(bge-|gte-|bce-|embedding|rerank|sensevoice|whisper|funasr|paraformer|tts|cosyvoice|fish-speech)/.test(id)) return false;
  if (/\b(embedding|reranker|whisper|sensevoice|paraformer|text-to-speech)\b/.test(id)) return false;
  if (/(stable-diffusion|flux\.|sdxl|text-to-image|image-generation|kolors|hunyuan-image)/.test(id)) return false;
  return true;
}

async function discoverModels(baseUrlInput: string, apiKey: string): Promise<ModelOption[]> {
  const baseUrl = normalizeBaseUrl(baseUrlSchema.parse(baseUrlInput));
  if (!apiKey.trim()) throw new Error("请先填写 API Key，再检测该接口的模型列表。");
  let response: Response;
  try {
    response = await fetch(resolveModelListUrl(baseUrl), {
      headers: { Authorization: `Bearer ${apiKey.trim()}`, Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error(`当前接口连接失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    throw new Error(`当前接口返回 ${response.status}${detail ? `：${detail}` : ""}；没有尝试其他模型。`);
  }
  const body = await response.json() as { data?: unknown };
  if (!Array.isArray(body.data)) throw new Error("该接口没有返回 OpenAI 兼容的 data 模型列表。");
  return body.data.flatMap((raw): ModelOption[] => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Record<string, unknown>;
    if (!isTextModel(item)) return [];
    const id = String(item.id || "").trim();
    return [{ id, name: modelShortName(id), source: "provider" as const, description: "当前接口 /models 实时返回" }];
  }).sort((a, b) => a.id.localeCompare(b.id));
}

async function effectiveConfig(target: ModelTarget): Promise<EffectiveConfig> {
  return builders[target](await loadState());
}

async function endpointFor(target: ModelTarget): Promise<ModelEndpoint> {
  const cfg = await effectiveConfig(target);
  const baseUrl = normalizeBaseUrl(cfg.baseUrl);
  const hasProvider = discovered.has(cacheKey(target, baseUrl));
  const hasBuiltin = baseUrl.includes("siliconflow");
  return {
    target,
    ...definitions[target],
    provider: providerName(baseUrl),
    protocol: "OpenAI 兼容 · /chat/completions",
    baseUrl,
    currentModel: cfg.model,
    hasApiKey: Boolean(cfg.apiKey),
    configured: Boolean(baseUrl && cfg.apiKey && cfg.model),
    supportsDiscovery: true,
    listSource: hasProvider ? (hasBuiltin ? "接口实时目录 + 代码配置" : "接口实时目录") : "代码配置",
    listNote: "支持 Base URL 或完整 /chat/completions 地址；检测对应的 /models 并只列出文本生成模型，失败会直接报错。",
    options: optionsFor(target, cfg),
  };
}

async function overview(): Promise<ModelSettingsOverview> {
  await loadModelSettings();
  const endpoints = await Promise.all(MODEL_TARGET_IDS.map(endpointFor));
  const notepad = await loadState();
  const voice = voiceConfig();
  const supportingServices: SupportingModelService[] = [
    {
      id: "notepad-stt",
      module: "AI 记事本 / 项目看板",
      capability: "语音转文字",
      provider: notepad.config.stt_provider === "funasr-local" ? "FunASR（自托管）" : providerName(notepad.config.stt_base_url || notepad.config.base_url),
      model: notepad.config.stt_model || (notepad.config.stt_provider === "funasr-local" ? "sensevoice" : "SenseVoiceSmall"),
      configured: notepad.config.stt_provider === "funasr-local"
        ? Boolean(notepad.config.stt_base_url.trim())
        : Boolean(notepad.config.stt_api_key || notepad.config.api_key),
      note: notepad.config.stt_provider === "funasr-local"
        ? "本地转写失败不会自动上传云端；需要手动切回云端提供方。"
        : "默认云端硅基流动；语音转写不是大语言模型，本面板不修改它。",
    },
    { id: "voice-stt", module: "AI 语音对话", capability: "实时语音识别", provider: "腾讯云 ASR", model: "16k_zh", configured: Boolean(process.env.TENCENT_SECRET_ID && process.env.TENCENT_SECRET_KEY), note: "独立语音识别服务，不参与聊天模型选择。" },
    { id: "voice-tts", module: "AI 语音对话", capability: "语音合成", provider: "腾讯云 TTS", model: `音色 ${voice.voiceType}`, configured: configured(voice).tts, note: "独立语音合成服务，不参与聊天模型选择。" },
  ];
  return { endpoints, supportingServices, detectedAt: new Date().toISOString(), persistence: "database", fallbackPolicy: "none" };
}

function errorResponse(c: { json: (body: { error: string }, status?: number) => Response }, error: unknown) {
  const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : 400;
  return c.json({ error: error instanceof Error ? error.message : "操作失败。" }, status);
}

modelSettingsRoutes.get("/", async c => {
  try { return c.json(await overview()); }
  catch (error) { return c.json({ error: `读取功能配置失败：${error instanceof Error ? error.message : "服务暂时不可用"}` }, 503); }
});

modelSettingsRoutes.post("/discover", async c => {
  const parsed = z.object({ target: targetSchema, baseUrl: baseUrlSchema, apiKey: z.string().max(500).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || "检测参数不完整。" }, 400);
  try {
    await loadModelSettings();
    const current = await effectiveConfig(parsed.data.target);
    const baseUrl = normalizeBaseUrl(parsed.data.baseUrl);
    const apiKey = parsed.data.apiKey?.trim() || current.apiKey;
    const provider = await discoverModels(baseUrl, apiKey);
    discovered.set(cacheKey(parsed.data.target, baseUrl), provider);
    const cfg = { ...current, baseUrl };
    return c.json({ target: parsed.data.target, baseUrl, provider: providerName(baseUrl), options: optionsFor(parsed.data.target, cfg), listSource: "接口实时目录 + 代码配置" });
  } catch (error) { return errorResponse(c, error); }
});

// 兼容第一版面板的在线刷新入口：检测的是已保存配置。
modelSettingsRoutes.get("/discover", async c => {
  const parsed = targetSchema.safeParse(c.req.query("target"));
  if (!parsed.success) return c.json({ error: "不支持的功能。" }, 400);
  try {
    await loadModelSettings();
    const cfg = await effectiveConfig(parsed.data);
    const provider = await discoverModels(cfg.baseUrl, cfg.apiKey);
    discovered.set(cacheKey(parsed.data, cfg.baseUrl), provider);
    return c.json({ target: parsed.data, options: optionsFor(parsed.data, cfg), listSource: "接口实时目录 + 代码配置" });
  } catch (error) { return errorResponse(c, error); }
});

modelSettingsRoutes.put("/:target", async c => {
  const target = targetSchema.safeParse(c.req.param("target"));
  const body = z.object({
    baseUrl: baseUrlSchema,
    model: z.string().trim().min(1).max(191),
    apiKey: z.string().max(500).optional(),
    clearApiKey: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!target.success || !body.success) return c.json({ error: "请完整填写 Base URL 和模型。" }, 400);
  try {
    await loadModelSettings();
    const current = await effectiveConfig(target.data);
    const baseUrl = normalizeBaseUrl(body.data.baseUrl);
    const apiKey = body.data.clearApiKey ? "" : (body.data.apiKey?.trim() || current.apiKey);
    const candidates = optionsFor(target.data, { ...current, baseUrl }, current.baseUrl === baseUrl && current.model === body.data.model);
    if (!candidates.some(option => option.id === body.data.model)) {
      return c.json({ error: "这个模型不在当前接口的候选列表中，请先检测并重新选择。" }, 400);
    }
    await saveFeatureConfig(target.data, { baseUrl, model: body.data.model, apiKey });
    return c.json({ endpoint: await endpointFor(target.data), savedAt: new Date().toISOString() });
  } catch (error) { return errorResponse(c, error); }
});
