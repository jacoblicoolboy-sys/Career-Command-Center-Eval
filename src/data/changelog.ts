/**
 * ============================================================
 *  版本迭代记录数据层
 *  工作台「版本迭代记录」板块只吃这份数据。
 *  - 1.2.1 及以前为多 AI 协作初期的手工记录（HAND_RELEASES）
 *  - 之后每个合入 main 的 PR 由 GitHub Actions 调用
 *    scripts/update-changelog.mjs 自动写入 changelog-auto.json，
 *    保证「版本 → PR → AI → 改动 → 时间点」自动留痕、无需手工回填。
 * ============================================================
 *
 *  版本号规则（语义化版本，禁止再用 v1/v2 这种粗粒度编号）：
 *   - feat（新功能）        → minor +1，patch 归零，如 1.1.0 → 1.2.0
 *   - fix/style/chore/docs  → patch +1，如 1.2.0 → 1.2.1
 *   - 破坏性改动（不兼容）  → major +1，如 1.2.1 → 2.0.0
 *   - 每个合入 main 的 PR 都必须有版本记录；chore 类也占一个 patch 号，保证 PR 不丢
 *   - 直推 main、没走 PR 的改动，pr.number 写 0，并在 title 注明「直推 main」
 */
import autoReleases from "./changelog-auto.json";

export type ChangeKind = "feat" | "fix" | "style" | "chore" | "docs" | "refactor";

export interface ChangeItem {
  kind: ChangeKind;
  text: string;
}

export interface PullRequestRecord {
  number: number; // 0 表示未走 PR、直推 main
  url: string;
  agent: string; // 提交方 AI 来源，与协作交接的身份前缀一致
  kind: ChangeKind;
  title: string;
  mergedAt: string; // ISO 8601
  changes: ChangeItem[];
}

export interface ReleaseRecord {
  version: string;
  date: string; // YYYY-MM-DD
  title: string;
  status: "released" | "on-main"; // released=已发布；on-main=已在主干待发布
  prs: PullRequestRecord[];
}

const REPO = "https://github.com/jacoblicoolboy-sys/Career-Command-Center";

export const HAND_RELEASES: ReleaseRecord[] = [
  {
    version: "1.0.0",
    date: "2026-11-20",
    title: "基线版本：多 AI 协作前的主干快照",
    status: "released",
    prs: [
      {
        number: 0,
        url: REPO + "/commits/main",
        agent: "Rachis",
        kind: "feat",
        title: "直推 main（未走 PR）：三轮迭代候选",
        mergedAt: "2026-11-20T00:00:00+08:00",
        changes: [
          { kind: "feat", text: "项目进度看板三轮迭代：index 扩展，新增语音项目弹窗 VoiceProjectDialog" },
          { kind: "feat", text: "新增贷款统计板块（loanStatistics）" },
          { kind: "refactor", text: "导航改为分组 + 横向胶囊行（后在 1.1.0 被替换）" },
        ],
      },
    ],
  },
  {
    version: "1.0.1",
    date: "2026-11-21",
    title: "看板配色统一",
    status: "released",
    prs: [
      {
        number: 1,
        url: REPO + "/pull/1",
        agent: "豆包",
        kind: "style",
        title: "style(progress-board): 配色统一到站点设计令牌",
        mergedAt: "2026-11-21T10:14:47+08:00",
        changes: [
          { kind: "style", text: "看板状态色、图表色全部对齐 tailwind 设计令牌，去掉硬编码色值" },
          { kind: "style", text: "新增模块弹窗的状态预览条随选中状态变色" },
        ],
      },
    ],
  },
  {
    version: "1.1.0",
    date: "2026-11-23",
    title: "导航栏重构：PC 竖向 + 移动抽屉",
    status: "released",
    prs: [
      {
        number: 2,
        url: REPO + "/pull/2",
        agent: "豆包",
        kind: "feat",
        title: "feat(nav): 导航栏改回 PC 竖向列表，移动端改底部抽屉",
        mergedAt: "2026-11-23T23:27:14+08:00",
        changes: [
          { kind: "feat", text: "新增 SectionNav 组件：PC 左侧 w-60 竖向列表，选中项 2px 色条 + 底色" },
          { kind: "feat", text: "移动端改为底部抽屉：遮罩、上滑动画、分组 2 列网格、安全区内边距" },
          { kind: "style", text: "导航内统一系统中文字体栈，修复 JetBrains Mono 缺失导致的字体退化" },
          { kind: "fix", text: "重写滚动条：8px 圆角滑块 + 浅色轨道，修复滑块不可见" },
        ],
      },
    ],
  },
  {
    version: "1.1.1",
    date: "2026-11-23",
    title: "依赖安装源固定",
    status: "released",
    prs: [
      {
        number: 3,
        url: REPO + "/pull/3",
        agent: "豆包",
        kind: "chore",
        title: "chore(npm): 固定 registry，修复 npm ci 卡在不可解析的内网镜像",
        mergedAt: "2026-11-23T23:27:27+08:00",
        changes: [
          { kind: "chore", text: "新增 .npmrc：registry 指向 npmmirror，replace-registry-host=always" },
          { kind: "chore", text: "锁文件零改动，npm ci 13s 装完 854 包" },
        ],
      },
    ],
  },
  {
    version: "1.2.0",
    date: "2026-11-23",
    title: "看板移动端与归档能力",
    status: "on-main",
    prs: [
      {
        number: 4,
        url: REPO + "/pull/4",
        agent: "WorkBuddy",
        kind: "feat",
        title: "[WorkBuddy] feat(progress-board): 移动端标题换行、模块完成归档、新增模块语音录入",
        mergedAt: "2026-11-23T23:42:35+08:00",
        changes: [
          { kind: "feat", text: "移动端看板标题换行适配，长标题不再截断" },
          { kind: "feat", text: "模块完成后支持归档，新增 VoiceModuleDialog 语音录入" },
          { kind: "feat", text: "附带看板独立演示页与真实性说明" },
        ],
      },
    ],
  },
  {
    version: "1.2.1",
    date: "2026-11-23",
    title: "移动端抽屉显示修复",
    status: "on-main",
    prs: [
      {
        number: 5,
        url: REPO + "/pull/5",
        agent: "豆包",
        kind: "fix",
        title: "fix(nav): 移动端抽屉改 createPortal 挂到 body，修复只剩一条边可见",
        mergedAt: "2026-11-23T23:51:55+08:00",
        changes: [
          { kind: "fix", text: "抽屉脱离带 backdrop-filter 的 header 包含块，改挂 document.body" },
          { kind: "fix", text: "面板改 flex 列布局，小视口限高 78dvh 且内部滚动正常" },
        ],
      },
    ],
  },
];

/* ---------- 手工记录 + 自动记录拼接，板块只消费 RELEASES ---------- */

export const RELEASES: ReleaseRecord[] = [
  ...HAND_RELEASES,
  ...(autoReleases as ReleaseRecord[]),
];

/* ---------- 汇总统计（顶部摘要条用） ---------- */

export const CHANGE_KIND_META: Record<ChangeKind, { label: string; tone: "live" | "safe" | "warn" | "crit" | "dim" }> = {
  feat: { label: "功能", tone: "live" },
  fix: { label: "修复", tone: "crit" },
  style: { label: "样式", tone: "warn" },
  chore: { label: "工程", tone: "dim" },
  docs: { label: "文档", tone: "safe" },
  refactor: { label: "重构", tone: "safe" },
};

export const ALL_PULL_REQUESTS = RELEASES.flatMap(r => r.prs);

export const CHANGELOG_AGENTS = [...new Set(ALL_PULL_REQUESTS.map(pr => pr.agent))];

export function formatMergeTime(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
