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
  status: moduleStatusSchema,
  progress: z.number().int().min(0).max(100),
  currentGoal: z.string().max(5000),
  nextGoal: z.string().max(5000),
  longTermGoal: z.string().max(5000),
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
