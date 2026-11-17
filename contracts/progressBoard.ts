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

export const projectItemSchema = z.object({
  id: z.string().min(1).max(100),
  projectName: z.string().max(500),
  description: z.string().max(5000),
  modules: z.array(projectModuleSchema).max(500),
});

export const projectListSchema = z.array(projectItemSchema).max(200);

export type ModuleStatus = z.infer<typeof moduleStatusSchema>;
export type ProjectModule = z.infer<typeof projectModuleSchema>;
export type ProjectItem = z.infer<typeof projectItemSchema>;
