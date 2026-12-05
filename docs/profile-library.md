# 个人资料库部署与安全

个人资料库沿用原 `resumes` 入口，默认子板块仍为原简历库。新增教育、身体、体检、车辆和其他资料使用同一 Hono/MySQL/对象存储后端，不创建独立服务。

运行前必须配置平台密码会话或 Kimi 主账号会话；资料接口不会把匿名访问当作主账号。未配置主账号认证时，状态与资料接口会明确失败，不能通过前端开关绕过。

## 环境变量

以下值只由部署环境提供，不得提交真实值：

```bash
PROFILE_SESSION_SECRET=<独立的随机会话密钥>
PROFILE_DATA_KEY=<32 字节密钥，64 位 hex 或 base64>
PLATFORM_SESSION_SECRET=<现有平台会话密钥，PROFILE_SESSION_SECRET 缺省时回退>
APP_SECRET=<现有应用密钥，第二回退>
KIMI_AGENTGW_API_KEY=<对象存储网关凭据>
KIMI_AGENTGW_BASE_URL=<对象存储网关绝对 HTTPS 地址>
KIMI_STORAGE_RESOURCE_ID=<私有对象存储资源 ID>
```

可用 `openssl rand -base64 32` 生成数据密钥、用 `openssl rand -base64 48` 生成会话密钥，并写入部署平台的密钥管理配置，而不是仓库 `.env`。`PROFILE_DATA_KEY` 缺失、长度错误或解密校验失败时，资料接口返回 503，不返回明文。密钥轮换需要先使用旧密钥解密、再用新密钥加密，不能直接替换后期待旧数据仍可读。

## 数据库迁移

Drizzle 表定义位于 `db/schema.ts`，对应 MySQL DDL 位于 `db/migrations/profile_library.sql`。部署前备份数据库，并在目标环境执行该 SQL；仓储初始化也包含同结构的 `CREATE TABLE IF NOT EXISTS` 作为兼容保护。

表结构：

- `profile_security`：用户 ID、bcrypt 哈希、连续失败次数和临时锁定时间，不保存明文密码。
- `profile_items`：用户 ID、类型、创建/更新时间和 AES-256-GCM 加密正文。`(user_id, request_id)` 唯一索引用于幂等创建。
- `profile_attachments`：用户和资料 ID、私有对象 key、加密文件名、类型、大小和时间。数据库不保存 Base64 文件或永久签名 URL。

结构化正文和附件文件名均使用 AES-256-GCM，随机 IV 与认证标签分别保存。备份仍是密文，但密钥泄露会导致全部数据失去保密性，因此备份与密钥必须分开管理。

## 对象存储与 HTTPS

附件只接受 PDF、PNG、JPG，单文件最大 5MB，服务端检查声明类型、大小和文件头。对象 key 随机生成，原始文件名加密入库。上传后通过既有私有对象存储保存；读取时先验证主账号、资料归属和解锁会话，再生成短时签名 URL。数据库永不保存签名 URL。

删除资料时先删除全部私有对象，再删除数据库记录；对象删除失败会中止资料删除并返回错误。永久删除不可恢复，生产环境应制定加密数据库备份和对象生命周期/回收站策略，并定期排查数据库已删除但对象仍存在的孤儿对象。

生产部署必须全链路 HTTPS。解锁 Cookie 使用 HttpOnly、SameSite 和非本机 Secure，15 分钟过期。平台退出与 Kimi 退出都会清除该 Cookie，且解锁 token 绑定账号。连续五次错误密码会临时锁定五分钟。

## AI 边界

AI 建议复用 `resume-tailor` 的现有模型配置，未配置时使用现有 `AI_BASE_URL`、`AI_MODEL` 和 `SILICONFLOW_API_KEY`。只有解锁用户主动选择资料后才能调用。服务端按类型白名单提取本次字段，不发送整个资料库、备注中的无关标识或其他分类。体检建议只整理指标和关注项，不作确定性诊断。

## 验证边界

Vitest 使用契约一致的内存仓储和私有对象存储替身验证访问控制、CRUD、附件和 AI 数据最小化；浏览器脚本使用 mock API。当前未提供真实 MySQL、对象存储或模型服务，因此这些结果不代表真实云端保存、签名 URL 或模型调用已通过。部署后需使用明确的仿真资料执行迁移、附件上传下载、删除和 AI 集成复核。
