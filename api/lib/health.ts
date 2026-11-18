export const HEALTH_TAG = "健康";

// AI 负责语义判断；这组明显关键词同时用于本地解析和 AI 漏标时的兜底。
// 不收“检查、报告”等通用词，避免把“检查接口”“检查合同”误判成健康事项。
const HEALTH_KEYWORDS = /健康|体检|医院|医生|医师|挂号|复诊|看病|门诊|急诊|药店|买药|吃药|服药|用药|感冒药|发烧|咳嗽|牙痛|牙医|眼科|皮肤科|内科|外科|疫苗|睡眠|睡觉|早睡|失眠|运动|锻炼|健身|跑步|游泳|瑜伽|骑行|饮食|减肥|减脂|体重|血糖|血压|血脂|心理咨询|心理医生|焦虑|抑郁|戒烟|戒酒|理疗|康复|推拿|中医/i;

export function normalizeTags(value: unknown): string[] {
  const entries = Array.isArray(value) ? value : (typeof value === "string" ? [value] : []);
  return entries.some((tag) => String(tag).trim() === HEALTH_TAG) ? [HEALTH_TAG] : [];
}

export function healthTagsForText(...values: unknown[]): string[] {
  const text = values.map((value) => String(value ?? "")).join(" ");
  return HEALTH_KEYWORDS.test(text) ? [HEALTH_TAG] : [];
}
