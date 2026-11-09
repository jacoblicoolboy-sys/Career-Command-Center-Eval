export type CompanyId = "tencent" | "netease" | "mihoyo" | "lilith" | "37" | "bytedance";

export type JobCompany = {
  id: CompanyId | "custom";
  name: string;
  aliases: string[];
  home: string;
};

export const JOB_COMPANIES: JobCompany[] = [
  {
    id: "tencent",
    name: "腾讯",
    aliases: ["腾讯", "tencent"],
    home: "https://careers.tencent.com/search.html",
  },
  {
    id: "netease",
    name: "网易",
    aliases: ["网易", "netease", "网易游戏"],
    home: "https://hr.163.com/job-list.html",
  },
  {
    id: "mihoyo",
    name: "米哈游",
    aliases: ["米哈游", "mihoyo", "hoyoverse"],
    home: "https://jobs.mihoyo.com/#/position",
  },
  {
    id: "lilith",
    name: "莉莉丝",
    aliases: ["莉莉丝", "lilith", "lilithgames"],
    home: "https://lilithgames.jobs.feishu.cn/career",
  },
  {
    id: "37",
    name: "三七互娱",
    aliases: ["三七互娱", "三七", "37", "37互娱"],
    home: "https://zhaopin.37.com/",
  },
  {
    id: "bytedance",
    name: "字节跳动",
    aliases: ["字节跳动", "字节", "bytedance", "抖音集团"],
    home: "https://jobs.bytedance.com/experienced/position",
  },
];

export type OfficialJob = {
  id: string;
  companyId: CompanyId | "custom";
  company: string;
  title: string;
  location: string;
  category: string;
  department?: string;
  updatedAt?: string;
  description: string;
  requirement: string;
  url: string;
};

export type JobSearchResult = {
  company: JobCompany;
  keyword: string;
  total: number;
  jobs: OfficialJob[];
  fetchedAt: string;
  cacheExpiresAt: string;
  fromCache?: boolean;
  notice?: string;
};
