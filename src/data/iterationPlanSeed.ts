import type { IterationPlanItem } from "@contracts/iterationPlan";

/**
 * 首批七项评测迭代内容。
 *
 * 来源：附件《05-迭代计划初始化示例.json》。这里只使用评测仿真数据，
 * 不包含真实石墨文档地址、个人数据或云端配置。真实项目是否导入由任务方确认。
 */
const SEED_TIME = "2026-12-03T09:00:00+08:00";

export const ITERATION_PLAN_SEED_NOTE =
  "评测专用首批迭代数据；真实项目是否导入由任务方确认，不包含真实石墨地址。";

export const ITERATION_PLAN_SEED: IterationPlanItem[] = [
  {
    id: "iteration-001",
    title: "增加版本迭代计划页面",
    module: "整体",
    priority: "P2",
    status: "待开发",
    description:
      "在主平台原生记录迭代项目、模块、优先级、详细说明、状态和备注，支持筛选、排序、持久化及石墨原文新标签跳转；不做自动同步或第三方登录态托管。",
    note: "首批需求之一",
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "iteration-002",
    title: "记事本增加本地缓存",
    module: "记事本",
    priority: "P2",
    status: "待开发",
    description:
      "缓存最近一次成功加载的数据，再次进入时先展示缓存并后台刷新；处理损坏缓存、请求乱序和刷新失败，不扩展离线编辑。",
    note: "首批需求之一",
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "iteration-003",
    title: "按住防误触功能优化",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "完善长按阈值、松手结束、滑出取消和状态反馈，处理页面切换、录音中断、重复触发以及触屏和鼠标兼容。",
    note: "首批需求之一",
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "iteration-004",
    title: "记事本待办与记录增加自动 AI 评估",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "在记事本待办和记录区域按各自数据范围每日自动生成简短总结、重点关注和最多三条行动建议；只读，不自动修改原数据。",
    note: "本期不扩展其他板块",
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "iteration-005",
    title: "手动输入也使用 AI 转化为待办或记录",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "手动输入与语音转写共用结构化能力；待办生成标题、简介、详情、时间和健康等标签，记录生成标题；成功后直接保存，失败保留原文并按幂等键防重复。",
    note: "首批需求之一",
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "iteration-006",
    title: "求职助手名称统一",
    module: "求职助手",
    priority: "P1",
    status: "待开发",
    description:
      "统一更新导航、页面标题、入口和相关文案为「求职助手」，保持内部模块 ID、旧深链、存储键及历史数据兼容。",
    note: "首批需求之一",
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "iteration-007",
    title: "语音转写增加 FunASR 自托管方案",
    module: "记事本",
    priority: "P1",
    status: "待开发",
    description:
      "采用 FunASR 官方 SenseVoiceSmall 和 HTTP 服务，增加 siliconflow／funasr-local 双提供方；本地失败不静默上云，保留手动回退，不修改 AI 语音对话腾讯云 ASR。",
    note: "固定技术方案，不自行换模型",
    externalUrl: "",
    releaseVersion: "",
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
];
