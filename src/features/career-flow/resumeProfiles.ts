import { RESUME_FILES, type ResumeFile } from "@contracts/resumes";
import type { ResumeEvaluationProfile } from "./types";

/**
 * 与 8 份仿真简历原件对应的离线评测画像。它们是可维护的结构化元数据，
 * 不是运行时 PDF/DOCX 文本解析结果；匹配报告会同时保存原件 ID 与 SHA-256。
 */
export const RESUME_PROFILES: Record<string, ResumeEvaluationProfile> = {
  "resume-001": {
    resumeId: "resume-001",
    skills: ["内容运营", "用户研究", "数据分析", "需求分析"],
    yearsExperience: 4,
    expectedSalaryMinK: null,
    expectedSalaryMaxK: null,
    preferredLocations: ["广州"],
    summary: "早期产品运营版本，侧重内容生态、创作者运营与基础数据监控。",
    evidence: ["内容质量评估与创作者分层", "运营后台与数据看板协同"],
  },
  "resume-002": {
    resumeId: "resume-002",
    skills: ["内容运营", "海外运营", "英语", "用户研究", "SQL"],
    yearsExperience: 5,
    expectedSalaryMinK: 16,
    expectedSalaryMaxK: 24,
    preferredLocations: ["北京", "远程", "海外"],
    summary: "海外内容运营版本，突出英语协作、内容策略与跨区域项目经验。",
    evidence: ["海外内容与本地化运营", "英语可作为工作语言"],
  },
  "resume-003": {
    resumeId: "resume-003",
    skills: ["需求分析", "平台产品", "SQL", "A/B测试", "用户研究", "企业服务"],
    yearsExperience: 6,
    expectedSalaryMinK: 18,
    expectedSalaryMaxK: 25,
    preferredLocations: ["北京", "广州"],
    summary: "平台产品版本，侧重搜索、中后台、需求抽象与实验验证。",
    evidence: ["搜索质量评估与索引策略", "多项目平台能力交付"],
  },
  "resume-004": {
    resumeId: "resume-004",
    skills: ["AI", "大模型", "RAG", "Agent", "Prompt", "SQL", "A/B实验", "需求分析", "游戏"],
    yearsExperience: 7,
    expectedSalaryMinK: 18,
    expectedSalaryMaxK: 25,
    preferredLocations: ["北京", "广州", "远程"],
    summary: "AI 产品经理版本，突出大模型评测、RAG、Agent 编排与游戏场景交付。",
    evidence: ["AI 游戏助手中台与多游戏 SDK 交付", "评测集、Badcase 与 Prompt 优化闭环"],
  },
  "resume-005": {
    resumeId: "resume-005",
    skills: ["AI", "LLM", "RAG", "Agent", "Prompt", "SQL", "AB实验", "需求分析", "游戏", "内容平台", "用户研究"],
    yearsExperience: 8,
    expectedSalaryMinK: 18,
    expectedSalaryMaxK: 25,
    preferredLocations: ["北京", "杭州", "广州", "远程"],
    summary: "通用产品版本，综合 AI 中台、平台产品、内容生态和数据实验经验。",
    evidence: ["AI 中台与 Agent 编排", "搜索与内容平台经验", "SQL 与 A/B 实验"],
  },
  "resume-006": {
    resumeId: "resume-006",
    skills: ["Content Operations", "内容运营", "English", "英语", "Overseas Operations", "海外运营", "User Research", "用户研究"],
    yearsExperience: 6,
    expectedSalaryMinK: null,
    expectedSalaryMaxK: null,
    preferredLocations: ["远程", "海外"],
    summary: "英文产品运营版本，突出内容、用户沟通与国际化协作；薪资信息未提供。",
    evidence: ["英文简历与跨文化沟通", "海外内容运营项目"],
  },
  "resume-007": {
    resumeId: "resume-007",
    skills: ["AI", "LLM", "RAG", "Agent", "Prompt", "SQL", "A/B实验", "需求分析", "游戏", "企业服务"],
    yearsExperience: 7,
    expectedSalaryMinK: 20,
    expectedSalaryMaxK: 30,
    preferredLocations: ["北京", "上海", "杭州"],
    summary: "产品经理教育信息完整版本，保留 AI、平台和企业服务经验证据。",
    evidence: ["AI 产品与平台交付", "示例大学教育背景为评测仿真信息"],
  },
  "resume-008": {
    resumeId: "resume-008",
    skills: ["需求分析", "平台产品", "SQL", "A/B实验", "企业服务", "风险管理", "银行产品"],
    yearsExperience: 6,
    expectedSalaryMinK: 18,
    expectedSalaryMaxK: 25,
    preferredLocations: ["北京"],
    summary: "银行方向脱敏仿真版本，侧重银行产品、风险流程、平台需求与数据分析。",
    evidence: ["银行业务需求与风险流程", "平台产品和 SQL 数据分析"],
  },
};

export function resolveResume(resumeId: string | null): { file: ResumeFile; profile: ResumeEvaluationProfile } | null {
  if (!resumeId) return null;
  const file = RESUME_FILES.find(item => item.id === resumeId);
  const profile = RESUME_PROFILES[resumeId];
  return file && profile ? { file, profile } : null;
}
