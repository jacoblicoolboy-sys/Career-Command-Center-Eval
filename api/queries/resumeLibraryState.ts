import { sql } from "drizzle-orm";
import type { ResumeFile } from "@contracts/resumes";
import { getDb } from "./connection";

type RawRow = { files: unknown };

let tableReady: Promise<void> | undefined;
let writeQueue: Promise<unknown> = Promise.resolve();

function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = getDb()
      .execute(
        sql`CREATE TABLE IF NOT EXISTS resume_library_state (
          id INT NOT NULL PRIMARY KEY,
          files JSON NOT NULL,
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

function parseFiles(value: unknown): ResumeFile[] {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is ResumeFile => {
    if (!item || typeof item !== "object") return false;
    const file = item as Partial<ResumeFile>;
    return Boolean(file.id && file.name && file.key && file.kind);
  });
}

export function withResumeLibraryLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.catch(() => undefined);
  return run;
}

export async function listUploadedResumes(): Promise<ResumeFile[]> {
  await ensureTable();
  const result = await getDb().execute(
    sql`SELECT files FROM resume_library_state WHERE id = 1`,
  );
  const row = extractRows(result)[0];
  return row ? parseFiles(row.files) : [];
}

export async function appendUploadedResume(file: ResumeFile): Promise<ResumeFile[]> {
  return withResumeLibraryLock(async () => {
    await ensureTable();
    const current = await listUploadedResumes();
    // 新上传在前；限制元数据最多 200 条，避免单行 JSON 无限增长。
    const next = [file, ...current].slice(0, 200);
    const serialized = JSON.stringify(next);
    await getDb().execute(
      sql`INSERT INTO resume_library_state (id, files)
          VALUES (1, ${serialized})
          ON DUPLICATE KEY UPDATE files = VALUES(files)`,
    );
    return next;
  });
}
