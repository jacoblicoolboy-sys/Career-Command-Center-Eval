# 个人资料库部署与安全说明

## 范围

“个人资料库”由原“简历库”父级入口升级而来。`#resumes` 与内部模块 ID `resumes` 保持不变；解锁后默认展示完整 `ResumeLibrary`，原有简历 API、存储键、静态简历和 AI 简历功能不迁移、不重写。

新增子板块：教育信息、身体信息、体检报告、车辆信息、其他资料。

## 访问验证

- 首次进入设置 8–128 位独立资料库密码；服务端使用 `bcryptjs`（bcrypt cost 12）保存哈希，不保存明文。
- 登录成功后签发 `career_library_sid` HttpOnly、SameSite Cookie，有效期 15 分钟。
- 支持主动锁定；锁定会把当前会话令牌加入服务端吊销集合，并清除 Cookie。
- 同一 IP + 账号连续失败 5 次后临时锁定 15 分钟。
- 密码、解锁状态不写入 localStorage、URL、日志或前端源码。
- `/api/library/records*`、`/api/library/attachments*`、`/api/library/ai/*` 以及 `/api/resumes/*`、`/api/ai/resume*` 均经过平台主账号会话和资料库解锁中间件。

## 数据与迁移

执行 `db/migrations/20261205_personal_library.sql`，或配置 `DATABASE_URL` 后由 `api/routes/library.ts` 首次访问幂等建表。

- `library_auth`：资料库密码哈希。
- `library_records`：按 `user_id + type` 隔离；`payload` 是 AES-256-GCM 加密信封。
- `library_attachments`：附件元数据；文件名单独加密，对象存储 key 入库，不保存永久公开 URL。

必需环境变量：

```bash
# openssl rand -base64 32
LIBRARY_ENCRYPTION_KEY=
# 可选；缺省时复用 PLATFORM_SESSION_SECRET 或 APP_SECRET
LIBRARY_SESSION_SECRET=
LIBRARY_OWNER_ID=owner-local
```

缺少 `LIBRARY_ENCRYPTION_KEY` 时，结构化资料读取/写入安全失败，不返回明文，也不伪造云保存成功。测试环境通过 `VITEST` 使用明确标注的测试密钥派生。

## 附件存储

附件通过现有平台私有对象存储 SDK（`api/lib/storage.ts`）上传：

- 仅允许 PDF、PNG/JPEG/WebP 图片、Word 文档，单文件 ≤10MB。
- 下载接口 `/api/library/attachments/:id/download` 再次校验归属，然后重定向到短时签名 URL。
- 删除资料时同步删除附件元数据并尝试删除对象；存储删除失败会记录服务端错误且不暴露密钥。
- 不使用 `public/` 永久地址，不把 Base64 或文件内容写入 MySQL/localStorage。

## AI 建议

- 仅在用户勾选记录或一组身体历史后请求 `POST /api/library/ai/suggest`。
- 服务端按类型白名单提取字段，不发送姓名、手机号、身份证、详细地址和附件。
- 复用现有 `AI_BASE_URL`、`SILICONFLOW_API_KEY`/`AI_API_KEY`、`NOTEPAD_AI_MODEL` 配置，不新增供应商。
- 体检相关输出仅做指标整理、关注项提示和就医建议，不构成确定性诊断。
- AI 失败不影响资料 CRUD 和附件下载。

## 本地验证边界

- `api/routes/library.test.ts` 使用内存 Store 与内存对象存储替身，覆盖未解锁、A/B 归属、密码错误、锁定、CRUD、附件鉴权重定向和 AI 最小化字段。
- `scripts/verify-personal-library.mjs` 使用 Puppeteer 请求拦截验证前端解锁、子板块、CRUD、AI 面板、锁定和移动端布局；不代表真实 MySQL、S3/AgentGW、HTTPS 或真机验证。
- 真实部署需验证 MySQL 迁移、对象存储上传/签名下载、HTTPS Cookie、15 分钟过期、主账号退出失效和移动端真机附件选择。

## 建议回流文件

- `src/sections/PersonalLibrary.tsx`：资料库外壳与通用 CRUD UI。
- `api/routes/library.ts`：鉴权、加密、归属、附件和 AI 接口。
- `api/boot.ts`：路由挂载与简历 API 解锁中间件顺序。
- `db/migrations/20261205_personal_library.sql`、`.env.example`、`docs/personal-library.md`。
- `src/pages/Home.tsx`、`src/data/content.ts`：仅父级入口挂载和名称调整；原 `ResumeLibrary.tsx` 与简历 API 不应整仓覆盖。
