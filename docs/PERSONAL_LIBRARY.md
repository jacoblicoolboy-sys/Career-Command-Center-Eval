# 个人资料库部署与安全说明

## 范围

“简历库”父级入口升级为“个人资料库”，默认子板块仍是原简历库 `ResumeLibrary`，其 API、存储键、内部 ID、深链和交互保持不变。新增子板块：教育信息、身体信息、体检报告、车辆信息、其他资料。

## 数据库迁移

生产 MySQL 执行 `db/migrations/0008_personal_library.sql`。服务端 `MySqlLibraryRepository` 也会在首次访问时幂等创建 `personal_library_user` 表。

- `password_hash`：bcrypt 哈希，不保存明文密码。
- `payload_ciphertext`：AES-256-GCM 加密后的资料 JSON。
- `user_id`：主账号隔离键；所有查询在服务端按该键过滤。

## 环境变量

- `PERSONAL_LIBRARY_ENCRYPTION_KEY`：必填生产密钥。推荐 32 字节 Base64；也可使用足够长的随机口令经 SHA-256 派生。不要提交真实值。
- `PERSONAL_LIBRARY_SESSION_SECRET`：可选；未配置时回退 `APP_SECRET`。用于签名 15 分钟有效的 HttpOnly `SameSite=Lax` 解锁 Cookie。
- `PERSONAL_LIBRARY_STORE=mysql`：默认。`memory` 仅供本地契约测试和浏览器主链路验证，重启不保留且不得用于生产。
- 对象存储复用现有 `KIMI_STORAGE_*` / `api/lib/storage.ts` 配置；附件使用私有 Key 与短时签名 URL，不写入 `public/`。

## 访问与授权

1. 首次进入设置至少 8 位访问密码，服务端 bcrypt 哈希保存。
2. 解锁成功后下发 15 分钟 HttpOnly Cookie；支持主动锁定，Cookie 超时自动失效。
3. 连续 5 次密码错误后临时锁定 15 分钟（按 IP + 账号维度）。
4. 平台主账号会话由 `platformAuth` 中间件统一保护；主账号退出后平台 Cookie 失效，资料库 API 无法通过外层鉴权。
5. 所有 `/api/library/records`、`/api/library/attachments/*`、`/api/library/ai-advice` 均在服务端再次校验资料库解锁 Cookie 和资料归属。前端隐藏不是安全边界。
6. 密码、解锁状态不写入 localStorage、URL、日志或前端源码。

## 附件

- 仅允许 PDF、PNG、JPEG、WebP，单文件 ≤10MB。
- 对象 Key 前缀：`personal-library/<userId>/`。
- 列表只保存附件元数据和私有 Key；下载接口先鉴权再返回 5 分钟签名地址或重定向。
- 删除资料时尽力删除其附件对象；对象存储删除失败会记录服务端错误，不把前端隐藏当作删除完成。

## AI 建议

- 仅在解锁后由用户勾选一份资料或一组身体历史记录后发起。
- 服务端只读取当前用户、当前分类且 ID 命中的记录，并在发送模型前移除姓名、身份证、手机号、电话、地址、邮箱、生日等标识字段。
- 体检输出仅做指标整理、关注项和就医提示，不提供确定性诊断。
- AI 失败不影响资料 CRUD；日志不记录密码、完整敏感资料或密钥。

## 验证边界

- Vitest 使用 `MemoryLibraryRepository` 和 mock 对象存储验证鉴权、限流、隔离、CRUD、附件授权和 AI 最小化。
- 浏览器脚本使用 `PERSONAL_LIBRARY_STORE=memory` 验证设置密码、新增、刷新恢复、编辑、删除和锁定；不代表 MySQL/对象存储真实集成已执行。
- 生产部署后应使用测试 MySQL、测试对象存储和 HTTPS 域名补做真实集成、Cookie Secure 属性、签名 URL 过期和移动端真机回归。
