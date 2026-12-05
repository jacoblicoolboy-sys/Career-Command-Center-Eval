# 个人资料库部署与安全说明

个人资料库挂载在原 `resumes` 导航 ID 下：默认子板块是既有简历库，原有简历 API、存储键、内部 ID、深链和交互保持不变；新增教育、身体、体检、车辆和其他资料子板块。

## 服务端模块

- 路由：`api/routes/personalLibrary.ts`，挂载于 `/api/personal-library`。
- 领域模型、AES-256-GCM 字段加密、bcrypt 密码哈希、15 分钟 HttpOnly 签名 Cookie、内存契约仓储：`api/lib/personalLibrary.ts`。
- MySQL 表迁移：`db/migrations/0002_personal_library.sql`。
- 生产仓储：`MysqlLibraryRepository`；未配置 MySQL 的评测/本地环境可显式使用 `MemoryLibraryRepository` 契约替身，响应中的 `storage` 会标明 `memory-contract-double`，不得描述为云端持久化成功。

## 必需环境变量

```bash
# 32 字节 AES-GCM 主密钥；不要提交真实值
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
PERSONAL_LIBRARY_ENCRYPTION_KEY=base64-or-32-byte-secret

# 可选：独立的解锁 Cookie 签名密钥；缺省回退到 PLATFORM_SESSION_SECRET / APP_SECRET
PERSONAL_LIBRARY_SESSION_SECRET=

# 生产建议显式设置
PERSONAL_LIBRARY_REPOSITORY=mysql
PERSONAL_LIBRARY_BLOB_STORE=object

# AI 复用现有 SiliconFlow / AI_BASE_URL 配置，不新增供应商
PERSONAL_LIBRARY_AI_MODEL=
```

生产环境缺少 `PERSONAL_LIBRARY_ENCRYPTION_KEY` 时加密层安全失败；开发环境仅允许派生本地密钥并明确用于脱敏评测数据。

## 访问安全

- 首次进入由用户设置至少 8 位密码；服务端仅保存 bcrypt cost 12 哈希。
- 解锁成功后下发 `personal_library_sid` HttpOnly、SameSite=Strict、Path=/、Max-Age=900 秒 Cookie。
- 连续 5 次密码错误锁定 15 分钟；锁定状态保存在服务端仓储。
- 所有 `/records`、`/attachments` 和 `/ai-suggest` 接口均校验签名会话、用户归属和资料 ID；前端隐藏不作为安全边界。
- 主平台账号退出后，平台会话失效；资料库 Cookie 即使未到期，也无法通过平台鉴权中间件之后的主账号校验。
- 忘记密码不提供前端绕过开关；生产环境应由主账号重新完成平台登录后，通过受控运维/重置流程轮换资料库密码。

## 数据与附件

- 结构化资料的标题、日期和表单字段序列化后使用 AES-256-GCM 加密存入 `personal_library_records.encrypted_payload`；数据库中不保存明文身体、体检或车辆字段。
- 附件元数据（原始文件名等）加密保存；文件字节进入私有对象存储，对象 key 包含 `userId/recordId/attachmentId`，不写入 `public/` 静态目录。
- 下载接口先验证解锁会话、附件归属和记录归属，再由服务端读取私有 Blob/对象；对象存储适配器可复用 `api/lib/storage.ts` 的 `Storage` 门面与短时签名 URL。
- 删除资料时同步删除附件元数据和 Blob/对象；MySQL 迁移和对象存储生命周期/备份策略应在真实部署中另行配置。
- 附件限制为 PDF、PNG、JPEG、WebP，单文件不超过 10MB；服务端重新校验 MIME、大小和归属。

## AI 建议边界

- 不提供“发送整个资料库”的默认动作。
- 用户必须在某条资料上点击“获取 AI 建议”，或在身体信息历史中显式选择整组历史。
- 服务端按 `kind` 白名单提取字段，过滤用户 ID、联系方式、证件号和详细地址等无关标识。
- 体检结果仅做指标整理、关注项提示和就医建议，不输出确定性诊断。
- AI 失败不影响资料 CRUD、附件下载和页面刷新恢复；日志不记录密码、完整敏感资料或附件字节。

## 评测验证边界

仓库测试使用内存仓储、内存私有 Blob 和 mock AI Client 验证鉴权、归属、锁定、CRUD、附件和最小化发送；浏览器冒烟使用本地开发服务器的内存契约仓储。真实 MySQL、私有对象存储、HTTPS Cookie、跨设备刷新和生产 KMS/密钥轮换需部署后验证。
