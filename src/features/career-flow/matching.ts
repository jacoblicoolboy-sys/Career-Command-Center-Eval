import type {
  DimensionResult,
  EvaluationJob,
  MatchDimension,
  MatchResult,
  ResumeEvaluationProfile,
} from "./types";

const WEIGHTS: Record<MatchDimension, number> = {
  skills: 50,
  experience: 20,
  salary: 15,
  location: 15,
};

const LABELS: Record<MatchDimension, string> = {
  skills: "技能",
  experience: "经验",
  salary: "薪资",
  location: "地点",
};

const SKILL_ALIASES: Record<string, readonly string[]> = {
  ai: ["ai", "a.i.", "artificial intelligence", "人工智能", "人工智能（ai）"],
  llm: [
    "llm",
    "llms",
    "large language model",
    "large language models",
    "大模型",
    "大语言模型",
    "语言大模型",
    "大模型（llm）",
  ],
  javascript: ["js", "javascript", "java script", "ecmascript", "javascript（js）"],
  typescript: ["ts", "typescript", "type script", "typescript（ts）"],
  nodejs: ["node", "node.js", "nodejs", "node js", "node.js（nodejs）"],
  rag: [
    "rag",
    "retrieval augmented generation",
    "retrieval-augmented generation",
    "检索增强生成",
    "检索增强生成（rag）",
  ],
  react: ["react", "react.js", "reactjs"],
  vue: ["vue", "vue.js", "vuejs"],
  nextjs: ["next", "next.js", "nextjs"],
  machinelearning: ["ml", "machine learning", "机器学习"],
  deeplearning: ["dl", "deep learning", "深度学习"],
  nlp: ["nlp", "natural language processing", "自然语言处理"],
  computervision: ["cv", "computer vision", "计算机视觉"],
  aigc: ["aigc", "生成式人工智能", "生成式 ai"],
  kubernetes: ["k8s", "kubernetes"],
  postgresql: ["postgres", "postgresql"],
  mongodb: ["mongo", "mongodb"],
  golang: ["go", "golang"],
  cpp: ["c++", "cpp"],
  csharp: ["c#", "csharp"],
};

const SKILL_ALIAS_LOOKUP = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
  for (const alias of [...aliases, canonical]) {
    SKILL_ALIAS_LOOKUP.set(aliasLookupKey(alias), canonical);
  }
}

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.normalize("NFKC").trim() : "";
}

function aliasLookupKey(value: string): string {
  return normalizeText(value)
    .toLocaleLowerCase("en-US")
    .replace(/[\s._/\\-]+/g, "");
}

function canonicalSkill(value: unknown): string | null {
  const normalized = normalizeText(value).toLocaleLowerCase("en-US").replace(/\s+/g, " ");
  if (!normalized) return null;
  const lookupKey = aliasLookupKey(normalized);
  return SKILL_ALIAS_LOOKUP.get(lookupKey) ?? lookupKey;
}

interface SkillEntry {
  key: string;
  label: string;
}

function skillEntries(value: unknown): SkillEntry[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const entries: SkillEntry[] = [];
  for (const item of value) {
    const label = normalizeText(item);
    const key = canonicalSkill(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    entries.push({ key, label });
  }
  return entries;
}

function roundScore(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100) / 100;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "无效";
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function validNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validPositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

interface SalaryRange {
  min: number;
  max: number;
}

function salaryRange(min: unknown, max: unknown): SalaryRange | null {
  if (!validNonNegative(min) || !validNonNegative(max) || max < min) return null;
  return { min, max };
}

function formatRange(range: SalaryRange): string {
  return `${formatNumber(range.min)}–${formatNumber(range.max)}K`;
}

function normalizeCity(value: string): string {
  const normalized = normalizeText(value).toLocaleLowerCase("en-US");
  const city = normalized.match(/^(.+?)(?:市|city)(?:$|[^a-z])/i)?.[1] ?? normalized;
  return city.replace(/市$/g, "").trim();
}

function locationTokens(value: unknown): string[] {
  const normalized = normalizeText(value);
  if (!normalized) return [];
  return normalized
    .split(/[\s,，、/\\|;；·•()（）[\]【】]+/)
    .map(normalizeCity)
    .filter(Boolean);
}

const REMOTE_PATTERN = /远程|居家办公|在家办公|混合办公|\bremote\b|\bhybrid\b|work\s+from\s+home/i;
const REMOTE_NEGATION_PATTERN = /(?:不接受|不考虑|不支持|非|无|禁止)\s*(?:远程|混合办公)|\b(?:not|no)\s+(?:remote|hybrid)\b/i;

function hasRemoteArrangement(value: unknown): boolean {
  const normalized = normalizeText(value);
  return Boolean(
    normalized && REMOTE_PATTERN.test(normalized) && !REMOTE_NEGATION_PATTERN.test(normalized),
  );
}

function dimension(
  key: MatchDimension,
  score: number,
  status: DimensionResult["status"],
  evidence: string[],
): DimensionResult {
  return {
    key,
    label: LABELS[key],
    weight: WEIGHTS[key],
    score: roundScore(Math.min(WEIGHTS[key], Math.max(0, score))),
    status,
    evidence,
  };
}

/**
 * Deterministic weighted matching. Missing data always contributes zero; weights
 * are never redistributed to the dimensions that happen to have data.
 */
export function matchJobResume(
  job: EvaluationJob,
  profile: ResumeEvaluationProfile,
): MatchResult {
  const required = skillEntries(job.requiredSkills);
  const resumeSkills = skillEntries(profile.skills);
  const resumeSkillKeys = new Set(resumeSkills.map(entry => entry.key));
  const matchedSkills = required.filter(entry => resumeSkillKeys.has(entry.key));
  const missingSkills = required.filter(entry => !resumeSkillKeys.has(entry.key));

  let skillsRaw = 0;
  let skillsStatus: DimensionResult["status"] = "insufficient";
  let skillsEvidence: string;
  if (!required.length) {
    skillsEvidence = "岗位未提供有效技能要求，技能维度信息不足，计 0/50 分。";
  } else if (!resumeSkills.length) {
    skillsEvidence = `岗位列出 ${required.length} 项去重后的技能要求，但简历未提供有效技能，无法核对，计 0/50 分。`;
  } else {
    skillsRaw = (matchedSkills.length / required.length) * WEIGHTS.skills;
    skillsStatus = matchedSkills.length === required.length ? "met" : "unmet";
    const matchedText = matchedSkills.length
      ? `已覆盖 ${matchedSkills.map(entry => entry.label).join("、")}`
      : "尚无技能匹配";
    const missingText = missingSkills.length
      ? `；缺少 ${missingSkills.map(entry => entry.label).join("、")}`
      : "";
    skillsEvidence = `岗位技能去重后共 ${required.length} 项，${matchedText}${missingText}；按 ${matchedSkills.length}/${required.length} 计 ${formatNumber(skillsRaw)}/50 分。`;
  }
  const skills = dimension("skills", skillsRaw, skillsStatus, [skillsEvidence]);

  const minYears = job.minYears;
  const resumeYears = profile.yearsExperience;
  let experienceRaw = 0;
  let experienceStatus: DimensionResult["status"] = "insufficient";
  let experienceEvidence: string;
  if (!validPositive(minYears)) {
    experienceEvidence = "岗位未提供有效的最低年限（须为大于 0 的有限数值），经验维度信息不足，计 0/20 分。";
  } else if (!validNonNegative(resumeYears)) {
    experienceEvidence = `岗位要求至少 ${formatNumber(minYears)} 年经验，但简历年限缺失或无效，无法核对，计 0/20 分。`;
  } else {
    const ratio = Math.min(resumeYears / minYears, 1);
    experienceRaw = ratio * WEIGHTS.experience;
    experienceStatus = ratio >= 1 ? "met" : "unmet";
    experienceEvidence = `岗位要求至少 ${formatNumber(minYears)} 年，简历记录 ${formatNumber(resumeYears)} 年；按 ${formatNumber(Math.min(resumeYears, minYears))}/${formatNumber(minYears)} 计 ${formatNumber(experienceRaw)}/20 分${ratio >= 1 ? "，已达到要求" : "，尚未达到要求"}。`;
  }
  const experience = dimension(
    "experience",
    experienceRaw,
    experienceStatus,
    [experienceEvidence],
  );

  const jobSalary = salaryRange(job.salaryMinK, job.salaryMaxK);
  const resumeSalary = salaryRange(
    profile.expectedSalaryMinK,
    profile.expectedSalaryMaxK,
  );
  let salaryRaw = 0;
  let salaryStatus: DimensionResult["status"] = "insufficient";
  let salaryEvidence: string;
  if (!jobSalary) {
    salaryEvidence = "岗位薪资区间缺失或无效（两端须为非负有限数值且下限不高于上限），计 0/15 分。";
  } else if (!resumeSalary) {
    salaryEvidence = `岗位薪资为 ${formatRange(jobSalary)}，但简历期望薪资区间缺失或无效，无法核对，计 0/15 分。`;
  } else {
    const overlap =
      Math.max(jobSalary.min, resumeSalary.min) <= Math.min(jobSalary.max, resumeSalary.max);
    salaryRaw = overlap ? WEIGHTS.salary : 0;
    salaryStatus = overlap ? "met" : "unmet";
    salaryEvidence = `岗位薪资 ${formatRange(jobSalary)}，期望薪资 ${formatRange(resumeSalary)}，区间${overlap ? "有重叠（含端点相接）" : "无重叠"}，计 ${salaryRaw}/15 分。`;
  }
  const salary = dimension("salary", salaryRaw, salaryStatus, [salaryEvidence]);

  const jobLocation = normalizeText(job.job?.location);
  const preferred = Array.isArray(profile.preferredLocations)
    ? profile.preferredLocations.map(normalizeText).filter(Boolean)
    : [];
  let locationRaw = 0;
  let locationStatus: DimensionResult["status"] = "insufficient";
  let locationEvidence: string;
  if (!jobLocation) {
    locationEvidence = "岗位未提供有效工作地点，地点维度信息不足，计 0/15 分。";
  } else if (!preferred.length) {
    locationEvidence = `岗位地点为${jobLocation}，但简历未提供有效地点偏好或远程安排，无法核对，计 0/15 分。`;
  } else {
    const jobCities = new Set(locationTokens(jobLocation));
    const preferredCities = new Set(preferred.flatMap(locationTokens));
    const matchedCity = [...jobCities].find(city => preferredCities.has(city));
    const remote =
      hasRemoteArrangement(jobLocation) || preferred.some(hasRemoteArrangement);
    const met = Boolean(matchedCity || remote);
    locationRaw = met ? WEIGHTS.location : 0;
    locationStatus = met ? "met" : "unmet";
    const reason = matchedCity
      ? `偏好地点包含${matchedCity}`
      : remote
        ? "岗位或地点偏好中注明了远程/混合办公安排"
        : "地点不一致，且未注明远程/混合办公安排";
    locationEvidence = `岗位地点为${jobLocation}，简历地点偏好为${preferred.join("、")}；${reason}，计 ${locationRaw}/15 分。`;
  }
  const location = dimension("location", locationRaw, locationStatus, [locationEvidence]);

  const dimensions: Record<MatchDimension, DimensionResult> = {
    skills,
    experience,
    salary,
    location,
  };
  const rawTotal = skillsRaw + experienceRaw + salaryRaw + locationRaw;
  const total = Math.min(100, Math.max(0, Math.round(rawTotal)));
  const satisfied: string[] = [];
  const gaps: string[] = [];
  const insufficient: string[] = [];

  for (const item of [skills, experience, salary, location]) {
    if (item.status === "met") {
      satisfied.push(`${item.label}：${item.evidence[0]}`);
    } else if (item.status === "insufficient") {
      insufficient.push(`${item.label}信息不足：${item.evidence[0]}`);
    } else {
      gaps.push(`${item.label}差距：${item.evidence[0]}`);
    }
  }

  return { total, dimensions, satisfied, gaps, insufficient };
}
