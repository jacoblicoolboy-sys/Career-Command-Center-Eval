/** 功能级模型配置协议。API Key 只在保存时上送，响应永远只返回 hasApiKey。 */
export const MODEL_TARGET_IDS = [
  "resume-tailor",
  "notepad-todo",
  "notepad-record-title",
  "progress-project",
  "progress-module",
  "voice-chat",
] as const;
export type ModelTarget = typeof MODEL_TARGET_IDS[number];

const CHAT_COMPLETIONS_PATH = "/chat/completions";

function normalizeApiUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function appendApiPath(value: string, path: string): string {
  const url = new URL(value);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}${path}`;
  return url.toString();
}

/**
 * 同时接受 API Base URL 与完整对话地址：
 * - Base URL 只补 /chat/completions，不猜测或插入厂商特定的 /v1。
 * - 已以 /chat/completions 结尾的地址原样使用，避免重复拼接。
 */
export function resolveChatCompletionsUrl(value: string): string {
  const normalized = normalizeApiUrl(value);
  const pathname = new URL(normalized).pathname.replace(/\/+$/, "");
  return pathname.endsWith(CHAT_COMPLETIONS_PATH)
    ? normalized
    : appendApiPath(normalized, CHAT_COMPLETIONS_PATH);
}

/** 模型目录与对话地址共用同一份 Base URL 约定；完整对话地址先去掉接口后缀再补 /models。 */
export function resolveModelListUrl(value: string): string {
  const normalized = normalizeApiUrl(value);
  const url = new URL(normalized);
  const pathname = url.pathname.replace(/\/+$/, "");
  if (pathname.endsWith(CHAT_COMPLETIONS_PATH)) {
    url.pathname = `${pathname.slice(0, -CHAT_COMPLETIONS_PATH.length)}/models`;
    return url.toString();
  }
  return appendApiPath(normalized, "/models");
}

export interface FeatureApiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export type ModelOptionSource = "configured" | "builtin" | "provider";

export interface ModelOption {
  id: string;
  name: string;
  source: ModelOptionSource;
  description?: string;
}

export interface ModelEndpoint {
  target: ModelTarget;
  module: string;
  functionName: string;
  requestRoute: string;
  provider: string;
  protocol: string;
  baseUrl: string;
  currentModel: string;
  hasApiKey: boolean;
  configured: boolean;
  supportsDiscovery: boolean;
  listSource: "代码配置" | "接口实时目录" | "接口实时目录 + 代码配置";
  listNote: string;
  options: ModelOption[];
}

export interface SupportingModelService {
  id: string;
  module: string;
  capability: string;
  provider: string;
  model: string;
  configured: boolean;
  note: string;
}

export interface ModelSettingsOverview {
  endpoints: ModelEndpoint[];
  supportingServices: SupportingModelService[];
  detectedAt: string;
  persistence: "database";
  fallbackPolicy: "none";
}

/** 硅基流动的代码候选；每个接口都可用自己的地址与 Key 检测完整 /models。 */
export const SILICONFLOW_MODEL_CANDIDATES: ModelOption[] = [
  { id: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B", name: "DeepSeek R1 8B", source: "builtin", description: "简历与语音的现有默认模型" },
  { id: "Qwen/Qwen2.5-7B-Instruct", name: "Qwen 2.5 7B Instruct", source: "builtin", description: "记事与看板的现有默认模型" },
  { id: "Qwen/Qwen3-8B", name: "Qwen 3 8B", source: "builtin", description: "通用文本候选" },
  { id: "Qwen/Qwen3-14B", name: "Qwen 3 14B", source: "builtin", description: "较大参数的通用文本候选" },
];

export function modelShortName(id: string): string {
  return id.split("/").pop() || id;
}
