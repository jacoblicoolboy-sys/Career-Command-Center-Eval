import { sql } from "drizzle-orm";
import { getDb } from "./connection";

export interface LoanStatisticsState {
  version: 1;
  // 贷款可视化平台当前可编辑状态主要是 localStorage 中的方案/首期月偏好。
  // 以 key -> 字符串值保存，保持与静态模块 localStorage 数据结构一致。
  storage: Record<string, string>;
}

export interface LoanStatisticsRow {
  state: LoanStatisticsState;
  updatedAt: string | null;
}

type RawRow = { state: unknown; updatedAt?: Date | string | null };

let tableReady: Promise<void> | undefined;

function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = getDb()
      .execute(
        sql`CREATE TABLE IF NOT EXISTS loan_statistics_state (
          id INT NOT NULL PRIMARY KEY,
          state JSON NOT NULL,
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

function normalizeState(value: unknown): LoanStatisticsState {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== "object") return { version: 1, storage: {} };
  const record = parsed as { storage?: unknown; version?: unknown };
  const storage: Record<string, string> = {};
  if (record.storage && typeof record.storage === "object") {
    for (const [key, item] of Object.entries(record.storage as Record<string, unknown>)) {
      if (key.startsWith("loan-") && typeof item === "string") storage[key] = item;
    }
  }
  return { version: 1, storage };
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function findLoanStatisticsState(): Promise<LoanStatisticsRow | null> {
  await ensureTable();
  const result = await getDb().execute(
    sql`SELECT state, updatedAt FROM loan_statistics_state WHERE id = 1`,
  );
  const row = extractRows(result)[0];
  if (!row) return null;
  return {
    state: normalizeState(row.state),
    updatedAt: toIso(row.updatedAt),
  };
}

export async function saveLoanStatisticsState(storage: Record<string, string>): Promise<LoanStatisticsRow> {
  await ensureTable();
  const state: LoanStatisticsState = { version: 1, storage };
  const serialized = JSON.stringify(state);
  await getDb().execute(
    sql`INSERT INTO loan_statistics_state (id, state)
        VALUES (1, ${serialized})
        ON DUPLICATE KEY UPDATE state = VALUES(state)`,
  );
  const saved = await findLoanStatisticsState();
  return saved ?? { state, updatedAt: new Date().toISOString() };
}
