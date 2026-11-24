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
