/**
 * 历史版本前端推荐 chips 的精确内容指纹。
 * 只用于过滤“明早九点去银行 / 周五晚上对接口 / 寄合同”三条预置示例；
 * 多特征同时命中，避免按“银行 / 合同 / 接口”等宽泛词误删用户真实记录。
 */
export function normalizePresetText(value: unknown): string {
  return String(value ?? "")
    .replace(/[\s，。！？、,.!?；;：:“”‘’"'（）()【】—_-]/g, "")
    .trim();
}

type PresetFingerprint = (text: string) => boolean;

function includesAny(text: string, tokens: string[]): boolean {
  return tokens.some((token) => text.includes(normalizePresetText(token)));
}

function countIncludes(text: string, tokens: string[]): number {
  return tokens.reduce((count, token) => count + (text.includes(normalizePresetText(token)) ? 1 : 0), 0);
}

const PRESET_FINGERPRINTS: PresetFingerprint[] = [
  // 明早九点提醒我去银行办业务
  (text) =>
    includesAny(text, ["明早九点", "明早9点"]) &&
    text.includes("银行") &&
    includesAny(text, ["办业务", "提醒", "业务"]),
  // 周五晚上八点跟张工对一下接口联调的事
  (text) =>
    /周五|星期五/.test(text) &&
    countIncludes(text, ["对接口", "接口联调", "张工", "联调"]) >= 2,
  // 11月20日之前把合同寄出去，顺丰到付
  (text) =>
    text.includes("11月20日") &&
    text.includes("合同") &&
    includesAny(text, ["顺丰", "寄出去", "寄出", "快递", "到付"]),
];

export function isPresetRecommendationContent(...texts: unknown[]): boolean {
  const normalized = normalizePresetText(texts.filter(Boolean).join(" "));
  if (!normalized) return false;
  return PRESET_FINGERPRINTS.some((fingerprint) => fingerprint(normalized));
}

type PresetTextItem = {
  title?: unknown;
  brief?: unknown;
  detail?: unknown;
};

export function filterPresetRecommendationItems<T extends PresetTextItem>(items: T[]): {
  items: T[];
  removed: number;
} {
  const kept: T[] = [];
  let removed = 0;
  for (const item of items) {
    if (isPresetRecommendationContent(item.title, item.brief, item.detail)) {
      removed += 1;
      continue;
    }
    kept.push(item);
  }
  return { items: kept, removed };
}
