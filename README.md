# 职业作战指挥台 · 评测仓库

这是个人真实项目的**脱敏评测镜像**，用于大模型代码迭代评测。项目不是重新生成的简化 Demo：保留原项目的 React + Node.js 全栈结构、主要功能模块、分支和 Git 提交演进记录。

仓库内的人物、履历、简历原件、贷款、内容账号和互动数据均为**评测专用仿真数据**。真实密钥、个人信息、合同编号、账号标识和云端配置不进入本仓库。

## 技术与模块

- 前端：React、TypeScript、Vite
- 服务端：Node.js、Hono、tRPC、Drizzle
- 数据库：MySQL（仅云端同步功能需要）
- 主要模块：记事本、项目进度、贷款统计、任务总览、职业现状、机会检索、行动待办、简历库、求职助手、副驾实验室、内容数据看板、语音对话、GitHub 面板、求职策略、版本记录、模型设置

模块索引与原项目一致，详见 `src/data/content.ts`、`src/sections/`、`api/` 和 `public/projects/`。

## 目标公司 → 岗位 → 简历 → 报告 → 待办

本轮在既有模块之间增加关联 ID 和本地引用缓存，没有新增统一“求职中心”，也没有复制岗位库、简历库或待办系统：

1. **目标公司**（独立导航 `#targetCompanies`）：41 家可维护的公开公司种子，覆盖 AI/大模型、游戏互动娱乐、智能汽车、内容平台和企业服务。发现视图支持名称、行业、方向和公司类型筛选；名单保存个人优先级、检索状态、备注和标签。
2. **机会检索**：从名单带入公司名和 `targetId`，沿用原官网检索。进入检索页或实际发起请求只记录“已发起检索”和时间，不代表已有岗位结果。官网无结果或不可用时，可使用明确标注的**虚构本地评测岗位 fixture**继续流程。
3. **简历库**：岗位卡片提供“选择简历评估”，携带 `jobId` 进入；确认“用于此岗位匹配”后携带 `jobId`、`resumeId` 进入求职助手。原有搜索、筛选、预览和下载保持不变，8 份评测简历原件不会被修改。
4. **求职助手**：新增“岗位匹配评估”标签，原 AI 助手保留。评估完全在浏览器本地运行，不调用模型；技能、经验、薪资、地点权重为 50%、20%、15%、15%，信息不足维度按 50 分中性处理并单独标注。报告保存生成时的岗位/简历快照，定制摘要、事项和补充说明可编辑并导出 Markdown。
5. **行动待办**：从报告携带 `jobId`、`resumeId`、`reportId` 创建跟进，预填事项和下次跟进日期；支持完成、编辑、删除及跳回岗位/报告。投递状态仍由机会检索的岗位收藏状态维护。

常用深链（参数位于 hash 中，刷新和浏览器返回可读取）：

```text
/#targetCompanies?view=list&priority=high&status=pending
/#jobs?company=腾讯&targetId=target_tencent&returnTo=targetCompanies%3Fview%3Dlist
/#resumes?jobId=eval-job-tencent-ai-pm
/#careerCopilot?jobId=eval-job-tencent-ai-pm&resumeId=resume-003
/#careerCopilot?reportId=report_xxx
/#actions?jobId=eval-job-tencent-ai-pm&resumeId=resume-003&reportId=report_xxx
```

也兼容 `/?jobId=...#careerCopilot` 形式的 search 参数。岗位没有服务端详情接口，因此跨模块的新岗位引用依赖当前浏览器中的岗位缓存；清理缓存后旧 `jobId` 可能无法解析，但已保存报告仍可通过 `reportId` 读取完整快照。

### 本地数据与版本

所有新增状态均为**本地评测数据**，只保存在当前浏览器 `localStorage`，不跨设备同步，也不写入 MySQL。存储根结构为 `{ "version": 1, ... }`；读取时校验版本和单条记录，损坏 JSON、错误结构、未来版本、空数据和存储不可用均有提示，单条坏记录会被跳过而不是让页面崩溃。首次读取损坏数据不会立即覆盖，用户后续修改才会重置为可用结构。

| localStorage key | 集合字段 | 内容 |
|---|---|---|
| `career-target-companies-v1` | `targets` | 我的名单、优先级、状态、备注、标签、最近检索时间 |
| `career-custom-companies-v1` | `companies` | 用户自建的公司名及后补公开资料 |
| `career-job-reference-cache-v1` | `jobs` | 跨模块解析用的岗位引用，最多 80 条 |
| `career-resume-reference-cache-v1` | `resumes` | 上传简历的元数据引用；静态 8 份仍以 `contracts/resumes.ts` 为准 |
| `career-match-reports-v1` | `reports` | 报告、岗位/简历快照、评分和定制内容，最多 50 份 |
| `career-follow-up-tasks-v1` | `tasks` | 关联报告的跟进事项、日期、备注和完成状态，最多 200 条 |

原有 `ops-jobs-v2`（岗位收藏/投递状态）和 `ops-checklist-v1`（固定阶段清单）继续使用，未做数据迁移。公司种子的官网用于人工核查，资料日期为 2026-11-28，**未实时核验**在招岗位、规模或融资；未知字段显示“未知”。成长/潜力观察的收录理由只描述公开业务方向，不构成投资、经营或发展结论。

深链中的 `jobId`、`resumeId`、`reportId` 和 `returnTo` 会随模块跳转传递；浏览器前进/后退及同一模块内的参数变化会恢复对应上下文。生成报告时新增一条历史记录，便于后退返回岗位/简历确认。`returnTo` 仅允许回到目标公司模块，并贯穿报告与跟进任务。存储写入失败时界面会明确提示“仅保留在当前页面”，不会声称已保存；`partial` 数据可仅重写有效记录，`corrupt` / 不支持的版本可在二次确认后只重置当前模块，不会清空其他 localStorage 键。上传简历元数据在存储不可用时仍有当前 SPA 会话内的内存兜底。

新增纯逻辑测试位于 `src/features/career-flow/*.test.ts`，`npm test` 会同时运行原有 API 测试和这些前端测试。

## 本地运行

要求 Node.js 22。

```bash
npm ci
cp .env.example .env
npm run dev
```

不配置外部服务时，可以浏览静态模块与仿真数据。数据库写入、文件上传、模型调用、语音识别、GitHub 账号连接和动态网页抓取需要各自的测试环境或测试凭据，详见 `EVALUATION.md`。

## 验证

```bash
npm run check          # TypeScript 类型检查
npm test               # 原有 API 测试 + 新增前端流程 Vitest 测试
npm run test:eval-data # 仿真数据、简历原件及贷款模块校验
npm run build          # 生产构建
```

## 评测协作规则

1. `main` 是稳定基线，所有模型改动从独立分支开始并提交 PR，不直接推 `main`。
2. 每轮评测记录任务、修改文件、验证结果和未覆盖范围，不能只交付压缩包。
3. 不提交 `.env`、真实 API Key、真实个人数据或生产数据库内容。
4. 不因为预览方便而伪造外部能力成功状态；模拟能力与真实集成必须明确区分。
5. 评测认可的改动通过 diff 或 cherry-pick 选择性迁回原项目，不将评测仓库整仓覆盖回去。

## 历史说明

原项目的提交时间、作者角色、提交说明、分支和合入关系被保留。由于真实简历和敏感数据需要从**所有历史版本**移除，历史经过重写，提交哈希会变化。GitHub 原仓库的 PR 页面、Issue 和 Actions 运行记录不属于 Git 历史，不会自动复制；主线中的 PR 合入提交仍可见。

为避免评测环境误触发源项目的自动化任务，GitHub Actions 配置仅归档在 `docs/disabled-github-workflows/`，不会在评测仓库中启用；有效工作流路径也已从所有历史分支移除。
