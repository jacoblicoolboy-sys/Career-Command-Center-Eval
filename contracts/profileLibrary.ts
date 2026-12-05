/**
 * 个人资料库协议。
 *
 * 简历库原有合同继续使用 contracts/resumes.ts；这里只描述新增的
 * 教育、身体、体检、车辆和其他资料，避免改写原简历业务。
 */

export const PROFILE_ITEM_TYPES = ["education", "body", "checkup", "vehicle", "other"] as const;
export type ProfileItemType = (typeof PROFILE_ITEM_TYPES)[number];
export const PROFILE_TYPES = PROFILE_ITEM_TYPES;

export const PROFILE_TYPE_LABELS: Record<ProfileItemType, string> = {
  education: "教育信息",
  body: "身体信息",
  checkup: "体检报告",
  vehicle: "车辆信息",
  other: "其他资料",
};

export const PROFILE_TYPE_DESCRIPTIONS: Record<ProfileItemType, string> = {
  education: "学校、专业、学历、学位、起止时间和备注。",
  body: "按测量日期保存身高、体重和备注，可查看多条历史变化。",
  checkup: "体检名称、检查日期、机构、备注及私有 PDF／图片附件。",
  vehicle: "车辆名称或车型、购置、保险、年检日期和备注。",
  other: "自定义分类的补充资料和可选附件。",
};

export const PROFILE_FIELD_KEYS: Record<ProfileItemType, string[]> = {
  education: ["school", "major", "degree", "startDate", "endDate", "notes"],
  body: ["heightCm", "weightKg", "measuredAt", "notes"],
  checkup: ["reportName", "checkDate", "institution", "notes"],
  vehicle: ["vehicleName", "purchaseDate", "insuranceDate", "inspectionDate", "notes"],
  other: ["category", "body"],
};

export const PROFILE_SESSION_COOKIE = "career_profile_sid";
export const PROFILE_SESSION_MINUTES = 15;
export const PROFILE_MAX_FAILED_ATTEMPTS = 5;
export const PROFILE_LOCK_MINUTES = 5;
export const PROFILE_MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const PROFILE_ALLOWED_ATTACHMENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type ProfileData = Record<string, string>;

export interface ProfileAttachment {
  id: string;
  itemId: string;
  fileName: string;
  contentType: string;
  size: number;
  kind: "pdf" | "image";
  createdAt: string;
}

export interface ProfileItem {
  id: string;
  type: ProfileItemType;
  title: string;
  data: ProfileData;
  attachments: ProfileAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface ProfileItemInput {
  type: ProfileItemType;
  data: Record<string, unknown>;
}

export interface ProfileLibraryStatus {
  hasPassword: boolean;
  unlocked: boolean;
  expiresAt: string | null;
  lockedUntil: string | null;
  sessionMinutes: number;
}

export interface ProfileAiAdvice {
  summary: string;
  keyPoints: string[];
  suggestions: string[];
  disclaimer: string;
  model: string;
  generatedAt: string;
}

export function isProfileItemType(value: unknown): value is ProfileItemType {
  return typeof value === "string" && (PROFILE_ITEM_TYPES as readonly string[]).includes(value);
}

function text(value: unknown, max: number): string {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}

function dateOnly(value: unknown, required = false): { value: string; error: string } {
  const raw = text(value, 10);
  if (!raw) return { value: "", error: required ? "请填写日期。" : "" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
    return { value: "", error: "日期格式必须是 YYYY-MM-DD。" };
  }
  return { value: raw, error: "" };
}

function numberText(value: unknown, min: number, max: number, label: string): { value: string; error: string } {
  const raw = text(value, 20);
  if (!raw) return { value: "", error: "" };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return { value: "", error: `${label}需在 ${min}～${max} 之间。` };
  return { value: String(Math.round(n * 10) / 10), error: "" };
}

export function validateProfileItemInput(
  input: ProfileItemInput,
): { item: { type: ProfileItemType; title: string; data: ProfileData } | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const type = isProfileItemType(input.type) ? input.type : null;
  if (!type) return { item: null, errors: { type: "未知资料类型。" } };
  const raw = input.data && typeof input.data === "object" ? input.data : {};
  const data: ProfileData = {};

  const put = (key: string, value: string) => { data[key] = value; };
  if (type === "education") {
    put("school", text(raw.school, 120)); put("major", text(raw.major, 120));
    put("degree", text(raw.degree, 60)); put("notes", text(raw.notes, 1000));
    const start = dateOnly(raw.startDate); const end = dateOnly(raw.endDate);
    if (start.error) errors.startDate = start.error;
    if (end.error) errors.endDate = end.error;
    put("startDate", start.value); put("endDate", end.value);
    if (!data.school) errors.school = "请填写学校。";
    if (start.value && end.value && start.value > end.value) errors.endDate = "结束时间不能早于开始时间。";
  } else if (type === "body") {
    const height = numberText(raw.heightCm, 30, 300, "身高");
    const weight = numberText(raw.weightKg, 2, 500, "体重");
    const measured = dateOnly(raw.measuredAt, true);
    if (height.error) errors.heightCm = height.error;
    if (weight.error) errors.weightKg = weight.error;
    if (measured.error) errors.measuredAt = measured.error;
    put("heightCm", height.value); put("weightKg", weight.value);
    put("measuredAt", measured.value); put("notes", text(raw.notes, 1000));
    if (!height.value && !weight.value) errors.heightCm = "身高和体重至少填写一项。";
  } else if (type === "checkup") {
    put("reportName", text(raw.reportName, 160));
    const checked = dateOnly(raw.checkDate, true);
    if (checked.error) errors.checkDate = checked.error;
    put("checkDate", checked.value); put("institution", text(raw.institution, 160));
    put("notes", text(raw.notes, 1500));
    if (!data.reportName) errors.reportName = "请填写报告名称。";
  } else if (type === "vehicle") {
    put("vehicleName", text(raw.vehicleName, 120));
    const purchase = dateOnly(raw.purchaseDate); const insurance = dateOnly(raw.insuranceDate); const inspection = dateOnly(raw.inspectionDate);
    if (purchase.error) errors.purchaseDate = purchase.error;
    if (insurance.error) errors.insuranceDate = insurance.error;
    if (inspection.error) errors.inspectionDate = inspection.error;
    put("purchaseDate", purchase.value); put("insuranceDate", insurance.value); put("inspectionDate", inspection.value);
    put("notes", text(raw.notes, 1000));
    if (!data.vehicleName) errors.vehicleName = "请填写车辆名称或车型。";
  } else {
    put("category", text(raw.category, 80)); put("body", text(raw.body, 3000));
    if (!data.category) errors.category = "请填写自定义分类。";
    if (!data.body) errors.body = "请填写正文备注。";
  }
  if (Object.keys(errors).length > 0) return { item: null, errors };

  let title = "";
  if (type === "education") title = [data.school, data.major, data.degree].filter(Boolean).join(" · ");
  else if (type === "body") title = `身体记录 ${data.measuredAt}`;
  else if (type === "checkup") title = data.reportName;
  else if (type === "vehicle") title = data.vehicleName;
  else title = `${data.category} · ${data.body.slice(0, 24)}`;
  return { item: { type, title: title.slice(0, 160), data }, errors: {} };
}

export function profileFieldLabel(key: string): string {
  const labels: Record<string, string> = {
    school: "学校", major: "专业", degree: "学历／学位", startDate: "开始时间", endDate: "结束时间",
    heightCm: "身高（cm）", weightKg: "体重（kg）", measuredAt: "测量日期",
    reportName: "报告名称", checkDate: "检查日期", institution: "检查机构",
    vehicleName: "车辆名称／车型", purchaseDate: "购置日期", insuranceDate: "保险日期", inspectionDate: "年检日期",
    category: "自定义分类", body: "正文备注", notes: "备注",
  };
  return labels[key] || key;
}
