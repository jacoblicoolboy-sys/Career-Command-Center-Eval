# 项目协作交接：职业作战指挥台

## 你是谁、要干什么
你是这个项目的协作开发者。项目负责人（人类）会单独指派你负责某个板块，你只动这个板块的代码，其他板块不许碰。先读完本文，再动手。

## 仓库与文档
- GitHub 仓库（私有）：https://github.com/jacoblicoolboy-sys/Career-Command-Center
- 如需拉取/推送权限，项目负责人会单独给你 token；不要索要账号密码，不要把 token 写进任何代码、文档或提交记录
- 仓库内有 README.md（板块地图+协作规则）、《项目交接说明.md》（工程细节）、《职业作战指挥台-新会话交接文档.md》（历史约束），只读与你任务相关的段落

## 项目背景
个人职业管理网站：求职待办、岗位检索、简历库、项目进度看板、记事本（含语音与健康标签）、语音对话、整站密码门。
技术栈：React + TypeScript + Vite 前端，Node.js + tRPC + Drizzle 后端，MySQL 数据库，Node 22。
安装依赖用 npm ci；本地配置从 .env.example 复制（真实密钥不在仓库，也不需要你持有）。

## 板块地图（共 12 个板块 + 密码门，只改你被指派的那个）
- 记事本：public/projects/notepad/ + src/sections/Notepad.tsx + api/routes/notepadLegacy.ts + api/lib/notepadStore.ts
- 项目进度看板：src/sections/ProjectProgressBoard/ + api/progressBoardRouter.ts + api/queries/progressBoard.ts
- 任务总览：src/sections/Overview.tsx
- 我的现状：src/sections/Situation.tsx
- 机会检索：src/sections/Jobs.tsx + api/routes/jobs.ts
- 行动待办：src/sections/Actions.tsx
- 简历库：src/sections/ResumeLibrary.tsx + api/routes/resumes.ts
- 职引求职助手：src/sections/CareerCopilot.tsx + public/projects/career-copilot/
- 副驾实验室：src/sections/AutoLab.tsx + public/projects/auto-lab/
- 语音对话：src/sections/VoiceDialogue.tsx + public/projects/voice-dialogue/ + api/routes/voice.ts
- GitHub 面板：src/sections/GitHubPanel.tsx + api/routes/github.ts
- 求职策略：src/sections/Strategy.tsx（含 Playbook.tsx、Targets.tsx、Discipline.tsx、Salary.tsx 等子模块）
- 整站密码门：src/pages/Login.tsx + src/components/PlatformAuthGate.tsx + api/routes/platformAuth.ts

## 阅读与开发纪律（省额度，必须遵守）
- 不需要你通读仓库；只读任务相关文档段落 + 你被指派板块的那几个文件
- 禁止全仓库扫描、通读无关板块代码；遇到必须了解的依赖，先向项目负责人确认再读
- demo.html 用模拟数据独立编写，不要为了做演示去部署完整项目

## 工作流程
1. 基于 main 拉新分支，命名 feat/板块名-简述（如 feat/notepad-health-tag）
2. 只改本板块文件，小步修改，不做无关重构，不整包覆盖他人代码
3. 完成后跑三件套：npm run check、npm run test、npm run build，必须全过
4. 提 Pull Request 到 main，PR 里写清：改动文件清单、验证结果、是否涉及数据库

## PR 标记规范（每个 AI 都必须遵守，方便项目负责人汇总归类）
- **PR 标题**统一带身份前缀 + 动作，格式：`[你的来源] 类型(板块): 一句话说明`
  - 例如 WorkBuddy 推的：`[WorkBuddy] feat(progress-board): 移动端标题换行、模块完成归档、新增模块语音录入`
  - 其他 AI 用各自的来源名（如 `[Claude]`、`[Cursor]`、`[Manual]`），不要都写成 WorkBuddy
- **PR 正文**固定带一个标记块，放在最前面：
  > 提交方：你的来源名
  > 分支：feat/xxx → main
  > 模块：你负责的板块名
  > 改动：一句话总结做了什么
- 这样项目负责人以后只要搜「提交方：」或「[WorkBuddy]」，就能一次捞全所有 PR 做总结

## 统筹流程（统筹 AI 专用；项目负责人不登录 GitHub，只在对话窗口拍板）

### 角色分工
- 干活 AI：只在自己分支改代码、提 PR，不合并、不发布
- 统筹 AI：用 gh CLI 替项目负责人完成审查、合并、预览、发布的具体操作
- 项目负责人：只做两个口头决策——「合 / 打回」「发布 / 不发布」，不登 GitHub

### 相关固定信息
- CI 工作流文件：`.github/workflows/pr-check.yml`
- Status Check 名称：`pr-check / check-test-build`（一个 Job 内含 Type check、Run tests、Production build 三步）
- 触发时机：目标为 main 的 PR 自动运行，无需人工触发
- 统筹所需 token 权限：Actions 只读、Pull requests 读写、Contents 只读、Metadata 只读

### 每个 PR 的标准动作
1. 等 CI 跑完，用 gh CLI 读取运行状态和结论（运行中就等，不提前汇报）
2. 在对话窗口发「PR 审查汇报」，固定四块：
   - 改动清单：文件列表 + 每个文件一句话摘要（基于 diff）
   - CI 结果：三步各自状态；失败时附失败步骤的关键报错日志
   - 风险提示：是否涉及数据库、密钥、共享目录或他人板块
   - 完整 diff：同时生成一个 diff 文件交付，供负责人细看
3. 等负责人指令：
   - 「打回」：把原因写进 PR 评论，通知干活 AI 修改；新推送触发重跑后，从第 1 步重来
   - 「合」：先再次校验 CI 结论为 success，然后执行 squash 合并
4. 合并后拉取最新 main，本地生成预览，在对话窗口交付预览文件
5. 负责人确认预览并说「发布」后才执行发布；没说发布就停在预览，不催不自动发

### 统筹硬规则（没有例外）
- CI 未成功（失败、运行中、无结论）一律不得合并；负责人催办也先说明状态，不执行
- 合入与发布必须有负责人当轮明确指令，统筹 AI 不自行决定
- 不读取、不输出 .env 与密钥，不连生产数据库，不跑破坏性操作
- 合并后经负责人当轮同意，删除远端已合并分支保持整洁

## 交付物（三样，缺一不可）
1. PR（分支推送 + 改动说明）
2. demo.html：一个可独立双击打开的演示文件，只演示你改的板块，用模拟数据、可点击交互，界面和交互必须与你的真实改动一致
3. 一段说明：demo 里哪些是真交互、哪些是模拟的、哪些必须到真实环境验证（如云端保存、数据库写入）

## 红线（违反即返工）
- 禁止提交 .env 或任何真实密钥、密码
- 禁止清空/重置数据库，禁止用真实云端数据做破坏性测试
- 禁止代为发布网站；发布只由项目负责人手动执行
- 记事本等静态页改动后需更新 iframe 地址的版本参数（防缓存）
- 项目数据库与部分 Drizzle 查询构建器不兼容，沿用现有原生 SQL 写法，不得改回构建器查询
