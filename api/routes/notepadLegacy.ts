/**
 * 原版记事本 API 兼容层。
 *
 * public/projects/notepad/index.html 请求
 * /api/state、/api/items、/api/ai、/api/config、/api/stt 这组原始路径，因此这里按
 * 原版 app.py 的协议逐个复刻，包括字段名、响应结构和提示文案。
 *
 * 注意：POST /api/ai 与工作台的 /api/ai/*（简历路由）同前缀不同方法+路径，
 * 本路由必须在 boot.ts 中先于 aiRoutes 注册。
 */
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  loadState,
  saveState,
  withNotepadLock,
  type LegacyConfig,
  type LegacyItem,
  type SttProvider,
} from "../lib/notepadStore";
import { nowMinute, shanghaiNow, pad } from "../lib/notepadLocal";
import { healthTagsForText, normalizeTags } from "../lib/health";
import { isPresetRecommendationContent } from "../lib/notepadPresets";
import { shouldTranscodeForFunasr, transcodeAudioToWav16k } from "../lib/notepadAudio";
import { getFeatureConfig, loadModelSettings } from "../lib/modelSettingsStore";
import { resolveChatCompletionsUrl, type ModelTarget } from "@contracts/modelSettings";
import {
  projectDraftSchema,
  projectModuleDraftSchema,
  splitModuleTitleAndDetail,
  type ModuleStatus,
  type ProjectDraft,
  type ProjectModuleDraft,
} from "@contracts/progressBoard";

export const notepadLegacyRoutes = new Hono();

function configForFeature(target: ModelTarget, cfg: LegacyConfig): LegacyConfig {
  const feature = getFeatureConfig(target);
  return feature ? { ...cfg, base_url: feature.baseUrl, model: feature.model, api_key: feature.apiKey, ai_enabled: true } : cfg;
}

function routeFailure(error: unknown): { message: string; status: number } {
  return {
    message: error instanceof Error ? error.message : String(error),
    status: typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : 502,
  };
}

const DUE_RE = /(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2}))?/;

function normalizeDue(value: unknown): string {
  const s = String(value ?? "").trim();
  if (!s) return "";
  const m = s.match(DUE_RE);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = m[4] ? Number(m[4]) : 9;
  const mm = m[5] ? Number(m[5]) : 0;
  const dt = new Date(y, mo - 1, d, hh, mm);
  if (Number.isNaN(dt.getTime())) return "";
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return "";
  return `${y}-${pad(mo)}-${pad(d)}T${pad(hh)}:${pad(mm)}`;
}

function makeId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 8);
}

function buildItem(input: {
  title: unknown;
  brief?: unknown;
  detail?: unknown;
  due?: unknown;
  source?: string;
  kind?: unknown;
  tags?: unknown;
  autoHealth?: boolean;
  bucket?: unknown;
}): LegacyItem {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  const brief = String(input.brief ?? "").trim().slice(0, 120);
  const detail = String(input.detail ?? "").trim().slice(0, 3000);
  const tags = normalizeTags(input.tags);
  if (input.autoHealth !== false && tags.length === 0) {
    tags.push(...healthTagsForText(title, brief, detail));
  }
  const kind = input.kind === "note" ? "note" : "todo";
  return {
    id: makeId(),
    title: title.slice(0, 60) || "未命名事项",
    brief,
    detail,
    due: normalizeDue(input.due),
    done: false,
    done_at: "",
    created: nowMinute(),
    source: input.source || "manual",
    kind,
    tags,
    // 新待办默认进「马上做」；记录（note）不使用该字段。
    bucket: kind === "todo" ? normalizeBucket(input.bucket) ?? "now" : undefined,
  };
}

function normalizeBucket(value: unknown): "now" | "waiting" | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const raw = String(value).trim().toLowerCase();
  if (raw === "now" || raw === "waiting") return raw;
  return undefined;
}

function maskKey(key: string): string {
  const k = String(key || "").trim();
  if (!k) return "";
  if (k.length <= 8) return "*".repeat(k.length);
  return k.slice(0, 4) + "******" + k.slice(-4);
}

function publicConfig(cfg: LegacyConfig) {
  return {
    has_key: Boolean(cfg.api_key.trim()),
    base_url: cfg.base_url,
    model: cfg.model,
    stt_provider: cfg.stt_provider === "funasr-local" ? "funasr-local" : "siliconflow",
    stt_model: cfg.stt_model,
    stt_base_url: cfg.stt_base_url,
    has_stt_key: Boolean(cfg.stt_api_key.trim()),
    api_key_masked: maskKey(cfg.api_key),
    ai_enabled: cfg.ai_enabled !== false,
    stt_auto_send: cfg.stt_auto_send === true,
  };
}

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("请求体不是合法的 JSON 对象");
  }
  return body as Record<string, unknown>;
}

/* ---------- OpenAI 兼容调用（对应原版 chat_completion / transcribe_audio） ---------- */

async function chatCompletion(cfg: LegacyConfig, messages: Array<{ role: string; content: string }>): Promise<string> {
  const base = cfg.base_url.trim().replace(/\/+$/, "");
  const key = cfg.api_key.trim();
  const model = cfg.model.trim();
  if (!key) throw new Error("NO_KEY");
  if (!base || !model) throw new Error("配置不完整：请填写 Base URL 和模型名");

  let res: Response;
  try {
    res = await fetch(resolveChatCompletionsUrl(base), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, temperature: 0.2, stream: false }),
      signal: AbortSignal.timeout(Math.max(5, Number(cfg.timeout) || 30) * 1000),
    });
  } catch (error) {
    throw new Error(`网络不通：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`接口返回 ${res.status}：${detail || "请检查 Key / 模型名 / Base URL"}`);
  }
  const payload = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("返回不是 OpenAI 兼容格式");
  return content;
}

/** 推理型模型有时会在 JSON 里夹 // 或 /* *\/ 注释（字符串外），先剥掉再解析。 */
function stripJsonComments(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function extractJson(text: string): Record<string, unknown> {
  let t = stripJsonComments(String(text || "")).trim();
  t = t.replace(/^```(?:json)?/, "").trim().replace(/```$/, "").trim();
  const start = t.indexOf("{");
  if (start < 0) throw new Error("模型没有返回 JSON");
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < t.length; i += 1) {
    const ch = t[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        const parsed = JSON.parse(t.slice(start, i + 1)) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("返回结构不对");
        return parsed as Record<string, unknown>;
      }
    }
  }
  throw new Error("JSON 不完整");
}

const AI_SYSTEM = `你是一个中文待办解析助手，负责把用户随口说的一句话变成待办事项。

当前时间：{now}（星期{wd}，时区 Asia/Shanghai）

只输出一个 JSON 对象，不要任何解释、不要 Markdown 代码块：
{"reply": "给用户看的一句话，20 字以内，语气自然", "items": [{"title": "标题", "brief": "一句话简介", "detail": "详情", "due": "YYYY-MM-DDTHH:MM", "tags": []}]}

规则：
1. title：6~14 个字，动宾短语，例如「提交下周周报」。
2. brief：补充关键信息（对象、地点、要带的东西），不超过 30 字，可为空字符串。
3. detail：把用户原话里的其余细节整理成一段通顺的话，可为空字符串。
4. due：把相对时间换算成绝对时间，格式严格为 YYYY-MM-DDTHH:MM。
   - 说了「上午/中午/下午/晚上」但没给钟点，分别取 09:00 / 12:00 / 14:00 / 20:00。
   - 只给日期没给钟点，取 09:00。
   - 完全没提时间，due 留空字符串。
5. 一句话里有好几件事就拆成多个 items，最多 6 个。
6. 不要编造用户没说过的信息，不要替用户加提醒方式、地点。
7. tags：逐项判断是否与健康相关。涉及就医、体检、用药、疾病、睡眠、心理健康、运动锻炼、饮食或体重管理时，填 ["健康"]；否则填 []。只根据该事项本身判断，不要把其他事项的健康标签带过来。
`;

async function aiParse(cfg: LegacyConfig, text: string): Promise<{ reply: string; items: LegacyItem[] }> {
  if (!cfg.api_key.trim()) throw new Error("NO_KEY");
  const now = shanghaiNow();
  const prompt = AI_SYSTEM.replace("{now}", `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`)
    .replace("{wd}", "一二三四五六日"[(now.getDay() + 6) % 7]);
  const content = await chatCompletion(cfg, [
    { role: "system", content: prompt },
    { role: "user", content: text },
  ]);
  const data = extractJson(content);
  const reply = String(data.reply || "").trim();
  const raw = data.items;
  if (!Array.isArray(raw)) throw new Error("items 不是数组");
  const items: LegacyItem[] = [];
  for (const entry of raw.slice(0, 6)) {
    if (!entry || typeof entry !== "object") continue;
    const it = entry as Record<string, unknown>;
    const title = String(it.title || "").trim();
    if (!title) continue;
    items.push(buildItem({
      title,
      brief: it.brief || "",
      detail: it.detail || text,
      due: it.due || "",
      source: "ai",
      tags: normalizeTags([
        ...normalizeTags(it.tags),
        ...healthTagsForText(title, it.brief || ""),
      ]),
      autoHealth: false,
    }));
  }
  if (items.length === 0) throw new Error("没有解析出事项");
  return { reply, items };
}

type AssessmentResult = {
  summary: string;
  highlights: string[];
  suggestions: string[];
};

function sanitizeAssessmentItems(raw: unknown): LegacyItem[] {
  if (!Array.isArray(raw)) return [];
  const items: LegacyItem[] = [];
  raw.slice(0, 200).forEach((entry, index) => {
    if (!entry || typeof entry !== "object") return;
    const record = entry as Record<string, unknown>;
    const title = String(record.title ?? "").replace(/\s+/g, " ").trim();
    if (!title) return;
    const kind = record.kind === "note" ? "note" : "todo";
    items.push({
      id: String(record.id ?? `assessment-item-${index}`).slice(0, 120),
      title: title.slice(0, 120),
      brief: String(record.brief ?? "").trim().slice(0, 160),
      detail: String(record.detail ?? "").trim().slice(0, 3000),
      due: normalizeDue(record.due),
      done: Boolean(record.done),
      done_at: "",
      created: String(record.created ?? ""),
      source: "assessment-context",
      kind,
      tags: normalizeTags(record.tags),
      bucket: kind === "note" ? undefined : normalizeBucket(record.bucket) ?? "now",
    });
  });
  return items;
}

function assessmentMessages(
  scope: "overview" | "board",
  board: "todo" | "note",
  items: LegacyItem[],
): Array<{ role: string; content: string }> {
  const scopeLabel = scope === "overview" ? "记事本总览（全部待办和记录）" : board === "note" ? "当前记录标签" : "当前待办标签";
  const focusRule = scope === "overview"
    ? "请统筹整体情况、当前重点、潜在风险和优先行动。"
    : board === "note"
      ? "记录评估侧重近期主题、反复出现的问题，以及可以转化成待办的行动；不要把记录直接改写成待办。"
      : "待办评估侧重紧急程度、逾期、时间冲突、依赖和下一步可执行动作。";
  const serialized = items.map((item) => {
    const type = item.kind === "note" ? "记录" : "待办";
    const status = item.kind === "todo" ? (item.done ? "已完成" : item.bucket === "waiting" ? "等待中" : "马上做") : (item.done ? "已归档/完成" : "记录");
    return [
      `- [${type}/${status}] ${item.title}`,
      item.brief ? `简介：${item.brief}` : "",
      item.detail ? `详情：${item.detail.slice(0, 700)}` : "",
      item.due ? `时间：${item.due}` : "",
      item.tags?.length ? `标签：${item.tags.join("、")}` : "",
    ].filter(Boolean).join("\n");
  }).join("\n");

  const system = [
    "你是记事本事项复盘助手，只根据用户给出的已有待办和记录分析，不编造不存在的时间、金额、状态、依赖或事项。",
    focusRule,
    "输出简短中文，必须只输出一个 JSON 对象，不要 Markdown：",
    '{"summary":"120字以内整体总结","highlights":["重点关注，最多4条"],"suggestions":["具体可执行建议，最多3条"]}',
    "建议必须具体、可执行且与输入相关；没有足够信息时减少条目，不要写空泛鸡汤。",
    "评估结果仅供参考，不得要求系统自动新增、修改、删除或完成原事项。",
  ].join("");
  return [
    { role: "system", content: system },
    { role: "user", content: `数据范围：${scopeLabel}\n事项数量：${items.length}\n现有事项：\n${serialized.slice(0, 16000)}` },
  ];
}

function normalizeAssessment(content: string): AssessmentResult {
  const data = extractJson(content);
  const summary = String(data.summary ?? data.overview ?? "").replace(/\s+/g, " ").trim();
  if (!summary) throw new Error("评估结果缺少 summary");
  const list = (value: unknown, max: number, maxLength: number): string[] => {
    if (!Array.isArray(value)) return [];
    return value
      .map(entry => String(entry ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength))
      .filter(Boolean)
      .slice(0, max);
  };
  const highlights = list(data.highlights ?? data.focus ?? data.keyPoints, 4, 260);
  const suggestions = list(data.suggestions ?? data.actions ?? data.advice, 3, 320);
  if (suggestions.length === 0) throw new Error("评估结果缺少建议");
  return { summary: summary.slice(0, 900), highlights, suggestions };
}

function noteTitleMessages(text: string): Array<{ role: string; content: string }> {
  const system = [
    "你是记录标题整理助手。用户会给你一段手动输入或语音转写原文，可能包含口语、停顿词或重复。",
    "请生成一个概括性中文标题：8~20 个字，名词性短语或简短陈述句，能概括记录主题；涉及健康、就医、用药、体检、运动、饮食等时保留关键健康信息。",
    "不要把它拆成待办事项，不要添加原文没有的结论，不要输出 Markdown。",
    '只输出 JSON：{"title":"概括标题"}。',
  ].join("");
  return [
    { role: "system", content: system },
    { role: "user", content: text.slice(0, 4000) },
  ];
}

const PROJECT_STATUS_ALIASES: Record<string, ModuleStatus> = {
  "待启动": "todo",
  "未开始": "todo",
  "待处理": "todo",
  "todo": "todo",
  "pending": "todo",
  "开发中": "developing",
  "进行中": "developing",
  "研发中": "developing",
  "developing": "developing",
  "doing": "developing",
  "in_progress": "developing",
  "测试中": "testing",
  "验收中": "testing",
  "testing": "testing",
  "test": "testing",
  "已完成": "done",
  "完成": "done",
  "已上线": "done",
  "done": "done",
  "completed": "done",
  "暂停": "paused",
  "已暂停": "paused",
  "阻塞": "paused",
  "paused": "paused",
  "blocked": "paused",
};

function projectString(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function clampProjectProgress(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function defaultProgressForStatus(status: ModuleStatus): number {
  if (status === "done") return 100;
  if (status === "testing") return 75;
  if (status === "developing") return 35;
  if (status === "paused") return 20;
  return 0;
}

function normalizeProjectStatus(value: unknown, progress?: number): ModuleStatus {
  const raw = projectString(value, 40).toLowerCase();
  if (raw && PROJECT_STATUS_ALIASES[raw]) return PROJECT_STATUS_ALIASES[raw];
  if (typeof progress === "number" && progress >= 100) return "done";
  if (/完成|上线|验收通过|结束|done|complete/.test(raw)) return "done";
  if (/测试|验收|test|qa/.test(raw)) return "testing";
  if (/暂停|阻塞|搁置|pause|block/.test(raw)) return "paused";
  if (/开发|进行|研发|做|develop|doing|wip/.test(raw)) return "developing";
  return "todo";
}

function inferProjectTextStatus(text: string): ModuleStatus {
  if (/已完成|完成了|上线|验收通过|结束|搞定/.test(text)) return "done";
  if (/测试中|正在测试|验收中|提测/.test(text)) return "testing";
  if (/暂停|阻塞|卡住|搁置/.test(text)) return "paused";
  if (/开发中|正在做|进行中|研发中|开始做/.test(text)) return "developing";
  return "todo";
}

function extractPercent(text: string): number | undefined {
  const match = text.match(/(\d{1,3})\s*(?:%|％|百分比|进度)/);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined;
}

function localProjectName(text: string): string {
  const first = text.split(/[。！？!?；;\n]/)[0] || text;
  const cleaned = first
    .replace(/^(帮我|给我|麻烦|请)?\s*(新增|创建|录入|添加|建一个|建立)?\s*(一个)?\s*(项目|任务|看板条目)?[:：]?\s*/, "")
    .trim();
  return Array.from(cleaned).slice(0, 30).join("") || "语音录入项目";
}

function localModuleName(text: string): string {
  const first = text.split(/[。！？!?；;\n]/)[0] || text;
  const cleaned = first
    .replace(/^(帮我|给我|麻烦|请)?\s*(新增|创建|录入|添加|建一个|建立)?\s*(一个)?\s*(模块|条目|子任务|任务)?[:：]?\s*/, "")
    .trim();
  return Array.from(cleaned).slice(0, 30).join("") || "语音录入模块";
}

function normalizeProjectModule(raw: unknown, index: number): ProjectDraft["modules"][number] {
  const obj = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const numericProgress = Number(obj.progress ?? obj.percent ?? obj.completion ?? obj.progressPercent);
  const hasNumericProgress = Number.isFinite(numericProgress);
  const status = normalizeProjectStatus(obj.status ?? obj.state ?? obj.stage, hasNumericProgress ? numericProgress : undefined);
  let progress = hasNumericProgress
    ? clampProjectProgress(numericProgress, defaultProgressForStatus(status))
    : defaultProgressForStatus(status);
  if (status === "done") progress = 100;
  const finalStatus = progress >= 100 ? "done" : status;

  const rawName = projectString(obj.name ?? obj.moduleName ?? obj.title, 500) || `模块 ${index + 1}`;
  const rawDescription = projectString(obj.description ?? obj.desc ?? obj.detail ?? obj.summary, 5000);
  // 看板约定标题不超过 10 个字：AI 或兜底规则给的长标题统一收进详情。
  const { name, description } = splitModuleTitleAndDetail(rawName, rawDescription);

  return {
    name,
    description,
    status: finalStatus,
    progress,
    remark: projectString(obj.remark ?? obj.note ?? obj.notes ?? obj.comment, 5000),
  };
}

function localProjectDraft(text: string): ProjectDraft {
  const status = inferProjectTextStatus(text);
  const progress = extractPercent(text) ?? defaultProgressForStatus(status);
  return {
    projectName: localProjectName(text),
    description: projectString(text, 2000),
    modules: [{
      name: "整体进展",
      description: projectString(text, 2000),
      status: progress >= 100 ? "done" : status,
      progress,
      remark: "本地规则根据口述生成，可在确认弹窗中修改。",
    }],
  };
}

// ===== 模块级语音录入：把一句口述解析成单个模块草稿 =====

function normalizeModuleDraft(raw: unknown, transcript: string): ProjectModuleDraft {
  const obj = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  // 有些模型可能返回 {module:{...}} 或 {moduleDraft:{...}}，先解包一层
  const inner = (obj.module && typeof obj.module === "object"
    ? obj.module
    : obj.moduleDraft && typeof obj.moduleDraft === "object"
      ? obj.moduleDraft
      : obj) as Record<string, unknown>;

  const numericProgress = Number(inner.progress ?? inner.percent ?? inner.completion ?? inner.progressPercent);
  const hasNumericProgress = Number.isFinite(numericProgress);
  const status = normalizeProjectStatus(inner.status ?? inner.state ?? inner.stage, hasNumericProgress ? numericProgress : undefined);
  let progress = hasNumericProgress
    ? clampProjectProgress(numericProgress, defaultProgressForStatus(status))
    : defaultProgressForStatus(status);
  if (status === "done") progress = 100;

  const rawName = projectString(inner.name ?? inner.moduleName ?? inner.title, 500) || localModuleName(transcript);
  const rawDescription = projectString(inner.description ?? inner.desc ?? inner.detail ?? inner.summary, 5000);
  const { name, description } = splitModuleTitleAndDetail(rawName, rawDescription);

  const draft = {
    name,
    description,
    status: progress >= 100 ? "done" : status,
    progress,
    remark: projectString(inner.remark ?? inner.note ?? inner.notes ?? inner.comment, 5000),
  };
  return projectModuleDraftSchema.parse(draft);
}

async function parseModuleDraft(
  cfg: LegacyConfig,
  text: string,
): Promise<{ reply: string; moduleDraft: ProjectModuleDraft; mode: "ai" | "local"; notice: string }> {
  if (cfg.ai_enabled === false || !cfg.api_key.trim()) {
    throw Object.assign(new Error("模块草稿模型未启用或未配置 API Key，请在「模型与 API」中完成配置；未使用其他模型或本地结果兜底。"), { status: 503 });
  }

  const system = [
    "你是项目进度看板的模块录入助手。把用户口述的一个模块（子任务）整理成结构化模块条目。",
    "只输出一个 JSON 对象，不要 Markdown、代码块或解释：",
    '{"name":"模块名称","description":"详情","status":"todo|developing|testing|done|paused","progress":0,"remark":"风险、依赖、备注"}',
    "规则：",
    "1. status 只能使用这五个英文枚举；提到完成、上线、验收通过时用 done 且 progress=100；测试/验收中用 testing；开发/进行中用 developing；暂停/阻塞用 paused；未开始用 todo。",
    "2. progress 是 0-100 整数；仅当口述明确给出百分比时才采用，否则按状态给合理估计，不要编造精确业务数字。",
    "3. 只生成一个模块；不要把它拆成多个模块，也不要生成项目名称。",
    "4. name 是不超过 10 个字的短标题；口述中的背景、做法、细节全部整理进 description，不要丢失关键信息。",
    "5. description 只整理用户口述里已有的内容，做语句通顺和条理化即可；不得添加原文没有的背景、结论、数据或计划。",
    "6. remark 保留口述中提到的时间点、风险、依赖、负责人等信息；没有提到就输出空字符串，不要编造。",
  ].join("\n");

  try {
    const content = await chatCompletion(cfg, [
      { role: "system", content: system },
      { role: "user", content: text.slice(0, 4000) },
    ]);
    const data = extractJson(content);
    const moduleDraft = normalizeModuleDraft(data, text);
    return {
      reply: `已整理出模块「${moduleDraft.name}」，请确认或修改后保存。`,
      moduleDraft,
      mode: "ai",
      notice: "",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw Object.assign(new Error(`模块草稿模型调用失败：${message}；未使用其他模型或本地结果兜底。`), { status: 502 });
  }
}

function normalizeProjectDraft(raw: unknown, transcript: string): ProjectDraft {
  const wrapper = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const obj = wrapper.project && typeof wrapper.project === "object"
    ? wrapper.project as Record<string, unknown>
    : wrapper;
  const rawModules = Array.isArray(obj.modules)
    ? obj.modules
    : Array.isArray(obj.items)
      ? obj.items
      : Array.isArray(obj.tasks)
        ? obj.tasks
        : [];
  const modules = rawModules.slice(0, 20).map((item, index) => normalizeProjectModule(item, index));
  if (modules.length === 0) modules.push(localProjectDraft(transcript).modules[0]);

  const draft = {
    projectName: projectString(obj.projectName ?? obj.name ?? obj.title, 120) || localProjectName(transcript),
    description: projectString(obj.description ?? obj.desc ?? obj.summary ?? obj.background, 2000) || projectString(transcript, 2000),
    modules,
  };
  return projectDraftSchema.parse(draft);
}

async function parseProjectDraft(
  cfg: LegacyConfig,
  text: string,
): Promise<{ reply: string; projectDraft: ProjectDraft; mode: "ai" | "local"; notice: string }> {
  if (cfg.ai_enabled === false || !cfg.api_key.trim()) {
    throw Object.assign(new Error("项目草稿模型未启用或未配置 API Key，请在「模型与 API」中完成配置；未使用其他模型或本地结果兜底。"), { status: 503 });
  }

  const system = [
    "你是项目进度看板的结构化录入助手。把用户口述的一段项目进展整理成结构化项目条目。",
    "只输出一个 JSON 对象，不要 Markdown、代码块或解释：",
    '{"projectName":"项目名称","description":"一句话项目描述","modules":[{"name":"模块名称","description":"详情","status":"todo|developing|testing|done|paused","progress":0,"remark":"风险、依赖、备注"}]}',
    "规则：",
    "1. 状态只能使用这五个英文枚举；提到完成、上线、验收通过时用 done 且 progress=100；测试/验收中用 testing；开发/进行中用 developing；暂停/阻塞用 paused；未开始用 todo。",
    "2. progress 是 0-100 整数；仅当口述明确给出百分比时才采用，否则按状态给合理估计，不要编造精确业务数字。",
    "3. 若整段只描述一个项目或一件事，生成一个模块即可，模块名可写“整体进展”。",
    "4. 每个模块的 name 是不超过 10 个字的短标题；口述中的背景、做法、细节全部整理进该模块的 description，不要丢失关键信息。",
    "5. description 只整理用户口述里已有的内容，做语句通顺和条理化即可；不得添加原文没有的背景、结论、数据或计划。",
    "6. remark 保留口述中提到的时间点、风险、依赖、负责人等信息；没有提到就输出空字符串，不要编造。",
    "7. 项目名称简洁明确，描述不超过 200 字。",
  ].join("\n");

  try {
    const content = await chatCompletion(cfg, [
      { role: "system", content: system },
      { role: "user", content: text.slice(0, 5000) },
    ]);
    const data = extractJson(content);
    const draft = normalizeProjectDraft(data, text);
    return {
      reply: `已整理出项目「${draft.projectName}」，请确认或修改后保存。`,
      projectDraft: draft,
      mode: "ai",
      notice: "",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw Object.assign(new Error(`项目草稿模型调用失败：${message}；未使用其他模型或本地结果兜底。`), { status: 502 });
  }
}

const AUDIO_EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

const FUNASR_DEFAULT_BASE_URL = "http://127.0.0.1:8000/v1";
const FUNASR_MODEL = "sensevoice";
const SILICONFLOW_DEFAULT_BASE_URL = "https://api.siliconflow.cn/v1";
const SILICONFLOW_DEFAULT_MODEL = "FunAudioLLM/SenseVoiceSmall";

function normalizeSttProvider(value: unknown): SttProvider {
  return value === "funasr-local" ? "funasr-local" : "siliconflow";
}

function resolveSttTarget(cfg: LegacyConfig): {
  provider: SttProvider;
  base: string;
  model: string;
  key: string;
  sendAuthorization: boolean;
} {
  const provider = normalizeSttProvider(cfg.stt_provider ?? process.env.NOTEPAD_STT_PROVIDER);
  if (provider === "funasr-local") {
    const base = (
      process.env.NOTEPAD_STT_BASE_URL?.trim() ||
      cfg.stt_base_url.trim() ||
      FUNASR_DEFAULT_BASE_URL
    ).replace(/\/+$/, "");
    const key = cfg.stt_api_key.trim() || process.env.NOTEPAD_STT_API_KEY?.trim() || "";
    return { provider, base, model: FUNASR_MODEL, key, sendAuthorization: Boolean(key) };
  }

  const key = cfg.stt_api_key.trim() || cfg.api_key.trim();
  const base = (
    process.env.NOTEPAD_STT_BASE_URL?.trim() ||
    cfg.stt_base_url.trim() ||
    cfg.base_url.trim() ||
    SILICONFLOW_DEFAULT_BASE_URL
  ).replace(/\/+$/, "");
  const model = cfg.stt_model.trim() || SILICONFLOW_DEFAULT_MODEL;
  return { provider, base, model, key, sendAuthorization: Boolean(key) };
}

/** SenseVoice/FunASR 会把语种、情绪、事件等富文本标记放在识别文本里，交给业务前清掉。 */
export function cleanTranscriptText(input: unknown): string {
  return String(input ?? "")
    .replace(/<\|[^>|]*\|>/g, " ")
    .replace(/\[(?:LANG|EMOTION|EVENT|LAUGHTER|APPLAUSE|MUSIC|NOISE|Speech|BGM)[^\]]*\]/gi, " ")
    .replace(/(?:^|\s)(?:zh|en|yue|ja|ko)(?=\s|$)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function transcribeAudio(cfg: LegacyConfig, data: Uint8Array, mimeInput: unknown): Promise<{ text: string; model: string; provider: SttProvider }> {
  const target = resolveSttTarget(cfg);
  if (target.provider === "siliconflow" && !target.key) {
    throw new Error("还没有配置硅基流动转写 API Key；可在设置中填写，或手动切换到 funasr-local。");
  }
  if (!target.base) throw new Error("没有可用的语音转写 Base URL");

  const mime = (String(mimeInput || "audio/webm").split(";")[0] || "audio/webm").trim().toLowerCase();
  const ext = AUDIO_EXT[mime] || "webm";
  const url = target.base + "/audio/transcriptions";

  async function call(
    fields: Record<string, string>,
    audioBytes: Uint8Array = data,
    contentType: string = mime,
    extension: string = ext,
  ): Promise<Response> {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const bytes = new ArrayBuffer(audioBytes.byteLength);
    new Uint8Array(bytes).set(audioBytes);
    form.append("file", new Blob([bytes], { type: contentType || "audio/webm" }), `audio.${extension}`);
    const headers = new Headers();
    if (target.sendAuthorization && target.key) headers.set("Authorization", `Bearer ${target.key}`);
    return fetch(url, {
      method: "POST",
      headers,
      body: form,
      signal: AbortSignal.timeout(Math.max(5, Number(cfg.timeout) || 30) * 1000),
    });
  }

  let res: Response;
  let transcodedToWav = false;
  try {
    const initialFields: Record<string, string> = {
      model: target.model,
      response_format: "json",
    };
    if (target.provider === "siliconflow") initialFields.language = "zh";
    res = await call(initialFields);
    // 有些服务商（硅基流动等）只认 model，多传字段会 400：退回最小参数再试一次
    if (res.status === 400) res = await call({ model: target.model, response_format: "json" });
  } catch (error) {
    if (target.provider === "funasr-local") {
      throw new Error(`本地 FunASR 服务不可用或超时（${error instanceof Error ? error.message : String(error)}）；未自动切换到硅基流动，请检查服务或手动切回云端。`);
    }
    throw new Error(`语音转写网络不通：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!res.ok) {
    let detail = (await res.text().catch(() => "")).slice(0, 300);
    if (
      target.provider === "funasr-local"
      && !transcodedToWav
      && shouldTranscodeForFunasr(res.status, detail)
    ) {
      try {
        const wav = await transcodeAudioToWav16k(data, ext);
        transcodedToWav = true;
        res = await call(
          { model: target.model, response_format: "json" },
          wav,
          "audio/wav",
          "wav",
        );
      } catch (transcodeError) {
        throw new Error(
          `本地音频无法解码且 FFmpeg 转码失败：${transcodeError instanceof Error ? transcodeError.message : String(transcodeError)}；未上传云端。`,
        );
      }
      if (!res.ok) {
        detail = (await res.text().catch(() => "")).slice(0, 300);
        throw new Error(`本地 FunASR 转码后仍返回 ${res.status}：${detail || "请检查音频内容与服务"}；未自动上传云端。`);
      }
      const retryPayload = (await res.json().catch(() => null)) as { text?: string } | null;
      const retryText = cleanTranscriptText(retryPayload?.text);
      if (!retryText) {
        throw new Error("FunASR 转码重试后仍未识别出有效文本；未伪造识别结果。");
      }
      return { text: retryText, model: target.model, provider: target.provider };
    }
    if (target.provider === "funasr-local") {
      throw new Error(`本地 FunASR 返回 ${res.status}：${detail || "请检查音频格式、模型 sensevoice 与 /v1/audio/transcriptions 契约"}；未自动上传云端。`);
    }
    if (res.status === 401) throw new Error("转写 Key 无效或没有权限（401）");
    if (res.status === 404) {
      throw new Error(
        "这家服务商没有 /audio/transcriptions 接口（404）。你要么换一家做转写，" +
        "要么在设置里给「语音 Base URL / 语音模型 / 语音 Key」单独填一套支持转写的。" +
        "国内能直接用的：硅基流动 https://api.siliconflow.cn/v1 + 模型 " +
        "FunAudioLLM/SenseVoiceSmall；火山方舟 https://ark.cn-beijing.volces.com/api/v3",
      );
    }
    throw new Error(`接口返回 ${res.status}：${detail || "未知原因"}`);
  }
  const obj = (await res.json().catch(() => null)) as { text?: string } | null;
  const text = cleanTranscriptText(obj?.text);
  if (!text) {
    throw new Error(target.provider === "funasr-local"
      ? "FunASR 未识别出有效文本（空音频、无语音或标记被清理后为空）；未伪造识别结果。"
      : "没识别出内容（可能太短或太吵）");
  }
  return { text, model: target.model, provider: target.provider };
}

/* ---------- 轻量限流：AI / STT 走真实付费接口，防止公开预览页被刷 ---------- */

const buckets = new Map<string, { count: number; reset: number }>();
function allowRequest(key: string, limit: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) {
    buckets.set(key, { count: 1, reset: now + 60_000 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}
function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/* ---------- 路由 ---------- */

notepadLegacyRoutes.get("/state", async (c) => {
  const state = await withNotepadLock(loadState);
  return c.json({ items: state.items, config: publicConfig(state.config), server_time: nowMinute() });
});

notepadLegacyRoutes.post("/items", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const title = String(body.title || "").trim();
  if (!title) return c.json({ error: "标题不能为空" }, 400);
  const requestedSource = String(body.source || "manual").trim();
  const source = ["manual", "voice", "ai", "local", "import"].includes(requestedSource)
    ? requestedSource
    : "manual";
  const clientId = String(body.client_id || body.clientId || "").trim().slice(0, 160);
  const item = buildItem({
    title,
    brief: body.brief || "",
    detail: body.detail || "",
    due: body.due || "",
    source,
    kind: body.kind || "todo",
    tags: body.tags,
    autoHealth: !("tags" in body),
    bucket: body.bucket,
  });
  if (clientId) item.client_id = clientId;
  const created = await withNotepadLock(async () => {
    const state = await loadState();
    if (clientId) {
      const existing = state.items.find((it) => it.client_id === clientId);
      if (existing) return { item: existing, duplicate: true };
    }
    if (item.kind === "todo") {
      // 新待办插到最前，落在「马上做」组顶部；记录仍追加到末尾。
      state.items.unshift(item);
    } else {
      state.items.push(item);
    }
    await saveState(state);
    return { item, duplicate: false };
  });
  return c.json(created);
});

notepadLegacyRoutes.post("/items/clear-done", async (c) => {
  const removed = await withNotepadLock(async () => {
    const state = await loadState();
    // 只清已完成的待办；记录（note）完成后仍保留，避免误删用户留档。
    const isCleared = (it: (typeof state.items)[number]) => it.done && it.kind !== "note";
    const done = state.items.filter(isCleared).length;
    state.items = state.items.filter((it) => !isCleared(it));
    await saveState(state);
    return done;
  });
  return c.json({ removed });
});

/**
 * 拖拽落位：前端把「马上做 / 等待」两个组的全部未完成待办按当前顺序回传，
 * 每项带最新 bucket。服务端更新分组并按回传顺序重排，其余项（已完成、记录）
 * 保持原有相对顺序跟在后面。
 */
notepadLegacyRoutes.post("/items/order", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  if (!Array.isArray(body.order)) return c.json({ error: "order 不是数组" }, 400);
  const result = await withNotepadLock(async () => {
    const state = await loadState();
    const byId = new Map(state.items.map((it) => [it.id, it]));
    const moved: LegacyItem[] = [];
    for (const entry of (body.order as unknown[]).slice(0, 1000)) {
      if (!entry || typeof entry !== "object") continue;
      const raw = entry as Record<string, unknown>;
      const id = String(raw.id || "").trim();
      const item = byId.get(id);
      if (!item || item.kind !== "todo" || item.done) continue;
      item.bucket = normalizeBucket(raw.bucket) ?? "now";
      moved.push(item);
    }
    if (moved.length > 0) {
      const movedIds = new Set(moved.map((it) => it.id));
      const rest = state.items.filter((it) => !movedIds.has(it.id));
      state.items = [...moved, ...rest];
      await saveState(state);
    }
    return { items: state.items };
  });
  return c.json(result);
});

/**
 * 旧版（React 重写版）数据找回：旧版把事项存在浏览器 localStorage，换原版嵌入后
 * 那些记录不会自动出现。工作台外壳在挂载记事本前调用这里，把旧数据按原字段导入；
 * 按 id 去重，重复执行安全。此端点是新增能力，不影响原版页面协议。
 */
notepadLegacyRoutes.post("/items/import", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  if (!Array.isArray(body.items)) return c.json({ error: "items 不是数组" }, 400);
  const result = await withNotepadLock(async () => {
    const state = await loadState();
    const existing = new Set(state.items.map((it) => it.id));
    let imported = 0;
    let skipped = 0;
    let skippedPresets = 0;
    for (const entry of (body.items as unknown[]).slice(0, 500)) {
      if (!entry || typeof entry !== "object") continue;
      const raw = entry as Record<string, unknown>;
      const title = String(raw.title || "").replace(/\s+/g, " ").trim();
      if (!title) continue;
      if (isPresetRecommendationContent(title, raw.brief, raw.detail)) {
        skippedPresets += 1;
        continue;
      }
      const id = String(raw.id || "").trim() || makeId();
      if (existing.has(id)) {
        skipped += 1;
        continue;
      }
      const created = String(raw.created || "").trim();
      state.items.push({
        id,
        title: title.slice(0, 60),
        brief: String(raw.brief || "").trim().slice(0, 120),
        detail: String(raw.detail || "").trim().slice(0, 3000),
        due: normalizeDue(raw.due),
        done: Boolean(raw.done),
        done_at: String(raw.done_at || ""),
        created: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(created) ? created : nowMinute(),
        source: ["manual", "voice", "ai", "local", "import"].includes(String(raw.source)) ? String(raw.source) : "manual",
        kind: raw.kind === "note" ? "note" : "todo",
        tags: normalizeTags(raw.tags),
        bucket: raw.kind === "note" ? undefined : normalizeBucket(raw.bucket) ?? "now",
      });
      existing.add(id);
      imported += 1;
    }
    if (imported > 0) await saveState(state);
    return { imported, skipped, skipped_presets: skippedPresets, skippedPresets };
  });
  return c.json(result);
});

notepadLegacyRoutes.patch("/items/:id", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const id = c.req.param("id");
  const updated = await withNotepadLock(async () => {
    const state = await loadState();
    const item = state.items.find((it) => it.id === id);
    if (!item) return null;
    if ("title" in body) {
      const title = String(body.title ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      if (title) item.title = title;
    }
    if ("brief" in body) item.brief = String(body.brief ?? "").trim().slice(0, 120);
    if ("detail" in body) item.detail = String(body.detail ?? "").trim().slice(0, 3000);
    if ("due" in body) item.due = normalizeDue(body.due);
    if ("tags" in body) item.tags = normalizeTags(body.tags);
    if ("bucket" in body) {
      const bucket = normalizeBucket(body.bucket);
      if (bucket) item.bucket = bucket;
    }
    if ("done" in body) {
      item.done = Boolean(body.done);
      item.done_at = item.done ? nowMinute() : "";
      // 取消完成回到待办时，默认回到「马上做」（除非本次请求同时指定了分组）。
      if (!item.done) item.bucket = normalizeBucket(body.bucket) ?? "now";
    }
    await saveState(state);
    return item;
  });
  if (!updated) return c.json({ error: "事项不存在" }, 404);
  return c.json({ item: updated });
});

notepadLegacyRoutes.delete("/items/:id", async (c) => {
  const id = c.req.param("id");
  const changed = await withNotepadLock(async () => {
    const state = await loadState();
    const before = state.items.length;
    state.items = state.items.filter((it) => it.id !== id);
    if (state.items.length === before) return false;
    await saveState(state);
    return true;
  });
  if (!changed) return c.json({ error: "事项不存在" }, 404);
  return c.json({ ok: true });
});

notepadLegacyRoutes.post("/ai", async (c) => {
  if (!allowRequest(`legacy-ai:${clientIp(c)}`, 12)) {
    return c.json({ error: "操作太频繁了，歇一分钟再试" }, 429);
  }
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const text = String(body.text || "").trim();
  const scene = String(body.scene || body.sceneType || body.kind || "notepad").trim();
  const isProjectScene = scene === "progress-project" || scene === "project";
  const isModuleScene = scene === "progress-module" || scene === "module";
  if (!text) return c.json({ error: "要先说点什么" }, 400);
  if (text.length > (isProjectScene || isModuleScene ? 6000 : 2000)) {
    return c.json({ error: isProjectScene || isModuleScene ? "描述太长了，控制在 6000 字以内" : "一句话太长了，分几段说吧" }, 400);
  }

  await loadModelSettings().catch(() => undefined);

  // 项目与模块分别使用自己的功能配置；失败不写草稿、不写待办。
  if (isProjectScene) {
    try {
      const state = await loadState();
      const result = await parseProjectDraft(configForFeature("progress-project", state.config), text);
      return c.json(result);
    } catch (error) {
      const failure = routeFailure(error);
      return c.json({ error: failure.message }, failure.status as 502);
    }
  }

  if (isModuleScene) {
    try {
      const state = await loadState();
      const result = await parseModuleDraft(configForFeature("progress-module", state.config), text);
      return c.json(result);
    } catch (error) {
      const failure = routeFailure(error);
      return c.json({ error: failure.message }, failure.status as 502);
    }
  }

  try {
    const result = await withNotepadLock(async () => {
      const state = await loadState();
      const cfg = configForFeature("notepad-todo", state.config);
      if (cfg.ai_enabled === false) {
        throw Object.assign(new Error("记事转待办的大模型解析已关闭，请在「模型与 API」中启用配置。"), { status: 503 });
      }
      const parsed = await aiParse(cfg, text).catch(error => {
        if (error instanceof Error && error.message === "NO_KEY") {
          throw Object.assign(new Error("记事转待办尚未配置 API Key，请在「模型与 API」中填写。"), { status: 503 });
        }
        throw error;
      });
      const items = parsed.items;
      // 保留 PR #22：AI 新待办进入「马上做」组顶部，buildItem 默认 bucket="now"。
      state.items.unshift(...items);
      await saveState(state);
      return { reply: parsed.reply, items, mode: "ai", notice: "" };
    });
    return c.json(result);
  } catch (error) {
    const failure = routeFailure(error);
    return c.json({ error: `记事转待办失败：${failure.message}；未使用其他模型或本地结果兜底。` }, failure.status as 502);
  }
});

notepadLegacyRoutes.post("/ai/record-title", async (c) => {
  if (!allowRequest(`legacy-ai-title:${clientIp(c)}`, 20)) {
    return c.json({ error: "操作太频繁了，歇一分钟再试" }, 429);
  }
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);

  // 前端会同时给最终文本 text/content 与原始 transcript；优先使用用户确认/编辑后的最终文本。
  const text = String(body.text || body.content || body.transcript || "").trim();
  if (!text) return c.json({ error: "转写内容为空，无法生成标题" }, 400);
  if (text.length > 5000) return c.json({ error: "转写内容太长了" }, 400);

  await loadModelSettings().catch(() => undefined);
  const baseConfig = await withNotepadLock(async () => (await loadState()).config);
  const config = configForFeature("notepad-record-title", baseConfig);
  if (config.ai_enabled === false || !config.api_key.trim()) {
    return c.json({ error: "记录标题模型未启用或未配置 API Key，请在「模型与 API」中完成配置；未生成本地兜底标题。" }, 503);
  }

  try {
    const system = [
      "你是语音记录的标题整理助手。用户会给你一段语音转写原文，可能包含口语、停顿词或重复。",
      "请生成一个概括性中文标题：8~20 个字，名词性短语或简短陈述句，能概括记录主题；",
      "如果涉及健康、就医、用药、体检、运动、饮食等，标题保留关键健康信息。",
      "不要把它拆成待办事项，不要添加原文没有的结论，不要输出 Markdown。",
      "只输出 JSON：{\"title\":\"概括标题\"}。",
    ].join("");
    const content = await chatCompletion(config, [
      { role: "system", content: system },
      { role: "user", content: text.slice(0, 4000) },
    ]);

    let title = "";
    try {
      const data = extractJson(content);
      title = String(data.title || data.name || "").trim();
    } catch {
      title = content
        .replace(/```json|```/g, "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean) || "";
    }
    title = title
      .replace(/^["'“”]+|["'“”]+$/g, "")
      .replace(/^(标题|记录标题)\s*[:：]\s*/, "")
      .replace(/[。！？!?；;\s]+$/, "")
      .slice(0, 60)
      .trim();

    if (!title) return c.json({ error: "当前模型没有返回有效标题；未生成本地兜底标题。" }, 502);
    return c.json({ title, source: "ai", mode: "ai", notice: "" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return c.json({ error: `记录标题模型调用失败：${message}；未使用其他模型或本地结果兜底。` }, 502);
  }
});

const structureHandler = async (c: Context) => {
  if (!allowRequest(`legacy-structure:${clientIp(c)}`, 16)) {
    return c.json({ error: "操作太频繁了，歇一分钟再试" }, 429);
  }
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);

  const text = String(body.text ?? body.content ?? body.transcript ?? "").trim();
  if (!text) return c.json({ error: "请先输入或转写需要整理的内容" }, 400);
  if (text.length > 5000) return c.json({ error: "内容太长了，请分段整理" }, 400);
  const requestedKind = String(body.kind ?? body.target ?? body.board ?? "todo").trim();
  const kind: "todo" | "note" = requestedKind === "note" || requestedKind === "record" ? "note" : "todo";

  await loadModelSettings().catch(() => undefined);
  const state = await withNotepadLock(loadState);

  try {
    if (kind === "note") {
      const cfg = configForFeature("notepad-record-title", state.config);
      if (cfg.ai_enabled === false || !cfg.api_key.trim()) {
        return c.json({ error: "记录标题模型未启用或未配置 API Key；原文已保留，可手动编辑标题后保存。", code: "MODEL_UNAVAILABLE" }, 503);
      }
      const content = await chatCompletion(cfg, noteTitleMessages(text));
      let title = "";
      try {
        title = String(extractJson(content).title || "").trim();
      } catch {
        title = content.replace(/```json|```/g, "").split(/\r?\n/).map(line => line.trim()).find(Boolean) || "";
      }
      title = title.replace(/^["'“”]+|["'“”]+$/g, "").replace(/^(标题|记录标题)\s*[:：]\s*/, "").replace(/[。！？!?；;\s]+$/, "").slice(0, 60).trim();
      if (!title) return c.json({ error: "模型没有返回有效标题；原文已保留，可手动补充标题。", code: "EMPTY_TITLE" }, 502);
      return c.json({
        kind,
        source: "ai",
        drafts: [{
          clientId: `draft-note-${Date.now().toString(36)}-0`,
          kind: "note" as const,
          title,
          brief: "",
          detail: text,
          due: "",
          tags: [] as string[],
        }],
      });
    }

    const cfg = configForFeature("notepad-todo", state.config);
    if (cfg.ai_enabled === false) {
      return c.json({ error: "记事转待办的大模型解析已关闭；原文已保留，可使用手动新建。", code: "AI_DISABLED" }, 503);
    }
    const parsed = await aiParse(cfg, text).catch(error => {
      if (error instanceof Error && error.message === "NO_KEY") {
        throw Object.assign(new Error("记事转待办尚未配置 API Key；原文已保留，可手动新建。"), { status: 503 });
      }
      throw error;
    });
    return c.json({
      kind,
      source: "ai",
      reply: parsed.reply,
      drafts: parsed.items.map((item, index) => ({
        clientId: `draft-todo-${Date.now().toString(36)}-${index}`,
        kind: "todo" as const,
        title: item.title,
        brief: item.brief,
        detail: item.detail,
        due: item.due,
        tags: item.tags ?? [],
      })),
    });
  } catch (error) {
    const failure = routeFailure(error);
    return c.json({
      error: `AI 结构化失败：${failure.message}；输入原文未丢失，可重试或手动新建。`,
      code: "STRUCTURE_FAILED",
    }, failure.status as 502);
  }
};

const assessmentHandler = async (c: Context) => {
  if (!allowRequest(`legacy-assessment:${clientIp(c)}`, 10)) {
    return c.json({ error: "评估生成太频繁了，歇一分钟再试" }, 429);
  }
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);

  const scope: "overview" | "board" = body.scope === "board" ? "board" : "overview";
  const board: "todo" | "note" = body.board === "note" ? "note" : "todo";
  const allItems = sanitizeAssessmentItems(body.items);
  const items = scope === "board"
    ? allItems.filter(item => board === "note" ? item.kind === "note" : item.kind !== "note")
    : allItems;

  if (items.length === 0) {
    return c.json({
      error: scope === "overview" ? "记事本还没有待办或记录，信息不足，无法生成评估。" : "当前标签下还没有事项，信息不足，无法生成评估。",
      code: "EMPTY_SCOPE",
    }, 400);
  }

  await loadModelSettings().catch(() => undefined);
  const state = await withNotepadLock(loadState);
  const cfg = configForFeature("notepad-todo", state.config);
  if (cfg.ai_enabled === false || !cfg.api_key.trim()) {
    return c.json({ error: "AI 评估需要可用的记事本模型配置；当前未配置或已停用，不会返回写死结论。", code: "MODEL_UNAVAILABLE" }, 503);
  }

  try {
    const content = await chatCompletion(cfg, assessmentMessages(scope, board, items));
    const assessment = normalizeAssessment(content);
    return c.json({
      ...assessment,
      scope,
      board: scope === "board" ? board : undefined,
      count: items.length,
      generatedAt: new Date().toISOString(),
      source: "ai",
      readOnly: true,
    });
  } catch (error) {
    const failure = routeFailure(error);
    return c.json({ error: `AI 评估生成失败：${failure.message}；原事项未被修改。`, code: "ASSESSMENT_FAILED" }, failure.status as 502);
  }
};

notepadLegacyRoutes.post("/ai/structure", structureHandler);
notepadLegacyRoutes.post("/ai/preview", structureHandler);
notepadLegacyRoutes.post("/ai/draft", structureHandler);
notepadLegacyRoutes.post("/ai/drafts", structureHandler);
notepadLegacyRoutes.post("/ai/assessment", assessmentHandler);
notepadLegacyRoutes.post("/ai/evaluate", assessmentHandler);
notepadLegacyRoutes.post("/ai/insights", assessmentHandler);
notepadLegacyRoutes.post("/ai/assess", assessmentHandler);

notepadLegacyRoutes.post("/config", async (c) => {
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const config = await withNotepadLock(async () => {
    const state = await loadState();
    const cfg = state.config;
    if ("base_url" in body) cfg.base_url = String(body.base_url || "").trim();
    if ("model" in body) cfg.model = String(body.model || "").trim();
    if (body.clear_key) cfg.api_key = "";
    const apiKey = String(body.api_key || "").trim();
    if (apiKey && !apiKey.includes("*")) cfg.api_key = apiKey;
    if ("stt_model" in body) cfg.stt_model = String(body.stt_model || "").trim();
    if ("stt_base_url" in body) cfg.stt_base_url = String(body.stt_base_url || "").trim();
    if ("stt_provider" in body) {
      cfg.stt_provider = normalizeSttProvider(body.stt_provider);
      if (cfg.stt_provider === "funasr-local") {
        if (!("stt_base_url" in body) || !cfg.stt_base_url) cfg.stt_base_url = FUNASR_DEFAULT_BASE_URL;
        if (!("stt_model" in body) || !cfg.stt_model) cfg.stt_model = FUNASR_MODEL;
      } else if (!cfg.stt_model) {
        cfg.stt_model = SILICONFLOW_DEFAULT_MODEL;
      }
    }
    if ("ai_enabled" in body) cfg.ai_enabled = Boolean(body.ai_enabled);
    if ("stt_auto_send" in body) cfg.stt_auto_send = Boolean(body.stt_auto_send);
    const sttKey = String(body.stt_api_key || "").trim();
    if (sttKey && !sttKey.includes("*")) cfg.stt_api_key = sttKey;
    await saveState(state);
    return cfg;
  });
  return c.json({ config: publicConfig(config) });
});

notepadLegacyRoutes.post("/config/test", async (c) => {
  if (!allowRequest(`legacy-test:${clientIp(c)}`, 6)) {
    return c.json({ ok: false, error: "操作太频繁了，歇一分钟再试" });
  }
  const body = await readJson(c).catch(() => ({} as Record<string, unknown>));
  const state = await withNotepadLock(loadState);
  const cfg = { ...state.config };
  if (body.base_url) cfg.base_url = String(body.base_url || "").trim();
  if (body.model) cfg.model = String(body.model || "").trim();
  const key = String(body.api_key || "").trim();
  if (key && !key.includes("*")) cfg.api_key = key;
  if (!cfg.api_key.trim()) return c.json({ ok: false, error: "还没有填 API Key" });
  try {
    const reply = await chatCompletion(cfg, [{ role: "user", content: "只回复两个字：可用" }]);
    return c.json({ ok: true, reply: reply.trim().slice(0, 60), model: cfg.model, base_url: cfg.base_url });
  } catch (error) {
    return c.json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

notepadLegacyRoutes.post(
  "/stt",
  bodyLimit({ maxSize: 34 * 1024 * 1024, onError: (c) => c.json({ error: "音频超过 25MB，分几段说吧" }, 413) }),
  async (c) => {
    if (!allowRequest(`legacy-stt:${clientIp(c)}`, 15)) {
      return c.json({ error: "操作太频繁了，歇一分钟再试" }, 429);
    }
    const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
    if ("__error" in body) return c.json({ error: body.__error }, 400);
    let audioB64 = String(body.audio_base64 || "").trim();
    if (!audioB64) return c.json({ error: "没有收到音频数据" }, 400);
    if (audioB64.slice(0, 64).includes(",")) audioB64 = audioB64.split(",", 2)[1] || "";
    let raw: Uint8Array;
    try {
      const binary = atob(audioB64);
      raw = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    } catch {
      return c.json({ error: "音频数据不是合法的 base64" }, 400);
    }
    if (raw.length < 512) return c.json({ error: "录音太短了，按住多说两句" }, 400);
    if (raw.length > 25 * 1024 * 1024) return c.json({ error: "音频超过 25MB，分几段说吧" }, 400);
    const state = await withNotepadLock(loadState);
    try {
      const result = await transcribeAudio(state.config, raw, body.mime || "audio/webm");
      return c.json({ ...result, bytes: raw.length });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 502);
    }
  },
);
