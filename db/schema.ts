import {
  mysqlTable,
  mysqlEnum,
  serial,
  varchar,
  text,
  timestamp,
  int,
  json,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const profileSecurity = mysqlTable("profile_security", {
  userId: varchar("user_id", { length: 100 }).primaryKey(),
  passwordHash: varchar("password_hash", { length: 100 }).notNull(),
  failedAttempts: int("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

export const profileItems = mysqlTable("profile_items", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 100 }).notNull(),
  type: varchar("type", { length: 32 }).notNull(),
  payloadCiphertext: text("payload_ciphertext").notNull(),
  payloadIv: varchar("payload_iv", { length: 32 }).notNull(),
  payloadTag: varchar("payload_tag", { length: 64 }).notNull(),
  requestId: varchar("request_id", { length: 100 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
}, table => [
  uniqueIndex("profile_item_request").on(table.userId, table.requestId),
  index("profile_item_owner_type").on(table.userId, table.type),
]);

export const profileAttachments = mysqlTable("profile_attachments", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 100 }).notNull(),
  itemId: varchar("item_id", { length: 36 }).notNull().references(() => profileItems.id, { onDelete: "cascade" }),
  storageKey: varchar("storage_key", { length: 512 }).notNull(),
  nameCiphertext: text("name_ciphertext").notNull(),
  nameIv: varchar("name_iv", { length: 32 }).notNull(),
  nameTag: varchar("name_tag", { length: 64 }).notNull(),
  contentType: varchar("content_type", { length: 100 }).notNull(),
  size: int("size").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, table => [
  uniqueIndex("profile_attachment_key").on(table.storageKey),
  index("profile_attachment_item").on(table.userId, table.itemId),
]);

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
