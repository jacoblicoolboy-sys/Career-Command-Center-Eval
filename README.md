# 职业作战指挥台 · 评测仓库

这是个人真实项目的**脱敏评测镜像**，用于大模型代码迭代评测。项目不是重新生成的简化 Demo：保留原项目的 React + Node.js 全栈结构、主要功能模块、分支和 Git 提交演进记录。

仓库内的人物、履历、简历原件、贷款、内容账号和互动数据均为**评测专用仿真数据**。真实密钥、个人信息、合同编号、账号标识和云端配置不进入本仓库。

## 技术与模块

- 前端：React、TypeScript、Vite
- 服务端：Node.js、Hono、tRPC、Drizzle
- 数据库：MySQL（仅云端同步功能需要）
- 主要模块：记事本、项目进度、贷款统计、任务总览、职业现状、机会检索、行动待办、简历库、求职助手、副驾实验室、内容数据看板、语音对话、GitHub 面板、求职策略、版本记录、模型设置

模块索引与原项目一致，详见 `src/data/content.ts`、`src/sections/`、`api/` 和 `public/projects/`。

## 目标公司 → 岗位 → 简历 → 匹配报告 → 跟进（2026-11 迭代）

本轮在原有导航内新增独立「目标公司」模块（`targetCompanies`，位于“求职作战”组），不新增统一求职中心，也不复制岗位库、简历库或待办系统。流程通过 URL hash 查询参数和关联 ID 串联：

```text
#targetCompanies
  → #jobs?company=…&targetId=…&keyword=&returnTo=targetCompanies
  → #resumes?jobId=…
  → #careerCopilot?view=match&jobId=…&resumeId=…
  → #careerCopilot?view=match&reportId=…&jobId=…&resumeId=…
  → #actions?reportId=…&jobId=…&resumeId=…&prefill=1
```

### 模块边界

| 模块 | 数据来源 | 说明 |
|---|---|---|
| 目标公司 / 我的名单 | `src/data/companyDirectory.ts`（48 家静态目录） + 浏览器本地存储 | 目录只放公共信息；名单只放优先级、状态、备注、标签 |
| 岗位检索 | 原 `/api/jobs/search` 官网流程；不可用时降级到 `src/data/jobFixtures.ts`（96 条本地评测样例） | 降级结果在界面明确标注“本地评测样例（非官网实时数据）”，不冒充官网结果 |
| 简历库 | `contracts/resumes.ts` 的 8 份评测简历原件 + `src/data/resumeProfiles.ts` 匹配档案 | 不解析、不改写、不覆盖 `public/resumes/` 原文件 |
| 求职助手 | React 侧新增“匹配报告”视图；原 iframe 助手保留为第一个 Tab | 不使用大模型、不使用随机数；相同输入得到相同结果 |
| 行动待办 | 原阶段待办保留；新增“投递跟进”本地任务 | 投递状态仍由岗位模块维护，待办不复制一套状态 |

### 本地存储与版本

所有本轮个人数据都只保存在当前浏览器，不声明跨设备同步。存储键统一带版本信封 `{ version: 1, updatedAt, items }`：

| 键 | 内容 |
|---|---|
| `ops-target-companies-v1` | 我的目标公司名单（个人字段） |
| `ops-target-view-v1` | 名单筛选与浏览上下文 |
| `ops-match-reports-v1` | 匹配报告、岗位/简历快照、定制事项 |
| `ops-followups-v1` | 投递跟进任务 |
| `ops-job-cache-v1` | 岗位结果缓存（仅用于跨模块按 jobId 关联，不构成第二套岗位库） |

读取时会处理空数据、JSON 损坏、版本不匹配、单条记录损坏和 Storage 不可用；单条坏记录只丢弃该条，页面继续可用。原岗位收藏键 `ops-jobs-v2` 和阶段待办勾选键 `ops-checklist-v1` 保持不变。

### 匹配规则

- 总分 0～100，权重固定：技能 50%、经验 20%、薪资 15%、地点 15%。
- 技能比较使用固定同义词表、大小写归一、去重和空值过滤。
- 岗位或简历缺少技能/经验/薪资/地点时，该维度记为“信息不足”，不会按完全匹配处理；技能维度在岗位信息缺失时为 50 分，在简历技能为空时为 0 分，其余信息不足维度为 50 分。
- 报告保存生成时的岗位与简历快照。后续修改名单、岗位状态或定制事项只影响本次定制内容，不改写历史评分与快照。
- 未配置真实模型时界面明确显示“本地确定性规则 / 非大模型生成”，不会返回伪造的模型成功状态。

### 本地数据与 fixture 边界

- 公司目录为 2026-11-20 的公开信息静态快照；缺失官网、招聘页、规模、融资时保留为“未知”，不猜测。成长／潜力观察公司必须展示收录理由，且注明不构成投资或发展结论。
- 岗位样例、薪资区间、简历匹配档案均为评测专用仿真数据，不代表企业官方实时发布信息。
- 没有官网抓取能力时，岗位页提供“加载本地评测岗位样例”入口；自定义公司也能用通用评测岗位继续完成匹配测试，同时明确标注信息不足。

## 本地运行

要求 Node.js 22。

```bash
npm ci
cp .env.example .env
npm run dev
```

不配置外部服务时，可以浏览静态模块与仿真数据。数据库写入、文件上传、模型调用、语音识别、GitHub 账号连接和动态网页抓取需要各自的测试环境或测试凭据，详见 `EVALUATION.md`。

`npm test` 在没有 `DATABASE_URL` 时通过 `vitest.setup.ts` 注入一个快速失败的占位数据库地址，让原有路由测试的失败路径能在超时前结束；已有真实 `DATABASE_URL` 时不会覆盖。

## 验证

```bash
npm run check          # TypeScript 类型检查
npm test               # 原有 Vitest 测试 + 本轮新增测试
npm run test:eval-data # 仿真数据、简历原件及贷款模块校验
npm run build          # 生产构建
```

本轮新增测试位于 `src/data/companyDirectory.test.ts`、`src/lib/careerStorage.test.ts`、`src/lib/matching.test.ts`、`src/lib/careerFlow.test.ts`，覆盖公司目录、名单持久化、损坏存储、确定性匹配、信息不足、快照隔离、Markdown 导出、深链参数、参数缺失、重复跟进和两条完整用户路径。

## 评测协作规则

1. `main` 是稳定基线，所有模型改动从独立分支开始并提交 PR，不直接推 `main`。
2. 每轮评测记录任务、修改文件、验证结果和未覆盖范围，不能只交付压缩包。
3. 不提交 `.env`、真实 API Key、真实个人数据或生产数据库内容。
4. 不因为预览方便而伪造外部能力成功状态；模拟能力与真实集成必须明确区分。
5. 评测认可的改动通过 diff 或 cherry-pick 选择性迁回原项目，不将评测仓库整仓覆盖回去。

## 历史说明

原项目的提交时间、作者角色、提交说明、分支和合入关系被保留。由于真实简历和敏感数据需要从**所有历史版本**移除，历史经过重写，提交哈希会变化。GitHub 原仓库的 PR 页面、Issue 和 Actions 运行记录不属于 Git 历史，不会自动复制；主线中的 PR 合入提交仍可见。

为避免评测环境误触发源项目的自动化任务，GitHub Actions 配置仅归档在 `docs/disabled-github-workflows/`，不会在评测仓库中启用；有效工作流路径也已从所有历史分支移除。
