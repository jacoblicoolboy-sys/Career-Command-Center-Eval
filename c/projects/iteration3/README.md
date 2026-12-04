# 第三轮迭代：正式页面 UI 静态预览

打开 [`final-ui.html`](./final-ui.html) 即可查看本轮四块 UI 与静态交互。同目录 `preview.css` 是从 `npm run build` 生成的正式样式表复制而来（文件名 hash 会随构建变化），因此预览复用正式组件的 Tailwind/设计令牌类名，不是重新设计的一套高保真稿。

> 预览环境中的简历选择/拖放只读取浏览器本地文件并模拟上传状态，**不会上传到服务器或写入数据库**；页面上已明确标注。正式 React 页面调用真实 `POST /api/resumes/upload`。

## 需求点 — 实现位置 — 验证结果

| 需求 | 实现位置 | 已完成内容 | 验证方式 / 结果 |
|---|---|---|---|
| 12 个板块按三类分组、组内同行、显示类名 | `src/pages/Home.tsx`：`NAV_GROUPS`、`NavGroup`；桌面侧栏与移动菜单复用 | 指定的 12 个板块按要求分组：记录与执行（记事本/语音对话/任务总览/行动待办）；项目与实验（项目进度看板/副驾实验室/GitHub 面板）；求职作战（我的现状/机会检索/简历库/职引求职助手/求职策略）。未新增、删除或改名这 12 个板块，保留图标、选中态与 `go(id)` hash 逻辑。第二轮已有的“贷款统计”作为既有成果保留在“项目与实验”组末尾，避免回退前轮功能 | CDP 实测 390px：3 个组标题、指定 12 个导航项均存在（另有第二轮贷款统计入口）、`overflow-x:auto`、组内容 `scrollWidth 440 > clientWidth 366` 可横滑；`document.documentElement.scrollWidth=390`，无整页横向溢出 |
| 默认打开记事本；有效 hash 不受影响；无效路由回退 | `src/pages/Home.tsx`：`DEFAULT_SECTION="notepad"`、`initialSection()`、`hashchange` 兜底 | 无 hash/未知 hash → 记事本；`#jobs` 等有效路由仍打开对应板块 | 构建产物 + 拦截平台会话的 CDP 实测：根路径选中“记事本”且 iframe 为 `/projects/notepad/index.html?v=...`；`#jobs` 打开机会检索；`#not-a-real-section` 回退记事本 |
| 看板模块卡片默认收起、独立展开、按钮不冒泡 | `src/sections/ProjectProgressBoard/index.tsx`：`expandedModules`、`toggleModuleExpanded`、可点击 `CardHeader`、条件渲染详情与操作区 | 默认全部收起；每个模块独立 state；刷新恢复收起；编辑/删除按钮容器 `stopPropagation`；不改变编辑、删除、归档筛选与 `commitProjects` 云保存 | 真实 React 构建 + 拦截 tRPC 返回模拟项目的 CDP 实测：3 张卡片初始 `aria-expanded=false`、详情不可见；点击第一个仅第一个展开；点编辑按钮后仍保持展开且弹窗打开；归档筛选空态正常。静态 `final-ui.html` 也可点击体验 |
| 简历多文件选择、拖放、格式/大小校验、逐项状态、部分失败隔离 | 前端 `src/sections/ResumeLibrary.tsx`；后端 `api/routes/resumes.ts`、`api/lib/resumeUpload.ts`、`api/queries/resumeLibraryState.ts` | 多选 input、拖拽进入/离开/松开视觉反馈；允许 pdf/doc/docx/ppt/pptx/xls/xlsx，单文件 20MB；逐文件独立请求与状态（等待/上传中/成功/失败/格式错误）；成功文件进入列表；刷新从 `GET /api/resumes/files` 读取 | 静态预览 CDP 实测：2 个选择文件（含 exe）生成 2 个任务，非法格式明确提示，合法文件模拟成功后列表 +1；拖放追加第 3 个任务。`resumeUpload.test.ts` 5 个校验用例 + `resumeUpload.test.ts` 路由 2 个用例通过（存储/DB mock） |
| 真实上传后端、对象存储与持久化、路径安全 | `POST /api/resumes/upload`：multipart 单文件；`storage.uploadFile` 上传现有对象存储；`resume_library_state` 单行 JSON + 原生 SQL upsert 存元数据；下载/预览改为静态+上传记录联合查找 | 文件名 basename 化、控制字符/`..`/路径分隔处理、UTF-8 云帆科技截断、扩展名与大小前后端双校验、sha256、存储 key 前缀 `resume-library/uploads/`；DB 失败时回收已传对象；旧 `RESUME_FILES` 保留 | `npm run check`、`npm run test`（10 文件 / 41 用例）、`npm run build` 均通过；路由测试验证非法文件不调用存储、合法文件调用上传与元数据保存。**本工作区未供给 `DATABASE_URL`/对象存储凭据，未做真实云端文件上传联调**；部署环境具备 `KIMI_*` 与 MySQL 时表会自动创建 |

## 数据结构与兼容

- 简历元数据新表（自动建表，非破坏性）：

```sql
CREATE TABLE IF NOT EXISTS resume_library_state (
  id INT NOT NULL PRIMARY KEY,
  files JSON NOT NULL,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
```

- `files` 为 `ResumeFile[]`，字段沿用 `contracts/resumes.ts`，新增可选 `uploadedAt`、`source:"upload"`；旧静态简历无这些字段仍兼容。
- 文件本体存现有平台对象存储，数据库只存 `key` 与元数据，不存签名 URL。
- 未清空、覆盖或重新播种现有简历；静态 `RESUME_FILES` 与上传记录合并展示（同 ID 去重）。

## 真实后端验证 vs 静态预览

- **已做真实组件/构建验证**：`npm run build` 产物通过 Hono 静态服务 + CDP 拦截平台会话/tRPC，验证默认路由、分组导航、390px 横滑、看板折叠/编辑冒泡、简历上传区渲染。
- **后端单测（mock）**：上传路由 mock 了对象存储与元数据存储，验证请求格式与成功/非法路径；不代表真实云存储联调。
- **静态预览模拟**：`final-ui.html` 的文件读取、进度、成功加入列表均为浏览器本地模拟，页面已标注“未上传到服务器”。
- **待部署环境验证**：真实 `POST /api/resumes/upload` 到 `KIMI_STORAGE_*` 对象存储、MySQL `resume_library_state` 首次建表与刷新后列表、Office 文件下载、多文件大文件/弱网/存储审核失败场景。若当前部署未供给对象存储，接口会返回 503 与明确错误，不会把前端模拟或临时文件名当作上传成功。

## 自检命令结果（本轮最终）

```text
npm run check  -> 退出码 0（tsc -b）
npm run test   -> Test Files 10 passed (10)，Tests 41 passed (41)
npm run build  -> 退出码 0（Vite + esbuild；仅有既有 chunk 体积警告）
ESLint（本轮改动 TS/TSX）-> 通过
```

> 工作区同时包含前两轮未提交成果（语音对话、进度看板 AI/归档、记事本、Jobs、贷款统计等）。本轮在其基础上增量修改，未回退这些文件；`git diff --stat` 会累计显示三轮改动。
