/** 模型控制台的前后端共享协议。只传模型元数据，绝不向浏览器返回 API Key。 */
export const MODEL_TARGET_IDS = ["resume", "notepad", "voice-company", "voice-fallback"] as const;
export type ModelTarget = typeof MODEL_TARGET_IDS[number];

export type ModelOptionSource = "configured" | "builtin" | "provider";

export interface ModelOption {
  id: string;
  name: string;
  source: ModelOptionSource;
  description?: string;
}

export interface ModelEndpoint {
  target: ModelTarget;
  title: string;
  modules: string[];
  features: string[];
  provider: string;
  protocol: string;
  baseUrl: string;
  currentModel: string;
  configured: boolean;
  editable: boolean;
  supportsDiscovery: boolean;
  listSource: "代码配置" | "厂商实时目录" | "厂商实时目录 + 代码配置";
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
}

/** 代码中已经使用、且适合文本任务的硅基流动候选；完整列表可在线从厂商 /models 同步。 */
export const SILICONFLOW_MODEL_CANDIDATES: ModelOption[] = [
  {
    id: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
    name: "DeepSeek R1 8B",
    source: "builtin",
    description: "项目现有默认模型，适合分析与改写",
  },
  {
    id: "Qwen/Qwen2.5-7B-Instruct",
    name: "Qwen 2.5 7B Instruct",
    source: "builtin",
    description: "项目记事本默认模型，适合快速结构化输出",
  },
  {
    id: "Qwen/Qwen3-8B",
    name: "Qwen 3 8B",
    source: "builtin",
    description: "通用对话与文本生成候选",
  },
  {
    id: "Qwen/Qwen3-14B",
    name: "Qwen 3 14B",
    source: "builtin",
    description: "较大参数的通用文本候选",
  },
];

export function modelShortName(id: string): string {
  return id.split("/").pop() || id;
}
