import type { ProfileItem, ProfileType } from "@contracts/profileLibrary";

export type ProfileFieldKind = "text" | "number" | "date" | "textarea" | "metrics";
export interface ProfileFieldConfig {
  key: string;
  label: string;
  kind: ProfileFieldKind;
  required?: boolean;
}

export const PROFILE_TYPE_LABELS: Record<ProfileType, string> = {
  education: "教育信息",
  body: "身体信息",
  medical: "体检报告",
  vehicle: "车辆信息",
  other: "其他资料",
};

export const PROFILE_FIELDS: Record<ProfileType, ProfileFieldConfig[]> = {
  education: [
    { key: "school", label: "学校", kind: "text", required: true },
    { key: "major", label: "专业", kind: "text", required: true },
    { key: "degree", label: "学历", kind: "text" },
    { key: "diploma", label: "学位", kind: "text" },
    { key: "startDate", label: "开始日期", kind: "date" },
    { key: "endDate", label: "结束日期", kind: "date" },
    { key: "note", label: "备注", kind: "textarea" },
  ],
  body: [
    { key: "heightCm", label: "身高（cm）", kind: "number", required: true },
    { key: "weightKg", label: "体重（kg）", kind: "number", required: true },
    { key: "measuredAt", label: "测量日期", kind: "date", required: true },
    { key: "note", label: "备注", kind: "textarea" },
  ],
  medical: [
    { key: "name", label: "报告名称", kind: "text", required: true },
    { key: "checkedAt", label: "检查日期", kind: "date", required: true },
    { key: "organization", label: "检查机构", kind: "text" },
    { key: "metrics", label: "指标（每行：名称｜数值｜单位｜参考范围）", kind: "metrics" },
    { key: "note", label: "备注", kind: "textarea" },
  ],
  vehicle: [
    { key: "name", label: "车辆名称或车型", kind: "text", required: true },
    { key: "purchasedAt", label: "购置日期", kind: "date" },
    { key: "insuredAt", label: "保险日期", kind: "date" },
    { key: "inspectionAt", label: "年检日期", kind: "date" },
    { key: "note", label: "备注", kind: "textarea" },
  ],
  other: [
    { key: "title", label: "标题", kind: "text", required: true },
    { key: "category", label: "自定义分类", kind: "text" },
    { key: "detail", label: "正文备注", kind: "textarea" },
  ],
};

export function emptyProfilePayload(type: ProfileType): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of PROFILE_FIELDS[type]) payload[field.key] = field.kind === "metrics" ? [] : "";
  if (type === "body") payload.measuredAt = new Date().toISOString().slice(0, 10);
  return payload;
}

export function profileItemTitle(item: ProfileItem): string {
  if (item.type === "body") return `${item.payload.heightCm ?? "—"} cm / ${item.payload.weightKg ?? "—"} kg`;
  return String(item.payload.school || item.payload.name || item.payload.title || "未命名资料");
}

export function metricsToText(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value.map(metric => {
    const entry = metric && typeof metric === "object" ? metric as Record<string, unknown> : {};
    return [entry.name, entry.value, entry.unit, entry.reference].map(value => String(value ?? "")).join("｜");
  }).join("\n");
}

export function textToMetrics(value: string): Array<Record<string, unknown>> {
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const [name = "", metricValue = "", unit = "", reference = ""] = line.split(/[｜|]/).map(part => part.trim());
    return { name, value: metricValue, unit, reference };
  }).filter(metric => metric.name);
}

export function profileFieldText(item: ProfileItem, key: string): string {
  if (key === "metrics") return metricsToText(item.payload[key]);
  const value = item.payload[key];
  return value === undefined || value === null || value === "" ? "未填写" : String(value);
}
