import { z } from "zod";

export const PROFILE_TYPES = ["education", "body", "medical", "vehicle", "other"] as const;
export type ProfileType = (typeof PROFILE_TYPES)[number];

export interface ProfileItem {
  id: string;
  type: ProfileType;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  attachments?: ProfileAttachment[];
}

export interface ProfileAttachment {
  id: string;
  itemId: string;
  name: string;
  contentType: string;
  size: number;
  createdAt: string;
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "日期无效");
const shortText = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => shortText(max).optional().default("");
const optionalDate = () => z.union([dateSchema, z.literal("")]).optional().default("");
const noteSchema = optionalText(4000);

const educationSchema = z.object({
  school: shortText(160).min(1, "学校不能为空"),
  major: shortText(160).min(1, "专业不能为空"),
  degree: optionalText(80),
  diploma: optionalText(80),
  startDate: optionalDate(),
  endDate: optionalDate(),
  note: noteSchema,
}).strict();

const bodySchema = z.object({
  heightCm: z.number().finite().min(50).max(250),
  weightKg: z.number().finite().min(20).max(500),
  measuredAt: dateSchema,
  note: noteSchema,
}).strict();

const metricSchema = z.object({
  name: shortText(100).min(1),
  value: z.union([z.string().trim().max(100), z.number().finite()]),
  unit: optionalText(40),
  reference: optionalText(100),
}).strict();

const medicalSchema = z.object({
  name: shortText(160).min(1, "报告名称不能为空"),
  checkedAt: dateSchema,
  organization: optionalText(160),
  note: noteSchema,
  metrics: z.array(metricSchema).max(50).optional().default([]),
}).strict();

const vehicleSchema = z.object({
  name: shortText(160).min(1, "车辆名称或车型不能为空"),
  purchasedAt: optionalDate(),
  insuredAt: optionalDate(),
  inspectionAt: optionalDate(),
  note: noteSchema,
}).strict();

const otherSchema = z.object({
  title: shortText(160).min(1, "标题不能为空"),
  category: optionalText(80),
  detail: optionalText(6000),
}).strict();

export function isProfileType(value: string): value is ProfileType {
  return (PROFILE_TYPES as readonly string[]).includes(value);
}

export function parseProfilePayload(type: ProfileType, input: unknown): Record<string, unknown> {
  const schema = { education: educationSchema, body: bodySchema, medical: medicalSchema, vehicle: vehicleSchema, other: otherSchema }[type];
  return schema.parse(input) as Record<string, unknown>;
}

function sanitizedText(value: unknown, max = 2000): string {
  return String(value ?? "")
    .replace(/(?:1[3-9]\d{9}|\b\d{17}[\dXx]\b)/g, "[已移除标识]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[已移除邮箱]")
    .replace(/(?:姓名|身份证(?:号|号码)?|手机号|电话|详细地址|住址)\s*[:：]?\s*[^，,。；;\n]+/g, "[已移除标识]")
    .slice(0, max);
}

export function minimalAdvicePayload(type: ProfileType, payload: Record<string, unknown>): unknown {
  if (type === "body") return { heightCm: payload.heightCm, weightKg: payload.weightKg, measuredAt: payload.measuredAt };
  if (type === "medical") return { name: sanitizedText(payload.name, 100), checkedAt: payload.checkedAt, metrics: Array.isArray(payload.metrics) ? payload.metrics.slice(0, 50).map(metric => {
    const value = metric && typeof metric === "object" ? metric as Record<string, unknown> : {};
    return { name: sanitizedText(value.name, 100), value: sanitizedText(value.value, 100), unit: sanitizedText(value.unit, 40), reference: sanitizedText(value.reference, 100) };
  }) : [] };
  if (type === "education") return { major: sanitizedText(payload.major, 160), degree: sanitizedText(payload.degree, 80), diploma: sanitizedText(payload.diploma, 80), startDate: payload.startDate, endDate: payload.endDate };
  if (type === "vehicle") return { name: sanitizedText(payload.name, 160), purchasedAt: payload.purchasedAt, insuredAt: payload.insuredAt, inspectionAt: payload.inspectionAt };
  return { title: sanitizedText(payload.title, 160), category: sanitizedText(payload.category, 80), detail: sanitizedText(payload.detail, 4000) };
}
