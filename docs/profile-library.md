# 个人资料库部署与安全说明

> 评测仓库只包含代码、迁移和仿真测试替身。真实体检报告、车辆证件、简历、密钥、
> Cookie 和数据库备份不得进入 Git、构建产物或日志。

## 1. 模块边界

- 父级入口：`profileLibrary`，导航显示“个人资料库”。
- 默认子板块：原有 `src/sections/ResumeLibrary.tsx`，不改写其列表、上传、预览、
  下载、历史版本和既有 AI 简历流程。
- 新增子板块：教育、身体、体检、车辆、其他资料。
- 旧深链 `#resumes?jobId=...` 继续可解析，进入个人资料库的简历库子板块。
- 内部 `resumes`、`careerCopilot` ID 和旧存储键保持不变。

## 2. 环境变量

| 变量 | 用途 |
|---|---|
| `PROFILE_LIBRARY_ENCRYPTION_KEY` | **必填**，32 字节 AES-256-GCM 密钥；支持 64 位 hex、base64 或 32 字节原文 |
| `PLATFORM_PASSWORD` / `PLATFORM_SESSION_SECRET` | 现有主账号门禁；个人资料库还要求独立解锁密码 |
| `APP_SECRET` | 现有 Kimi/JWT 会话签名 |
| `KIMI_AGENTGW_API_KEY` / `KIMI_AGENTGW_BASE_URL` / `KIMI_STORAGE_RESOURCE_ID` | 现有私有对象存储，用于资料附件和原简历上传 |
| `SILICONFLOW_API_KEY` / `AI_BASE_URL` / `AI_MODEL` | 现有模型配置；资料 AI 建议不新增供应商 |

密钥只由部署环境提供，不写入 `.env.example` 示例值以外的位置。未配置加密密钥时，
所有资料读取/写入/附件操作返回安全失败（503），不会回退明文。

## 3. 数据库迁移

真实部署执行：

```bash
mysql "$DATABASE_URL" < db/migrations/20261205_profile_library.sql
```

或执行项目现有迁移流程（`npm run db:migrate`）。运行时也会执行
`CREATE TABLE IF NOT EXISTS` 兼容初始化，但生产仍应保留显式迁移记录。

新增表：

- `profile_library_access`：独立密码哈希、失败次数和临时锁定截止时间。
- `profile_library_sessions`：15 分钟短时解锁会话；只保存 token 的 SHA-256 哈希。
- `profile_library_items`：owner、类型和 AES-256-GCM 密文。
- `profile_library_attachments`：私有对象 key、文件元数据和归属。

## 4. 访问密码与主账号

- 首次进入由用户设置独立密码（8～128 字符），服务端使用 bcrypt cost 12 保存哈希。
- 连续输错 5 次锁定 5 分钟；每次请求仍检查主账号/平台会话。
- 解锁 Cookie 为 HttpOnly、SameSite、Secure（非 localhost）且 15 分钟过期；
  数据库会话还会检查过期与主动撤销。
- “主动锁定”撤销服务端会话并清除 Cookie。主账号退出后，平台会话失效，
  个人资料库请求会重新被拒绝。
- 不提供前端忘记密码绕过；如真实项目需要重置，应由管理员验证主账号后在服务端
  撤销 `profile_library_access` 记录并重新设置。

## 5. 加密与存储

- 结构化资料使用 `PROFILE_LIBRARY_ENCRYPTION_KEY` 做 AES-256-GCM；
  数据库中只保存 `v1.iv.tag.ciphertext`。
- 加密密钥缺失、格式错误、密文损坏或认证失败均安全失败，不返回明文。
- 体检报告等附件进入现有私有对象存储：
  `profile-library/<owner hash>/<item id>/<uuid>-<safe name>`。
- 附件仅允许 PDF、JPEG、PNG、WebP，单文件最大 20MB；服务端校验类型和大小。
- 访问附件先检查主账号、owner、解锁会话；预览使用短时签名 URL，下载通过鉴权代理。
- 删除资料时先删除附件对象，再删除附件元数据和资料；存储删除失败则返回失败，不把
  删除描述为成功。若部署启用了数据库/对象存储备份，备份保留策略必须同步覆盖删除
  请求；应用不会保留已删除附件的公开 URL。

## 6. 原有简历库保护

- `/api/resumes/*` 与 `/resumes/*` 静态种子原件都增加统一解锁中间件。
- 简历业务代码、原 API、存储键和上传对象 key 未迁移。
- 原有简历列表/上传/预览/下载/匹配流程仍使用原 `ResumeLibrary` 组件。
- 旧 `#resumes` 深链进入个人资料库的简历库子板块。

## 7. AI 建议边界

- 用户解锁后必须主动选择一份资料或一组身体历史记录，点击“获取 AI 建议”。
- 服务端按资料类型字段白名单提取，并对手机号、身份证、邮箱、地址做二次脱敏；
  不读取未选择分类，不把整个资料库发给模型。
- 体检内容只整理指标、提示关注项并建议咨询专业医生，不作确定性诊断。
- 请求使用现有模型配置；失败不影响资料查看/编辑；日志不记录完整输入。
- 原简历 AI 流程保持原样，不迁移到新资料流程。

## 8. 评测边界

无真实 MySQL/对象存储/模型时，仓库使用契约一致的测试替身，验证：

- 未解锁 401/403、A/B owner 隔离、附件归属；
- 错误密码限流/锁定、15 分钟会话、主动锁定；
- 字段校验、加密/解密失败安全失败；
- 附件类型/大小校验和短时地址；
- AI 最小字段和主动选择边界。

真实数据库、对象存储、模型、KMS/环境密钥和跨设备会话需要在部署环境复核。

生产部署必须使用 HTTPS；解锁 Cookie 在非 localhost 使用 Secure + SameSite。
