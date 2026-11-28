/**
 * 评测环境的 Vitest 启动准备。
 *
 * 部分服务端路由（例如 /api/voice/status）会在请求时尝试连接 MySQL。
 * 本仓库的默认环境没有 DATABASE_URL；mysql2 在空地址下会挂起，
 * 导致原有测试因 5 秒默认超时而失败。这里只在未配置数据库时提供一个
 * “快速失败”的占位地址，让原有断言照常执行；真实配置不会被覆盖。
 */
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "mysql://root@127.0.0.1:1/eval?connectTimeout=100";
}
