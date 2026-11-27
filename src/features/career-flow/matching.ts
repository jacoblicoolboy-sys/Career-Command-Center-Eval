import { hashText } from "./storage";
import {
  MATCH_RULE_VERSION,
  type CustomizationItem,
  type MatchDimension,
  type MatchDimensionKey,
  type MatchEvidenceItem,
  type MatchResult,
  type SalaryRangeK,
} from "./types";

export const MATCH_WEIGHTS: Record<MatchDimensionKey, number> = {
  skills: 50,
  experience: 20,
  salary: 15,
  location: 15,
};

export const INSUFFICIENT_SCORE = 50;

export interface MatchJobInput {
  title?: string;
  description?: string;
  requirement?: string;
  skills?: string[];
  requiredSkills?: string[];
  salary?: string;
  salaryRangeK?: SalaryRangeK;
  location?: string;
  experience?: string;
  minYears?: number;
}

export interface MatchResumeInput {
  skills?: string[];
  yearsExperience?: number;
  expectedSalary?: string;
  expectedSalaryRangeK?: SalaryRangeK;
  locations?: string[] | string;
  location?: string;
  summary?: string;
  evidenceText?: string;
  content?: string;
}

interface SkillDefinition {
  canonical: string;
  aliases: string[];
}

// 只用于确定性关键词归一化，不调用模型，也不把关键词命中包装成语义理解。
const SKILL_DEFINITIONS: SkillDefinition[] = [
  { canonical: "产品经理", aliases: ["产品经理", "产品策划", "product manager", "productmanagement"] },
  { canonical: "AI 产品", aliases: ["ai产品", "ai产品经理", "人工智能产品", "aiproduct"] },
  { canonical: "AI", aliases: ["ai", "人工智能", "ai助手"] },
  { canonical: "数据分析", aliases: ["数据分析", "data analysis", "data analyst", "经营分析"] },
  { canonical: "SQL", aliases: ["sql", "sql取数"] },
  { canonical: "A/B 实验", aliases: ["a/b实验", "ab实验", "ab测试", "a/b测试", "ab/aa实验", "abaa实验", "abtest", "abtesting"] },
  { canonical: "漏斗分析", aliases: ["漏斗分析", "漏斗转化", "funnel analysis"] },
  { canonical: "模型评测", aliases: ["模型评测", "模型评估", "modelevaluation", "llm评测", "评测集"] },
  { canonical: "RAG", aliases: ["rag", "检索增强生成", "知识库检索"] },
  { canonical: "Agent", aliases: ["agent", "agents", "智能体", "agent编排"] },
  { canonical: "Prompt 设计", aliases: ["prompt设计", "promptengineering", "提示词工程", "prompt"] },
  { canonical: "跨团队沟通", aliases: ["跨团队沟通", "跨部门协作", "跨团队协作", "沟通协作", "crossfunctional"] },
  { canonical: "需求分析", aliases: ["需求分析", "需求调研", "需求梳理", "requirement analysis"] },
  { canonical: "用户研究", aliases: ["用户研究", "用户调研", "user research"] },
  { canonical: "项目管理", aliases: ["项目管理", "项目推进", "进度管理", "project management"] },
  { canonical: "内容运营", aliases: ["内容运营", "content operations", "内容策略"] },
  { canonical: "用户运营", aliases: ["用户运营", "用户增长", "user operations", "增长运营"] },
  { canonical: "游戏运营", aliases: ["游戏运营", "游戏发行", "游戏内容运营"] },
  { canonical: "游戏策划", aliases: ["游戏策划", "系统策划", "玩法设计", "game designer"] },
  { canonical: "创作者生态", aliases: ["创作者生态", "创作者运营", "内容创作者", "creator ecosystem"] },
  { canonical: "内容平台", aliases: ["内容平台", "内容社区", "内容分发", "content platform"] },
  { canonical: "搜索", aliases: ["搜索", "搜索问答", "search"] },
  { canonical: "推荐策略", aliases: ["推荐策略", "推荐算法", "推荐系统", "recommendation"] },
  { canonical: "商业化", aliases: ["商业化", "广告商业化", "变现", "monetization"] },
  { canonical: "合规检查", aliases: ["合规检查", "合规", "风控"] },
  { canonical: "英语", aliases: ["英语", "english", "cet-6", "cet6", "英语工作沟通"] },
  { canonical: "企业服务", aliases: ["企业服务", "b端产品", "tob", "saas"] },
  { canonical: "智能座舱", aliases: ["智能座舱", "座舱交互", "车载产品"] },
  { canonical: "智能驾驶", aliases: ["智能驾驶", "智驾", "自动驾驶", "autonomous driving"] },
  { canonical: "数据标注", aliases: ["数据标注", "标注", "数据闭环"] },
  { canonical: "原型设计", aliases: ["原型设计", "axure", "墨刀", "原型表达"] },
  { canonical: "金融基础", aliases: ["金融基础", "银行", "证券", "基金", "金融科技"] },
];

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const definition of SKILL_DEFINITIONS) {
  for (const alias of [definition.canonical, ...definition.aliases]) {
    ALIAS_TO_CANONICAL.set(normalizeToken(alias), definition.canonical);
  }
}

function normalizeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s/\\_\-—–·.,，。:：;；()（）[\]【】]/g, "");
}

export function canonicalizeSkill(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const normalized = normalizeToken(trimmed);
  return ALIAS_TO_CANONICAL.get(normalized) || trimmed.replace(/\s+/g, " ");
}

export function normalizeSkillList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const canonical = canonicalizeSkill(value);
    const key = normalizeToken(canonical);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(canonical);
  }
  return result;
}

function extractSkillsFromText(text: string): string[] {
  if (!text.trim()) return [];
  const normalizedText = normalizeToken(text);
  const found: string[] = [];
  const seen = new Set<string>();
  for (const definition of SKILL_DEFINITIONS) {
    const matched = definition.aliases.some(alias => normalizedText.includes(normalizeToken(alias)));
    if (matched && !seen.has(definition.canonical)) {
      seen.add(definition.canonical);
      found.push(definition.canonical);
    }
  }
  return found;
}

function jobText(job: MatchJobInput): string {
  return [job.title, job.description, job.requirement, job.experience].filter(Boolean).join("\n");
}

function resumeText(resume: MatchResumeInput): string {
  return [resume.summary, resume.evidenceText, resume.content].filter(Boolean).join("\n");
}

export function parseSalaryRangeK(text: string | undefined | null): SalaryRangeK | undefined {
  if (!text || !text.trim()) return undefined;
  const raw = text.trim();
  const normalized = raw.replace(/，/g, ",").replace(/／/g, "/");

  const monthlyRange = normalized.match(
    /(\d+(?:\.\d+)?)\s*(?:k|K|千)?\s*[-–—~至到]\s*(\d+(?:\.\d+)?)\s*(?:k|K|千)/,
  );
  if (monthlyRange) {
    const min = Number(monthlyRange[1]);
    const max = Number(monthlyRange[2]);
    if (Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max >= 0) {
      return { min: Math.min(min, max), max: Math.max(min, max), raw };
    }
  }

  const monthlySingle = normalized.match(/(\d+(?:\.\d+)?)\s*(?:k|K|千)/);
  if (monthlySingle) {
    const value = Number(monthlySingle[1]);
    if (Number.isFinite(value) && value >= 0) {
      return { min: value, max: value, raw };
    }
  }

  const annualWan = normalized.match(
    /(\d+(?:\.\d+)?)\s*[-–—~至到]\s*(\d+(?:\.\d+)?)\s*万\s*(?:\/|每)?\s*年/,
  );
  if (annualWan) {
    const minAnnual = Number(annualWan[1]);
    const maxAnnual = Number(annualWan[2]);
    if (Number.isFinite(minAnnual) && Number.isFinite(maxAnnual)) {
      return {
        min: Math.round((Math.min(minAnnual, maxAnnual) * 10) / 1.2),
        max: Math.round((Math.max(minAnnual, maxAnnual) * 10) / 1.2),
        raw,
      };
    }
  }
  return undefined;
}

function validRange(range: SalaryRangeK | undefined): SalaryRangeK | undefined {
  if (!range) return undefined;
  const min = Number(range.min);
  const max = Number(range.max);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < 0) return undefined;
  return { min: Math.min(min, max), max: Math.max(min, max), raw: range.raw };
}

function parseMinYears(text: string): number | undefined {
  const range = text.match(/(\d+(?:\.\d+)?)\s*[-–—~至到]\s*\d+(?:\.\d+)?\s*年/);
  if (range) {
    const value = Number(range[1]);
    return Number.isFinite(value) ? value : undefined;
  }
  const minimum = text.match(/(\d+(?:\.\d+)?)\s*年(?:以上)?(?:相关)?(?:工作|产品|运营|开发|经验)/);
  if (minimum) {
    const value = Number(minimum[1]);
    return Number.isFinite(value) ? value : undefined;
  }
  const generic = text.match(/(\d+(?:\.\d+)?)\s*年(?:以上)?/);
  if (generic) {
    const value = Number(generic[1]);
    return Number.isFinite(value) ? value : undefined;
  }
  return undefined;
}

function candidateYears(resume: MatchResumeInput): number | undefined {
  if (typeof resume.yearsExperience === "number" && Number.isFinite(resume.yearsExperience)) {
    return Math.max(0, resume.yearsExperience);
  }
  const text = resumeText(resume);
  const match = text.match(/(\d+(?:\.\d+)?)\s*年[^。；\n]{0,16}?(?:经验|经历)/);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : undefined;
}

const CITY_ALIASES: Record<string, string> = {
  北京市: "北京",
  北京: "北京",
  上海市: "上海",
  上海: "上海",
  深圳市: "深圳",
  深圳: "深圳",
  广州市: "广州",
  广州: "广州",
  杭州市: "杭州",
  杭州: "杭州",
  成都市: "成都",
  成都: "成都",
  南京市: "南京",
  南京: "南京",
  武汉市: "武汉",
  武汉: "武汉",
  西安市: "西安",
  西安: "西安",
  苏州市: "苏州",
  苏州: "苏州",
  云城: "云城",
  远程: "远程",
  remote: "远程",
};

function normalizeLocations(value: unknown): string[] {
  const rawValues = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value.split(/[/、,，;；\n]/)
      : [];
  const locations = new Set<string>();
  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (!trimmed || /未知|面议|不限|unknown/i.test(trimmed)) continue;
    if (/远程|remote/i.test(trimmed)) locations.add("远程");
    for (const [alias, city] of Object.entries(CITY_ALIASES)) {
      if (trimmed.toLowerCase().includes(alias.toLowerCase())) locations.add(city);
    }
  }
  return [...locations];
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function dimension(
  key: MatchDimensionKey,
  label: string,
  score: number,
  status: MatchDimension["status"],
  evidence: string[],
  matched: string[] = [],
  missing: string[] = [],
): MatchDimension {
  return {
    key,
    label,
    weight: MATCH_WEIGHTS[key],
    score: clampScore(score),
    status,
    evidence: evidence.filter(Boolean),
    matched,
    missing,
  };
}

function scoreSkills(job: MatchJobInput, resume: MatchResumeInput): MatchDimension {
  const explicitRequired = normalizeSkillList([
    ...(Array.isArray(job.requiredSkills) ? job.requiredSkills : []),
    ...(Array.isArray(job.skills) ? job.skills : []),
  ]);
  const required = explicitRequired.length
    ? explicitRequired
    : extractSkillsFromText(jobText(job));
  const explicitResume = normalizeSkillList(resume.skills);
  const resumeSkills = explicitResume.length
    ? explicitResume
    : extractSkillsFromText(resumeText(resume));
  const resumeContentLength = resumeText(resume).replace(/\s/g, "").length;

  if (!required.length) {
    return dimension(
      "skills",
      "技能",
      INSUFFICIENT_SCORE,
      "insufficient",
      ["岗位描述没有可识别的明确技能要求，不能按完全匹配处理。"],
      resumeSkills,
    );
  }
  if (!resumeSkills.length) {
    const insufficient = resumeContentLength < 40;
    return dimension(
      "skills",
      "技能",
      insufficient ? INSUFFICIENT_SCORE : 0,
      insufficient ? "insufficient" : "unmet",
      [
        insufficient
          ? "简历结构化内容不足，无法判断岗位要求的技能；未按已满足处理。"
          : `简历中未识别出岗位要求的技能：${required.join("、")}。`,
      ],
      [],
      required,
    );
  }

  const resumeKeys = new Set(resumeSkills.map(normalizeToken));
  const matched = required.filter(skill => resumeKeys.has(normalizeToken(skill)));
  const missing = required.filter(skill => !resumeKeys.has(normalizeToken(skill)));
  const score = (matched.length / required.length) * 100;
  const status = matched.length === required.length
    ? "matched"
    : matched.length > 0
      ? "partial"
      : "unmet";
  return dimension(
    "skills",
    "技能",
    score,
    status,
    [
      `岗位要求 ${required.length} 项，简历命中 ${matched.length} 项。`,
      matched.length ? `已满足：${matched.join("、")}。` : "没有识别到重合技能。",
      missing.length ? `待补充证据：${missing.join("、")}。` : "必需技能均有对应证据。",
    ],
    matched,
    missing,
  );
}

function scoreExperience(job: MatchJobInput, resume: MatchResumeInput): MatchDimension {
  const required = typeof job.minYears === "number" && Number.isFinite(job.minYears)
    ? Math.max(0, job.minYears)
    : parseMinYears(jobText(job));
  const actual = candidateYears(resume);

  if (required === undefined || actual === undefined) {
    return dimension(
      "experience",
      "经验",
      INSUFFICIENT_SCORE,
      "insufficient",
      [
        required === undefined
          ? "岗位未明确最低经验年限，无法完整比较。"
          : `岗位要求至少 ${required} 年，但简历经验年限缺失。`,
        actual === undefined && required !== undefined ? "简历未提供可核验的经验年限。" : "",
      ],
    );
  }

  const score = required === 0 ? 100 : Math.min(100, (actual / required) * 100);
  const status = actual >= required ? "matched" : score >= 70 ? "partial" : "unmet";
  return dimension(
    "experience",
    "经验",
    score,
    status,
    [`岗位最低经验 ${required} 年；简历结构化经验 ${actual} 年。`],
    actual >= required ? [`${actual} 年经验达到岗位要求`] : [],
    actual < required ? [`经验年限相差 ${Math.round((required - actual) * 10) / 10} 年`] : [],
  );
}

function scoreSalary(job: MatchJobInput, resume: MatchResumeInput): MatchDimension {
  const jobRange = validRange(job.salaryRangeK) || parseSalaryRangeK(job.salary);
  const resumeRange =
    validRange(resume.expectedSalaryRangeK) || parseSalaryRangeK(resume.expectedSalary);

  if (!jobRange || !resumeRange) {
    return dimension(
      "salary",
      "薪资",
      INSUFFICIENT_SCORE,
      "insufficient",
      [
        !jobRange
          ? "岗位缺少可比较的薪资范围（未知或无法结构化）。"
          : `岗位薪资范围约 ${jobRange.min}-${jobRange.max}K/月。`,
        !resumeRange
          ? "简历未提供明确期望薪资，不能视为薪资完全匹配。"
          : `简历期望约 ${resumeRange.min}-${resumeRange.max}K/月。`,
      ],
    );
  }

  const overlap = Math.min(jobRange.max, resumeRange.max) - Math.max(jobRange.min, resumeRange.min);
  if (overlap >= 0) {
    const denominator = Math.max(1, Math.min(jobRange.max - jobRange.min, resumeRange.max - resumeRange.min));
    const ratio = Math.max(0, Math.min(1, overlap / denominator));
    const score = 70 + ratio * 30;
    return dimension(
      "salary",
      "薪资",
      score,
      ratio >= 0.5 ? "matched" : "partial",
      [
        `岗位 ${jobRange.min}-${jobRange.max}K；期望 ${resumeRange.min}-${resumeRange.max}K，存在重叠区间。`,
      ],
      ["双方薪资范围有重叠"],
      ratio < 0.5 ? ["重叠区间较小，仍需确认具体月薪与总包"] : [],
    );
  }

  const distance = Math.max(jobRange.min, resumeRange.min) - Math.min(jobRange.max, resumeRange.max);
  const score = clampScore(Math.max(0, 45 - distance * 5));
  return dimension(
    "salary",
    "薪资",
    score,
    score > 0 ? "partial" : "unmet",
    [
      `岗位 ${jobRange.min}-${jobRange.max}K；期望 ${resumeRange.min}-${resumeRange.max}K，暂无重叠。`,
      `区间最近差距约 ${Math.round(distance)}K/月。`,
    ],
    [],
    ["薪资预期尚未对齐"],
  );
}

function scoreLocation(job: MatchJobInput, resume: MatchResumeInput): MatchDimension {
  const jobLocations = normalizeLocations(job.location);
  const resumeLocations = normalizeLocations(
    resume.locations !== undefined ? resume.locations : resume.location,
  );

  if (!jobLocations.length || !resumeLocations.length) {
    return dimension(
      "location",
      "地点",
      INSUFFICIENT_SCORE,
      "insufficient",
      [
        !jobLocations.length
          ? "岗位工作地点未知或无法识别。"
          : `岗位地点：${jobLocations.join("、")}。`,
        !resumeLocations.length
          ? "简历未提供现居或期望地点，不能按完全匹配处理。"
          : `简历地点：${resumeLocations.join("、")}。`,
      ],
    );
  }

  const remoteCompatible = jobLocations.includes("远程");
  const matched = remoteCompatible || jobLocations.some(city => resumeLocations.includes(city));
  return dimension(
    "location",
    "地点",
    matched ? 100 : 0,
    matched ? "matched" : "unmet",
    [
      `岗位地点：${jobLocations.join("、")}；简历地点：${resumeLocations.join("、")}。`,
      matched ? "存在一致地点或远程安排。" : "未发现一致城市，需确认通勤、搬迁或远程安排。",
    ],
    matched ? ["地点存在交集"] : [],
    matched ? [] : ["工作地点不一致"],
  );
}

function evidenceFromDimensions(dimensions: MatchDimension[]): {
  satisfied: MatchEvidenceItem[];
  gaps: MatchEvidenceItem[];
  insufficient: MatchEvidenceItem[];
} {
  const satisfied: MatchEvidenceItem[] = [];
  const gaps: MatchEvidenceItem[] = [];
  const insufficient: MatchEvidenceItem[] = [];

  for (const item of dimensions) {
    const base = { dimension: item.key };
    if (item.status === "matched" || item.status === "partial") {
      satisfied.push({
        ...base,
        id: `${item.key}-satisfied`,
        kind: "satisfied",
        text: `${item.label} ${item.score} 分（权重 ${item.weight}%）：${item.evidence.join(" ")}`,
      });
    }
    if (item.status === "unmet" || item.status === "partial") {
      gaps.push({
        ...base,
        id: `${item.key}-gap`,
        kind: "gap",
        text: `${item.label}：${item.missing.length ? item.missing.join("、") : item.evidence.join(" ")}`,
      });
    }
    if (item.status === "insufficient") {
      insufficient.push({
        ...base,
        id: `${item.key}-unknown`,
        kind: "insufficient",
        text: `${item.label}：${item.evidence.join(" ")}`,
      });
    }
  }
  return { satisfied, gaps, insufficient };
}

export function calculateMatchResult(
  job: MatchJobInput,
  resume: MatchResumeInput,
): MatchResult {
  const dimensions = [
    scoreSkills(job, resume),
    scoreExperience(job, resume),
    scoreSalary(job, resume),
    scoreLocation(job, resume),
  ];
  const weighted = dimensions.reduce(
    (sum, item) => sum + item.score * MATCH_WEIGHTS[item.key],
    0,
  );
  const total = clampScore(weighted / 100);
  const evidence = evidenceFromDimensions(dimensions);
  const unknownCount = dimensions.filter(item => item.status === "insufficient").length;
  const completeness = unknownCount === 0 ? "high" : unknownCount === 1 ? "medium" : "low";
  const summary =
    `确定性规则总分 ${total}/100（技能 50%、经验 20%、薪资 15%、地点 15%）。` +
    `已满足或部分满足 ${evidence.satisfied.length} 个维度，待补差距 ${evidence.gaps.length} 项，` +
    `${evidence.insufficient.length} 个维度信息不足。信息不足按 ${INSUFFICIENT_SCORE} 分中性处理，不代表完全匹配。`;

  return {
    ruleVersion: MATCH_RULE_VERSION,
    total,
    dimensions,
    ...evidence,
    summary,
    completeness,
  };
}

// 语义化别名，方便跨模块和测试按评分函数名称引用。
export const calculateMatchScore = calculateMatchResult;
export const scoreMatch = calculateMatchResult;

export function buildCustomizationItems(
  result: MatchResult,
  job: MatchJobInput,
): CustomizationItem[] {
  const items: CustomizationItem[] = [];
  const skillDimension = result.dimensions.find(item => item.key === "skills");
  const missingSkills = skillDimension?.missing || [];
  for (const skill of missingSkills.slice(0, 6)) {
    items.push({
      id: `custom-skill-${hashText(skill)}`,
      text: `补充「${skill}」的项目证据`,
      detail: `结合目标岗位「${job.title || "未命名岗位"}」，在简历中写清使用场景、个人动作和可验证结果；没有真实经历时不要编造。`,
      done: false,
    });
  }

  for (const dimension of result.dimensions) {
    if (dimension.key === "skills") continue;
    if (dimension.status === "unmet" || dimension.status === "partial") {
      items.push({
        id: `custom-gap-${dimension.key}`,
        text:
          dimension.key === "experience"
            ? "补充与岗位年限要求相关的经验说明"
            : dimension.key === "salary"
              ? "确认薪资预期并准备沟通口径"
              : "确认工作地点、通勤或搬迁安排",
        detail: dimension.evidence.join(" "),
        done: false,
      });
    } else if (dimension.status === "insufficient") {
      items.push({
        id: `custom-unknown-${dimension.key}`,
        text:
          dimension.key === "experience"
            ? "补充可核验的工作年限与代表经历"
            : dimension.key === "salary"
              ? "补充期望薪资范围（未知时保留待确认）"
              : "补充现居／期望工作地点",
        detail: dimension.evidence.join(" "),
        done: false,
      });
    }
  }

  if (!items.length) {
    items.push({
      id: "custom-final-review",
      text: "按目标岗位逐条复核简历表述",
      detail: "当前规则未发现明显差距；仍需人工核对业务细节、真实性和岗位最新要求。",
      done: false,
    });
  }
  return items;
}

export function buildCustomSummary(result: MatchResult, jobTitle: string, company: string): string {
  const topGaps = result.gaps.slice(0, 3).map(item => item.text).join("\n- ");
  const unknown = result.insufficient.slice(0, 3).map(item => item.text).join("\n- ");
  return [
    `目标：${company || "未知公司"} · ${jobTitle || "未知岗位"}`,
    `匹配摘要：${result.summary}`,
    topGaps ? `优先调整：\n- ${topGaps}` : "优先调整：暂无明确未满足项，仍需人工复核。",
    unknown ? `待补充信息：\n- ${unknown}` : "待补充信息：无。",
    "说明：以上为本地确定性规则结果，不是大模型分析，也不代表招聘方结论。",
  ].join("\n\n");
}
