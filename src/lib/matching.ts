import type {
  CustomizationItem,
  FollowUpDraft,
  FollowUpTask,
  JobSnapshot,
  MatchCustomization,
  MatchDimensionResult,
  MatchDimensionStatus,
  MatchReport,
  ResumeProfile,
  ResumeSnapshot,
} from "@contracts/careerFlow";
import {
  LOCAL_PERSISTENCE_LABEL,
  MATCH_WEIGHTS,
} from "@contracts/careerFlow";
import type { OfficialJob } from "@contracts/jobs";

/**
 * 本地确定性匹配引擎（不使用大模型、不使用随机数）。
 * 权重：技能 50%、经验 20%、薪资 15%、地点 15%。
 *
 * 信息不足规则（固定且可测试）：
 * - 岗位侧缺技能/经验/薪资/地点：该维度 50 分，状态 insufficient。
 * - 简历侧缺技能/经验/薪资/地点：该维度 50 分（技能为 0 分），状态 insufficient。
 * - 缺失信息不会被当作完全匹配，也不会产生 NaN、负分或超过 100 分。
 */

const DIMENSION_META = {
  skills: { label: "技能匹配", weight: MATCH_WEIGHTS.skills },
  experience: { label: "经验匹配", weight: MATCH_WEIGHTS.experience },
  salary: { label: "薪资匹配", weight: MATCH_WEIGHTS.salary },
  location: { label: "地点匹配", weight: MATCH_WEIGHTS.location },
} as const;

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function normalizeToken(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_\-—–·•/\\|,，、;；:：()（）[\]【】'"“”]+/g, "");
}

const SYNONYM_GROUPS: string[][] = [
  ["ai", "人工智能", "大模型", "llm", "aigc", "生成式ai", "机器学习", "深度学习"],
  ["产品经理", "产品", "pm", "productmanager", "product manager"],
  ["rag", "检索增强", "检索增强生成", "知识库"],
  ["agent", "智能体", "agent编排", "智能体编排"],
  ["prompt", "提示词", "提示工程"],
  ["sql", "取数", "结构化查询"],
  ["ab实验", "abtest", "a/b测试", "a/b实验", "实验"],
  ["海外", "出海", "国际化", "跨境", "跨区域客户管理"],
  ["游戏", "游戏行业", "game", "gaming"],
  ["搜索", "搜索产品", "搜索引擎", "搜索质量"],
  ["广告", "商业化", "变现", "adsdk", "广告sdk"],
  ["汽车", "智能汽车", "车机", "座舱", "智能座舱", "智驾", "智能驾驶", "自动驾驶"],
  ["内容", "内容生态", "内容运营", "创作者", "创作者增长", "创作者运营"],
  ["企业服务", "saas", "b端", "tob", "b2b"],
  ["英语", "english", "英文"],
  ["银行", "金融", "fintech"],
  ["数据产品", "数据", "数据驱动", "数据分析", "数据监控", "数据运营"],
  ["平台产品", "平台", "中台"],
  ["语音交互", "语音", "对话"],
  ["运营", "活动运营"],
  ["sdk", "api", "开放平台"],
  ["需求分析", "需求"],
];

const NORMALIZED_GROUPS = SYNONYM_GROUPS.map(group => group.map(normalizeToken));

function expandedConcepts(value: string): Set<string> {
  const normalized = normalizeToken(value);
  const concepts = new Set<string>();
  if (!normalized) return concepts;
  concepts.add(normalized);
  for (const group of NORMALIZED_GROUPS) {
    const touched = group.some(member => {
      if (!member) return false;
      if (member === normalized) return true;
      const normalizedLength = Array.from(normalized).length;
      const memberLength = Array.from(member).length;
      if (normalizedLength < 2 || memberLength < 2) return false;
      return normalized.includes(member) || member.includes(normalized);
    });
    if (touched) {
      for (const member of group) concepts.add(member);
    }
  }
  return concepts;
}

/** 技能同义词、大小写、重复关键词都通过归一化后的概念集合比较。 */
export function tokensMatch(left: string, right: string): boolean {
  if (!normalizeToken(left) || !normalizeToken(right)) return false;
  const leftConcepts = expandedConcepts(left);
  for (const concept of expandedConcepts(right)) {
    if (leftConcepts.has(concept)) return true;
  }
  return false;
}

export function uniqueSkills(skills: string[] | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of skills ?? []) {
    if (typeof raw !== "string") continue;
    const display = raw.trim();
    const key = normalizeToken(display);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(display);
  }
  return result;
}

const SKILL_DICTIONARY = [
  "AI", "大模型", "RAG", "Agent 编排", "Prompt", "知识库", "大模型评测",
  "产品经理", "平台产品", "数据分析", "SQL", "AB实验", "游戏", "搜索",
  "广告 SDK", "商业化", "海外", "汽车", "智能座舱", "智驾", "内容运营",
  "创作者增长", "数据监控", "内容生态", "企业服务", "SaaS", "B端", "英语",
  "银行", "金融", "数据产品", "需求分析", "SDK", "API", "语音交互", "推荐",
  "运营", "项目管理", "跨区域客户管理",
];

/** 官网岗位没有结构化技能字段时，从标题/职责/要求中抽取固定词表。 */
export function extractJobSkills(job: OfficialJob): string[] {
  const explicit = uniqueSkills(job.skills);
  if (explicit.length) return explicit;
  const corpus = normalizeToken(
    [job.title, job.description, job.requirement, job.department ?? ""].join(" "),
  );
  return SKILL_DICTIONARY.filter(skill => {
    const normalized = normalizeToken(skill);
    return normalized.length >= 2 && corpus.includes(normalized);
  });
}

export function parseExperienceYears(
  input: string | number | null | undefined,
): number | null {
  if (typeof input === "number") {
    return Number.isFinite(input) && input >= 0 ? input : null;
  }
  if (typeof input !== "string" || !input.trim()) return null;
  const text = input.normalize("NFKC");
  if (/(不限|无要求|经验不限)/.test(text)) return null;
  const range = text.match(/(\d+(?:\.\d+)?)\s*[-~至到—–]\s*(\d+(?:\.\d+)?)\s*年/);
  if (range) {
    const min = Number(range[1]);
    return Number.isFinite(min) ? min : null;
  }
  const single = text.match(/(\d+(?:\.\d+)?)\s*年/);
  if (single) {
    const value = Number(single[1]);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

export interface SalaryRange {
  min: number;
  max: number;
  raw: string;
}

function toK(value: number, unit: string): number {
  const normalizedUnit = unit.toLowerCase();
  if (normalizedUnit === "万") return value * 10;
  if (normalizedUnit === "k" || normalizedUnit === "千") return value;
  if (value >= 1000) return value / 1000;
  return value;
}

/** 解析 “25-45K”“1.5-2.5万”“20K” 等常见写法；无法解析时返回 null。 */
export function parseSalaryRange(
  input: string | number | null | undefined,
): SalaryRange | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    return { min: input, max: input, raw: `${input}K` };
  }
  if (typeof input !== "string" || !input.trim()) return null;
  const raw = input.trim();
  if (/(面议|保密|不限)/.test(raw)) return null;
  const text = raw.normalize("NFKC").toUpperCase();
  const match = text.match(
    /(\d+(?:\.\d+)?)\s*(万|K|千)?\s*(?:[-~至到—–]\s*(\d+(?:\.\d+)?)\s*(万|K|千)?)?/,
  );
  if (!match) return null;
  const unit = match[2] || match[4] || "";
  const first = Number(match[1]);
  const second = match[3] ? Number(match[3]) : first;
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;
  const a = toK(first, unit);
  const b = toK(second, unit);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
  return { min: Math.min(a, b), max: Math.max(a, b), raw };
}

const KNOWN_CITIES = [
  "北京", "上海", "广州", "深圳", "杭州", "成都", "武汉", "南京", "苏州",
  "合肥", "重庆", "芜湖", "西安", "长沙", "厦门", "青岛", "天津", "云城",
  "远程",
];

export function extractCities(value: string | null | undefined): string[] {
  if (!value) return [];
  return KNOWN_CITIES.filter(city => value.includes(city));
}

function dimension(
  key: keyof typeof DIMENSION_META,
  score: number,
  status: MatchDimensionStatus,
  evidence: string,
  missing: string[] = [],
): MatchDimensionResult {
  return {
    key,
    label: DIMENSION_META[key].label,
    weight: DIMENSION_META[key].weight,
    score: clampScore(score),
    status,
    evidence,
    missing,
  };
}

export interface MatchInputOptions {
  now?: Date;
  reportId?: string;
}

function makeReportId(jobId: string, resumeId: string, now: Date): string {
  const safe = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return `rpt-${safe(jobId) || "job"}-${safe(resumeId) || "resume"}-${now.getTime()}`;
}

function jobSnapshotOf(job: OfficialJob): JobSnapshot {
  return {
    jobId: job.id,
    company: job.company,
    title: job.title,
    location: job.location,
    description: job.description,
    requirement: job.requirement,
    skills: [...(job.skills ?? [])],
    salaryRange: job.salaryRange?.trim() || null,
    experienceYears:
      typeof job.experienceYears === "number" &&
      Number.isFinite(job.experienceYears)
        ? job.experienceYears
        : null,
    url: job.url,
    source:
      job.source === "official" || job.source === "local-fixture"
        ? job.source
        : "unknown",
  };
}

function resumeSnapshotOf(profile: ResumeProfile): ResumeSnapshot {
  return {
    resumeId: profile.resumeId,
    name: profile.name,
    skills: [...profile.skills],
    experienceYears: profile.experienceYears,
    expectedSalary: profile.expectedSalary,
    preferredLocations: [...profile.preferredLocations],
    summary: profile.summary,
    source: profile.source,
  };
}

function matchSkills(
  jobSkills: string[],
  resumeSkills: string[],
): {
  result: MatchDimensionResult;
  matched: string[];
  missing: string[];
  resumeEmpty: boolean;
} {
  if (!jobSkills.length) {
    return {
      result: dimension(
        "skills",
        50,
        "insufficient",
        "岗位没有提供可评估的技能要求，技能维度按信息不足的 50 分计，不视为完全匹配。",
        ["岗位技能信息不足"],
      ),
      matched: [],
      missing: [],
      resumeEmpty: resumeSkills.length === 0,
    };
  }
  if (!resumeSkills.length) {
    return {
      result: dimension(
        "skills",
        0,
        "insufficient",
        `岗位要求 ${jobSkills.length} 项技能，但简历没有可评估的技能信息，按 0 分计。`,
        ["简历技能信息为空"],
      ),
      matched: [],
      missing: jobSkills,
      resumeEmpty: true,
    };
  }
  const matched: string[] = [];
  const missing: string[] = [];
  for (const jobSkill of jobSkills) {
    if (resumeSkills.some(resumeSkill => tokensMatch(jobSkill, resumeSkill))) {
      matched.push(jobSkill);
    } else {
      missing.push(jobSkill);
    }
  }
  const score = (matched.length / jobSkills.length) * 100;
  const status: MatchDimensionStatus =
    missing.length === 0 ? "matched" : matched.length ? "partial" : "unmatched";
  const evidence = `岗位要求 ${jobSkills.length} 项技能，简历覆盖 ${matched.length} 项${
    matched.length ? `（${matched.join("、")}）` : ""
  }${missing.length ? `；未覆盖：${missing.join("、")}` : ""}。`;
  return {
    result: dimension("skills", score, status, evidence, missing),
    matched,
    missing,
    resumeEmpty: false,
  };
}

function matchExperience(
  jobRequired: number | null,
  resumeYears: number | null,
): MatchDimensionResult {
  if (jobRequired === null) {
    return dimension(
      "experience",
      50,
      "insufficient",
      "岗位没有提供经验年限，经验维度按信息不足的 50 分计，不视为完全匹配。",
      ["岗位经验年限未知"],
    );
  }
  if (resumeYears === null) {
    return dimension(
      "experience",
      50,
      "insufficient",
      `岗位要求 ${jobRequired} 年经验，但简历没有经验年限信息，按信息不足的 50 分计。`,
      ["简历经验年限未知"],
    );
  }
  if (jobRequired <= 0 || resumeYears >= jobRequired) {
    return dimension(
      "experience",
      100,
      "matched",
      `岗位要求 ${jobRequired} 年经验，简历 ${resumeYears} 年，满足要求。`,
    );
  }
  const score = (resumeYears / jobRequired) * 100;
  return dimension(
    "experience",
    score,
    score > 0 ? "partial" : "unmatched",
    `岗位要求 ${jobRequired} 年经验，简历 ${resumeYears} 年，差 ${jobRequired - resumeYears} 年。`,
  );
}

function matchSalary(
  jobRange: SalaryRange | null,
  resumeRange: SalaryRange | null,
): MatchDimensionResult {
  if (!jobRange) {
    return dimension(
      "salary",
      50,
      "insufficient",
      "岗位没有提供可解析的薪资范围，薪资维度按信息不足的 50 分计，不视为完全匹配。",
      ["岗位薪资未知"],
    );
  }
  if (!resumeRange) {
    return dimension(
      "salary",
      50,
      "insufficient",
      "简历没有提供可解析的期望薪资，薪资维度按信息不足的 50 分计，不视为完全匹配。",
      ["简历期望薪资未知"],
    );
  }
  const jobText = `${jobRange.min}-${jobRange.max}K`;
  const resumeText = `${resumeRange.min}-${resumeRange.max}K`;
  if (resumeRange.min <= jobRange.max && resumeRange.max >= jobRange.min) {
    return dimension(
      "salary",
      100,
      "matched",
      `岗位 ${jobText}，期望 ${resumeText}，存在重叠区间。`,
    );
  }
  if (resumeRange.min > jobRange.max) {
    const gap = resumeRange.min - jobRange.max;
    const score = clampScore(100 - (gap / jobRange.max) * 100);
    return dimension(
      "salary",
      score,
      score > 0 ? "partial" : "unmatched",
      `岗位 ${jobText}，期望 ${resumeText}，期望下限高于岗位上限 ${gap}K。`,
    );
  }
  return dimension(
    "salary",
    100,
    "matched",
    `岗位 ${jobText}，期望 ${resumeText}，岗位薪资高于期望。`,
  );
}

function matchLocation(
  jobLocation: string,
  preferredLocations: string[],
): MatchDimensionResult {
  const jobCities = extractCities(jobLocation);
  const resumeCities = extractCities(preferredLocations.join(" "));
  if (!jobCities.length) {
    return dimension(
      "location",
      50,
      "insufficient",
      "岗位没有提供可识别的城市信息，地点维度按信息不足的 50 分计，不视为完全匹配。",
      ["岗位地点未知"],
    );
  }
  if (!resumeCities.length) {
    return dimension(
      "location",
      50,
      "insufficient",
      "简历没有提供可识别的期望城市，地点维度按信息不足的 50 分计，不视为完全匹配。",
      ["简历期望城市未知"],
    );
  }
  if (
    jobCities.includes("远程") ||
    resumeCities.includes("远程") ||
    jobCities.some(city => resumeCities.includes(city))
  ) {
    const shared = jobCities.filter(city => resumeCities.includes(city));
    return dimension(
      "location",
      100,
      "matched",
      `岗位地点 ${jobLocation}，期望城市 ${preferredLocations.join("、")}${
        shared.length ? `，共同城市：${shared.join("、")}` : "，包含远程"
      }。`,
    );
  }
  return dimension(
    "location",
    0,
    "unmatched",
    `岗位地点 ${jobLocation}，期望城市 ${preferredLocations.join("、")}，没有共同城市或远程选项。`,
  );
}

function buildSummaryLists(
  skills: ReturnType<typeof matchSkills>,
  experience: MatchDimensionResult,
  salary: MatchDimensionResult,
  location: MatchDimensionResult,
  jobSkills: string[],
  resumeSkills: string[],
): { satisfied: string[]; unmet: string[]; insufficient: string[] } {
  const satisfied: string[] = [];
  const unmet: string[] = [];
  const insufficient: string[] = [];

  if (!jobSkills.length) {
    insufficient.push("岗位技能信息不足，无法判断技能覆盖。");
  } else if (skills.resumeEmpty) {
    insufficient.push("简历技能信息为空，技能维度按 0 分计。");
  } else {
    for (const skill of skills.matched) {
      const source = resumeSkills.filter(resumeSkill => tokensMatch(skill, resumeSkill));
      satisfied.push(`技能「${skill}」：简历中「${source.join("、")}」可对应。`);
    }
    for (const skill of skills.missing) {
      unmet.push(`技能「${skill}」：简历技能中未找到对应表达。`);
    }
  }

  if (experience.status === "matched") satisfied.push(`经验：${experience.evidence}`);
  else if (experience.status === "insufficient") insufficient.push(`经验：${experience.evidence}`);
  else unmet.push(`经验：${experience.evidence}`);

  if (salary.status === "matched") satisfied.push(`薪资：${salary.evidence}`);
  else if (salary.status === "insufficient") insufficient.push(`薪资：${salary.evidence}`);
  else unmet.push(`薪资：${salary.evidence}`);

  if (location.status === "matched") satisfied.push(`地点：${location.evidence}`);
  else if (location.status === "insufficient") insufficient.push(`地点：${location.evidence}`);
  else unmet.push(`地点：${location.evidence}`);

  return { satisfied, unmet, insufficient };
}

export function buildCustomization(input: {
  jobSnapshot: JobSnapshot;
  resumeSnapshot: ResumeSnapshot;
  dimensions: MatchDimensionResult[];
  score: number;
  nowISO: string;
}): MatchCustomization {
  const { jobSnapshot, resumeSnapshot, dimensions, score, nowISO } = input;
  const items: CustomizationItem[] = [];
  const add = (text: string) => {
    if (items.some(item => item.text === text)) return;
    items.push({
      id: `custom-gap-${items.length + 1}`,
      text,
      done: false,
      source: "gap",
    });
  };

  const skills = dimensions.find(item => item.key === "skills");
  if (skills) {
    for (const missing of skills.missing.slice(0, 4)) {
      add(`在简历中补充与「${missing}」相关的项目背景、动作和结果证据。`);
    }
    if (skills.status === "insufficient" && skills.missing.length === 0) {
      add("补齐岗位技能要求或简历技能信息后，重新生成匹配报告。");
    }
  }
  const experience = dimensions.find(item => item.key === "experience");
  if (experience && (experience.status === "partial" || experience.status === "unmatched")) {
    add(`经验年限存在差距：${experience.evidence} 用项目深度或可迁移经验补充说明。`);
  } else if (experience?.status === "insufficient") {
    add("补齐岗位或简历的经验年限信息后，再判断经验匹配。");
  }
  const salary = dimensions.find(item => item.key === "salary");
  if (salary && (salary.status === "partial" || salary.status === "unmatched")) {
    add(
      `准备薪资沟通口径：岗位 ${jobSnapshot.salaryRange ?? "未知"}，期望 ${resumeSnapshot.expectedSalary ?? "未知"}；先谈总包与职责范围。`,
    );
  } else if (salary?.status === "insufficient") {
    add("确认岗位薪资区间或简历期望薪资，避免信息不足导致误判。");
  }
  const location = dimensions.find(item => item.key === "location");
  if (location && location.status === "unmatched") {
    add(
      `确认岗位地点 ${jobSnapshot.location} 的通勤／远程政策，并在简历中标注可接受城市：${resumeSnapshot.preferredLocations.join("、") || "待补充"}。`,
    );
  } else if (location?.status === "insufficient") {
    add("补齐岗位地点或期望城市信息后，再判断地点匹配。");
  }
  if (!items.length) {
    add(`围绕「${jobSnapshot.title}」补充一条可量化的近期成果，保持定制版聚焦。`);
  }

  const gapSummary = items
    .slice(0, 3)
    .map(item => item.text)
    .join(" ");
  return {
    summary: `针对「${jobSnapshot.title}」@${jobSnapshot.company}（匹配分 ${score}/100），${gapSummary} 原文件不改写，以下事项只用于定制准备。`,
    items: items.slice(0, 8),
    updatedAt: nowISO,
  };
}

export function createMatchReport(
  job: OfficialJob,
  profile: ResumeProfile,
  options: MatchInputOptions = {},
): MatchReport {
  const now = options.now ?? new Date();
  const nowISO = now.toISOString();
  const jobSnapshot = jobSnapshotOf(job);
  const resumeSnapshot = resumeSnapshotOf(profile);
  const jobSkills = extractJobSkills(job);
  const resumeSkills = uniqueSkills(profile.skills);
  const skills = matchSkills(jobSkills, resumeSkills);
  const jobRequiredExperience =
    jobSnapshot.experienceYears ?? parseExperienceYears(job.requirement);
  const experience = matchExperience(jobRequiredExperience, profile.experienceYears);
  const salary = matchSalary(
    parseSalaryRange(jobSnapshot.salaryRange),
    parseSalaryRange(profile.expectedSalary),
  );
  const location = matchLocation(
    jobSnapshot.location,
    profile.preferredLocations,
  );
  const dimensions = [
    skills.result,
    experience,
    salary,
    location,
  ];
  const totalScore = clampScore(
    dimensions.reduce(
      (sum, item) => sum + (item.score * item.weight) / 100,
      0,
    ),
  );
  const lists = buildSummaryLists(
    skills,
    experience,
    salary,
    location,
    jobSkills,
    resumeSkills,
  );
  return {
    id: options.reportId ?? makeReportId(job.id, profile.resumeId, now),
    jobId: job.id,
    resumeId: profile.resumeId,
    createdAt: nowISO,
    score: totalScore,
    dimensions,
    satisfied: lists.satisfied,
    unmet: lists.unmet,
    insufficient: lists.insufficient,
    jobSnapshot,
    resumeSnapshot,
    customization: buildCustomization({
      jobSnapshot,
      resumeSnapshot,
      dimensions,
      score: totalScore,
      nowISO,
    }),
    engine: "deterministic-local-rules-v1",
    persistenceLabel: LOCAL_PERSISTENCE_LABEL,
  };
}

export function matchLabel(score: number): string {
  if (score >= 85) return "高度匹配";
  if (score >= 70) return "较为匹配";
  if (score >= 50) return "需要校准";
  return "差距较大";
}

function addDaysISO(base: Date, days: number): string {
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return next.toISOString().slice(0, 10);
}

export function createFollowUpDraftFromReport(
  report: MatchReport,
  now = new Date(),
): FollowUpDraft {
  const focus =
    report.unmet[0] ??
    report.insufficient[0] ??
    "按定制事项逐条准备";
  return {
    title: `跟进「${report.jobSnapshot.title}」@${report.jobSnapshot.company}`,
    dueDate: addDaysISO(now, 3),
    note: `匹配分 ${report.score}/100。下一步：${focus}（报告 ${report.id}）`,
  };
}

export function isValidDateInput(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateFollowUpDraft(
  draft: FollowUpDraft,
  context: {
    reportId?: string;
    jobId?: string;
    resumeId?: string;
    existing: FollowUpTask[];
    editingId?: string;
  },
): string {
  if (!draft.title.trim()) return "请填写跟进事项标题。";
  if (!draft.dueDate) return "请选择下次跟进日期。";
  if (!isValidDateInput(draft.dueDate)) return "跟进日期格式不正确，请使用有效的 YYYY-MM-DD 日期。";
  const candidates = context.existing.filter(task => task.id !== context.editingId);
  const duplicated = candidates.find(task =>
    context.reportId
      ? task.reportId === context.reportId
      : task.jobId === (context.jobId ?? "") &&
        task.dueDate === draft.dueDate &&
        task.title.trim() === draft.title.trim(),
  );
  if (duplicated) {
    return "这条跟进任务已存在，请直接打开已有任务，避免重复创建。";
  }
  return "";
}

export function isDuplicateFollowUp(
  draft: FollowUpDraft,
  context: Parameters<typeof validateFollowUpDraft>[1],
): boolean {
  return validateFollowUpDraft(draft, context) ===
    "这条跟进任务已存在，请直接打开已有任务，避免重复创建。";
}

function tableCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function bulletText(value: string): string {
  return tableCell(value).trim();
}

/** 导出 Markdown 定制说明；不包含原简历全文，只使用本地快照与定制事项。 */
export function buildMatchReportMarkdown(report: MatchReport): string {
  const statusLabel: Record<MatchDimensionStatus, string> = {
    matched: "已满足",
    partial: "部分满足",
    unmatched: "未满足",
    insufficient: "信息不足",
  };
  const lines: string[] = [
    `# 简历定制说明：${tableCell(report.jobSnapshot.title)}`,
    "",
    `> 本地评测数据，仅保存在当前浏览器，不跨设备同步。生成引擎：确定性本地规则（不使用大模型）。`,
    "",
    "## 基本信息",
    "",
    `- 岗位：${tableCell(report.jobSnapshot.title)}`,
    `- 公司：${tableCell(report.jobSnapshot.company)}`,
    `- 地点：${tableCell(report.jobSnapshot.location || "未知")}`,
    `- 薪资：${tableCell(report.jobSnapshot.salaryRange || "未知")}`,
    `- 岗位 ID：${tableCell(report.jobSnapshot.jobId)}`,
    `- 简历：${tableCell(report.resumeSnapshot.name)}（${tableCell(report.resumeSnapshot.resumeId)}）`,
    `- 生成时间：${report.createdAt}`,
    `- 报告 ID：${report.id}`,
    `- 匹配总分：${report.score}/100（${matchLabel(report.score)}）`,
    "",
    "## 匹配摘要",
    "",
    "| 维度 | 权重 | 得分 | 状态 | 依据 |",
    "| --- | --- | --- | --- | --- |",
    ...report.dimensions.map(
      item =>
        `| ${tableCell(item.label)} | ${item.weight}% | ${item.score} | ${statusLabel[item.status]} | ${tableCell(item.evidence)} |`,
    ),
    "",
    "### 已满足项",
    "",
    ...(report.satisfied.length
      ? report.satisfied.map(item => `- ${bulletText(item)}`)
      : ["- 暂无可确认的已满足项。"]),
    "",
    "### 未满足项",
    "",
    ...(report.unmet.length
      ? report.unmet.map(item => `- ${bulletText(item)}`)
      : ["- 暂无明确未满足项。"]),
    "",
    "### 信息不足项",
    "",
    ...(report.insufficient.length
      ? report.insufficient.map(item => `- ${bulletText(item)}`)
      : ["- 暂无信息不足项。"]),
    "",
    "## 定制事项",
    "",
    ...(report.customization.items.some(item => item.text.trim())
      ? report.customization.items
          .filter(item => item.text.trim())
          .map(
            item => `- [${item.done ? "x" : " "}] ${bulletText(item.text)}`,
          )
      : ["- 暂无定制事项。"]),
    "",
    "## 补充说明",
    "",
    report.customization.summary.trim() || "（无）",
    "",
    "## 事实边界",
    "",
    `- 报告使用生成时快照；之后修改目标名单、岗位状态或定制事项不会改写本报告的评分与快照。`,
    `- ${report.persistenceLabel}`,
    "- 岗位、薪资与简历档案为评测样例数据，不代表企业官方实时信息。",
    "",
  ];
  return lines.join("\n");
}

export function markdownFileName(report: MatchReport): string {
  const safe = (value: string) =>
    value.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/-+/g, "-").slice(0, 40);
  return `匹配定制-${safe(report.jobSnapshot.company)}-${safe(report.jobSnapshot.title)}-${report.createdAt.slice(0, 10)}.md`;
}

export function customizationItemId(now = new Date()): string {
  return `custom-manual-${now.getTime()}`;
}
