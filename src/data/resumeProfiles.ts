import type { ResumeProfile, SalaryRange } from "@contracts/careerFlow";
import { RESUME_FILES } from "@contracts/resumes";
import { RESUME_ADVANTAGES } from "./content";

const BASE_SALARY: SalaryRange = {
  min: 15,
  max: 25,
  currency: "CNY",
  period: "month",
  raw: "15–25K／月（评测期望）",
};

type ProfileSeed = Omit<
  ResumeProfile,
  "id" | "name" | "path" | "sha256" | "source" | "experienceYears" | "expectedSalary"
> & {
  experienceYears?: number | null;
  expectedSalary?: SalaryRange | null;
};

function profile(fileId: string, seed: ProfileSeed): ResumeProfile {
  const file = RESUME_FILES.find(item => item.id === fileId);
  if (!file) throw new Error(`Missing evaluation resume fixture: ${fileId}`);
  return {
    ...seed,
    id: file.id,
    name: file.name,
    path: file.path,
    sha256: file.sha256,
    experienceYears: seed.experienceYears === undefined ? 7 : seed.experienceYears,
    expectedSalary:
      seed.expectedSalary === undefined
        ? { ...BASE_SALARY }
        : seed.expectedSalary,
    source: "curated-eval-profile",
  };
}

/**
 * 仅用于确定性流程的人工维护摘要。它们不是 PDF/DOCX 实时解析结果，
 * 也不会回写或修改 public/resumes 中的原始文件。
 */
export const RESUME_PROFILES: ResumeProfile[] = [
  profile("resume-001", {
    title: "产品运营／内容运营",
    summary: "偏内容生态、创作者运营与产品协同的评测简历版本，具备数据监控和跨团队执行经历。",
    skills: ["产品运营", "内容运营", "创作者增长", "用户运营", "活动运营", "数据分析", "SQL", "AB实验"],
    preferredLocations: ["北京", "广州", "云城"],
    education: "本科（评测信息）",
    highlights: ["创作者分级与内容质量评估", "创作者后台、数据看板和审核工具建设"],
  }),
  profile("resume-002", {
    title: "海外内容运营",
    summary: "偏海外内容、跨区域沟通与本地化运营的评测简历版本，保留英语工作语言和海外业务经历。",
    skills: ["海外内容运营", "内容运营", "英语", "本地化", "跨文化沟通", "创作者增长", "数据分析"],
    expectedSalary: { ...BASE_SALARY, min: 18, max: 25, raw: "18–25K／月（评测期望）" },
    preferredLocations: ["北京", "深圳", "广州"],
    education: "本科（评测信息）",
    highlights: ["海外 7 国客户对接", "内容策略与跨区域协同"],
  }),
  profile("resume-003", {
    title: "产品经理（平台方向）",
    summary: "偏平台产品、复杂需求抽象和中后台建设的评测简历版本，强调搜索、内容与商业化平台经验。",
    skills: ["产品经理", "平台产品", "B端产品", "中后台", "需求分析", "项目管理", "SQL", "AB实验", "搜索产品"],
    preferredLocations: ["北京", "上海", "广州"],
    education: "本科（评测信息）",
    highlights: ["复杂需求分析与通用能力抽象", "多项目并行交付与质量保障"],
  }),
  profile("resume-004", {
    title: "AI 产品经理／平台产品",
    summary: RESUME_ADVANTAGES.join(""),
    skills: ["产品经理", "AI产品", "RAG", "Agent编排", "大模型评测", "Prompt", "SQL", "AB实验", "搜索产品", "广告SDK", "项目管理"],
    expectedSalary: { ...BASE_SALARY, min: 18, max: 25, raw: "18–25K／月（评测期望）" },
    preferredLocations: ["北京", "广州", "深圳", "云城"],
    education: "本科（评测信息）",
    highlights: ["AI 问答、知识库、Agent 与 SDK 交付", "评测集、Badcase 归因和 Prompt／编排调优闭环"],
  }),
  profile("resume-005", {
    title: "通用产品经理",
    summary: "通用版评测简历，覆盖 AI 中台、搜索、内容生态、广告商业化和海外协作，可用于不同岗位的基础匹配。",
    skills: ["产品经理", "AI产品", "RAG", "Agent编排", "大模型评测", "Prompt", "SQL", "AB实验", "内容生态", "广告SDK", "海外运营"],
    preferredLocations: ["北京", "上海", "广州", "深圳"],
    education: "本科（评测信息）",
    highlights: ["7 年互联网产品与策略运营经验", "AI、平台、搜索和商业化复合经历"],
  }),
  profile("resume-006", {
    title: "产品运营（英文版）",
    summary: "英文文件名对应的评测摘要，突出内容运营、海外协作和英语沟通；并非从英文原件实时提取。",
    skills: ["产品运营", "内容运营", "海外运营", "英语", "本地化", "跨文化沟通", "数据分析", "用户增长"],
    preferredLocations: ["北京", "上海", "深圳", "广州"],
    education: "本科（评测信息）",
    highlights: ["海外内容与客户协作", "内容运营和数据分析"],
  }),
  profile("resume-007", {
    title: "产品经理（示例大学版本）",
    summary: "带示例大学标识的评测简历版本，保留 AI 产品、平台与数据能力；示例教育信息不代表真实院校。",
    skills: ["产品经理", "AI产品", "RAG", "Agent", "大模型评测", "SQL", "AB实验", "平台产品"],
    preferredLocations: ["北京", "广州", "深圳"],
    education: "示例大学·本科（评测专用）",
    highlights: ["AI 游戏助手中台与多游戏 SDK 交付", "搜索质量评估和数据实验"],
  }),
  profile("resume-008", {
    title: "产品经理（银行方向·脱敏评测）",
    summary: "银行方向脱敏改编的评测简历摘要，突出金融业务理解、B 端流程、合规意识和数据协同；不包含真实客户信息。",
    skills: ["产品经理", "银行", "金融业务", "风控", "合规", "B端产品", "中后台", "需求分析", "数据分析", "SQL", "项目管理"],
    expectedSalary: { ...BASE_SALARY, min: 18, max: 25, raw: "18–25K／月（评测期望）" },
    preferredLocations: ["北京", "上海", "深圳"],
    education: "本科（脱敏评测信息）",
    highlights: ["银行业务流程与脱敏案例", "跨部门需求、合规和交付协同"],
  }),
];

const PROFILE_MAP = new Map(RESUME_PROFILES.map(resume => [resume.id, resume]));

export function getResumeProfile(resumeId: string | null | undefined): ResumeProfile | undefined {
  return resumeId ? PROFILE_MAP.get(resumeId) : undefined;
}
