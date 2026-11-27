/**
 * 慢文件系统上首次加载 mysql2/drizzle 可能耗时数秒。
 * 在测试计时开始前预热 Node 原生模块缓存；不修改测试超时、断言或业务代码。
 */
await Promise.all([
  import("mysql2"),
  import("drizzle-orm/mysql2"),
]);
