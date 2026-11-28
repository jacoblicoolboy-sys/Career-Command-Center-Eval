import type { CompanyDirectoryEntry } from "./types";

export const COMPANY_SEED_UPDATED_AT = "2026-11-27";

type SeedDetails = Pick<
  CompanyDirectoryEntry,
  "id" | "name" | "industry" | "directions"
> & {
  officialUrl: string;
  careersUrl?: string | null;
};

type SeedInput = SeedDetails &
  (
    | { kind: "mature"; observationReason?: null }
    | { kind: "growth"; observationReason: string }
  );

function seedCompany(input: SeedInput): CompanyDirectoryEntry {
  const entry: CompanyDirectoryEntry = {
    id: input.id,
    name: input.name,
    industry: input.industry,
    directions: [...input.directions],
    kind: input.kind,
    officialUrl: input.officialUrl,
    careersUrl: input.careersUrl ?? null,
    sourceLabel: `${input.name}官方网站`,
    sourceUrl: input.officialUrl,
    updatedAt: COMPANY_SEED_UPDATED_AT,
    observationReason: input.observationReason ?? null,
  };

  Object.freeze(entry.directions);
  return Object.freeze(entry);
}

/**
 * Curated public information, not a claim that a company is currently hiring.
 * Careers links are included only where the official destination is well known.
 */
export const COMPANY_SEEDS: readonly CompanyDirectoryEntry[] = Object.freeze([
  seedCompany({
    id: "microsoft",
    name: "微软（Microsoft）",
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务"],
    kind: "mature",
    officialUrl: "https://www.microsoft.com/",
    careersUrl: "https://careers.microsoft.com/",
  }),
  seedCompany({
    id: "google",
    name: "谷歌（Google）",
    industry: "人工智能",
    directions: ["AI/大模型", "内容平台", "企业服务"],
    kind: "mature",
    officialUrl: "https://www.google.com/",
    careersUrl: "https://careers.google.com/",
  }),
  seedCompany({
    id: "nvidia",
    name: "英伟达（NVIDIA）",
    industry: "人工智能",
    directions: ["AI/大模型", "智能汽车"],
    kind: "mature",
    officialUrl: "https://www.nvidia.com/",
    careersUrl: "https://www.nvidia.com/en-us/about-nvidia/careers/",
  }),
  seedCompany({
    id: "baidu",
    name: "百度",
    industry: "人工智能",
    directions: ["AI/大模型", "智能汽车", "内容平台"],
    kind: "mature",
    officialUrl: "https://www.baidu.com/",
    careersUrl: "https://talent.baidu.com/",
  }),
  seedCompany({
    id: "alibaba",
    name: "阿里巴巴",
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务", "内容平台"],
    kind: "mature",
    officialUrl: "https://www.alibabagroup.com/",
  }),
  seedCompany({
    id: "tencent",
    name: "腾讯",
    industry: "人工智能",
    directions: ["AI/大模型", "游戏互动娱乐", "内容平台", "企业服务"],
    kind: "mature",
    officialUrl: "https://www.tencent.com/",
    careersUrl: "https://join.qq.com/",
  }),
  seedCompany({
    id: "bytedance",
    name: "字节跳动",
    industry: "人工智能",
    directions: ["AI/大模型", "内容平台", "企业服务"],
    kind: "mature",
    officialUrl: "https://www.bytedance.com/",
    careersUrl: "https://jobs.bytedance.com/",
  }),
  seedCompany({
    id: "huawei",
    name: "华为",
    industry: "人工智能",
    directions: ["AI/大模型", "智能汽车", "企业服务"],
    kind: "mature",
    officialUrl: "https://www.huawei.com/",
    careersUrl: "https://career.huawei.com/",
  }),
  seedCompany({
    id: "openai",
    name: "OpenAI",
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务"],
    kind: "growth",
    officialUrl: "https://openai.com/",
    careersUrl: "https://openai.com/careers/",
    observationReason:
      "大模型产品与开发者生态持续扩展，可作为观察岗位需求变化的线索，具体机会仍需以官方信息为准。",
  }),
  seedCompany({
    id: "anthropic",
    name: "Anthropic",
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务"],
    kind: "growth",
    officialUrl: "https://www.anthropic.com/",
    careersUrl: "https://www.anthropic.com/careers",
    observationReason:
      "企业级大模型与安全研究动态较活跃，可谨慎关注团队及岗位变化，不据此推断经营前景。",
  }),
  seedCompany({
    id: "deepseek",
    name: "深度求索（DeepSeek）",
    industry: "人工智能",
    directions: ["AI/大模型"],
    kind: "growth",
    officialUrl: "https://www.deepseek.com/",
    observationReason:
      "公开的模型发布可作为技术方向的观察样本，团队节奏与招聘需求仍需通过官方渠道核实。",
  }),
  seedCompany({
    id: "moonshot-ai",
    name: "月之暗面（Moonshot AI）",
    industry: "人工智能",
    directions: ["AI/大模型", "内容平台"],
    kind: "growth",
    officialUrl: "https://www.moonshot.cn/",
    observationReason:
      "通用助手与长文本产品迭代可作为谨慎观察的线索，不代表对其商业表现或招聘规模的判断。",
  }),
  seedCompany({
    id: "zhipu-ai",
    name: "智谱AI",
    industry: "人工智能",
    directions: ["AI/大模型", "企业服务"],
    kind: "growth",
    officialUrl: "https://www.zhipuai.cn/",
    observationReason:
      "公开的大模型及行业落地信息可用于观察相关职能，具体团队与职位情况仍需核实。",
  }),
  seedCompany({
    id: "netease",
    name: "网易",
    industry: "游戏互动娱乐",
    directions: ["游戏互动娱乐", "内容平台", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.netease.com/",
    careersUrl: "https://hr.163.com/",
  }),
  seedCompany({
    id: "mihoyo",
    name: "米哈游",
    industry: "游戏互动娱乐",
    directions: ["游戏互动娱乐", "内容平台"],
    kind: "growth",
    officialUrl: "https://www.mihoyo.com/",
    careersUrl: "https://jobs.mihoyo.com/",
    observationReason:
      "多款在研及运营产品可作为观察项目人才需求的线索，实际岗位与团队安排仍需以官方招聘为准。",
  }),
  seedCompany({
    id: "lilith-games",
    name: "莉莉丝游戏",
    industry: "游戏互动娱乐",
    directions: ["游戏互动娱乐"],
    kind: "growth",
    officialUrl: "https://www.lilith.com/",
    observationReason:
      "海外产品运营动态可用于谨慎关注项目及职能岗位变化，不作为对经营业绩的判断。",
  }),
  seedCompany({
    id: "nintendo",
    name: "任天堂（Nintendo）",
    industry: "游戏互动娱乐",
    directions: ["游戏互动娱乐", "内容平台"],
    kind: "mature",
    officialUrl: "https://www.nintendo.com/",
  }),
  seedCompany({
    id: "electronic-arts",
    name: "艺电（Electronic Arts）",
    industry: "游戏互动娱乐",
    directions: ["游戏互动娱乐"],
    kind: "mature",
    officialUrl: "https://www.ea.com/",
    careersUrl: "https://www.ea.com/careers",
  }),
  seedCompany({
    id: "roblox",
    name: "Roblox",
    industry: "游戏互动娱乐",
    directions: ["游戏互动娱乐", "内容平台"],
    kind: "growth",
    officialUrl: "https://www.roblox.com/",
    observationReason:
      "创作者生态与沉浸式内容演进可作为观察岗位方向的线索，实际机会仍需以官方招聘为准。",
  }),
  seedCompany({
    id: "tesla",
    name: "特斯拉（Tesla）",
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.tesla.com/",
    careersUrl: "https://www.tesla.com/careers",
  }),
  seedCompany({
    id: "byd",
    name: "比亚迪",
    industry: "智能汽车",
    directions: ["智能汽车"],
    kind: "mature",
    officialUrl: "https://www.byd.com/",
  }),
  seedCompany({
    id: "nio",
    name: "蔚来（NIO）",
    industry: "智能汽车",
    directions: ["智能汽车"],
    kind: "growth",
    officialUrl: "https://www.nio.com/",
    observationReason:
      "新车型与服务体系公开动态可作为观察组织需求的线索，岗位稳定性及具体要求仍需单独核实。",
  }),
  seedCompany({
    id: "xpeng",
    name: "小鹏汽车",
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    kind: "growth",
    officialUrl: "https://www.xpeng.com/",
    observationReason:
      "智能驾驶与车型项目迭代可用于谨慎关注相关技术岗位，不代表对业务增速的判断。",
  }),
  seedCompany({
    id: "li-auto",
    name: "理想汽车",
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    kind: "growth",
    officialUrl: "https://www.lixiang.com/",
    observationReason:
      "公开的产品与智能化路线可作为观察团队方向的参考，具体招聘节奏仍需以官方信息为准。",
  }),
  seedCompany({
    id: "geely",
    name: "吉利汽车",
    industry: "智能汽车",
    directions: ["智能汽车"],
    kind: "mature",
    officialUrl: "https://www.geely.com/",
  }),
  seedCompany({
    id: "xiaomi",
    name: "小米",
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型", "内容平台"],
    kind: "mature",
    officialUrl: "https://www.mi.com/",
  }),
  seedCompany({
    id: "momenta",
    name: "Momenta",
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    kind: "growth",
    officialUrl: "https://www.momenta.cn/",
    observationReason:
      "公开的辅助驾驶研发与合作动态可作为观察技术岗位的线索，不代表对订单或经营结果的判断。",
  }),
  seedCompany({
    id: "pony-ai",
    name: "小马智行（Pony.ai）",
    industry: "智能汽车",
    directions: ["智能汽车", "AI/大模型"],
    kind: "growth",
    officialUrl: "https://pony.ai/",
    observationReason:
      "自动驾驶测试及公开合作信息可用于谨慎关注研发岗位，实际团队需求仍需官方渠道确认。",
  }),
  seedCompany({
    id: "bilibili",
    name: "哔哩哔哩",
    industry: "内容平台",
    directions: ["内容平台", "游戏互动娱乐"],
    kind: "growth",
    officialUrl: "https://www.bilibili.com/",
    observationReason:
      "内容品类与社区产品变化可作为观察岗位结构的线索，不作为对商业化表现的判断。",
  }),
  seedCompany({
    id: "kuaishou",
    name: "快手",
    industry: "内容平台",
    directions: ["内容平台", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.kuaishou.com/",
  }),
  seedCompany({
    id: "zhihu",
    name: "知乎",
    industry: "内容平台",
    directions: ["内容平台", "AI/大模型"],
    kind: "growth",
    officialUrl: "https://www.zhihu.com/",
    observationReason:
      "社区产品及知识内容生态的公开变化可用于谨慎观察相关岗位，具体需求仍需核实。",
  }),
  seedCompany({
    id: "xiaohongshu",
    name: "小红书",
    industry: "内容平台",
    directions: ["内容平台", "AI/大模型"],
    kind: "growth",
    officialUrl: "https://www.xiaohongshu.com/",
    observationReason:
      "社区与内容产品迭代可作为观察职能方向的参考，不代表对招聘规模或经营前景的判断。",
  }),
  seedCompany({
    id: "netflix",
    name: "奈飞（Netflix）",
    industry: "内容平台",
    directions: ["内容平台", "游戏互动娱乐"],
    kind: "mature",
    officialUrl: "https://www.netflix.com/",
  }),
  seedCompany({
    id: "salesforce",
    name: "Salesforce",
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.salesforce.com/",
    careersUrl: "https://careers.salesforce.com/",
  }),
  seedCompany({
    id: "sap",
    name: "SAP",
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.sap.com/",
    careersUrl: "https://jobs.sap.com/",
  }),
  seedCompany({
    id: "oracle",
    name: "甲骨文（Oracle）",
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.oracle.com/",
    careersUrl: "https://www.oracle.com/careers/",
  }),
  seedCompany({
    id: "servicenow",
    name: "ServiceNow",
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.servicenow.com/",
    careersUrl: "https://careers.servicenow.com/",
  }),
  seedCompany({
    id: "kingdee",
    name: "金蝶",
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.kingdee.com/",
  }),
  seedCompany({
    id: "yonyou",
    name: "用友",
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    kind: "mature",
    officialUrl: "https://www.yonyou.com/",
  }),
  seedCompany({
    id: "moka",
    name: "Moka",
    industry: "企业服务",
    directions: ["企业服务", "AI/大模型"],
    kind: "growth",
    officialUrl: "https://www.mokahr.com/",
    observationReason:
      "人力资源软件与智能化产品的公开迭代可作为观察岗位变化的线索，具体机会仍需官方确认。",
  }),
]);
