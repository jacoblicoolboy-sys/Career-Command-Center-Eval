export type AssessmentScope = "overview" | "todos" | "records";

export interface AssessmentSourceItem {
  id?: string;
  title?: unknown;
  brief?: unknown;
  detail?: unknown;
  content?: unknown;
  body?: unknown;
  status?: unknown;
  done?: unknown;
  due?: unknown;
  scheduledAt?: unknown;
  priority?: unknown;
  tags?: unknown;
  healthTags?: unknown;
  kind?: unknown;
  [key: string]: unknown;
}

export interface AssessmentInput {
  scope: AssessmentScope;
  todos: AssessmentSourceItem[];
  records: AssessmentSourceItem[];
}

export interface AssessmentResult {
  scope: AssessmentScope;
  rangeLabel: string;
  summary: string;
  highlights: string[];
  suggestions: string[];
  generatedAt: string;
  dataFingerprint: string;
  disclaimer: string;
  readOnly: true;
}

const LABELS: Record<AssessmentScope, string> = {
  overview: "记事本总览（全部待办与记录）",
  todos: "待办区域（当前待办）",
  records: "记录区域（当前记录）",
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function pick(item: AssessmentSourceItem, fields: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const value = item[field];
    if (value !== undefined && value !== null && value !== "") result[field] = value;
  }
  return result;
}

export function selectAssessmentInput(scope: AssessmentScope, todosInput: unknown, recordsInput: unknown): AssessmentInput {
  const todos = Array.isArray(todosInput) ? todosInput.map((item) => asRecord(item) as AssessmentSourceItem) : [];
  const records = Array.isArray(recordsInput) ? recordsInput.map((item) => asRecord(item) as AssessmentSourceItem) : [];
  if (scope === "todos") return { scope, todos, records: [] };
  if (scope === "records") return { scope, todos: [], records };
  return { scope: "overview", todos, records };
}

export function assessmentPayload(input: AssessmentInput): Array<Record<string, unknown>> {
  if (input.scope === "todos") {
    return input.todos.map((item) => pick(item, ["id", "title", "brief", "detail", "status", "done", "due", "scheduledAt", "priority", "tags", "healthTags"]));
  }
  if (input.scope === "records") {
    return input.records.map((item) => pick(item, ["id", "title", "content", "body", "detail", "created", "createdAt", "tags"]));
  }
  return [
    ...input.todos.map((item) => ({ kind: "todo", ...pick(item, ["id", "title", "brief", "status", "done", "due", "priority", "tags", "healthTags"]) })),
    ...input.records.map((item) => ({ kind: "record", ...pick(item, ["id", "title", "content", "body", "detail", "created", "createdAt", "tags"]) })),
  ];
}

export function assessmentFingerprint(input: AssessmentInput): string {
  const canonical = JSON.stringify({ scope: input.scope, items: assessmentPayload(input) });
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a-${(hash >>> 0).toString(16)}`;
}

export function buildAssessmentMessages(input: AssessmentInput): { system: string; user: string } {
  const focus = input.scope === "todos"
    ? "待办侧重紧急程度、逾期、依赖和下一步。"
    : input.scope === "records"
      ? "记录侧重近期主题、反复问题和可转化行动。"
      : "总览侧重整体情况、当前重点、潜在风险和优先行动。";
  return {
    system: "你是记事本复盘助手。只能依据用户给出的已有事项分析，不得编造不存在的时间、金额、状态或事项；输出简体中文 JSON。",
    user: [
      `评估范围：${LABELS[input.scope]}`,
      focus,
      "只输出 JSON：{\"summary\":\"简短总结\",\"highlights\":[\"重点1\",\"重点2\"],\"suggestions\":[\"建议1\",\"建议2\"]}。",
      "highlights 最多 5 条；suggestions 必须具体可执行且最多 3 条；没有依据时对应数组为空。不要输出 JSON 外内容。",
      `已有事项：${JSON.stringify(assessmentPayload(input))}`,
    ].join("\n"),
  };
}

function extractJson(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object") return raw as Record<string, unknown>;
  const text = String(raw ?? "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("评估模型没有返回有效 JSON");
  return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
}

function stringList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item ?? "").trim()).filter(Boolean).slice(0, max);
}

export function parseAssessmentResult(raw: unknown, input: AssessmentInput, generatedAt = new Date().toISOString()): AssessmentResult {
  const data = extractJson(raw);
  const summary = String(data.summary ?? "").trim();
  if (!summary) throw new Error("评估缺少总结");
  return {
    scope: input.scope,
    rangeLabel: LABELS[input.scope],
    summary,
    highlights: stringList(data.highlights ?? data.keyPoints, 5),
    suggestions: stringList(data.suggestions ?? data.actions, 3),
    generatedAt,
    dataFingerprint: assessmentFingerprint(input),
    disclaimer: "AI 建议，供参考",
    readOnly: true,
  };
}

export function isAssessmentStale(result: AssessmentResult | null | undefined, input: AssessmentInput): boolean {
  return Boolean(result && result.dataFingerprint !== assessmentFingerprint(input));
}
