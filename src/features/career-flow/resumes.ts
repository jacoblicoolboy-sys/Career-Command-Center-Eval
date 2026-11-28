import { RESUME_FILES, type ResumeFile } from "@contracts/resumes";
import { isRecord, readCollection, stringValue, writeCollection, type StorageLike } from "./storage";
import type { ResumeAssessmentProfile, ResumeSnapshot } from "./types";

export const RESUME_CACHE_STORAGE_KEY = "career-resume-reference-cache-v1";

const memoryResumes = new Map<string, ResumeFile>();

const COMMON_SKILLS = [
  "产品经理",
  "需求分析",
  "数据分析",
  "SQL",
  "A/B 实验",
  "跨团队沟通",
  "AI 助手",
  "知识库",
  "RAG",
  "Agent",
  "模型评测",
  "Prompt 设计",
];

const COMMON_EVIDENCE =
  "现居云城，7 年互联网产品经验；经历覆盖 AI 助手、知识库、搜索与内容平台，使用 SQL、A/B 实验和 Prompt 设计。";

function profile(
  resumeId: string,
  skills: string[],
  summary: string,
  yearsExperience = 7,
): ResumeAssessmentProfile {
  return {
    resumeId,
    skills: [...new Set(skills)],
    yearsExperience,
    expectedSalaryRangeK: undefined,
    locations: ["云城"],
    summary,
    evidenceText: summary,
    sourceNote: "依据仓库内评测简历的结构化摘要；原 PDF/DOCX 文件未被修改，也不是实时简历解析。",
  };
}

export const RESUME_PROFILES: Record<string, ResumeAssessmentProfile> = {
  "resume-001": profile(
    "resume-001",
    [...COMMON_SKILLS, "产品运营", "内容平台", "搜索", "用户研究"],
    COMMON_EVIDENCE,
  ),
  "resume-002": profile(
    "resume-002",
    [...COMMON_SKILLS, "海外内容运营", "内容运营", "英语", "用户增长"],
    `${COMMON_EVIDENCE} 文件名与方向标注为海外内容运营，具备英语工作沟通证据。`,
  ),
  "resume-003": profile(
    "resume-003",
    [...COMMON_SKILLS, "平台产品", "搜索", "内容平台", "需求分析", "项目管理"],
    `${COMMON_EVIDENCE} 平台方向版本突出搜索、内容平台和从需求到上线评估的完整流程。`,
  ),
  "resume-004": profile(
    "resume-004",
    [...COMMON_SKILLS, "AI 产品经理", "模型评测", "badcase 归因", "数据驱动迭代"],
    `${COMMON_EVIDENCE} AI 产品经理版本突出 AI 助手接入、质量管理和 badcase 归因。`,
  ),
  "resume-005": profile(
    "resume-005",
    [...COMMON_SKILLS, "通用产品", "用户增长", "项目推进"],
    `${COMMON_EVIDENCE} 通用版覆盖 AI 产品、平台产品、数据分析和项目推进。`,
  ),
  "resume-006": profile(
    "resume-006",
    [...COMMON_SKILLS, "产品运营", "英语", "海外内容", "跨文化沟通"],
    `${COMMON_EVIDENCE} 英文版保留产品与运营经历，并明确英语工作沟通能力。`,
  ),
  "resume-007": profile(
    "resume-007",
    [...COMMON_SKILLS, "AI 平台", "平台产品", "智能助手评测", "版本对比"],
    `${COMMON_EVIDENCE} AI 平台方向版本包含智能助手评测平台、评测集和版本对比项目。`,
  ),
  "resume-008": profile(
    "resume-008",
    [
      "产品经理",
      "产品运营",
      "SQL",
      "AB/AA 实验",
      "漏斗分析",
      "需求分析",
      "方案设计",
      "进度管理",
      "跨团队沟通",
      "内容策略",
      "创作者运营",
      "合规检查",
      "商业化",
      "Axure",
      "XMind",
      "金融基础",
      "证券经纪",
      "风险意识",
    ],
    "现居云城，约 5 年产品运营与产品经理经历；覆盖搜索问答、创作者运营、广告商业化、AB/AA 实验、漏斗分析和合规检查，具备银行/金融科技方向的基础学习与证券实习经历。",
    5,
  ),
};

export function emptyResumeProfile(resumeId: string): ResumeAssessmentProfile {
  return {
    resumeId,
    skills: [],
    yearsExperience: undefined,
    expectedSalaryRangeK: undefined,
    locations: [],
    summary: "该简历没有可用的本地结构化摘要，不能据此推断技能、经验、薪资或地点。",
    evidenceText: "",
    sourceNote: "上传简历仅保存原件元数据；未解析正文，匹配时按信息不足处理，原文件不会被修改。",
  };
}

export function getResumeProfile(resumeId: string): ResumeAssessmentProfile {
  return RESUME_PROFILES[resumeId] || emptyResumeProfile(resumeId);
}

export function createResumeSnapshot(file: ResumeFile): ResumeSnapshot {
  return {
    resumeId: file.id,
    name: file.name,
    year: file.year,
    kind: file.kind,
    sha256: file.sha256,
    profile: getResumeProfile(file.id),
  };
}

function validateResumeFile(value: unknown): ResumeFile | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id);
  const name = stringValue(value.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    path: stringValue(value.path),
    year: stringValue(value.year),
    kind: stringValue(value.kind),
    size: typeof value.size === "number" && Number.isFinite(value.size) ? value.size : 0,
    sha256: stringValue(value.sha256),
    key: stringValue(value.key),
    contentType: stringValue(value.contentType),
    uploadedAt: stringValue(value.uploadedAt) || undefined,
    source: value.source === "upload" ? "upload" : "seed",
  };
}

export function cacheResumeFiles(
  files: ResumeFile[],
  storage?: StorageLike | null,
): boolean {
  for (const file of files) memoryResumes.set(file.id, file);
  const loaded = readCollection(RESUME_CACHE_STORAGE_KEY, "resumes", validateResumeFile, storage);
  if (loaded.status === "corrupt" || loaded.status === "unsupported-version") return false;
  const merged = new Map(loaded.items.map(file => [file.id, file]));
  for (const file of files) merged.set(file.id, file);
  return writeCollection(
    RESUME_CACHE_STORAGE_KEY,
    "resumes",
    [...merged.values()].slice(-100),
    storage,
  ).ok;
}

export function resolveResume(
  resumeId: string,
  uploadedFiles: ResumeFile[] = [],
  storage?: StorageLike | null,
): ResumeFile | null {
  if (!resumeId) return null;
  const seed = RESUME_FILES.find(file => file.id === resumeId);
  if (seed) return seed;
  const uploaded = uploadedFiles.find(file => file.id === resumeId);
  if (uploaded) return uploaded;
  const memory = memoryResumes.get(resumeId);
  if (memory) return memory;
  const cached = readCollection(
    RESUME_CACHE_STORAGE_KEY,
    "resumes",
    validateResumeFile,
    storage,
  ).items.find(file => file.id === resumeId);
  return cached || null;
}
