import { z } from "zod";

export const moduleStatusSchema = z.enum([
  "todo",
  "developing",
  "testing",
  "done",
  "paused",
]);

export const projectModuleSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(500),
  // 详情：模块的详细说明，2026-11 新增；旧数据没有该字段时按空串处理，保证云端 JSON 向后兼容。
  description: z.string().max(5000).default(""),
  status: moduleStatusSchema,
  progress: z.number().int().min(0).max(100),
  // 三个目标字段已从 UI 下线（2026-11），改为可选：
  // 老云端 JSON 里仍可能带着这些字段，保持可读；新数据不再填写，字段直接缺省。
  currentGoal: z.string().max(5000).optional(),
  nextGoal: z.string().max(5000).optional(),
  longTermGoal: z.string().max(5000).optional(),
  remark: z.string().max(5000),
});

export const projectStatusSchema = z.enum(["active", "completed"]);

export const projectItemSchema = z.object({
  id: z.string().min(1).max(100),
  projectName: z.string().max(500),
  description: z.string().max(5000),
  // 项目级完成/归档是后加字段：旧数据缺失时按进行中处理，保证老数据可读、可继续云同步。
  status: projectStatusSchema.default("active"),
  completedAt: z.string().max(40).default(""),
  modules: z.array(projectModuleSchema).max(500),
});

export const projectListSchema = z.array(projectItemSchema).max(200);

export const projectModuleDraftSchema = projectModuleSchema.omit({ id: true });

export const projectDraftSchema = z.object({
  projectName: z.string().min(1).max(500),
  description: z.string().max(5000).default(""),
  modules: z.array(projectModuleDraftSchema).max(500).default([]),
});

export type ModuleStatus = z.infer<typeof moduleStatusSchema>;
export type ProjectStatus = z.infer<typeof projectStatusSchema>;
export type ProjectModule = z.infer<typeof projectModuleSchema>;
export type ProjectItem = z.infer<typeof projectItemSchema>;
export type ProjectModuleDraft = z.infer<typeof projectModuleDraftSchema>;
export type ProjectDraft = z.infer<typeof projectDraftSchema>;

// ========== 模块标题整理（标题 + 详情） ==========
// 看板约定：模块标题不超过 10 个字，超长部分归入详情。
// 这里是纯本地规则，不依赖 AI Key；语音 AI 解析和「一键整理长标题」共用同一套逻辑。

export const MODULE_TITLE_MAX_LENGTH = 10;

function countChars(text: string): number {
  return Array.from(text).length;
}

/** 判断模块标题是否超长（超过 10 个字）。 */
export function isModuleTitleTooLong(name: string): boolean {
  return countChars(name.trim()) > MODULE_TITLE_MAX_LENGTH;
}

/**
 * 把任意文本总结为不超过 10 个字的短标题：
 * 优先在 10 个字以内的标点/空格处断句，否则硬截到 10 个字，并去掉收尾的连接词和标点。
 */
export function summarizeModuleTitle(text: string): string {
  const chars = Array.from(text.trim());
  if (chars.length <= MODULE_TITLE_MAX_LENGTH) return chars.join("");
  const window = chars.slice(0, MODULE_TITLE_MAX_LENGTH + 4);
  let cut = -1;
  for (let index = 5; index < window.length; index += 1) {
    if (/[，。、；：,.:;!！？?\/\s|·]/.test(window[index])) {
      cut = index;
      break;
    }
  }
  const title = (cut >= 5 ? window.slice(0, cut) : chars.slice(0, MODULE_TITLE_MAX_LENGTH)).join("");
  return title.replace(/^(一个|这个|那个|帮我|给我|新的)+/, "").replace(/[，。、；：,.:;!！？?\/\s|·]+$/, "").trim() || chars.slice(0, MODULE_TITLE_MAX_LENGTH).join("");
}

/**
 * 整理超长标题：原标题完整保留到详情里（已有详情时拼在原详情前面），
 * 标题替换为总结后的短标题。标题不超长时原样返回。
 */
export function splitModuleTitleAndDetail(
  name: string,
  description: string,
): { name: string; description: string } {
  const trimmedName = name.trim();
  if (!isModuleTitleTooLong(trimmedName)) {
    return { name: trimmedName, description };
  }
  const fullTitle = trimmedName.replace(/[，。、；：,.:;!！？?]+$/, "");
  const summary = summarizeModuleTitle(fullTitle);
  const mergedDetail = description.trim()
    ? `${fullTitle}\n${description.trim()}`
    : fullTitle;
  return { name: summary, description: mergedDetail };
}
