import { createHash, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { getFeatureConfig, loadModelSettings } from "../lib/modelSettingsStore";
import { resolveChatCompletionsUrl } from "@contracts/modelSettings";

const DEFAULT_BASE_URL = "https://api.siliconflow.cn/v1";
const DEFAULT_MODEL = "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B";
const CACHE_TTL = 10 * 60 * 1000;
const MINUTE_LIMIT = 4;
const DAY_LIMIT = 40;
const MODEL_TIMEOUT = 10 * 60 * 1000;
const MAX_OUTPUT_TOKENS = 16_000;
const MAX_MODEL_ATTEMPTS = 2;
const JOB_TTL = 15 * 60 * 1000;

type AiModelOption = {
  id: string;
  name: string;
  provider: string;
  cost: "free" | "credits";
  costLabel: string;
  description: string;
  baseUrl?: string;
  apiKeyEnv?: string;
};

const DEFAULT_MODEL_OPTION: AiModelOption = {
  id: DEFAULT_MODEL,
  name: "DeepSeek R1 8B",
  provider: "SiliconFlow",
  cost: "free",
  costLabel: "免费",
  description: "当前默认模型，适合简历分析与改写。",
  apiKeyEnv: "SILICONFLOW_API_KEY",
};

const requestSchema = z.object({
  resumeText: z.string().trim().min(80, "请先提供至少 80 个字的简历内容。").max(20_000, "简历内容过长，请先精简到 2 万字以内。"),
  jobText: z.string().trim().min(40, "JD 内容太短，请至少粘贴 40 个字。").max(12_000, "JD 内容过长，请先精简到 1.2 万字以内。"),
  role: z.string().trim().max(120).optional(),
  company: z.string().trim().max(120).optional(),
  model: z.string().trim().max(160).optional(),
});

type AiAdvice = { title: string; body: string; tag: string };
type AiDimension = { label: string; score: number; strength: string; gap: string };
type AiPoint = { title: string; body: string };
type AiAnalysis = {
  score: number;
  label: string;
  rank: string;
  headline: string;
  description: string;
  dimensions: AiDimension[];
  strengths: AiPoint[];
  gaps: AiPoint[];
  advice: AiAdvice[];
};
type AiRewrite = {
  summary: string;
  skills: string[];
  experienceBullets: string[];
  projectBullets: string[];
};
type AiResumePayload = {
  analysis: AiAnalysis;
  rewrite: AiRewrite;
};

type ProviderUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

type RateBucket = { minuteCount: number; minuteResetAt: number; dayCount: number; dayResetAt: number };
type CacheEntry = { at: number; value: AiSuccess };

type AiSuccess = {
  model: string;
  analysis: AiAnalysis;
  rewrite: AiRewrite;
  usage: ProviderUsage;
  fromCache: boolean;
  attempts: number;
};

type ResumeInput = z.infer<typeof requestSchema>;
type ResumeJob = {
  id: string;
  status: "processing" | "succeeded" | "failed";
  attempt: number;
  createdAt: number;
  updatedAt: number;
  result?: AiSuccess;
  error?: string;
};
type ModelError = Error & { status?: number; code?: string; usage?: ProviderUsage };

const buckets = new Map<string, RateBucket>();
const cache = new Map<string, CacheEntry>();
const resumeJobs = new Map<string, ResumeJob>();
const pendingResumeJobs = new Map<string, string>();

export const aiRoutes = new Hono();

function configuredModelOptions(): AiModelOption[] {
  const fallback = [{ ...DEFAULT_MODEL_OPTION, id: process.env.AI_MODEL || DEFAULT_MODEL }];
  const raw = process.env.AI_MODELS_JSON;
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    const options = parsed.map((item): AiModelOption | null => {
      if (!item || typeof item !== "object") return null;
      const value = item as Record<string, unknown>;
      const id = typeof value.id === "string" ? value.id.trim() : "";
      if (!id) return null;
      const cost = value.cost === "credits" ? "credits" : "free";
      return {
        id,
        name: typeof value.name === "string" && value.name.trim() ? value.name.trim().slice(0, 80) : id,
        provider: typeof value.provider === "string" ? value.provider.trim().slice(0, 60) : "模型服务",
        cost,
        costLabel: cost === "free" ? "免费" : "消耗额度",
        description: typeof value.description === "string" ? value.description.trim().slice(0, 160) : "",
        baseUrl: typeof value.baseUrl === "string" ? value.baseUrl : undefined,
        apiKeyEnv: typeof value.apiKeyEnv === "string" ? value.apiKeyEnv : undefined,
      };
    }).filter((item): item is AiModelOption => Boolean(item));
    return options.length ? options : fallback;
  } catch {
    return fallback;
  }
}

/** 面板保存后，此功能只开放当前模型；应用内旧下拉也会同步为这一项。 */
export function modelOptions(): AiModelOption[] {
  const feature = getFeatureConfig("resume-tailor");
  if (feature) {
    return [{
      ...DEFAULT_MODEL_OPTION,
      id: feature.model,
      name: feature.model.split("/").pop() || feature.model,
      provider: "模型与 API 面板",
      description: "此功能由模型面板独立配置，不切换备用模型。",
      baseUrl: feature.baseUrl,
    }];
  }
  return configuredModelOptions();
}

export function aiConfig(requestedModel?: string) {
  const feature = getFeatureConfig("resume-tailor");
  if (feature) {
    if (requestedModel && requestedModel !== feature.model) {
      throw Object.assign(new Error("简历定制模型由「模型与 API」面板统一管理。"), { status: 400 });
    }
    return { ...feature, option: modelOptions()[0] };
  }
  const options = configuredModelOptions();
  const option = options.find((item) => item.id === requestedModel) || options[0];
  if (requestedModel && option.id !== requestedModel) {
    throw Object.assign(new Error("这个模型尚未在网站服务端开放，请从列表中选择。"), { status: 400 });
  }
  const apiKey = process.env[option.apiKeyEnv || "SILICONFLOW_API_KEY"] || process.env.AI_API_KEY || "";
  const baseUrl = (option.baseUrl || process.env.AI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return { apiKey, baseUrl, model: option.id, option };
}

function clientIp(c: { req: { header: (name: string) => string | undefined } }) {
  const forwarded = c.req.header("x-forwarded-for") || "";
  return forwarded.split(",")[0]?.trim() || "local";
}

function allowRequest(ip: string) {
  const now = Date.now();
  const current = buckets.get(ip) || {
    minuteCount: 0,
    minuteResetAt: now + 60_000,
    dayCount: 0,
    dayResetAt: now + 24 * 60 * 60 * 1000,
  };

  if (now >= current.minuteResetAt) {
    current.minuteCount = 0;
    current.minuteResetAt = now + 60_000;
  }
  if (now >= current.dayResetAt) {
    current.dayCount = 0;
    current.dayResetAt = now + 24 * 60 * 60 * 1000;
  }

  current.minuteCount += 1;
  current.dayCount += 1;
  buckets.set(ip, current);

  if (buckets.size > 1000) {
    for (const [key, value] of buckets) {
      if (now >= value.dayResetAt) buckets.delete(key);
    }
  }

  return { allowed: current.minuteCount <= MINUTE_LIMIT && current.dayCount <= DAY_LIMIT, retryAfter: 60 };
}

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanText(value: unknown, maxLength = 3000) {
  return String(typeof value === "string" ? value : "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function cleanStringArray(value: unknown, maxItems: number, maxLength = 800) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanText(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function normalizePoint(value: unknown): AiPoint {
  const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { title: cleanText(item.title, 80) || "待补充", body: cleanText(item.body, 500) || "建议补充更具体的岗位匹配证据。" };
}

function normalizeAdvice(value: unknown): AiAdvice {
  const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    title: cleanText(item.title, 80) || "下一步行动",
    body: cleanText(item.body, 500) || "优先补充能够证明岗位匹配度的量化案例。",
    tag: cleanText(item.tag, 20) || "行动建议",
  };
}

function normalizeDimension(value: unknown): AiDimension | null {
  const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const label = cleanText(item.label, 50);
  if (!label) return null;
  return {
    label,
    score: clamp(item.score, 0, 100, 75),
    strength: cleanText(item.strength, 300) || "具备一定匹配基础。",
    gap: cleanText(item.gap, 300) || "建议补充更具体的项目证据。",
  };
}

function normalizePayload(raw: unknown): AiResumePayload {
  const root = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const analysisRoot = root.analysis && typeof root.analysis === "object" ? root.analysis as Record<string, unknown> : {};
  const rewriteRoot = root.rewrite && typeof root.rewrite === "object" ? root.rewrite as Record<string, unknown> : {};

  const dimensionsRaw = Array.isArray(analysisRoot.dimensions) ? analysisRoot.dimensions : [];
  const dimensions = dimensionsRaw
    .map(normalizeDimension)
    .filter((item): item is AiDimension => Boolean(item))
    .slice(0, 5);

  const strengthsRaw = Array.isArray(analysisRoot.strengths) ? analysisRoot.strengths : [];
  const gapsRaw = Array.isArray(analysisRoot.gaps) ? analysisRoot.gaps : [];
  const adviceRaw = Array.isArray(analysisRoot.advice) ? analysisRoot.advice : [];

  const score = clamp(analysisRoot.score, 0, 100, 72);
  return {
    analysis: {
      score,
      label: cleanText(analysisRoot.label, 20) || (score >= 80 ? "高度匹配" : score >= 65 ? "较为匹配" : "需要补强"),
      rank: cleanText(analysisRoot.rank, 60) || "建议结合面试反馈持续校准",
      headline: cleanText(analysisRoot.headline, 60) || "建议优先投递",
      description: cleanText(analysisRoot.description, 600) || "已完成简历与岗位匹配度分析。",
      dimensions: dimensions.length ? dimensions : [
        { label: "核心能力", score, strength: "已具备一定岗位相关经验。", gap: "建议补充更多量化结果。" },
      ],
      strengths: strengthsRaw.map(normalizePoint).slice(0, 3),
      gaps: gapsRaw.map(normalizePoint).slice(0, 3),
      advice: adviceRaw.map(normalizeAdvice).slice(0, 3),
    },
    rewrite: {
      summary: cleanText(rewriteRoot.summary, 1200),
      skills: cleanStringArray(rewriteRoot.skills, 10, 80),
      experienceBullets: cleanStringArray(rewriteRoot.experienceBullets, 8, 500),
      projectBullets: cleanStringArray(rewriteRoot.projectBullets, 8, 500),
    },
  };
}

function extractJson(text: string): unknown {
  const withoutThink = text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?think>/gi, "")
    .trim();
  try {
    return JSON.parse(withoutThink);
  } catch {
    const start = withoutThink.indexOf("{");
    const end = withoutThink.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(withoutThink.slice(start, end + 1));
    }
    throw new Error("模型没有返回可解析的 JSON。请稍后重试，或缩短输入内容。");
  }
}

function cacheKey(input: z.infer<typeof requestSchema>) {
  const active = aiConfig(input.model);
  return createHash("sha256")
    .update(JSON.stringify([input.resumeText, input.jobText, input.role || "", input.company || "", active.baseUrl, active.model]))
    .digest("hex");
}

function buildPrompt(input: z.infer<typeof requestSchema>) {
  const role = input.role || "目标岗位";
  const company = input.company || "目标公司";
  const system = [
    "你是资深求职教练、AI 产品经理简历顾问和严谨的事实核验员。",
    "你必须基于候选人真实经历和目标岗位 JD 做分析，严禁编造公司、职级、时间、数据或项目。",
    "如果简历信息不足，明确写「信息不足」，不要虚构。",
    "输出必须是 UTF-8 JSON，不要输出 Markdown 代码块，不要输出任何 JSON 以外的解释。",
  ].join("\n");

  const user = JSON.stringify({
    task: "完成岗位匹配分析，并生成可用于定制简历的改写建议。",
    targetRole: role,
    targetCompany: company,
    jobDescription: input.jobText,
    candidateResume: input.resumeText,
    outputSchema: {
      analysis: {
        score: "0-100 的整数",
        label: "匹配等级，例如：高度匹配 / 较为匹配 / 需要补强",
        rank: "一句基于分数的竞争判断，不要虚构精确百分比",
        headline: "一句投递建议",
        description: "150 字以内的核心判断",
        dimensions: [
          { label: "能力维度", score: "0-100", strength: "候选人已有证据", gap: "仍需补强的证据" },
        ],
        strengths: [{ title: "优势标题", body: "具体依据，必须来自简历" }],
        gaps: [{ title: "短板标题", body: "可执行的补强建议" }],
        advice: [{ title: "行动标题", body: "具体行动", tag: "简历优先 / 面试优先 / 沟通策略" }],
      },
      rewrite: {
        summary: "120-180 字的中文个人简介，必须真实、直接、有岗位针对性",
        skills: ["8 个以内的核心技能标签"],
        experienceBullets: ["5-8 条可直接放进工作经历的 bullet，优先保留真实数字，不超过 500 字"],
        projectBullets: ["3-5 条可直接放进项目经历的 bullet，突出 AI 中台、评测、RAG、Agent、游戏业务价值"],
      },
    },
  });

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

async function callModel(input: ResumeInput) {
  const { apiKey, baseUrl, model } = aiConfig(input.model);
  if (!apiKey) {
    throw Object.assign(new Error("模型服务尚未配置。"), { status: 503 });
  }

  const response = await fetch(resolveChatCompletionsUrl(baseUrl), {
    method: "POST",
    signal: AbortSignal.timeout(MODEL_TIMEOUT),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      model,
      messages: buildPrompt(input),
      temperature: 0.2,
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: false,
      response_format: { type: "json_object" },
    }),
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 500);
    throw Object.assign(new Error(`模型接口返回 ${response.status}${detail ? `：${detail}` : ""}`), { status: 502 });
  }

  const payload = await response.json() as Record<string, unknown>;
  const choices = Array.isArray(payload.choices) ? payload.choices as Record<string, unknown>[] : [];
  const choice = choices[0] || {};
  const message = choice.message && typeof choice.message === "object" ? choice.message as Record<string, unknown> : {};
  const content = typeof message.content === "string" ? message.content : "";
  const finishReason = typeof choice.finish_reason === "string" ? choice.finish_reason : "unknown";
  const usageRoot = payload.usage && typeof payload.usage === "object" ? payload.usage as Record<string, unknown> : {};
  const usage: ProviderUsage = {
    promptTokens: Number.isFinite(Number(usageRoot.prompt_tokens)) ? Number(usageRoot.prompt_tokens) : undefined,
    completionTokens: Number.isFinite(Number(usageRoot.completion_tokens)) ? Number(usageRoot.completion_tokens) : undefined,
    totalTokens: Number.isFinite(Number(usageRoot.total_tokens)) ? Number(usageRoot.total_tokens) : undefined,
  };

  if (finishReason === "length" || finishReason === "max_tokens") {
    throw Object.assign(new Error(`模型输出达到 ${MAX_OUTPUT_TOKENS} tokens 上限，结果可能被截断，未交付不完整 JSON。请缩短简历或 JD 后重试。`), {
      status: 502,
      code: "OUTPUT_TRUNCATED",
      usage,
    });
  }
  if (!content.trim()) {
    throw Object.assign(new Error("模型没有返回正式内容，可能只返回了推理过程。"), {
      status: 502,
      code: "EMPTY_CONTENT",
      usage,
    });
  }

  try {
    const normalized = normalizePayload(extractJson(content));
    return { model, normalized, usage };
  } catch {
    throw Object.assign(new Error(`模型返回了无法解析的 JSON（结束原因：${finishReason}，内容长度：${content.length}）。未交付不完整结果。`), {
      status: 502,
      code: "INVALID_JSON",
      usage,
    });
  }
}

function addUsage(total: ProviderUsage, usage?: ProviderUsage) {
  if (!usage) return;
  if (usage.promptTokens !== undefined) total.promptTokens = (total.promptTokens || 0) + usage.promptTokens;
  if (usage.completionTokens !== undefined) total.completionTokens = (total.completionTokens || 0) + usage.completionTokens;
  if (usage.totalTokens !== undefined) total.totalTokens = (total.totalTokens || 0) + usage.totalTokens;
}

async function callModelWithRetry(input: ResumeInput, onAttempt: (attempt: number) => void) {
  const totalUsage: ProviderUsage = {};
  for (let attempt = 1; attempt <= MAX_MODEL_ATTEMPTS; attempt += 1) {
    onAttempt(attempt);
    try {
      const result = await callModel(input);
      addUsage(totalUsage, result.usage);
      return { ...result, usage: totalUsage, attempts: attempt };
    } catch (error) {
      const err = error as ModelError;
      addUsage(totalUsage, err.usage);
      const retryable = err.code === "INVALID_JSON" || err.code === "EMPTY_CONTENT";
      if (!retryable || attempt === MAX_MODEL_ATTEMPTS) throw err;
    }
  }
  throw new Error("模型分析暂时失败，请稍后重试。");
}

function cleanupResumeJobs() {
  const now = Date.now();
  for (const [id, job] of resumeJobs) {
    if (now - job.updatedAt > JOB_TTL) resumeJobs.delete(id);
  }
  for (const [key, id] of pendingResumeJobs) {
    if (!resumeJobs.has(id)) pendingResumeJobs.delete(key);
  }
}

function startResumeJob(key: string, input: ResumeInput) {
  const now = Date.now();
  const job: ResumeJob = { id: randomUUID(), status: "processing", attempt: 0, createdAt: now, updatedAt: now };
  resumeJobs.set(job.id, job);
  pendingResumeJobs.set(key, job.id);

  void (async () => {
    try {
      const { model, normalized, usage, attempts } = await callModelWithRetry(input, (attempt) => {
        job.attempt = attempt;
        job.updatedAt = Date.now();
      });
      const value: AiSuccess = { model, ...normalized, usage, fromCache: false, attempts };
      cache.set(key, { at: Date.now(), value });
      job.status = "succeeded";
      job.result = value;
    } catch (error) {
      const err = error as ModelError;
      job.status = "failed";
      job.error = err.message || "模型分析暂时失败，请稍后重试。";
    } finally {
      job.updatedAt = Date.now();
      if (pendingResumeJobs.get(key) === job.id) pendingResumeJobs.delete(key);
    }
  })();

  return job;
}

aiRoutes.post("/resume", bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: "请求内容过大。" }, 413) }), async (c) => {
  await loadModelSettings().catch(() => undefined);
  const body = await c.req.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || "请求参数不完整。" }, 400);
  }
  const input = parsed.data;
  cleanupResumeJobs();

  const key = cacheKey(input);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL) {
    return c.json({ ...cached.value, fromCache: true } satisfies AiSuccess);
  }

  const pendingId = pendingResumeJobs.get(key);
  const pending = pendingId ? resumeJobs.get(pendingId) : undefined;
  if (pending?.status === "processing") {
    return c.json({ jobId: pending.id, status: pending.status, attempt: pending.attempt }, 202);
  }

  const gate = allowRequest(clientIp(c));
  if (!gate.allowed) {
    return c.json({ error: "模型请求太频繁，请稍后再试；每天也有生成次数保护。" }, 429);
  }
  const job = startResumeJob(key, input);
  return c.json({ jobId: job.id, status: job.status, attempt: job.attempt }, 202);
});

aiRoutes.get("/resume-jobs/:id", (c) => {
  cleanupResumeJobs();
  const job = resumeJobs.get(c.req.param("id"));
  if (!job) return c.json({ error: "生成任务不存在或已过期，请重新生成。" }, 404);
  return c.json({
    jobId: job.id,
    status: job.status,
    attempt: job.attempt,
    result: job.result,
    error: job.error,
  });
});

aiRoutes.get("/models", async (c) => {
  await loadModelSettings().catch(() => undefined);
  const options = modelOptions();
  const defaultModel = aiConfig().model;
  return c.json({
    defaultModel,
    models: options.map((option) => {
      const { apiKey } = aiConfig(option.id);
      return {
        id: option.id,
        name: option.name,
        provider: option.provider,
        cost: option.cost,
        costLabel: option.costLabel,
        description: option.description,
        configured: Boolean(apiKey),
      };
    }),
  });
});

aiRoutes.get("/status", async (c) => {
  await loadModelSettings().catch(() => undefined);
  const { apiKey, baseUrl, model } = aiConfig();
  return c.json({
    configured: Boolean(apiKey),
    baseUrl,
    model,
    limits: { perMinute: MINUTE_LIMIT, perDay: DAY_LIMIT },
  });
});
