import type { MatchDimension, MatchReport, ReportCustomization } from "./types";

const DIMENSION_ORDER: MatchDimension[] = ["skills", "experience", "salary", "location"];
const STATUS_LABELS = {
  met: "已满足",
  unmet: "待补足",
  insufficient: "信息不足",
} as const;

/** Escape active Markdown and raw HTML while leaving ordinary Chinese text readable. */
function inline(value: string): string {
  return value
    .replace(/\0/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\\/g, "\\\\")
    .replace(/([`*_{}[\]()#|~])/g, "\\$1")
    .replace(/[\r\n]+/g, " ");
}

function block(value: string): string {
  const normalized = value.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return "无";
  return normalized
    .split("\n")
    .map(line => inline(line))
    .join("  \n");
}

function list(lines: string[]): string {
  return lines.length ? lines.map(line => `- ${inline(line)}`).join("\n") : "- 无";
}

/** Export a deterministic, self-contained report without emitting raw HTML. */
export function customizationMarkdown(
  report: MatchReport,
  customization: ReportCustomization,
): string {
  const job = report.jobSnapshot.job;
  const resume = report.resumeSnapshot.file;
  const result = report.result;
  const lines: string[] = [
    "# 岗位匹配与简历定制报告",
    "",
    "## 基本信息",
    "",
    `- 报告 ID：${inline(report.id)}`,
    `- 岗位：${inline(job.title)}`,
    `- 公司：${inline(job.company)}`,
    `- 工作地点：${inline(job.location)}`,
    `- 岗位链接：${inline(job.url)}`,
    `- 简历：${inline(resume.name)}`,
    `- 简历 ID：${inline(report.resumeId)}`,
    `- 生成时间：${inline(report.createdAt)}`,
    `- 定制更新时间：${inline(customization.updatedAt)}`,
    "",
    "## 匹配结果",
    "",
    `总分：**${result.total}/100**（本地固定权重：技能 50、经验 20、薪资 15、地点 15）`,
    "",
    "| 维度 | 权重 | 得分 | 状态 |",
    "| --- | ---: | ---: | --- |",
  ];

  for (const key of DIMENSION_ORDER) {
    const dimension = result.dimensions[key];
    lines.push(
      `| ${inline(dimension.label)} | ${dimension.weight} | ${dimension.score} | ${STATUS_LABELS[dimension.status]} |`,
    );
  }

  lines.push("", "## 各维度依据", "");
  for (const key of DIMENSION_ORDER) {
    const dimension = result.dimensions[key];
    lines.push(
      `### ${inline(dimension.label)}（${dimension.score}/${dimension.weight}）`,
      "",
      list(dimension.evidence),
      "",
    );
  }

  lines.push(
    "## 已满足",
    "",
    list(result.satisfied),
    "",
    "## 待补足",
    "",
    list(result.gaps),
    "",
    "## 信息不足",
    "",
    list(result.insufficient),
    "",
    "## 定制摘要",
    "",
    block(customization.summary),
    "",
    "## 定制清单",
    "",
  );

  if (customization.items.length) {
    for (const item of customization.items) {
      lines.push(`- [${item.checked ? "x" : " "}] ${inline(item.text)}`);
    }
  } else {
    lines.push("- 无");
  }

  lines.push(
    "",
    "## 备注",
    "",
    block(customization.notes),
    "",
    "---",
    "",
    "本报告由本地确定性规则生成，未调用 AI；结果仅用于求职准备，不构成录用承诺。请人工核对岗位与简历信息，不要虚构经历。",
    "",
  );

  return lines.join("\n");
}
