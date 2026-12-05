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
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  loadState,
  saveState,
  withNotepadLock,
  type LegacyConfig,
  type LegacyItem,
} from "../lib/notepadStore";
import { nowMinute, shanghaiNow, pad } from "../lib/notepadLocal";
import { healthTagsForText, normalizeTags } from "../lib/health";
import { isPresetRecommendationContent } from "../lib/notepadPresets";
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
  clientKey?: unknown;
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
    ...(String(input.clientKey || "").trim()
      ? { client_key: String(input.clientKey || "").trim().slice(0, 100) }
      : {}),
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
    has_stt_key: Boolean(String(cfg.stt_api_key || "").trim()),
    has_stt_local_token: Boolean(String(cfg.stt_local_token || "").trim()),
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

export type NotepadDraft = {
  title: string;
  brief: string;
  detail: string;
  due: string;
  tags: string[];
};

async function aiParseDrafts(cfg: LegacyConfig, text: string): Promise<{ reply: string; drafts: NotepadDraft[] }> {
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
  const drafts: NotepadDraft[] = [];
  for (const entry of raw.slice(0, 6)) {
    if (!entry || typeof entry !== "object") continue;
    const it = entry as Record<string, unknown>;
    const title = String(it.title || "").trim().slice(0, 60);
    if (!title) continue;
    drafts.push({
      title,
      brief: String(it.brief || "").trim().slice(0, 120),
      detail: String(it.detail || text).trim().slice(0, 3000),
      due: normalizeDue(it.due || ""),
      tags: normalizeTags([
        ...normalizeTags(it.tags),
        ...healthTagsForText(title, it.brief || ""),
      ]),
    });
  }
  if (drafts.length === 0) throw new Error("没有解析出事项");
  return { reply, drafts };
}

async function aiParse(cfg: LegacyConfig, text: string): Promise<{ reply: string; items: LegacyItem[] }> {
  const parsed = await aiParseDrafts(cfg, text);
  const items = parsed.drafts.map((draft) => buildItem({
    title: draft.title,
    brief: draft.brief,
    detail: draft.detail,
    due: draft.due,
    source: "ai",
    tags: draft.tags,
    autoHealth: false,
  }));
  return { reply: parsed.reply, items };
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

export function cleanSenseVoiceText(value: unknown): string {
  return String(value ?? "")
    .replace(/<\|[^>]*\|>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sttUrl(base: string): string {
  const normalized = base.trim().replace(/\/+$/, "");
  return normalized.endsWith("/audio/transcriptions")
    ? normalized
    : `${normalized}/audio/transcriptions`;
}

type SttProvider = "siliconflow" | "funasr-local";

export async function transcribeAudio(
  cfg: LegacyConfig,
  data: Uint8Array,
  mimeInput: unknown,
): Promise<{ text: string; model: string; provider: SttProvider }> {
  const provider: SttProvider = cfg.stt_provider === "funasr-local" ? "funasr-local" : "siliconflow";
  const key = provider === "funasr-local"
    ? String(cfg.stt_local_token || "").trim()
    : (String(cfg.stt_api_key || "").trim() || String(cfg.api_key || "").trim());
  const defaultModel = provider === "funasr-local" ? "sensevoice" : "FunAudioLLM/SenseVoiceSmall";
  const model = String(cfg.stt_model || "").trim() || defaultModel;
  const base = String(cfg.stt_base_url || "").trim() || (provider === "siliconflow" ? String(cfg.base_url || "").trim() : "");
  if (!base) {
    throw new Error(provider === "funasr-local"
      ? "本地 FunASR 转写尚未配置 Base URL，请在记事本设置中填写服务地址。"
      : "没有可用的语音转写 Base URL。");
  }
  if (provider === "funasr-local" && /siliconflow\.cn/i.test(base)) {
    throw new Error("本地 FunASR 提供方不能复用硅基流动地址；请填写自托管服务地址，失败不会上传云端。");
  }
  if (provider === "siliconflow" && !key) {
    throw new Error("还没有填语音转写 API Key，云端转写无法使用。");
  }

  const mime = (String(mimeInput || "audio/webm").split(";")[0] || "audio/webm").trim().toLowerCase();
  const ext = AUDIO_EXT[mime] || "webm";
  const url = sttUrl(base);
  const timeoutSeconds = Math.max(5, Number(cfg.timeout) || 30);

  async function call(fields: Record<string, string>): Promise<Response> {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const bytes = new ArrayBuffer(data.byteLength);
    new Uint8Array(bytes).set(data);
    form.append("file", new Blob([bytes], { type: mime || "audio/webm" }), `audio.${ext}`);
    const headers: Record<string, string> = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    return fetch(url, {
      method: "POST",
      headers,
      body: form,
      signal: AbortSignal.timeout(timeoutSeconds * 1000),
    });
  }

  const fields: Record<string, string> = provider === "funasr-local"
    ? { model, response_format: "verbose_json" }
    : { model, language: "zh", response_format: "json" };

  let res: Response;
  try {
    res = await call(fields);
    // 兼容只接受最小参数的服务；始终停留在当前提供方，不做云端/本地切换。
    if (res.status === 400 && provider === "funasr-local") {
      res = await call({ model, response_format: "json" });
    } else if (res.status === 400 && provider === "siliconflow") {
      res = await call({ model });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/timeout|aborted/i.test(message) || (error as { name?: string })?.name === "TimeoutError") {
      throw new Error(provider === "funasr-local"
        ? `本地 FunASR 转写超时（${timeoutSeconds} 秒），未上传云端，请重试或手动切回云端。`
        : `云端语音转写超时（${timeoutSeconds} 秒），请重试。`);
    }
    throw new Error(provider === "funasr-local"
      ? `本地 FunASR 服务连接失败：${message}；未上传云端，请检查服务地址或手动切回云端。`
      : `语音转写网络失败：${message}`);
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    if (provider === "funasr-local") {
      if (res.status === 401 || res.status === 403) {
        throw new Error("本地 FunASR 反向代理鉴权失败，请检查独立访问令牌；音频未上传云端。");
      }
      if (res.status === 404) {
        throw new Error("本地 FunASR 服务没有 /v1/audio/transcriptions 接口（404）；请检查服务版本与 Base URL。");
      }
      if (res.status === 413) throw new Error("音频超过本地 FunASR 服务限制，请缩短录音后重试。");
      if (res.status >= 500) {
        throw new Error(`本地 FunASR 服务暂时不可用（${res.status}）；音频未上传云端，请稍后重试或手动切回云端。`);
      }
      throw new Error(`本地 FunASR 返回 ${res.status}：${detail || "请检查音频格式与服务日志"}；音频未上传云端。`);
    }
    if (res.status === 401) throw new Error("语音转写 Key 无效或没有转写权限（401）");
    if (res.status === 404) {
      throw new Error(
        "这家服务商没有 /audio/transcriptions 接口（404）。请检查语音 Base URL 和模型，" +
        "或手动切换到本地 FunASR；不会自动改用其他提供方。",
      );
    }
    throw new Error(`语音转写接口返回 ${res.status}：${detail || "未知原因"}`);
  }

  const obj = (await res.json().catch(() => null)) as {
    text?: string;
    segments?: Array<{ text?: string }>;
    sentence_info?: Array<{ text?: string }>;
  } | null;
  const segments = Array.isArray(obj?.segments)
    ? obj.segments
    : Array.isArray(obj?.sentence_info)
      ? obj.sentence_info
      : [];
  const fallbackText = segments.map((segment) => String(segment?.text || "")).join(" ");
  const text = cleanSenseVoiceText(obj?.text || fallbackText);
  if (!text) throw new Error("未识别出内容（可能太短、太吵或没有语音），不会生成假成功结果。");
  return { text, model, provider };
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
  const clientKey = String(body.client_request_id || body.client_key || "").trim().slice(0, 100);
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
    clientKey,
  });
  const result = await withNotepadLock(async () => {
    const state = await loadState();
    if (clientKey) {
      const existing = state.items.find((it) => it.client_key === clientKey);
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
  return c.json({ item: result.item, duplicate: result.duplicate });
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

export function evaluationSignature(items: LegacyItem[]): string {
  const compact = items.map((item) => [
    item.id,
    item.kind,
    item.title,
    item.brief,
    item.detail,
    item.due,
    item.done ? "1" : "0",
    item.done_at,
    (item.tags || []).join(","),
    item.bucket || "",
  ].join("\u001f")).join("\u001e");
  let hash = 2166136261;
  for (let i = 0; i < compact.length; i += 1) {
    hash ^= compact.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function selectEvaluationItems(
  items: LegacyItem[],
  board: "todo" | "note",
  filter: string,
): { selected: LegacyItem[]; scopeLabel: string } {
  if (board === "note") {
    const selected = items.filter((item) => item.kind === "note");
    return { selected, scopeLabel: `当前记录（${selected.length} 条）` };
  }
  let selected = items.filter((item) => item.kind !== "note");
  let scopeLabel = "当前待办 · 全部";
  if (filter === "now" || filter === "waiting") {
    selected = selected.filter((item) => !item.done && (item.bucket || "now") === filter);
    scopeLabel = filter === "now" ? "当前待办 · 马上做" : "当前待办 · 等待";
  } else if (filter === "done") {
    selected = selected.filter((item) => item.done);
    scopeLabel = "当前待办 · 已完成";
  }
  return { selected, scopeLabel: `${scopeLabel}（${selected.length} 条）` };
}

function evaluationInput(items: LegacyItem[]): string {
  return items.slice(0, 100).map((item, index) => {
    const tags = (item.tags || []).join("、") || "无";
    const due = item.due || "未填写";
    const bucket = item.kind === "note" ? "" : `｜分组：${item.bucket === "waiting" ? "等待" : "马上做"}`;
    return `${index + 1}. [${item.kind === "note" ? "记录" : "待办"}] ${item.title}｜状态：${item.done ? "已完成" : "未完成"}｜时间：${due}${bucket}｜标签：${tags}｜详情：${String(item.detail || "").slice(0, 220) || "无"}`;
  }).join("\n");
}

function findSavedBatch(items: LegacyItem[], batchKey: string): LegacyItem[] {
  if (!batchKey) return [];
  return items.filter((item) => {
    const key = String(item.client_key || "");
    return key === batchKey || key.startsWith(`${batchKey}:`);
  });
}

notepadLegacyRoutes.post("/ai/save", async (c) => {
  if (!allowRequest(`legacy-ai-save:${clientIp(c)}`, 12)) {
    return c.json({ error: "操作太频繁了，歇一分钟再试" }, 429);
  }
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  const kind = body.kind === "note" ? "note" : body.kind === "todo" ? "todo" : "";
  if (!kind) return c.json({ error: "请明确选择生成待办还是记录。" }, 400);
  const text = String(body.text || "").trim();
  if (!text) return c.json({ error: "原文为空，无法生成事项。" }, 400);
  const maxLength = kind === "note" ? 5000 : 2000;
  if (text.length > maxLength) return c.json({ error: `原文太长了，控制在 ${maxLength} 字以内。` }, 400);
  const source = body.source === "voice" ? "voice" : "manual";
  const requestedKey = String(body.client_request_id || body.client_key || "").trim().slice(0, 100);
  const batchKey = requestedKey || `server-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

  await loadModelSettings().catch(() => undefined);
  // 先查幂等键：如果同一个请求已经保存，重复点击/超时重试都不再调用模型或创建第二条。
  const existingBefore = await withNotepadLock(async () => findSavedBatch((await loadState()).items, batchKey));
  if (existingBefore.length > 0) {
    return c.json({
      reply: "这次输入已经保存过，未重复创建。",
      items: existingBefore,
      kind,
      mode: "ai",
      duplicate: true,
      notice: "",
    });
  }

  const baseConfig = await withNotepadLock(async () => (await loadState()).config);
  const config = configForFeature(kind === "note" ? "notepad-record-title" : "notepad-todo", baseConfig);
  if (config.ai_enabled === false || !config.api_key.trim()) {
    return c.json({ error: "AI 结构化尚未启用或未配置 API Key，请在「模型与 API」中完成配置；原文仍保留在输入框。" }, 503);
  }

  let reply = "";
  let drafts: NotepadDraft[] = [];
  try {
    if (kind === "note") {
      const title = await generateRecordTitle(config, text);
      drafts = [{
        title,
        brief: "",
        detail: text,
        due: "",
        tags: normalizeTags(healthTagsForText(text)),
      }];
      reply = `已保存记录：${title}`;
    } else {
      const parsed = await aiParseDrafts(config, text);
      drafts = parsed.drafts;
      reply = parsed.reply || `已保存 ${drafts.length} 条待办`;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return c.json({ error: `AI 整理失败：${message}；原文仍保留，未保存任何内容。` }, 502);
  }
  if (drafts.length === 0) {
    return c.json({ error: "AI 没有返回可保存的事项；原文仍保留，未生成空事项。" }, 502);
  }

  const result = await withNotepadLock(async () => {
    const state = await loadState();
    // 并发重复请求在锁内再查一次，避免两个请求同时通过前置检查。
    const existing = findSavedBatch(state.items, batchKey);
    if (existing.length > 0) return { items: existing, duplicate: true };
    const items = drafts.map((draft, index) => buildItem({
      title: draft.title,
      brief: draft.brief,
      detail: draft.detail,
      due: draft.due,
      source,
      kind,
      tags: draft.tags,
      autoHealth: false,
      bucket: kind === "todo" ? "now" : undefined,
      clientKey: `${batchKey}:${index}`,
    }));
    if (kind === "todo") state.items.unshift(...items);
    else state.items.push(...items);
    await saveState(state);
    return { items, duplicate: false };
  });
  return c.json({
    reply: result.duplicate ? "这次输入已经保存过，未重复创建。" : reply,
    items: result.items,
    kind,
    mode: "ai",
    duplicate: result.duplicate,
    notice: "",
  });
});

notepadLegacyRoutes.post("/ai/evaluate", async (c) => {
  if (!allowRequest(`legacy-ai-evaluate:${clientIp(c)}`, 12)) {
    return c.json({ error: "自动评估太频繁了，稍后会随数据变化重试" }, 429);
  }
  const body = await readJson(c).catch((e: Error) => ({ __error: e.message }));
  if ("__error" in body) return c.json({ error: body.__error }, 400);
  if (body.scope === "overview") return c.json({ error: "总览评估已移除，只保留待办和记录区域评估。" }, 400);
  const board = body.board === "note" ? "note" : body.board === "todo" ? "todo" : "";
  if (!board) return c.json({ error: "评估范围必须是当前待办或记录区域。" }, 400);
  const filter = ["all", "now", "waiting", "done"].includes(String(body.filter)) ? String(body.filter) : "all";

  await loadModelSettings().catch(() => undefined);
  const state = await withNotepadLock(loadState);
  const { selected, scopeLabel } = selectEvaluationItems(state.items, board, filter);
  const dataSignature = evaluationSignature(selected);
  const generatedAt = nowMinute();
  if (selected.length === 0) {
    return c.json({
      insufficient: true,
      message: "当前范围没有可评估的事项，信息不足，未生成结论。",
      summary: "",
      focus: "",
      suggestions: [],
      scopeLabel,
      dataCount: 0,
      dataSignature,
      generatedAt,
      mode: "ai",
    });
  }

  const config = configForFeature("notepad-todo", state.config);
  if (config.ai_enabled === false || !config.api_key.trim()) {
    return c.json({ error: "AI 评估尚未启用或未配置 API Key，请在「模型与 API」中完成配置。" }, 503);
  }

  const focusRule = board === "note"
    ? "记录：提炼近期主题、反复出现的问题和可以转化为行动的事项；不要编造情绪或事实。"
    : "待办：侧重紧急程度、逾期、依赖关系和下一步；优先指出最需要处理的事项。";
  const system = [
    "你是记事本复盘助手。只能基于用户提供的事项做简短评估，不能编造不存在的时间、金额、状态、依赖或事项。",
    "输出必须是 JSON 对象，不要 Markdown：",
    '{"summary":"简短总结，1~2 句","focus":"重点关注，1~2 句","suggestions":["具体可执行建议，最多 3 条"]}',
    focusRule,
    "建议必须与输入事项直接相关，具体、可执行；最多 3 条；没有依据时 suggestions 可以为空数组。",
    "不要修改、完成或新增任何事项；你只输出评估文本。",
  ].join("\n");
  const userContent = `评估范围：${scopeLabel}\n事项清单：\n${evaluationInput(selected)}`;
  try {
    const content = await chatCompletion(config, [
      { role: "system", content: system },
      { role: "user", content: userContent },
    ]);
    const data = extractJson(content);
    const summary = String(data.summary || "").trim().slice(0, 400);
    const focus = String(data.focus || data.keyFocus || "").trim().slice(0, 400);
    const rawSuggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
    const suggestions = rawSuggestions
      .map((item) => String(item || "").trim())
      .filter(Boolean)
      .slice(0, 3)
      .map((item) => item.slice(0, 180));
    if (!summary) throw new Error("模型没有返回有效总结");
    return c.json({
      insufficient: false,
      summary,
      focus,
      suggestions,
      scopeLabel,
      dataCount: selected.length,
      dataSignature,
      generatedAt,
      mode: "ai",
      notice: "AI 建议，供参考",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return c.json({ error: `AI 评估失败：${message}；原事项未发生任何修改。` }, 502);
  }
});

async function generateRecordTitle(config: LegacyConfig, text: string): Promise<string> {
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
  if (!title) throw new Error("当前模型没有返回有效标题；未生成本地兜底标题。");
  return title;
}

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
    const title = await generateRecordTitle(config, text);
    return c.json({ title, source: "ai", mode: "ai", notice: "" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return c.json({ error: `记录标题模型调用失败：${message}；未使用其他模型或本地结果兜底。` }, 502);
  }
});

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
    if ("stt_provider" in body) {
      cfg.stt_provider = String(body.stt_provider || "").trim() === "funasr-local" ? "funasr-local" : "siliconflow";
    }
    if ("stt_model" in body) cfg.stt_model = String(body.stt_model || "").trim();
    if ("stt_base_url" in body) cfg.stt_base_url = String(body.stt_base_url || "").trim();
    if ("ai_enabled" in body) cfg.ai_enabled = Boolean(body.ai_enabled);
    if ("stt_auto_send" in body) cfg.stt_auto_send = Boolean(body.stt_auto_send);
    if (body.clear_stt_key) cfg.stt_api_key = "";
    if (body.clear_stt_local_token) cfg.stt_local_token = "";
    const sttKey = String(body.stt_api_key || "").trim();
    if (sttKey && !sttKey.includes("*")) cfg.stt_api_key = sttKey;
    const localToken = String(body.stt_local_token || "").trim();
    if (localToken && !localToken.includes("*")) cfg.stt_local_token = localToken;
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
      const { text, model, provider } = await transcribeAudio(state.config, raw, body.mime || "audio/webm");
      return c.json({ text, model, provider, bytes: raw.length });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 502);
    }
  },
);
