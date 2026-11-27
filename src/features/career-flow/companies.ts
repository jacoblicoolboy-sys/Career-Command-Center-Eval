import {
  createLocalId,
  isRecord,
  stringArray,
  stringValue,
} from "./storage";
import {
  COMPANY_TYPES,
  TARGET_PRIORITIES,
  TARGET_STATUSES,
  type CompanyDirectoryEntry,
  type CompanyType,
  type TargetCompanyRecord,
  type TargetPriority,
  type TargetStatus,
} from "./types";

export const COMPANY_DATA_UPDATED_AT = "2026-11-28";
export const COMPANY_SOURCE_LABEL = "公司公开官网 · 本地整理（未实时核验）";
export const COMPANY_VERIFICATION_NOTE =
  "仅保存公开官网与基础方向；未联网核验在招岗位、规模或融资，未知字段明确留空，不代表实时企业数据库。";

export const CAREER_DIRECTIONS = [
  "AI/大模型",
  "游戏互动娱乐",
  "智能汽车",
  "内容平台",
  "企业服务",
] as const;

type CompanySeed = Omit<
  CompanyDirectoryEntry,
  "sourceLabel" | "dataUpdatedAt" | "verificationNote"
> &
  Partial<
    Pick<CompanyDirectoryEntry, "sourceLabel" | "dataUpdatedAt" | "verificationNote">
  >;

function company(input: CompanySeed): CompanyDirectoryEntry {
  return {
    sourceLabel: COMPANY_SOURCE_LABEL,
    dataUpdatedAt: COMPANY_DATA_UPDATED_AT,
    verificationNote: COMPANY_VERIFICATION_NOTE,
    ...input,
  };
}

/**
 * 可维护的本地公开公司种子。官网地址用于人工核查；没有把握的规模、融资和招聘页不填写。
 * 这里不是实时企业数据库，也不参与服务端抓取公司 ID 的分派。
 */
export const COMPANY_DIRECTORY: CompanyDirectoryEntry[] = [
  company({
    id: "bytedance",
    name: "字节跳动",
    aliases: ["ByteDance", "字节", "字节跳动科技", "抖音集团", "抖音"],
    industry: "互联网/科技",
    directions: ["AI/大模型", "内容平台", "企业服务"],
    companyType: "established",
    website: "https://www.bytedance.com/",
    sourceUrl: "https://www.bytedance.com/",
  }),
  company({
    id: "tencent",
    name: "腾讯",
    aliases: ["Tencent", "腾讯科技"],
    industry: "互联网/科技",
    directions: ["AI/大模型", "游戏互动娱乐", "内容平台", "企业服务"],
    companyType: "established",
    website: "https://www.tencent.com/",
    sourceUrl: "https://www.tencent.com/",
  }),
  company({
    id: "alibaba",
    name: "阿里巴巴",
    aliases: ["Alibaba", "阿里巴巴集团"],
    industry: "互联网/科技",
    directions: ["AI/大模型", "企业服务", "内容平台"],
    companyType: "established",
    website: "https://www.alibabagroup.com/",
    sourceUrl: "https://www.alibabagroup.com/",
  }),
  company({
    id: "baidu",
    name: "百度",
    aliases: ["Baidu", "百度集团"],
    industry: "人工智能",
    directions: ["AI/大模型", "智能汽车", "内容平台"],
    companyType: "established",
    website: "https://www.baidu.com/",
    sourceUrl: "https://www.baidu.com/",
  }),
  company({
    id: "netease",
    name: "网易",
    aliases: ["NetEase", "网易游戏"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐", "内容平台", "AI/大模型"],
    companyType: "established",
    website: "https://www.163.com/",
    sourceUrl: "https://www.163.com/",
  }),
  company({
    id: "mihoyo",
    name: "米哈游",
    aliases: ["miHoYo", "HoYoverse"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐", "AI/大模型"],
    companyType: "established",
    website: "https://www.mihoyo.com/",
    sourceUrl: "https://www.mihoyo.com/",
  }),
  company({
    id: "lilith",
    name: "莉莉丝游戏",
    aliases: ["莉莉丝", "Lilith Games"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐"],
    companyType: "growth",
    website: "https://www.lilith.com/",
    sourceUrl: "https://www.lilith.com/",
    growthReason: "在策略与出海游戏方向有持续公开产品布局，可作为产品、运营与发行岗位的观察对象。",
  }),
  company({
    id: "37-interactive",
    name: "三七互娱",
    aliases: ["三七", "37互娱", "37 Interactive"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐"],
    companyType: "established",
    website: "https://www.37.com.cn/",
    sourceUrl: "https://www.37.com.cn/",
  }),
  company({
    id: "perfect-world",
    name: "完美世界",
    aliases: ["Perfect World", "完美世界游戏"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐", "内容平台"],
    companyType: "established",
    website: "https://www.wanmei.com/",
    sourceUrl: "https://www.wanmei.com/",
  }),
  company({
    id: "papergames",
    name: "叠纸游戏",
    aliases: ["叠纸", "Papergames"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐", "内容平台"],
    companyType: "growth",
    website: "https://www.papegames.com/",
    sourceUrl: "https://www.papegames.com/",
    growthReason: "在女性向与内容驱动游戏方向有公开作品，适合关注游戏策划、内容和社区岗位。",
  }),
  company({
    id: "hypergryph",
    name: "鹰角网络",
    aliases: ["鹰角", "Hypergryph"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐", "内容平台"],
    companyType: "growth",
    website: "https://www.hypergryph.com/",
    sourceUrl: "https://www.hypergryph.com/",
    growthReason: "以公开游戏产品和内容创作为核心，可作为游戏内容、运营与研发协作岗位的观察对象。",
  }),
  company({
    id: "xd",
    name: "心动公司",
    aliases: ["心动", "XD Inc.", "TapTap"],
    industry: "游戏/文娱",
    directions: ["游戏互动娱乐", "内容平台"],
    companyType: "growth",
    website: "https://www.xd.com/",
    sourceUrl: "https://www.xd.com/",
    growthReason: "同时涉及游戏研发与游戏社区平台，适合观察游戏产品、社区运营和平台型岗位。",
  }),
  company({
    id: "moonshot",
    name: "月之暗面",
    aliases: ["Moonshot AI", "Kimi"],
    industry: "人工智能",
    directions: ["AI/大模型", "内容平台"],
    companyType: "growth",
    website: "https://www.moonshot.cn/",
    sourceUrl: "https://www.moonshot.cn/",
    growthReason: "有公开的大模型与 AI 助手产品，可作为 AI 产品、评测、运营等方向的观察对象。",
  }),
  company({
    id: "zhipu",
    name: "智谱",
    aliases: ["智谱 AI", "Zhipu AI", "智谱华章"],
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务"],
    companyType: "growth",
    website: "https://www.zhipuai.cn/",
    sourceUrl: "https://www.zhipuai.cn/",
    growthReason: "公开布局大模型与行业应用，可观察模型平台、AI 产品和企业解决方案相关岗位。",
  }),
  company({
    id: "minimax",
    name: "MiniMax",
    aliases: ["稀宇科技", "MiniMax AI"],
    industry: "人工智能",
    directions: ["AI/大模型", "内容平台"],
    companyType: "growth",
    website: "https://www.minimax.io/",
    sourceUrl: "https://www.minimax.io/",
    growthReason: "公开提供多模态模型与 AI 原生产品，适合关注 AI 产品、内容生成和国际化方向。",
  }),
  company({
    id: "deepseek",
    name: "深度求索",
    aliases: ["DeepSeek", "深度求索人工智能"],
    industry: "人工智能",
    directions: ["AI/大模型"],
    companyType: "growth",
    website: "https://www.deepseek.com/",
    sourceUrl: "https://www.deepseek.com/",
    growthReason: "以公开大模型研究与产品为主要方向，可作为模型评测、开发者生态和 AI 产品岗位的观察对象。",
  }),
  company({
    id: "01ai",
    name: "零一万物",
    aliases: ["01.AI", "零一万物智能科技"],
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务"],
    companyType: "growth",
    website: "https://www.01.ai/",
    sourceUrl: "https://www.01.ai/",
    growthReason: "公开涉及大模型与企业级应用，可作为 AI 解决方案、产品和商业化岗位的观察对象。",
  }),
  company({
    id: "sensetime",
    name: "商汤科技",
    aliases: ["SenseTime"],
    industry: "人工智能",
    directions: ["AI/大模型", "智能汽车", "企业服务"],
    companyType: "established",
    website: "https://www.sensetime.com/",
    sourceUrl: "https://www.sensetime.com/",
  }),
  company({
    id: "iflytek",
    name: "科大讯飞",
    aliases: ["讯飞", "iFLYTEK"],
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务", "智能汽车"],
    companyType: "established",
    website: "https://www.iflytek.com/",
    sourceUrl: "https://www.iflytek.com/",
  }),
  company({
    id: "baichuan",
    name: "百川智能",
    aliases: ["百川", "Baichuan AI"],
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务"],
    companyType: "growth",
    website: "https://www.baichuan-ai.com/",
    sourceUrl: "https://www.baichuan-ai.com/",
    growthReason: "公开聚焦大模型及医疗等应用场景，可作为 AI 产品、行业研究与解决方案岗位的观察对象。",
  }),
  company({
    id: "nio",
    name: "蔚来",
    aliases: ["NIO", "蔚来汽车"],
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    companyType: "established",
    website: "https://www.nio.com/",
    sourceUrl: "https://www.nio.com/",
  }),
  company({
    id: "xpeng",
    name: "小鹏汽车",
    aliases: ["小鹏", "XPeng"],
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    companyType: "established",
    website: "https://www.xiaopeng.com/",
    sourceUrl: "https://www.xiaopeng.com/",
  }),
  company({
    id: "li-auto",
    name: "理想汽车",
    aliases: ["理想", "Li Auto"],
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    companyType: "established",
    website: "https://www.lixiang.com/",
    sourceUrl: "https://www.lixiang.com/",
  }),
  company({
    id: "byd",
    name: "比亚迪",
    aliases: ["BYD", "比亚迪集团"],
    industry: "智能汽车",
    directions: ["智能汽车"],
    companyType: "established",
    website: "https://www.byd.com/",
    sourceUrl: "https://www.byd.com/",
  }),
  company({
    id: "xiaomi",
    name: "小米集团",
    aliases: ["小米", "Xiaomi", "小米汽车"],
    industry: "智能硬件/互联网",
    directions: ["智能汽车", "AI/大模型", "内容平台", "企业服务"],
    companyType: "established",
    website: "https://www.mi.com/",
    sourceUrl: "https://www.mi.com/",
  }),
  company({
    id: "huawei",
    name: "华为",
    aliases: ["Huawei", "华为终端", "华为云"],
    industry: "信息通信/科技",
    directions: ["智能汽车", "AI/大模型", "企业服务"],
    companyType: "established",
    website: "https://www.huawei.com/",
    sourceUrl: "https://www.huawei.com/",
  }),
  company({
    id: "horizon",
    name: "地平线",
    aliases: ["Horizon Robotics", "地平线机器人"],
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型", "企业服务"],
    companyType: "growth",
    website: "https://www.horizon.ai/",
    sourceUrl: "https://www.horizon.ai/",
    growthReason: "公开聚焦乘用车智能驾驶计算方案，可作为汽车智能化、平台产品与生态协作岗位的观察对象。",
  }),
  company({
    id: "momenta",
    name: "Momenta",
    aliases: ["初速度", "Momenta AI"],
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    companyType: "growth",
    website: "https://www.momenta.ai/",
    sourceUrl: "https://www.momenta.ai/",
    growthReason: "公开布局智能驾驶技术与量产合作，可作为自动驾驶产品、数据闭环和项目交付岗位的观察对象。",
  }),
  company({
    id: "xiaohongshu",
    name: "小红书",
    aliases: ["RED", "小红书科技"],
    industry: "内容社区",
    directions: ["内容平台", "AI/大模型"],
    companyType: "established",
    website: "https://www.xiaohongshu.com/",
    sourceUrl: "https://www.xiaohongshu.com/",
  }),
  company({
    id: "bilibili",
    name: "哔哩哔哩",
    aliases: ["B站", "Bilibili"],
    industry: "内容社区",
    directions: ["内容平台", "游戏互动娱乐"],
    companyType: "established",
    website: "https://www.bilibili.com/",
    sourceUrl: "https://www.bilibili.com/",
  }),
  company({
    id: "kuaishou",
    name: "快手",
    aliases: ["Kuaishou", "快手科技"],
    industry: "内容社区",
    directions: ["内容平台", "AI/大模型"],
    companyType: "established",
    website: "https://www.kuaishou.com/",
    sourceUrl: "https://www.kuaishou.com/",
  }),
  company({
    id: "zhihu",
    name: "知乎",
    aliases: ["Zhihu"],
    industry: "内容社区",
    directions: ["内容平台", "AI/大模型"],
    companyType: "established",
    website: "https://www.zhihu.com/",
    sourceUrl: "https://www.zhihu.com/",
  }),
  company({
    id: "weibo",
    name: "微博",
    aliases: ["Weibo", "新浪微博"],
    industry: "内容社区",
    directions: ["内容平台"],
    companyType: "established",
    website: "https://weibo.com/",
    sourceUrl: "https://weibo.com/",
  }),
  company({
    id: "yonyou",
    name: "用友网络",
    aliases: ["用友", "Yonyou"],
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    companyType: "established",
    website: "https://www.yonyou.com/",
    sourceUrl: "https://www.yonyou.com/",
  }),
  company({
    id: "kingdee",
    name: "金蝶国际",
    aliases: ["金蝶", "Kingdee"],
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    companyType: "established",
    website: "https://www.kingdee.com/",
    sourceUrl: "https://www.kingdee.com/",
  }),
  company({
    id: "beisen",
    name: "北森",
    aliases: ["北森云计算", "Beisen"],
    industry: "企业服务",
    directions: ["企业服务"],
    companyType: "growth",
    website: "https://www.beisen.com/",
    sourceUrl: "https://www.beisen.com/",
    growthReason: "公开提供人力资源 SaaS 与相关企业应用，可作为 HR 产品、实施交付和客户成功岗位的观察对象。",
  }),
  company({
    id: "youzan",
    name: "有赞",
    aliases: ["Youzan", "有赞科技"],
    industry: "企业服务",
    directions: ["企业服务", "内容平台"],
    companyType: "growth",
    website: "https://www.youzan.com/",
    sourceUrl: "https://www.youzan.com/",
    growthReason: "公开提供商家经营与零售 SaaS 工具，可作为商业产品、运营解决方案和客户成功岗位的观察对象。",
  }),
  company({
    id: "weimob",
    name: "微盟集团",
    aliases: ["微盟", "Weimob"],
    industry: "企业服务",
    directions: ["企业服务", "内容平台"],
    companyType: "growth",
    website: "https://www.weimob.com/",
    sourceUrl: "https://www.weimob.com/",
    growthReason: "公开涉及智慧零售与营销云服务，可作为营销产品、行业运营和客户解决方案岗位的观察对象。",
  }),
  company({
    id: "mingyuanyun",
    name: "明源云",
    aliases: ["明源云集团", "Mingyuan Cloud"],
    industry: "企业服务",
    directions: ["企业服务"],
    companyType: "growth",
    website: "https://www.mingyuanyun.com/",
    sourceUrl: "https://www.mingyuanyun.com/",
    growthReason: "公开聚焦不动产行业数字化解决方案，可作为行业产品、项目交付和客户成功岗位的观察对象。",
  }),
  company({
    id: "kingsoft-office",
    name: "金山办公",
    aliases: ["WPS", "金山办公软件", "Kingsoft Office"],
    industry: "企业服务/软件",
    directions: ["企业服务", "AI/大模型", "内容平台"],
    companyType: "established",
    website: "https://www.wps.cn/",
    sourceUrl: "https://www.wps.cn/",
  }),
  company({
    id: "weaver",
    name: "泛微网络",
    aliases: ["泛微", "Weaver"],
    industry: "企业服务",
    directions: ["企业服务"],
    companyType: "established",
    website: "https://www.weaver.com.cn/",
    sourceUrl: "https://www.weaver.com.cn/",
  }),
];

export function normalizeCompanyName(value: string): string {
  return value.trim().toLowerCase().replace(/[\s（）()·\-_]/g, "");
}

export function findCompanyByName(
  name: string,
  companies: CompanyDirectoryEntry[] = COMPANY_DIRECTORY,
): CompanyDirectoryEntry | undefined {
  const normalized = normalizeCompanyName(name);
  if (!normalized) return undefined;
  return companies.find(entry =>
    [entry.name, ...entry.aliases].some(alias => normalizeCompanyName(alias) === normalized),
  );
}

export function filterCompanies(
  companies: CompanyDirectoryEntry[],
  filters: { query?: string; industry?: string; direction?: string; companyType?: string },
): CompanyDirectoryEntry[] {
  const query = normalizeCompanyName(filters.query || "");
  return companies.filter(entry => {
    if (query) {
      const haystack = [entry.name, ...entry.aliases, entry.industry, ...entry.directions]
        .map(normalizeCompanyName)
        .join(" ");
      if (!haystack.includes(query)) return false;
    }
    if (filters.industry && entry.industry !== filters.industry) return false;
    if (filters.direction && !entry.directions.includes(filters.direction)) return false;
    if (filters.companyType && entry.companyType !== filters.companyType) return false;
    return true;
  });
}

export function createCustomCompany(
  name: string,
  now = new Date().toISOString(),
): CompanyDirectoryEntry {
  const trimmed = name.trim();
  return {
    id: `custom_${createLocalId("company", normalizeCompanyName(trimmed) || now)}`,
    name: trimmed,
    aliases: [],
    industry: "未补充",
    directions: [],
    companyType: "unknown",
    sourceLabel: "用户自建本地条目（非公共公司目录）",
    dataUpdatedAt: now.slice(0, 10),
    verificationNote: "仅保存公司名，官网、行业和方向等待用户补充；不会写入公共公司目录。",
  };
}

export function createTargetRecord(
  companyId: string,
  now = new Date().toISOString(),
): TargetCompanyRecord {
  return {
    id: `target_${companyId}`,
    companyId,
    priority: "medium",
    status: "pending",
    notes: "",
    tags: [],
    addedAt: now,
    updatedAt: now,
  };
}

export function markTargetSearchStarted(
  target: TargetCompanyRecord,
  now = new Date().toISOString(),
): TargetCompanyRecord {
  return {
    ...target,
    status: target.status === "pending" ? "searched" : target.status,
    lastSearchAt: now,
    updatedAt: now,
  };
}

export function validateTargetRecord(value: unknown): TargetCompanyRecord | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id);
  const companyId = stringValue(value.companyId);
  if (!id || !companyId) return null;
  const priority = TARGET_PRIORITIES.includes(value.priority as TargetPriority)
    ? (value.priority as TargetPriority)
    : "medium";
  const status = TARGET_STATUSES.includes(value.status as TargetStatus)
    ? (value.status as TargetStatus)
    : "pending";
  return {
    id,
    companyId,
    priority,
    status,
    notes: stringValue(value.notes),
    tags: stringArray(value.tags).map(tag => tag.trim()).filter(Boolean).slice(0, 30),
    addedAt: stringValue(value.addedAt) || new Date(0).toISOString(),
    updatedAt: stringValue(value.updatedAt) || new Date(0).toISOString(),
    lastSearchAt: stringValue(value.lastSearchAt) || undefined,
  };
}

export function validateCustomCompany(value: unknown): CompanyDirectoryEntry | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id);
  const name = stringValue(value.name).trim();
  if (!id.startsWith("custom_") || !name) return null;
  const companyType = COMPANY_TYPES.includes(value.companyType as CompanyType)
    ? (value.companyType as CompanyType)
    : "unknown";
  return {
    id,
    name,
    aliases: stringArray(value.aliases),
    industry: stringValue(value.industry) || "未补充",
    directions: stringArray(value.directions),
    companyType,
    website: stringValue(value.website) || undefined,
    careersUrl: stringValue(value.careersUrl) || undefined,
    size: stringValue(value.size) || undefined,
    financing: stringValue(value.financing) || undefined,
    growthReason: stringValue(value.growthReason) || undefined,
    sourceLabel: stringValue(value.sourceLabel) || "用户自建本地条目（非公共公司目录）",
    sourceUrl: stringValue(value.sourceUrl) || undefined,
    dataUpdatedAt: stringValue(value.dataUpdatedAt) || new Date(0).toISOString().slice(0, 10),
    verificationNote: stringValue(value.verificationNote) || undefined,
  };
}
