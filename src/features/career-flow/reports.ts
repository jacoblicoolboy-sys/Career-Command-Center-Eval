import type { ResumeFile } from "@contracts/resumes";
import {
  buildCustomizationItems,
  buildCustomSummary,
  calculateMatchResult,
} from "./matching";
import { toCareerJobSnapshot, validateJobSnapshot } from "./jobs";
import { createResumeSnapshot } from "./resumes";
import {
  finiteNumber,
  hashText,
  isRecord,
  readCollection,
  stringArray,
  stringValue,
  writeCollection,
  type StorageLike,
} from "./storage";
import {
  MATCH_RULE_VERSION,
  type CustomizationItem,
  type MatchDimension,
  type MatchEvidenceItem,
  type MatchReport,
  type MatchResult,
  type ResumeSnapshot,
} from "./types";

export const REPORT_STORAGE_KEY = "career-match-reports-v1";
const MAX_REPORTS = 50;

function validateEvidence(value: unknown): MatchEvidenceItem | null {
  if (!isRecord(value)) return null;
  const dimension = stringValue(value.dimension);
  const kind = stringValue(value.kind);
  const text = stringValue(value.text);
  if (!["skills", "experience", "salary", "location"].includes(dimension)) return null;
  if (!["satisfied", "gap", "insufficient"].includes(kind) || !text) return null;
  return {
    id: stringValue(value.id) || `${dimension}-${kind}`,
    dimension: dimension as MatchEvidenceItem["dimension"],
    kind: kind as MatchEvidenceItem["kind"],
    text,
  };
}

function validateDimension(value: unknown): MatchDimension | null {
  if (!isRecord(value)) return null;
  const key = stringValue(value.key);
  const label = stringValue(value.label);
  const score = finiteNumber(value.score);
  const weight = finiteNumber(value.weight);
  const status = stringValue(value.status);
  if (
    !["skills", "experience", "salary", "location"].includes(key) ||
    !label ||
    score === undefined ||
    weight === undefined ||
    !["matched", "partial", "unmet", "insufficient"].includes(status)
  ) {
    return null;
  }
  return {
    key: key as MatchDimension["key"],
    label,
    weight,
    score: Math.max(0, Math.min(100, Math.round(score))),
    status: status as MatchDimension["status"],
    evidence: stringArray(value.evidence),
    matched: stringArray(value.matched),
    missing: stringArray(value.missing),
  };
}

function validateMatchResult(value: unknown): MatchResult | null {
  if (!isRecord(value)) return null;
  const total = finiteNumber(value.total);
  if (total === undefined || !Array.isArray(value.dimensions)) return null;
  const dimensions = value.dimensions
    .map(validateDimension)
    .filter((item): item is MatchDimension => Boolean(item));
  if (dimensions.length !== value.dimensions.length) return null;
  const evidenceList = (input: unknown): MatchEvidenceItem[] | null => {
    if (!Array.isArray(input)) return null;
    const items = input.map(validateEvidence);
    if (items.some(item => item === null)) return null;
    return items.filter((item): item is MatchEvidenceItem => Boolean(item));
  };
  const satisfied = evidenceList(value.satisfied);
  const gaps = evidenceList(value.gaps);
  const insufficient = evidenceList(value.insufficient);
  if (!satisfied || !gaps || !insufficient) return null;
  const completeness = stringValue(value.completeness);
  return {
    ruleVersion: MATCH_RULE_VERSION,
    total: Math.max(0, Math.min(100, Math.round(total))),
    dimensions,
    satisfied,
    gaps,
    insufficient,
    summary: stringValue(value.summary),
    completeness: ["high", "medium", "low"].includes(completeness)
      ? (completeness as MatchResult["completeness"])
      : "low",
  };
}

function validateResumeSnapshot(value: unknown): ResumeSnapshot | null {
  if (!isRecord(value) || !isRecord(value.profile)) return null;
  const resumeId = stringValue(value.resumeId);
  const name = stringValue(value.name);
  if (!resumeId || !name) return null;
  const profile = value.profile;
  return {
    resumeId,
    name,
    year: stringValue(value.year),
    kind: stringValue(value.kind),
    sha256: stringValue(value.sha256),
    profile: {
      resumeId: stringValue(profile.resumeId) || resumeId,
      skills: stringArray(profile.skills),
      yearsExperience: finiteNumber(profile.yearsExperience),
      expectedSalaryRangeK: isRecord(profile.expectedSalaryRangeK)
        ? {
            min: finiteNumber(profile.expectedSalaryRangeK.min) || 0,
            max: finiteNumber(profile.expectedSalaryRangeK.max) || 0,
            raw: stringValue(profile.expectedSalaryRangeK.raw) || undefined,
          }
        : undefined,
      locations: stringArray(profile.locations),
      summary: stringValue(profile.summary),
      evidenceText: stringValue(profile.evidenceText),
      sourceNote: stringValue(profile.sourceNote),
    },
  };
}

export function validateCustomizationItem(value: unknown): CustomizationItem | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id);
  const text = stringValue(value.text);
  if (!id || !text) return null;
  return {
    id,
    text,
    detail: stringValue(value.detail),
    done: Boolean(value.done),
  };
}

export function validateReport(value: unknown): MatchReport | null {
  if (!isRecord(value)) return null;
  const reportId = stringValue(value.reportId);
  const jobId = stringValue(value.jobId);
  const resumeId = stringValue(value.resumeId);
  const createdAt = stringValue(value.createdAt);
  if (!reportId || !jobId || !resumeId || !createdAt) return null;
  const jobSnapshot = validateJobSnapshot(value.jobSnapshot);
  const resumeSnapshot = validateResumeSnapshot(value.resumeSnapshot);
  const result = validateMatchResult(value.result);
  if (!jobSnapshot || !resumeSnapshot || !result) return null;
  if (!Array.isArray(value.customizationItems)) return null;
  const customizationItems = value.customizationItems
    .map(validateCustomizationItem)
    .filter((item): item is CustomizationItem => Boolean(item));
  if (customizationItems.length !== value.customizationItems.length) return null;
  return {
    reportId,
    createdAt,
    updatedAt: stringValue(value.updatedAt) || createdAt,
    jobId,
    resumeId,
    jobSnapshot,
    resumeSnapshot,
    result,
    customSummary: stringValue(value.customSummary),
    customizationItems,
    notes: stringValue(value.notes),
    source: "deterministic-local",
  };
}

export function loadReports(storage?: StorageLike | null) {
  return readCollection(REPORT_STORAGE_KEY, "reports", validateReport, storage);
}

export function saveReports(reports: MatchReport[], storage?: StorageLike | null) {
  return writeCollection(REPORT_STORAGE_KEY, "reports", reports.slice(0, MAX_REPORTS), storage);
}

export function buildMatchReport(input: {
  job: Parameters<typeof toCareerJobSnapshot>[0];
  resumeFile: ResumeFile;
  now?: string;
  reportId?: string;
}): MatchReport {
  const now = input.now || new Date().toISOString();
  const jobSnapshot = toCareerJobSnapshot(input.job, now);
  const resumeSnapshot = createResumeSnapshot(input.resumeFile);
  const result = calculateMatchResult(jobSnapshot, resumeSnapshot.profile);
  const customizationItems = buildCustomizationItems(result, jobSnapshot);
  const customSummary = buildCustomSummary(result, jobSnapshot.title, jobSnapshot.company);
  const reportId =
    input.reportId ||
    `report_${hashText(`${jobSnapshot.jobId}|${resumeSnapshot.resumeId}|${now}`)}`;

  return {
    reportId,
    createdAt: now,
    updatedAt: now,
    jobId: jobSnapshot.jobId,
    resumeId: resumeSnapshot.resumeId,
    jobSnapshot,
    resumeSnapshot,
    result,
    customSummary,
    customizationItems,
    notes: "",
    source: "deterministic-local",
  };
}

export function addReport(
  report: MatchReport,
  storage?: StorageLike | null,
): { report: MatchReport; saved: boolean } {
  const loaded = loadReports(storage);
  if (loaded.status === "corrupt" || loaded.status === "unsupported-version") {
    return { report, saved: false };
  }
  let reportId = report.reportId;
  let suffix = 2;
  const existingIds = new Set(loaded.items.map(item => item.reportId));
  while (existingIds.has(reportId)) {
    reportId = `${report.reportId}-${suffix}`;
    suffix += 1;
  }
  const toSave = reportId === report.reportId ? report : { ...report, reportId };
  const next = [toSave, ...loaded.items].slice(0, MAX_REPORTS);
  const result = saveReports(next, storage);
  return { report: toSave, saved: result.ok };
}

export function updateReportCustomization(
  report: MatchReport,
  patch: Pick<MatchReport, "customSummary" | "customizationItems" | "notes">,
  now = new Date().toISOString(),
): MatchReport {
  return {
    ...report,
    ...patch,
    // 只允许更新定制内容；岗位/简历快照和评分结果保持不可变。
    jobSnapshot: report.jobSnapshot,
    resumeSnapshot: report.resumeSnapshot,
    result: report.result,
    updatedAt: now,
  };
}

function mdCell(value: string | number | undefined): string {
  return String(value ?? "未知").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim() || "未知";
}

function mdBlock(value: string): string {
  return value.trim() || "（未填写）";
}

export function buildReportMarkdown(report: MatchReport): string {
  const { jobSnapshot: job, resumeSnapshot: resume, result } = report;
  const lines: string[] = [
    `# ${job.company} · ${job.title} 匹配与定制说明`,
    "",
    "> 本地评测数据：由确定性规则生成，不是大模型分析，也不代表招聘方结论。报告和快照仅保存在当前浏览器，不跨设备同步。",
    "",
    `- 报告 ID：${report.reportId}`,
    `- 生成时间：${report.createdAt}`,
    `- 最后更新：${report.updatedAt}`,
    `- 匹配总分：**${result.total}/100**`,
    `- 信息完整度：${result.completeness}`,
    "",
    "## 岗位信息（生成时快照）",
    "",
    `- 公司：${mdCell(job.company)}`,
    `- 岗位：${mdCell(job.title)}`,
    `- 地点：${mdCell(job.location || "未知")}`,
    `- 薪资：${mdCell(job.salary || "未知")}`,
    `- 经验：${mdCell(job.experience || (job.minYears !== undefined ? `${job.minYears} 年以上` : "未知"))}`,
    `- 岗位 ID：${job.jobId}`,
    `- 数据性质：${job.fixture ? "本地评测 fixture，非真实在招职位" : "用户检索/收藏的岗位引用"}`,
    job.url && !job.fixture ? `- 原始链接：${job.url}` : "",
    "",
    "## 简历信息（生成时快照）",
    "",
    `- 文件：${resume.name}`,
    `- 简历 ID：${resume.resumeId}`,
    `- 年份／格式：${resume.year || "未知"}／${resume.kind || "未知"}`,
    `- SHA-256：${resume.sha256 || "未知"}`,
    `- 结构化摘要：${resume.profile.summary || "信息不足"}`,
    "",
    "## 匹配摘要",
    "",
    result.summary,
    "",
    "| 维度 | 权重 | 得分 | 状态 | 依据 |",
    "|---|---:|---:|---|---|",
  ];

  for (const dimension of result.dimensions) {
    lines.push(
      `| ${mdCell(dimension.label)} | ${dimension.weight}% | ${dimension.score} | ${mdCell(dimension.status)} | ${mdCell(dimension.evidence.join(" "))} |`,
    );
  }

  lines.push("", "### 已满足／部分满足", "");
  if (result.satisfied.length) {
    for (const item of result.satisfied) lines.push(`- ${item.text}`);
  } else {
    lines.push("- 暂无可确认的满足项。");
  }
  lines.push("", "### 未满足项", "");
  if (result.gaps.length) {
    for (const item of result.gaps) lines.push(`- ${item.text}`);
  } else {
    lines.push("- 暂无明确未满足项。");
  }
  lines.push("", "### 信息不足项", "");
  if (result.insufficient.length) {
    for (const item of result.insufficient) lines.push(`- ${item.text}`);
  } else {
    lines.push("- 无。");
  }

  lines.push("", "## 可编辑定制摘要", "", mdBlock(report.customSummary));
  lines.push("", "## 定制事项", "");
  if (report.customizationItems.length) {
    for (const item of report.customizationItems) {
      lines.push(`- [${item.done ? "x" : " "}] **${item.text}**`);
      if (item.detail) lines.push(`  - ${item.detail}`);
    }
  } else {
    lines.push("- （暂无定制事项）");
  }
  lines.push("", "## 补充说明", "", mdBlock(report.notes));
  lines.push(
    "",
    "---",
    "",
    `规则版本：${result.ruleVersion}。报告保存的是生成时岗位与简历快照；后续名单、岗位状态或定制编辑不会改写原始评分快照。`,
    "",
  );
  return lines.filter(line => line !== undefined).join("\n");
}

export function downloadReportMarkdown(report: MatchReport): void {
  const markdown = buildReportMarkdown(report);
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `match-report-${report.reportId}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
