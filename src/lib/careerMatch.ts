import {
  MATCH_DIMENSION_WEIGHTS,
  UNKNOWN_DIMENSION_SCORE,
  type CareerJob,
  type CustomizationItem,
  type EvidenceStatus,
  type MatchDimension,
  type MatchDimensionKey,
  type MatchEvidence,
  type MatchReport,
  type ResumeProfile,
  type SalaryRange,
} from "@contracts/careerFlow";

const DIMENSION_LABELS: Record<MatchDimensionKey, string> = {
  skills: "技能",
  experience: "经验",
  salary: "薪资",
  location: "地点",
};

const SKILL_ALIASES: Record<string, string[]> = {
  产品经理: ["产品经理", "productmanager", "pm", "产品策划"],
  AI产品: ["ai产品", "ai产品经理", "aiproductmanager", "aipm"],
  内容运营: ["内容运营", "contentoperations", "内容策划运营"],
  海外内容运营: ["海外内容运营", "海外运营", "overseasoperations", "globaloperations"],
  用户增长: ["用户增长", "增长运营", "growthhacking", "usergrowth"],
  AB实验: ["ab实验", "ab测试", "a/b测试", "a/b实验", "abtesting", "experiments"],
  SQL: ["sql", "结构化查询语言"],
  RAG: ["rag", "检索增强生成", "retrievalaugmentedgeneration"],
  Agent编排: ["agent编排", "智能体编排", "agentorchestration", "agentworkflow"],
  Agent: ["agent", "智能体", "aiagent"],
  大模型: ["大模型", "llm", "largelanguagemodel", "大语言模型"],
  大模型评测: ["大模型评测", "llm评测", "modelevaluation", "模型效果评估"],
  Prompt: ["prompt", "提示词", "提示词工程", "promptengineering"],
  数据分析: ["数据分析", "dataanalysis", "数据洞察"],
  项目管理: ["项目管理", "projectmanagement", "programmanagement", "pmp"],
  平台产品: ["平台产品", "platformproduct", "中台产品"],
  B端产品: ["b端产品", "tob产品", "企业产品", "b2bproduct"],
  搜索产品: ["搜索产品", "searchproduct"],
  广告SDK: ["广告sdk", "商业化sdk", "adsdk"],
  本地化: ["本地化", "localization", "l10n"],
  英语: ["英语", "english", "英语工作语言"],
  风控: ["风控", "风险控制", "riskmanagement"],
  合规: ["合规", "compliance", "监管合规"],
  银行: ["银行", "银行业务", "banking"],
};

const SKILL_CANONICAL = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
  for (const alias of [canonical, ...aliases]) {
    SKILL_CANONICAL.set(normalizeSkillToken(alias), canonical);
  }
}

function normalizeSkillToken(value: string): string {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[\s\-_/／、，,。.()（）【】[\]]/g, "");
}

export function canonicalSkill(value: string): string {
  const normalized = normalizeSkillToken(value);
  return SKILL_CANONICAL.get(normalized) || normalized;
}

/** 从已有 JD 文本中提取固定词表内的技能；不是模型抽取，也不会补造未出现的词。 */
export function extractKnownSkills(value: string): string[] {
  const text = String(value ?? "").normalize("NFKC").toLocaleLowerCase("en-US");
  const compactText = normalizeSkillToken(text);
  const found: string[] = [];
  for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
    const matched = [canonical, ...aliases].some(alias => {
      const normalizedAlias = alias.normalize("NFKC").toLocaleLowerCase("en-US");
      if (/^[a-z0-9+]+(?:\s+[a-z0-9+]+)*$/i.test(normalizedAlias)) {
        const pattern = normalizedAlias
          .trim()
          .split(/\s+/)
          .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("\\s+");
        return new RegExp(`(^|[^a-z0-9])${pattern}([^a-z0-9]|$)`, "i").test(text);
      }
      const compactAlias = normalizeSkillToken(alias);
      return compactAlias.length >= 2 && compactText.includes(compactAlias);
    });
    if (matched) found.push(canonical);
  }
  return found;
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(item => String(item ?? ""));
  }
  if (typeof value === "string") return value.split(/[,，、;；\n]/);
  return [];
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

export function parseExperienceYears(value: unknown): number | null {
  const direct = finiteNumber(value);
  if (direct !== null) return direct;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (/经验不限|应届|无经验|不限经验/.test(text)) return 0;
  const match = text.match(/(\d+(?:\.\d+)?)\s*年/);
  if (!match) return null;
  const years = Number(match[1]);
  return Number.isFinite(years) ? years : null;
}

export function parseSalaryRange(value: unknown): SalaryRange | null {
  if (!value) return null;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const min = finiteNumber(record.min);
    const max = finiteNumber(record.max);
    if (min === null || max === null || min > max) return null;
    return {
      min,
      max,
      currency: "CNY",
      period: "month",
      ...(typeof record.raw === "string" ? { raw: record.raw } : {}),
    };
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || /面议|薪资面议|薪资不限|未知/.test(text)) return null;
  const normalized = text.replace(/,/g, "").replace(/\s/g, "").toLocaleLowerCase("en-US");
  const match = normalized.match(/(\d+(?:\.\d+)?)(?:k|千|万|元)?[-–—~～至](\d+(?:\.\d+)?)(?:k|千|万|元)?/);
  if (!match) return null;

  let min = Number(match[1]);
  let max = Number(match[2]);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return null;

  if (normalized.includes("万")) {
    // 年薪的月份、奖金和折算口径不同，不能悄悄当成月薪比较。
    if (/年/.test(normalized) && !/月/.test(normalized)) return null;
    min *= 10;
    max *= 10;
  } else if (/k|千/.test(normalized)) {
    // K／千已经是千元口径。
  } else if (/元/.test(normalized) && min >= 1000 && max >= 1000) {
    min /= 1000;
    max /= 1000;
  } else {
    return null;
  }

  return {
    min,
    max,
    currency: "CNY",
    period: "month",
    raw: text,
  };
}

function formatSalary(range: SalaryRange | null): string {
  return range ? `${range.min}–${range.max}K／月` : "未提供可比较的月薪区间";
}

const LOCATION_ALIASES: Record<string, string[]> = {
  北京: ["北京", "北京市", "beijing"],
  上海: ["上海", "上海市", "shanghai"],
  广州: ["广州", "广州市", "guangzhou"],
  深圳: ["深圳", "深圳市", "shenzhen"],
  杭州: ["杭州", "杭州市", "hangzhou"],
  成都: ["成都", "成都市", "chengdu"],
  云城: ["云城", "云城市"],
};

function canonicalLocation(value: unknown): string {
  const text = String(value ?? "")
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/\s/g, "");
  if (!text || /地点见官网|详见官网|未知|面议|全国|多地/.test(text)) return "";
  for (const [canonical, aliases] of Object.entries(LOCATION_ALIASES)) {
    if (aliases.some(alias => text.includes(alias.toLocaleLowerCase("en-US")))) {
      return canonical;
    }
  }
  return text
    .replace(/特别行政区|自治区|自治州|省|市$/g, "")
    .replace(/[\/、,，;；]/g, "");
}

function locationValues(values: unknown): string[] {
  return stringArray(values)
    .map(canonicalLocation)
    .filter(Boolean)
    .filter((value, index, all) => all.indexOf(value) === index);
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)));
}

function dimension(
  key: MatchDimensionKey,
  score: number,
  status: MatchDimension["status"],
  summary: string,
): MatchDimension {
  const safeScore = clampScore(score);
  const weight = MATCH_DIMENSION_WEIGHTS[key];
  return {
    key,
    label: DIMENSION_LABELS[key],
    weight,
    score: safeScore,
    weightedScore: Math.round(safeScore * weight) / 100,
    status,
    summary,
  };
}

function unknownDimension(
  key: MatchDimensionKey,
  summary: string,
): MatchDimension {
  return dimension(key, UNKNOWN_DIMENSION_SCORE, "unknown", summary);
}

function evidence(
  id: string,
  dimensionKey: MatchDimensionKey,
  status: EvidenceStatus,
  text: string,
): MatchEvidence {
  return { id, dimension: dimensionKey, status, text };
}

function scoreSkills(job: CareerJob, resume: ResumeProfile) {
  const requiredByName = new Map<string, string>();
  for (const raw of stringArray(job.skills)) {
    const name = raw.trim();
    if (!name) continue;
    const canonical = canonicalSkill(name);
    if (canonical && !requiredByName.has(canonical)) requiredByName.set(canonical, name);
  }
  const resumeByName = new Map<string, string>();
  for (const raw of stringArray(resume.skills)) {
    const name = raw.trim();
    if (!name) continue;
    const canonical = canonicalSkill(name);
    if (canonical && !resumeByName.has(canonical)) resumeByName.set(canonical, name);
  }

  const items: MatchEvidence[] = [];
  if (!requiredByName.size) {
    items.push(evidence(
      "skills-no-requirements",
      "skills",
      "unknown",
      "岗位没有提供可核验的技能关键词；技能维度按信息不足处理，不按完全匹配计分。",
    ));
    return {
      result: unknownDimension("skills", "岗位技能要求不足，暂无法判断。"),
      items,
      missing: [] as string[],
      unknown: true,
    };
  }

  if (!resumeByName.size) {
    for (const [canonical, required] of requiredByName) {
      items.push(evidence(
        `skills-${canonical}`,
        "skills",
        "unknown",
        `岗位要求「${required}」，但简历结构化摘要没有技能信息；未按已满足处理。`,
      ));
    }
    return {
      result: unknownDimension("skills", "简历技能信息不足，暂无法判断。"),
      items,
      missing: [] as string[],
      unknown: true,
    };
  }

  const missing: string[] = [];
  let matched = 0;
  for (const [canonical, required] of requiredByName) {
    const resumeSkill = resumeByName.get(canonical);
    if (resumeSkill) {
      matched += 1;
      items.push(evidence(
        `skills-${canonical}`,
        "skills",
        "met",
        `「${required}」与简历中的「${resumeSkill}」为同义或一致表达。`,
      ));
    } else {
      missing.push(required);
      items.push(evidence(
        `skills-${canonical}`,
        "skills",
        "missing",
        `岗位要求「${required}」，简历结构化摘要中未发现对应技能；需结合原件核实。`,
      ));
    }
  }

  const score = (matched / requiredByName.size) * 100;
  const status = score === 100 ? "good" : score === 0 ? "missing" : "partial";
  return {
    result: dimension(
      "skills",
      score,
      status,
      `${matched}/${requiredByName.size} 项岗位技能在简历摘要中有对应表达。`,
    ),
    items,
    missing,
    unknown: false,
  };
}

function scoreExperience(job: CareerJob, resume: ResumeProfile) {
  const required = parseExperienceYears(job.experienceYears);
  const actual = parseExperienceYears(resume.experienceYears);
  if (required === null || actual === null) {
    const reason = required === null ? "岗位经验要求未知" : "简历经验年限未知";
    return {
      result: unknownDimension("experience", `${reason}，按信息不足处理。`),
      items: [evidence(
        "experience-unknown",
        "experience",
        "unknown",
        `${reason}；未将缺失年限当作满足要求，也未直接记为零经验。`,
      )],
      gap: false,
    };
  }

  const score = required === 0 ? 100 : (actual >= required ? 100 : (actual / required) * 100);
  const met = actual >= required;
  return {
    result: dimension(
      "experience",
      score,
      met ? "good" : score === 0 ? "missing" : "partial",
      `岗位要求 ${required} 年，简历摘要为 ${actual} 年。`,
    ),
    items: [evidence(
      met ? "experience-met" : "experience-missing",
      "experience",
      met ? "met" : "missing",
      met
        ? `经验年限可比较：简历 ${actual} 年，达到岗位要求的 ${required} 年。`
        : `经验年限存在差距：简历 ${actual} 年，岗位要求 ${required} 年；年限不等于实际能力。`,
    )],
    gap: !met,
  };
}

function scoreSalary(job: CareerJob, resume: ResumeProfile) {
  const offered = parseSalaryRange(job.salary);
  const expected = parseSalaryRange(resume.expectedSalary);
  if (!offered || !expected) {
    const reason = !offered ? "岗位未提供可比较的月薪" : "简历未提供可比较的期望月薪";
    return {
      result: unknownDimension("salary", `${reason}，按信息不足处理。`),
      items: [evidence(
        "salary-unknown",
        "salary",
        "unknown",
        `${reason}（岗位：${formatSalary(offered)}；简历：${formatSalary(expected)}）。未按完全匹配处理。`,
      )],
      gap: false,
    };
  }

  const overlaps = offered.min <= expected.max && expected.min <= offered.max;
  const score = overlaps || offered.min > expected.max
    ? 100
    : Math.min(100, (offered.max / expected.min) * 100);
  const met = score === 100;
  return {
    result: dimension(
      "salary",
      score,
      met ? "good" : score === 0 ? "missing" : "partial",
      `岗位 ${formatSalary(offered)}；期望 ${formatSalary(expected)}。`,
    ),
    items: [evidence(
      met ? "salary-met" : "salary-missing",
      "salary",
      met ? "met" : "missing",
      met
        ? `薪资区间可比较且存在重叠，或岗位下限高于期望上限：岗位 ${formatSalary(offered)}，期望 ${formatSalary(expected)}。`
        : `薪资区间存在差距：岗位 ${formatSalary(offered)}，期望 ${formatSalary(expected)}；需以实际 offer 口径为准。`,
    )],
    gap: !met,
  };
}

function scoreLocation(job: CareerJob, resume: ResumeProfile) {
  const offered = locationValues([
    ...stringArray(job.locations),
    ...stringArray(job.location),
  ]);
  const expected = locationValues(resume.preferredLocations);
  if (!offered.length || !expected.length) {
    const reason = !offered.length ? "岗位地点未知或不可比较" : "简历期望地点未知";
    return {
      result: unknownDimension("location", `${reason}，按信息不足处理。`),
      items: [evidence(
        "location-unknown",
        "location",
        "unknown",
        `${reason}；未将“地点见官网”或空期望当作地点完全匹配。`,
      )],
      gap: false,
    };
  }

  const matched = offered.filter(location => expected.includes(location));
  const met = matched.length > 0;
  return {
    result: dimension(
      "location",
      met ? 100 : 0,
      met ? "good" : "missing",
      met
        ? `地点存在共同选择：${matched.join("、")}。`
        : `岗位地点（${offered.join("、")}）与简历期望（${expected.join("、")}）不一致。`,
    ),
    items: [evidence(
      met ? "location-met" : "location-missing",
      "location",
      met ? "met" : "missing",
      met
        ? `岗位与简历地点匹配：${matched.join("、")}；仍需确认具体办公地点和到岗安排。`
        : `未发现共同地点：岗位 ${offered.join("、")}，期望 ${expected.join("、")}；需确认是否接受调动。`,
    )],
    gap: !met,
  };
}

export interface MatchCalculation {
  score: number;
  dimensions: MatchDimension[];
  evidence: MatchEvidence[];
  summary: string;
}

export function calculateMatch(job: CareerJob, resume: ResumeProfile): MatchCalculation {
  // 对运行时损坏或不完整的数据也保持防御，不让单个字段中断整份报告。
  const safeJob = {
    ...job,
    skills: stringArray(job?.skills),
    experienceYears: job?.experienceYears ?? null,
    salary: job?.salary ?? null,
    locations: stringArray(job?.locations),
    location: typeof job?.location === "string" ? job.location : "",
  } as CareerJob;
  const safeResume = {
    ...resume,
    skills: stringArray(resume?.skills),
    experienceYears: resume?.experienceYears ?? null,
    expectedSalary: resume?.expectedSalary ?? null,
    preferredLocations: stringArray(resume?.preferredLocations),
  } as ResumeProfile;

  const skills = scoreSkills(safeJob, safeResume);
  const experience = scoreExperience(safeJob, safeResume);
  const salary = scoreSalary(safeJob, safeResume);
  const location = scoreLocation(safeJob, safeResume);
  const dimensions = [skills.result, experience.result, salary.result, location.result];
  const total = clampScore(dimensions.reduce(
    (sum, item) => sum + item.score * item.weight / 100,
    0,
  ));
  const items = [...skills.items, ...experience.items, ...salary.items, ...location.items];
  const unknownCount = items.filter(item => item.status === "unknown").length;
  const missingCount = items.filter(item => item.status === "missing").length;
  const summary = `确定性规则总分 ${total}/100：技能 ${skills.result.score}、经验 ${experience.result.score}、薪资 ${salary.result.score}、地点 ${location.result.score}。发现 ${missingCount} 项差距、${unknownCount} 项信息不足；未知维度采用 ${UNKNOWN_DIMENSION_SCORE} 分中性值，不代表大模型分析或录用概率。`;

  return { score: total, dimensions, evidence: items, summary };
}

export function buildCustomizations(
  job: CareerJob,
  resume: ResumeProfile,
  evidenceItems: MatchEvidence[],
): CustomizationItem[] {
  const items: CustomizationItem[] = evidenceItems.map(item => ({
    id: `custom-${item.id}`,
    checked: item.status === "missing",
    text: item.status === "met"
      ? `保留并用真实项目细节佐证「${item.dimension === "skills" ? "技能匹配" : DIMENSION_LABELS[item.dimension]}」：${item.text}`
      : item.status === "missing"
        ? `针对差距补充可核验信息：${item.text} 请只写真实经历，不虚构技能、年限或数字。`
        : `投递前核实：${item.text}`,
  }));

  const hasSkillAction = items.some(item => item.id === "custom-skills-no-requirements") ||
    evidenceItems.some(item => item.dimension === "skills");
  if (!hasSkillAction) {
    items.push({
      id: "custom-target-summary",
      checked: true,
      text: `根据「${job.title}」的真实 JD 调整简历摘要，优先呈现与岗位相关的项目；不要修改原始简历文件。`,
    });
  }
  items.push({
    id: "custom-final-check",
    checked: false,
    text: `核对 ${resume.name} 中的经历、时间、数据与求职意向，确认定制说明和补充材料一致。`,
  });
  return items;
}

function cloneSnapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function newReportId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `report-${globalThis.crypto.randomUUID()}`;
  }
  return `report-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createMatchReport(
  job: CareerJob,
  resume: ResumeProfile,
  options: { id?: string; generatedAt?: string } = {},
): MatchReport {
  const jobSnapshot = cloneSnapshot(job);
  const resumeSnapshot = cloneSnapshot(resume);
  const calculation = calculateMatch(jobSnapshot, resumeSnapshot);
  const customizations = buildCustomizations(jobSnapshot, resumeSnapshot, calculation.evidence);
  const topGaps = calculation.evidence
    .filter(item => item.status !== "met")
    .slice(0, 3)
    .map(item => item.text)
    .join("；");

  return {
    schemaVersion: 1,
    id: options.id || newReportId(),
    jobId: job.id,
    resumeId: resume.id,
    generatedAt: options.generatedAt || new Date().toISOString(),
    job: jobSnapshot,
    resume: resumeSnapshot,
    score: calculation.score,
    dimensions: calculation.dimensions,
    evidence: calculation.evidence,
    summary: calculation.summary,
    customizations,
    customSummary: `针对${job.company}「${job.title}」，优先校准简历中的岗位关键词与项目证据，再核实经验、薪资和地点信息。${topGaps ? `优先事项：${topGaps}` : "现有结构化信息未发现明显差距，仍需核对原件与真实 JD。"}`,
    supplement: "",
  };
}

function markdownText(value: unknown): string {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/([`*_\[\]<>#>])/g, "\\$1")
    .replace(/^(\s*)([-+])(?=\s)/gm, "$1\\$2");
}

function markdownInline(value: unknown): string {
  return markdownText(value).replace(/\n/g, "<br>");
}

function markdownCell(value: unknown): string {
  return markdownInline(value).replace(/\|/g, "\\|");
}

function markdownList(items: MatchEvidence[], status: EvidenceStatus): string {
  const filtered = items.filter(item => item.status === status);
  return filtered.length
    ? filtered.map(item => `- [${DIMENSION_LABELS[item.dimension]}] ${markdownInline(item.text)}`).join("\n")
    : "- 无";
}

export function reportToMarkdown(report: MatchReport): string {
  const checked = report.customizations.filter(item => item.checked);
  const unchecked = report.customizations.filter(item => !item.checked);
  const customizationLines = [
    ...checked.map(item => `- [x] ${markdownInline(item.text)}`),
    ...unchecked.map(item => `- [ ] ${markdownInline(item.text)}`),
  ].join("\n");

  return [
    `# ${markdownInline(report.job.company)} · ${markdownInline(report.job.title)} 匹配与定制说明`,
    "",
    "> 本地评测数据：由确定性规则根据岗位与人工维护的简历摘要生成，不是大模型分析，也不代表录用概率。报告使用生成时快照，后续修改不会改写历史。",
    "",
    "## 基本信息",
    "",
    `- 岗位：${markdownInline(report.job.company)} / ${markdownInline(report.job.title)}`,
    `- 岗位 ID：${markdownInline(report.jobId)}`,
    `- 简历：${markdownInline(report.resume.name)}`,
    `- 简历 ID：${markdownInline(report.resumeId)}`,
    `- 报告 ID：${markdownInline(report.id)}`,
    `- 生成时间：${markdownInline(report.generatedAt)}`,
    `- 匹配总分：${report.score}/100`,
    "",
    "## 匹配摘要",
    "",
    markdownText(report.summary),
    "",
    "## 四维结果",
    "",
    "| 维度 | 权重 | 得分 | 加权贡献 | 依据 |",
    "| --- | ---: | ---: | ---: | --- |",
    ...report.dimensions.map(item =>
      `| ${markdownCell(item.label)} | ${item.weight}% | ${item.score} | ${item.weightedScore} | ${markdownCell(item.summary)} |`,
    ),
    "",
    "## 已满足项",
    "",
    markdownList(report.evidence, "met"),
    "",
    "## 未满足项",
    "",
    markdownList(report.evidence, "missing"),
    "",
    "## 信息不足项",
    "",
    markdownList(report.evidence, "unknown"),
    "",
    "## 定制事项",
    "",
    customizationLines || "- 无",
    "",
    "## 定制摘要",
    "",
    report.customSummary ? markdownText(report.customSummary) : "未填写",
    "",
    "## 补充说明",
    "",
    report.supplement ? markdownText(report.supplement) : "无",
    "",
  ].join("\n");
}

export function downloadReportMarkdown(report: MatchReport): void {
  const markdown = reportToMarkdown(report);
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const date = report.generatedAt.slice(0, 10);
  const safeCompany = report.job.company.replace(/[\\/:*?"<>|]/g, "-");
  link.href = url;
  link.download = `${safeCompany}-${report.job.title}-${date}-定制说明.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
