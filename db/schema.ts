import {
  mysqlTable,
  mysqlEnum,
  serial,
  varchar,
  text,
  timestamp,
  int,
  json,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  unionId: varchar("unionId", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 320 }),
  avatar: text("avatar"),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
  lastSignInAt: timestamp("lastSignInAt").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// 记事本（原版静态页 + 兼容 API）的服务端状态：整个应用只有一行（id = 1），
// items / config 与原版 data.json / config.json 的结构保持一致。
// 表由 api/lib/notepadStore.ts 在首次访问时 CREATE TABLE IF NOT EXISTS 自动建立，
// 因此新环境部署不依赖额外的迁移步骤。
export const notepadState = mysqlTable("notepad_state", {
  id: int("id").primaryKey(),
  items: json("items").notNull(),
  config: json("config").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

// 项目进度看板：与记事本一致采用单行云端状态（id = 1），同一发布链接跨设备共享。
export const progressBoardState = mysqlTable("progress_board_state", {
  id: int("id").primaryKey(),
  projects: json("projects").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull().$onUpdate(() => new Date()),
});

// TODO: Add your tables here. See docs/Database.md for schema examples and patterns.
//
// Example:
// export const posts = mysqlTable("posts", {
//   id: serial("id").primaryKey(),
//   title: varchar("title", { length: 255 }).notNull(),
//   content: text("content"),
//   createdAt: timestamp("created_at").notNull().defaultNow(),
// });
//
// Note: FK columns referencing a serial() PK must use:
//   bigint("columnName", { mode: "number", unsigned: true }).notNull()
