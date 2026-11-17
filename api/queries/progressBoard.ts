import { sql } from "drizzle-orm";
import {
  projectListSchema,
  type ProjectItem,
} from "@contracts/progressBoard";
import { getDb } from "./connection";

type RawRow = { projects: unknown };

let tableReady: Promise<void> | undefined;

function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = getDb()
      .execute(
        sql`CREATE TABLE IF NOT EXISTS progress_board_state (
          id INT NOT NULL PRIMARY KEY,
          projects JSON NOT NULL,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`,
      )
      .then(() => undefined)
      .catch((error) => {
        tableReady = undefined;
        throw error;
      });
  }
  return tableReady;
}

function extractRows(result: unknown): RawRow[] {
  const rows = Array.isArray(result) ? result[0] : result;
  return Array.isArray(rows) ? (rows as RawRow[]) : [];
}

function parseProjects(value: unknown): ProjectItem[] {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  return projectListSchema.parse(parsed);
}

export async function findProgressBoard(): Promise<ProjectItem[] | null> {
  // 当前托管数据库对 Drizzle 的带占位符 SELECT 构建器兼容性不稳定，
  // 与记事本一致使用原生 SQL；失败时直接抛错，绝不使用内存假保存。
  await ensureTable();
  const result = await getDb().execute(
    sql`SELECT projects FROM progress_board_state WHERE id = 1`,
  );
  const row = extractRows(result)[0];
  return row ? parseProjects(row.projects) : null;
}

export async function saveProgressBoard(projects: ProjectItem[]): Promise<void> {
  await ensureTable();
  const serialized = JSON.stringify(projects);
  await getDb().execute(
    sql`INSERT INTO progress_board_state (id, projects)
        VALUES (1, ${serialized})
        ON DUPLICATE KEY UPDATE projects = VALUES(projects)`,
  );
}
