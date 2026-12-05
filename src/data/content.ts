/* 本文件所有人物、履历、薪资与规划均为评测专用仿真数据。 */
/**
 * ============================================================
 *  内容数据层 —— 评测专用仿真数据
 *  想改文字、加待办、加话术，改这一个文件就够了。
 *  每个板块的数据都是普通数组，照着格式往里加即可。
 * ============================================================
 */

/* ---------- 板块注册（左侧导航） ---------- */
export type SectionIcon =
  | "radar"
  | "profile"
  | "search"
  | "tasks"
  | "archive"
  | "compass"
  | "lab"
  | "chart"
  | "voice"
  | "notepad"
  | "github"
  | "progress"
  | "loan"
  | "strategy"
  | "history"
  | "cpu"
  | "target"
  | "iteration";

export type SectionTone =
  | "cyan"
  | "violet"
  | "sky"
  | "orange"
  | "rose"
  | "teal"
  | "lime"
  | "indigo"
  | "amber"
  | "slate"
  | "fuchsia"
  | "emerald";

export interface SectionDef {
  id: string;
  code: string; // 英文代号（导航小字）
  name: string; // 中文名
  icon: SectionIcon;
  tone: SectionTone;
}

export const SECTIONS: SectionDef[] = [
  { id: "notepad", code: "NOTEPAD", name: "记事本", icon: "notepad", tone: "amber" },
  { id: "progress-board", code: "PROGRESS", name: "项目进度看板", icon: "progress", tone: "fuchsia" },
  { id: "loanStatistics", code: "LOAN", name: "贷款统计", icon: "loan", tone: "emerald" },
  { id: "overview", code: "MISSION", name: "任务总览", icon: "radar", tone: "cyan" },
  { id: "situation", code: "SITREP", name: "我的现状", icon: "profile", tone: "violet" },
  { id: "targetCompanies", code: "TARGETS", name: "目标公司", icon: "target", tone: "rose" },
  { id: "jobs", code: "INTEL", name: "机会检索", icon: "search", tone: "sky" },
  { id: "actions", code: "OPS", name: "行动待办", icon: "tasks", tone: "orange" },
  { id: "resumes", code: "ARCHIVE", name: "简历库", icon: "archive", tone: "rose" },
  { id: "profileLibrary", code: "PROFILE", name: "个人资料库", icon: "archive", tone: "rose" },
  { id: "careerCopilot", code: "COPILOT", name: "求职助手", icon: "compass", tone: "teal" },
  { id: "autoLab", code: "AUTO LAB", name: "副驾实验室", icon: "lab", tone: "lime" },
  { id: "xhsData", code: "XHS DATA", name: "小红书数据看板", icon: "chart", tone: "rose" },
  { id: "voiceDialogue", code: "VOICE LINK", name: "语音对话", icon: "voice", tone: "indigo" },
  { id: "github", code: "GITHUB", name: "GitHub 面板", icon: "github", tone: "slate" },
  { id: "strategy", code: "PLAN", name: "求职策略", icon: "strategy", tone: "emerald" },
  { id: "iterationPlan", code: "ROADMAP", name: "版本迭代计划", icon: "iteration", tone: "amber" },
  { id: "changelog", code: "CHANGELOG", name: "版本迭代记录", icon: "history", tone: "violet" },
  { id: "modelSettings", code: "MODEL OPS", name: "模型与 API", icon: "cpu", tone: "sky" },
];

/* ---------- 关键日期 ---------- */
export const MILESTONES = {
  tencentStart: "2025-09-01", // 星河互娱入职
  fullTwoYears: "2027-09-01", // 满两年（可自由跳槽日）
  convertWindow: "2026 年底", // 转正窗口
};

/* ---------- 总览：关键指标卡 ---------- */
export interface StatCard {
  label: string;
  value: string;
  sub: string;
  tone: "live" | "safe" | "warn" | "crit";
}

export const STAT_CARDS: StatCard[] = [
  { label: "当前月薪", value: "14K", sub: "星河互娱外包 · 低于行情的折价", tone: "crit" },
  { label: "市场锚点", value: "18–25K", sub: "中小厂正编现实区间", tone: "live" },
  { label: "转正窗口", value: "2026 底", sub: "leader 口头提及 · 兑现率按五成算", tone: "warn" },
  { label: "GAP 上限", value: "2 个月", sub: "超过 3 个月开始掉价", tone: "safe" },
];

/* ---------- 总览：当前阶段 ---------- */
export const CURRENT_PHASE = {
  name: "窗口侦察期",
  range: "2026.11 — 2026.12",
  brief:
    "两件事并行：把转正窗口问具体（正编还是子公司、名额、标准、时间），同时低强度投递练手。这个阶段不追求 offer，追求情报和手感。",
};

/* ---------- 现状：履历时间线 ---------- */
export interface CareerItem {
  company: string;
  role: string;
  period: string;
  identity: "正编" | "子公司正编" | "外包";
  salary?: string;
  tags: string[];
  note: string;
}

export const CAREER: CareerItem[] = [
  {
    company: "启明内容 · 灵感创作者平台",
    role: "产品运营",
    period: "2018.07 – 2020.09",
    identity: "外包",
    tags: ["内容生态", "创作者增长", "数据监控"],
    note: "内容质量评估标准、创作者分级体系、从 0 到 1 搭建内容运营基础设施。",
  },
  {
    company: "云帆科技子公司 · 集云互动",
    role: "产品经理",
    period: "2020.07 – 2022.08",
    identity: "子公司正编",
    salary: "16K",
    tags: ["搜索产品", "UGC 视频合集", "AB 实验"],
    note: "千万级搜索 PV；建立「评测→归因→策略→实验验证」的搜索质量方法论。",
  },
  {
    company: "瀚海智能 · 商业化能力中心",
    role: "产品经理",
    period: "2023.02 – 2025.03",
    identity: "外包",
    salary: "19K",
    tags: ["广告 SDK", "ARP +7%", "客诉 -18%", "海外 7 国"],
    note: "国内广告 SDK 变现 + 海外 7 国客户对接；有流水可证明的薪资峰值。",
  },
  {
    company: "星河互娱 · AI 游戏助手中台",
    role: "AI 产品经理",
    period: "2025.09 – 至今",
    identity: "外包",
    salary: "14K",
    tags: ["RAG", "Agent 编排", "大模型评测", "6+ 头部游戏"],
    note: "AI 问答 / 知识库 / Prompt 调优 / 多游戏 SDK 交付 —— 简历上最值钱的一段。",
  },
];

/* ---------- 现状：战力与风险 ---------- */
export const STRENGTHS: string[] = [
  "7 年互联网产品经验，星河互娱 / 云帆科技系 / 瀚海智能 / 启明内容 一路大厂项目",
  "AI 中台硬技能：RAG、Agent 编排、大模型评测、Prompt 调优",
  "搜索（云帆科技）+ 内容（启明内容）+ 商业化与海外（瀚海智能）复合背景",
  "会 SQL、会跑 AB 实验，有 ARP+7%、客诉-18% 的硬数字",
  "英语可作工作语言，粤语母语 —— 出海方向的底子",
  "小红书汽车内容创作者（E6 车主）—— 汽车垂类岗位的差异化牌",
];

export const RISKS: string[] = [
  "四段经历三段外包 —— 身份是下一段必须洗掉的标签",
  "两年一跳的节奏，星河互娱这段再短就是「沉不住」的实锤",
  "星河互娱段目前只有过程没有数字，最值钱的一段反而最虚",
  "本科学历 + 外包背景，冲大厂正编简历关难过",
  "当前 14K 被外包结构低价锁住，流水会成为下家压价借口",
];

export const POSITIONING = {
  title: "游戏 × AI",
  statement: "懂游戏的 AI 产品经理",
  detail:
    "纯游戏路线打不过行业老兵，纯 AI 路线正在商品化。交叉口才是你的位置：AI 是门票，游戏是方向。风口的溢价和行业的耐久，在这个交叉身份上一起兑现。",
};

/* ---------- 现状：职业判断 ---------- */
export const SITUATION_ANALYSIS = [
  {
    label: "核心判断",
    title: "不是经验不够，是价值没有被正确定价",
    text: "你已经有 8 年产品经验和可落地的 AI 中台实战。当前 14K 更多反映外包用工结构，不等于你的能力只值 14K；真正拖住报价的是外包身份、星河互娱段结果数字不足，以及履历叙事仍然分散。",
  },
  {
    label: "可迁移资产",
    title: "四段经历可以拼成同一条「游戏 × AI」主线",
    text: "星河互娱的 Agent / RAG / 大模型评测是技术底座，云帆科技搜索评测提供质量方法论，瀚海智能 广告与海外项目证明商业化和跨地域协作，启明内容 内容生态补足用户与内容理解。它们不是四份互不相干的工作，而是游戏 AI 产品的一组完整能力。",
  },
  {
    label: "市场位置",
    title: "优先做交叉位，不与纯游戏老兵或算法产品经理硬拼",
    text: "最适合你的不是纯发行、纯内容运营，也不是要求算法研发背景的岗位，而是游戏 AI 助手、智能创作工具、研发效能平台、AI 中台与出海工具产品。你的优势是能把模型能力变成业务可交付的产品。",
  },
  {
    label: "当前策略",
    title: "内部转正与外部机会并行，下一份优先结束外包循环",
    text: "2026 年底前问清转正主体、名额、考核与时间，同时低强度投递验证市场。内部方案只有在身份和薪资都明确改善时才值得等；外部优先正编，目标区间 18–25K，不再为了换方向接受新的外包岗。",
  },
] as const;

/* ---------- 行动待办 ---------- */
export interface ActionPhase {
  phase: string;
  range: string;
  tone: "live" | "warn" | "safe";
  items: { id: string; text: string }[];
}

export const ACTION_PHASES: ActionPhase[] = [
  {
    phase: "第一阶段 · 窗口侦察",
    range: "2026.11 – 2026.12",
    tone: "live",
    items: [
      { id: "a1", text: "找 leader 问清转正窗口细节：正编还是子公司？名额几个？考核标准？流程时间？" },
      { id: "a2", text: "开始低强度投递练手（中小厂 AI 岗为主），恢复面试手感" },
      { id: "a3", text: "启动英文面试训练：每周一次模拟（出海岗会真用英语面）" },
    ],
  },
  {
    phase: "第二阶段 · 窗口决战",
    range: "2026.12 – 2027.01",
    tone: "warn",
    items: [
      { id: "b1", text: "面试拿到 1–2 个真 offer（必须是自己愿意去的，不玩虚的）" },
      { id: "b2", text: "窗口开启：开价 22K，底线 16–17K，谈总包不只谈月薪" },
      { id: "b3", text: "窗口若黄：不崩，继续待，外部 offer 就是退路" },
    ],
  },
  {
    phase: "第三阶段 · 蓄力",
    range: "2027.01 – 2027.04",
    tone: "safe",
    items: [
      { id: "c1", text: "挖星河互娱段数字：接入游戏数、覆盖 DAU、badcase 降幅、上线版本数" },
      { id: "c2", text: "每月保持投递节奏：游戏 AI / 出海 / 汽车垂类三条线" },
      { id: "c3", text: "系统性拆几款头部游戏的 AI 功能，形成自己的面试观点" },
    ],
  },
  {
    phase: "第四阶段 · 决策",
    range: "2027.04 – 2027.09",
    tone: "live",
    items: [
      { id: "d1", text: "4–5 月决定离职时点；gap 控制在 2 个月内，期间轻量投递不断档" },
      { id: "d2", text: "gap 顺手做小红书自驾游内容（E6）—— 空窗期变作品集" },
      { id: "d3", text: "2027.09 星河互娱满两年：时间线一个字不用改，任何面试都站得直" },
    ],
  },
];

/* ---------- 投递方向 ---------- */
export interface Target {
  priority: string;
  title: string;
  roles: string;
  companies: string;
  why: string;
  tone: "live" | "safe" | "warn";
}

export const TARGETS: Target[] = [
  {
    priority: "首选",
    title: "游戏公司 AI 岗",
    roles: "AI NPC / AI 陪伴 / 游戏 AI 助手 / AIGC 工具链",
    companies: "米哈游 · 网易 · 星河互娱 IEG · 莉莉丝 · 沐瞳 · FunPlus",
    why: "游戏 × AI 的交叉口，AI 溢价和行业耐久一起拿。星河互娱这段中台经验就是入场券。",
    tone: "live",
  },
  {
    priority: "首选",
    title: "出海游戏 / 出海 AI",
    roles: "AI 本地化 / AI 客服 / AI 广告素材 / 出海 AI 应用",
    companies: "游戏出海公司 + 云城杭州的出海 AI 创业公司",
    why: "瀚海智能 海外 7 国客户对接 + 英语工作语言，正好命中。长期海外路线的第一块跳板。",
    tone: "live",
  },
  {
    priority: "差异化",
    title: "汽车垂类 AI 产品",
    roles: "智能座舱 / 智驾产品 / 汽车内容平台 AI",
    companies: "懂车帝 · 汽车之家 · 车企智能化团队",
    why: "E6 车主 + 小红书汽车博主 + AI 中台，「懂车的 AI 产品经理」比泛 AI PM 稀缺得多。",
    tone: "safe",
  },
  {
    priority: "主路径",
    title: "中小厂 / AI 创业公司正编",
    roles: "AI 产品经理 / 平台产品",
    companies: "对供应商身份宽容、看项目内容的团队",
    why: "用真实能力换正编身份，蹲两年洗实履历，再冲大厂。现实区间 18–25K。",
    tone: "warn",
  },
];

/* ---------- 薪资锚点 ---------- */
export const SALARY_TRAJECTORY = [
  { label: "云帆科技（子公司正编）", period: "2020–2022", value: 15, note: "有流水" },
  { label: "瀚海智能（外包）", period: "2023–2025", value: 18, note: "有流水 · 峰值" },
  { label: "星河互娱（外包）", period: "2025–至今", value: 12, note: "外包折价 · 异常值" },
  { label: "转正谈判目标", period: "2026 底", value: 20, note: "开价 22K · 底线 16–17K" },
];

export const SALARY_ANCHORS = [
  { scene: "星河互娱转子公司", open: "开价 22K", floor: "底线 16–17K", tip: "谈总包：年终 2–4 个月 + 足额五险一金。16K 的子公司总包 ≈ 外包 14K 的 1.4–1.5 倍。" },
  { scene: "外部中小厂正编", open: "报 25–35K 去谈", floor: "现实成交 18–25K", tip: "被要流水就坦然说外包薪资结构，把话题拉回岗位市场价。" },
  { scene: "云城 AI 驻场外包行情", open: "18–25K", floor: "——", tip: "你的 14K 连外包折价都不正常，是被供应商低价锁住了，这也是必须走的原因。" },
];

export const SALARY_BASIS = [
  "自身流水轨迹：16K → 19K → 14K，峰值 19K 是有凭证的市场价",
  "14K 是异常值不是市场价 —— 外包公司抽走了中间一大块",
  "2026 年 AI 产品经理是溢价岗，AI 中台落地经验在市场上稀缺",
  "外包折价规律：外包价 ≈ 正编价七到八成",
  "最大杠杆：手里的外部 offer。没有 offer，转正谈判天花板约 19K",
];

/* ---------- 纪律红线 ---------- */
export interface Rule {
  level: "red" | "amber";
  title: string;
  detail: string;
}

export const RULES: Rule[] = [
  {
    level: "red",
    title: "不伪造时间线，不包装正编 / 子公司",
    detail: "背调查的是社保缴纳主体 + 雇佣记录，一查就穿。代价是 offer 作废 + 背调黑名单，大厂背调记录互通。收益约等于零，风险是整张牌桌。",
  },
  {
    level: "red",
    title: "下一份只要正编：正编 19K > 外包 25K",
    detail: "已经四段经历三段外包，再来一段「职业外包」标签就定型了。那 7K 差价买的是身份资产。唯一例外：星河互娱/云帆科技核心 AI 项目、25K+、白纸黑字转正通道。",
  },
  {
    level: "red",
    title: "星河互娱不满两年（2027.09）不走",
    detail: "少于一年半 = 「两年一跳」实锤；超过三年 = 外包身份固化。2–3 年是外包履历的甜点区。",
  },
  {
    level: "amber",
    title: "外包身份首面就坦白，不等终面",
    detail: "终面坦白 = 钓鱼感最重，好感清零。首通 HR 电话坦白 = 成本最低，诚实本身加分，还帮你筛掉不值得去的公司。",
  },
  {
    level: "amber",
    title: "gap 不超过 2 个月",
    detail: "1–2 个月基本无伤，3 个月是警戒线。裸辞 + gap + 从零找 = 空窗 5 个月，这就过线了。gap 期间保持轻量投递，让管道不断。",
  },
  {
    level: "amber",
    title: "不拿不想去的 offer 诈 leader",
    detail: "转正名额多数是 headcount 问题，外部 offer 的作用是定价和兜底，不是诈唬。被看穿一次，供应商和项目组两边的口碑都没了。",
  },
];

/* ---------- 面试话术 ---------- */
export interface Script {
  title: string;
  scene: string;
  content: string;
}

export const SCRIPTS: Script[] = [
  {
    title: "组合叙事（自我介绍主线）",
    scene: "任何面试开场",
    content:
      "搜索出身（云帆科技），懂内容生态（启明内容），做过商业化和海外（瀚海智能），现在在星河互娱把这三样东西用在游戏 AI 上。",
  },
  {
    title: "外包身份坦白",
    scene: "首通 HR 电话 / 首面",
    content:
      "先跟您同步一个情况：我在星河互娱是通过供应商驻场做 AI 游戏助手中台，项目从评测体系到上线是我独立扛的，职责和正编对齐。如果您这边对雇佣背景有硬性要求，我们尽早对齐，不浪费您时间。",
  },
  {
    title: "「正编为什么去做外包」",
    scene: "被追问履历逻辑时",
    content:
      "2023 年市场缩编，正编 headcount 很少，瀚海智能 那个商业化广告 SDK 正好是我搜索 + 广告复合背景最对口的，就以供应商身份先进去了。星河互娱这段是因为 AI 中台是头部项目，加上离家近，机会优先级高于身份。",
  },
  {
    title: "经历加成（前三段怎么讲）",
    scene: "被问「你的优势和游戏 AI 什么关系」",
    content:
      "云帆科技做搜索质量的方法论（评测→归因→策略→实验验证）平移到大模型评测零学习成本；启明内容 的内容质量评估体系就是 AIGC 内容管控的底子；瀚海智能 的商业化和海外经验，回答的是游戏公司最关心的两件事：AI 怎么赚钱、怎么出海。",
  },
  {
    title: "离职原因（含 gap）",
    scene: "2027 年面试被问离职",
    content:
      "走了趟自驾，想清楚了下一段要做游戏 / 海外方向。",
  },
];


/* ---------------- 个人档案 ---------------- */

export const PERSONAL = {
  name: "陈明远",
  age: "29 岁",
  degree: "本科",
  expYears: "7 年经验",
  hometown: "江州人",
  residence: "现居云城",
  activeAreas: "广州 · 云城",
  status: "在职 · 考虑机会",
  current: "云城市星河互娱计算机系统 · AI 产品经理",
};

/* ---------------- 完整简历档案（信息储存区，随时增补） ---------------- */

export const RESUME_ADVANTAGES = [
  "7 年互联网产品与策略运营经验（星河互娱 / 瀚海智能 / 云帆科技 / 启明内容），覆盖 AI、平台与中后台、SDK、搜索及商业化产品。",
  "AI 产品：星河互娱 AI 游戏助手中台，服务 6+ 款头部游戏；建设 AI 问答 / 知识库 / Agent / SDK 能力；大模型评测、Prompt、知识库 / RAG 及 Agent 编排。",
  "平台与项目：复杂需求分析、通用能力抽象与中台化建设，多项目并行交付与质量保障机制。",
];

export const RESUME_EXPECT = [
  { k: "期望职位", v: "产品经理" },
  { k: "期望城市", v: "北京" },
  { k: "薪资要求", v: "15-25K（建议上调，见薪资谈判区）" },
  { k: "期望行业", v: "游戏" },
];

export type ResumeGroup = { title: string; bullets: string[] };
export type ResumeJob = {
  company: string;
  dept: string;
  role: string;
  period: string;
  identity: string;
  salary?: string;
  intro?: string;
  groups: ResumeGroup[];
  tags: string[];
};

export const RESUME_JOBS: ResumeJob[] = [
  {
    company: "星河互娱",
    dept: "AI 游戏助手中台",
    role: "AI 产品经理",
    period: "2025.07 - 至今",
    identity: "外包（实际 2025.09 入职）",
    salary: "14K",
    intro:
      "以 SDK / 小程序形态为 6+ 款头部游戏（覆盖 FPS / 沙盒生存 / MMORPG）提供 AI 助手能力，服务问答、攻略、百科场景。",
    groups: [
      {
        title: "多游戏 SDK 交付",
        bullets: [
          "主导小程序助手、SDK、百科手册的接入上线，负责需求跟进、测试验收、设计走查与性能保障。",
        ],
      },
      {
        title: "大模型效果优化",
        bullets: [
          "建立「评测集标注 → case 归因 → 知识库修正 → Prompt / 编排调优」闭环。",
          "Wiki 公网爬取事实库录入、实体词构建；针对 badcase 优化 System Prompt 与 Agent 编排。",
        ],
      },
      {
        title: "跨游戏 Agent 能力建设",
        bullets: [
          "5+ 款游戏 Agent 编排优化：敏感 query 回复策略、MQA 有效性判断、快速思考模型提速、Markdown 样式优化、自动登录态获取。",
        ],
      },
      {
        title: "质量保障体系",
        bullets: [
          "多模态 / 深度思考大版本接入测试，建立多项目并行交付的质量管理机制。",
        ],
      },
    ],
    tags: ["AI 产品", "Agent 编排", "RAG / 知识库", "SDK", "游戏"],
  },
  {
    company: "瀚海智能",
    dept: "商业化能力中心",
    role: "产品经理",
    period: "2023.02 - 2025.03",
    identity: "外包",
    salary: "19K（有流水）",
    groups: [
      {
        title: "国内广告 SDK 产品",
        bullets: [
          "媒体变现能力建设：负一屏、日历、语音助手、智能短信等场景的变现评估与接入。",
          "数据驱动策略运营：AB 实验 + SQL 取数，ARP 提升 7%，获优秀团队奖。",
          "体验治理闭环：客诉率下降 18%+。",
        ],
      },
      {
        title: "海外广告",
        bullets: [
          "跨区域客户管理：海外 7 国（俄罗斯、印度等）广告代理与直客。",
          "数据监控与策略落地。",
        ],
      },
    ],
    tags: ["数据产品", "策略产品", "广告产品", "海外"],
  },
  {
    company: "云帆科技",
    dept: "",
    role: "产品经理",
    period: "2020.07 - 2022.08",
    identity: "子公司正编（集云互动）",
    salary: "16K（有流水）",
    intro: "视频合集内容生产全流程，千万级搜索 PV 与 5% 影响面覆盖。",
    groups: [
      {
        title: "UGC 视频合集产品",
        bullets: [
          "竞品分析与 query 挖掘，识别内容缺口。",
          "投稿审核系统 MVP，3 轮 AB 实验迭代，实现千万级搜索 PV 覆盖。",
        ],
      },
      {
        title: "搜索质量与索引策略",
        bullets: [
          "建立差异化评估指标：「前 6 结果可播放占比」「首屏覆盖率」。",
          "索引收录诊断，沉淀「评测 → 归因 → 策略提案 → 实验验证」方法论。",
        ],
      },
    ],
    tags: ["搜索产品", "数据产品", "资讯产品", "策略产品"],
  },
  {
    company: "启明内容（启明内容）",
    dept: "灵感创作者平台",
    role: "产品运营",
    period: "2018.07 - 2020.09",
    identity: "外包",
    intro: "阿里大文娱内容创作平台，接入 启明内容 浏览器、优酷、淘宝、神马搜索。",
    groups: [
      {
        title: "内容生态评估与创作者增长",
        bullets: ["质量评估标准、创作者分级、MCN 引入与分层扶持。"],
      },
      {
        title: "产品协同与工具建设",
        bullets: ["从 0 到 1 建设创作者管理后台、数据看板、内容审核工具。"],
      },
      {
        title: "数据监控与策略决策",
        bullets: ["核心指标监控体系：量级 / 活跃 / 层级分布 / 内容消费。"],
      },
    ],
    tags: ["内容生态", "创作者运营", "数据运营"],
  },
];

export const RESUME_SKILLS = [
  {
    k: "英语",
    v: "CET-6，可作工作语言；澳大利亚暑期访学、1 年英语机构助教、英语演讲比赛、英文原著阅读；粤语母语。",
  },
  {
    k: "SQL",
    v: "自学基础 SQL，自行跑数用于周报和日常取数。",
  },
];
