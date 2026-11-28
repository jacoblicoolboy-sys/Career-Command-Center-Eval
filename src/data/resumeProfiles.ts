import type { ResumeProfile } from "@contracts/careerFlow";
import { RESUME_FILES } from "@contracts/resumes";

/**
 * 8 份评测简历的前端匹配档案。
 *
 * 说明：
 * - 只服务本地确定性匹配，不解析、不改写 public/resumes 下的 PDF/DOCX 原件。
 * - 内容依据仓库中的仿真履历整理，属于评测专用仿真数据。
 * - 期望薪资与城市用于演示“信息不足 / 不匹配”规则，不代表真实市场报价。
 */
export const RESUME_PROFILES: ResumeProfile[] = [
  {
    resumeId: "resume-001",
    name: "2022 产品运营版",
    fileName: "2022-03-15_产品运营_陈明远.docx",
    year: "2022",
    skills: ["内容运营", "创作者增长", "数据监控", "内容生态", "数据运营"],
    experienceYears: 4,
    expectedSalary: "14-20K",
    preferredLocations: ["北京", "广州", "云城"],
    summary: "内容生态与创作者运营方向，覆盖内容质量评估、创作者分级与数据看板。",
    highlights: ["创作者分级与 MCN 引入", "内容质量评估标准", "数据监控体系"],
    source: "eval-simulation",
  },
  {
    resumeId: "resume-002",
    name: "2023 海外内容运营版",
    fileName: "2023-02-13_海外内容运营_陈明远.pdf",
    year: "2023",
    skills: ["海外运营", "内容运营", "英语", "跨区域客户管理", "内容生态"],
    experienceYears: 5,
    expectedSalary: "16-22K",
    preferredLocations: ["北京", "广州", "云城", "远程"],
    summary: "海外内容运营与跨区域客户管理方向，英语可作工作语言。",
    highlights: ["海外 7 国客户对接", "英语工作语言", "内容运营"],
    source: "eval-simulation",
  },
  {
    resumeId: "resume-003",
    name: "2023 平台产品经理版",
    fileName: "2023-12-22_产品经理_平台方向.pdf",
    year: "2023",
    skills: ["产品经理", "平台产品", "搜索", "数据产品", "AB实验", "SQL"],
    experienceYears: 5,
    expectedSalary: "18-25K",
    preferredLocations: ["北京", "云城"],
    summary: "搜索与平台产品方向，具备评测、归因、策略与 AB 实验闭环经验。",
    highlights: ["千万级搜索 PV", "搜索质量评估", "AB 实验"],
    source: "eval-simulation",
  },
  {
    resumeId: "resume-004",
    name: "2024 产品经理版",
    fileName: "2024-04-15_产品经理_陈明远.pdf",
    year: "2024",
    skills: [
      "产品经理",
      "商业化",
      "广告 SDK",
      "AB实验",
      "SQL",
      "海外",
      "数据产品",
    ],
    experienceYears: 6,
    expectedSalary: "20-28K",
    preferredLocations: ["北京", "云城", "广州"],
    summary: "商业化广告 SDK 与海外客户方向，有 ARP 提升与客诉治理结果。",
    highlights: ["ARP 提升 7%", "客诉率下降 18%", "海外 7 国客户"],
    source: "eval-simulation",
  },
  {
    resumeId: "resume-005",
    name: "2025 通用版",
    fileName: "2025-06-05_通用版_陈明远.pdf",
    year: "2025",
    skills: [
      "AI 产品",
      "大模型",
      "RAG",
      "Agent 编排",
      "Prompt",
      "游戏",
      "产品经理",
      "知识库",
      "大模型评测",
      "SDK",
    ],
    experienceYears: 7,
    expectedSalary: "18-25K",
    preferredLocations: ["北京", "广州", "云城", "远程"],
    summary: "AI 游戏助手中台方向，覆盖 RAG、Agent 编排、大模型评测与多游戏 SDK 交付。",
    highlights: ["6+ 款头部游戏 SDK", "Agent 编排", "大模型评测闭环"],
    source: "eval-simulation",
  },
  {
    resumeId: "resume-006",
    name: "2025 英文版",
    fileName: "2025-06-16_产品运营_英文版.pdf",
    year: "2025",
    skills: [
      "AI 产品",
      "海外",
      "英语",
      "内容运营",
      "跨区域客户管理",
      "产品经理",
    ],
    experienceYears: 7,
    expectedSalary: "18-26K",
    preferredLocations: ["北京", "上海", "广州", "远程"],
    summary: "英文简历版本，突出海外协作、英语沟通与 AI 产品经历。",
    highlights: ["English working proficiency", "Overseas collaboration", "AI product"],
    source: "eval-simulation",
  },
  {
    resumeId: "resume-007",
    name: "2025 产品经理示例大学版",
    fileName: "2025-07-22_产品经理_陈明远_示例大学.pdf",
    year: "2025",
    skills: [
      "产品经理",
      "AI 产品",
      "大模型",
      "RAG",
      "Agent 编排",
      "游戏",
      "数据分析",
      "SQL",
    ],
    experienceYears: 7,
    expectedSalary: "20-28K",
    preferredLocations: ["北京", "广州"],
    summary: "游戏 × AI 产品经理版本，强调大模型应用落地与跨团队交付。",
    highlights: ["游戏 AI 中台", "RAG / Agent", "数据分析"],
    source: "eval-simulation",
  },
  {
    resumeId: "resume-008",
    name: "2023 银行方向脱敏评测版",
    fileName: "2023-12-22_产品经理_银行方向_陈明远_评测仿真.pdf",
    year: "2023",
    skills: ["产品经理", "银行", "金融", "数据产品", "需求分析", "SQL"],
    experienceYears: 5,
    expectedSalary: "18-25K",
    preferredLocations: ["北京", "上海", "广州", "云城"],
    summary: "银行方向脱敏改编版，用于验证跨行业匹配与信息不足场景。",
    highlights: ["银行方向脱敏", "需求分析", "数据产品"],
    source: "eval-simulation",
  },
];

export function findResumeProfile(resumeId: string): ResumeProfile | null {
  return RESUME_PROFILES.find(profile => profile.resumeId === resumeId) ?? null;
}

export function findResumeFile(resumeId: string) {
  return RESUME_FILES.find(file => file.id === resumeId) ?? null;
}

/** 上传简历没有本地评测档案时，用文件元数据补一个“信息不足”的快照。 */
export function fallbackResumeProfile(resumeId: string): ResumeProfile | null {
  const file = findResumeFile(resumeId);
  if (!file) return null;
  return {
    resumeId: file.id,
    name: file.name,
    fileName: file.name,
    year: file.year,
    skills: [],
    experienceYears: null,
    expectedSalary: null,
    preferredLocations: [],
    summary: "该简历没有本地评测档案，仅能读到文件元数据。",
    highlights: [],
    source: "eval-simulation",
  };
}

/**
 * 上传简历或未知 resumeId 的兜底档案：所有信息缺失，匹配报告会明确标记信息不足。
 * 这不是解析简历内容，也不会读取原文件。
 */
export function unknownResumeProfile(resumeId: string): ResumeProfile {
  return {
    resumeId,
    name: `未知简历（${resumeId}）`,
    fileName: resumeId,
    year: "未知",
    skills: [],
    experienceYears: null,
    expectedSalary: null,
    preferredLocations: [],
    summary: "当前浏览器没有这份简历的评测档案，未读取原文件内容。",
    highlights: [],
    source: "eval-simulation",
  };
}
