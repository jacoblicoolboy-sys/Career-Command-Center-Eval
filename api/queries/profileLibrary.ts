import { sql } from "drizzle-orm";
import { getDb } from "./connection";

export type ProfileAccessRow = {
  ownerId: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: string | null;
};

export type ProfileSessionRow = {
  ownerId: string;
  sessionHash: string;
  expiresAt: string;
};

export type ProfileItemRow = {
  id: string;
  ownerId: string;
  type: string;
  dataEncrypted: string;
  createdAt: string;
  updatedAt: string;
};

export type ProfileAttachmentRow = {
  id: string;
  ownerId: string;
  itemId: string;
  storageKey: string;
  fileName: string;
  contentType: string;
  size: number;
  kind: string;
  createdAt: string;
};

type RawRow = Record<string, unknown>;

let tablesReady: Promise<void> | undefined;

function rows(result: unknown): RawRow[] {
  const value = Array.isArray(result) ? result[0] : result;
  return Array.isArray(value) ? (value as RawRow[]) : [];
}

function affectedRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  return Number((header as { affectedRows?: unknown })?.affectedRows || 0);
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : "";
}

async function ensureTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      const db = getDb();
      await db.execute(sql`CREATE TABLE IF NOT EXISTS profile_library_access (
        owner_id VARCHAR(191) NOT NULL PRIMARY KEY,
        password_hash VARCHAR(255) NOT NULL,
        failed_attempts INT NOT NULL DEFAULT 0,
        locked_until DATETIME(3) NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
      )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS profile_library_sessions (
        session_hash CHAR(64) NOT NULL PRIMARY KEY,
        owner_id VARCHAR(191) NOT NULL,
        expires_at DATETIME(3) NOT NULL,
        revoked_at DATETIME(3) NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_profile_sessions_owner (owner_id),
        INDEX idx_profile_sessions_expiry (expires_at)
      )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS profile_library_items (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        owner_id VARCHAR(191) NOT NULL,
        type VARCHAR(24) NOT NULL,
        data_encrypted TEXT NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_profile_items_owner_type (owner_id, type)
      )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS profile_library_attachments (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        owner_id VARCHAR(191) NOT NULL,
        item_id VARCHAR(64) NOT NULL,
        storage_key VARCHAR(512) NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        content_type VARCHAR(120) NOT NULL,
        size INT NOT NULL,
        kind VARCHAR(16) NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_profile_attachments_owner_item (owner_id, item_id)
      )`);
    })().catch((error) => {
      tablesReady = undefined;
      throw error;
    });
  }
  return tablesReady;
}

export async function getProfileAccess(ownerId: string): Promise<ProfileAccessRow | null> {
  await ensureTables();
  const result = await getDb().execute(sql`SELECT owner_id, password_hash, failed_attempts, locked_until FROM profile_library_access WHERE owner_id = ${ownerId}`);
  const row = rows(result)[0];
  if (!row) return null;
  return {
    ownerId: String(row.owner_id || ""),
    passwordHash: String(row.password_hash || ""),
    failedAttempts: Number(row.failed_attempts || 0),
    lockedUntil: iso(row.locked_until) || null,
  };
}

export async function saveProfilePassword(ownerId: string, passwordHash: string): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`INSERT INTO profile_library_access (owner_id, password_hash)
    VALUES (${ownerId}, ${passwordHash})`);
}

export async function recordProfileFailure(ownerId: string, maxAttempts: number, lockMinutes: number): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`UPDATE profile_library_access
    SET failed_attempts = failed_attempts + 1,
        locked_until = CASE
          WHEN failed_attempts + 1 >= ${maxAttempts}
          THEN DATE_ADD(NOW(3), INTERVAL ${sql.raw(String(Math.max(1, Math.round(lockMinutes))))} MINUTE)
          ELSE locked_until
        END
    WHERE owner_id = ${ownerId}`);
}

export async function resetProfileFailures(ownerId: string): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`UPDATE profile_library_access SET failed_attempts = 0, locked_until = NULL WHERE owner_id = ${ownerId}`);
}

export async function createProfileSession(ownerId: string, sessionHash: string, expiresAt: Date): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`INSERT INTO profile_library_sessions (session_hash, owner_id, expires_at)
    VALUES (${sessionHash}, ${ownerId}, ${expiresAt.toISOString().slice(0, 23).replace("T", " ")})`);
}

export async function findProfileSession(ownerId: string, sessionHash: string): Promise<ProfileSessionRow | null> {
  await ensureTables();
  const result = await getDb().execute(sql`SELECT session_hash, owner_id, expires_at
    FROM profile_library_sessions
    WHERE session_hash = ${sessionHash} AND owner_id = ${ownerId}
      AND revoked_at IS NULL AND expires_at > NOW(3)`);
  const row = rows(result)[0];
  if (!row) return null;
  return {
    ownerId: String(row.owner_id || ""),
    sessionHash: String(row.session_hash || ""),
    expiresAt: iso(row.expires_at),
  };
}

export async function revokeProfileSession(ownerId: string, sessionHash: string): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`UPDATE profile_library_sessions SET revoked_at = NOW(3)
    WHERE owner_id = ${ownerId} AND session_hash = ${sessionHash} AND revoked_at IS NULL`);
}

export async function revokeAllProfileSessions(ownerId: string): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`UPDATE profile_library_sessions SET revoked_at = NOW(3)
    WHERE owner_id = ${ownerId} AND revoked_at IS NULL`);
}

export async function listProfileItems(ownerId: string, type?: string): Promise<ProfileItemRow[]> {
  await ensureTables();
  const result = type
    ? await getDb().execute(sql`SELECT id, owner_id, type, data_encrypted, created_at, updated_at
        FROM profile_library_items WHERE owner_id = ${ownerId} AND type = ${type} ORDER BY updated_at DESC`)
    : await getDb().execute(sql`SELECT id, owner_id, type, data_encrypted, created_at, updated_at
        FROM profile_library_items WHERE owner_id = ${ownerId} ORDER BY updated_at DESC`);
  return rows(result).map((row) => ({
    id: String(row.id || ""), ownerId: String(row.owner_id || ""), type: String(row.type || ""),
    dataEncrypted: String(row.data_encrypted || ""), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  }));
}

export async function getProfileItem(ownerId: string, id: string): Promise<ProfileItemRow | null> {
  await ensureTables();
  const result = await getDb().execute(sql`SELECT id, owner_id, type, data_encrypted, created_at, updated_at
    FROM profile_library_items WHERE owner_id = ${ownerId} AND id = ${id}`);
  const row = rows(result)[0];
  if (!row) return null;
  return {
    id: String(row.id || ""), ownerId: String(row.owner_id || ""), type: String(row.type || ""),
    dataEncrypted: String(row.data_encrypted || ""), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  };
}

export async function insertProfileItem(ownerId: string, item: { id: string; type: string; encrypted: string }): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`INSERT INTO profile_library_items (id, owner_id, type, data_encrypted)
    VALUES (${item.id}, ${ownerId}, ${item.type}, ${item.encrypted})`);
}

export async function updateProfileItem(ownerId: string, id: string, type: string, encrypted: string): Promise<boolean> {
  await ensureTables();
  const result = await getDb().execute(sql`UPDATE profile_library_items SET type = ${type}, data_encrypted = ${encrypted}
    WHERE owner_id = ${ownerId} AND id = ${id}`);
  return affectedRows(result) !== 0;
}

export async function deleteProfileItem(ownerId: string, id: string): Promise<boolean> {
  await ensureTables();
  const result = await getDb().execute(sql`DELETE FROM profile_library_items WHERE owner_id = ${ownerId} AND id = ${id}`);
  return affectedRows(result) !== 0;
}

export async function listProfileAttachments(ownerId: string, itemId?: string): Promise<ProfileAttachmentRow[]> {
  await ensureTables();
  const result = itemId
    ? await getDb().execute(sql`SELECT * FROM profile_library_attachments WHERE owner_id = ${ownerId} AND item_id = ${itemId} ORDER BY created_at ASC`)
    : await getDb().execute(sql`SELECT * FROM profile_library_attachments WHERE owner_id = ${ownerId} ORDER BY created_at ASC`);
  return rows(result).map((row) => ({
    id: String(row.id || ""), ownerId: String(row.owner_id || ""), itemId: String(row.item_id || ""),
    storageKey: String(row.storage_key || ""), fileName: String(row.file_name || ""),
    contentType: String(row.content_type || ""), size: Number(row.size || 0),
    kind: String(row.kind || ""), createdAt: iso(row.created_at),
  }));
}

export async function getProfileAttachment(ownerId: string, id: string): Promise<ProfileAttachmentRow | null> {
  const list = await listProfileAttachments(ownerId);
  return list.find((row) => row.id === id) || null;
}

export async function insertProfileAttachment(ownerId: string, row: Omit<ProfileAttachmentRow, "ownerId" | "createdAt">): Promise<void> {
  await ensureTables();
  await getDb().execute(sql`INSERT INTO profile_library_attachments
    (id, owner_id, item_id, storage_key, file_name, content_type, size, kind)
    VALUES (${row.id}, ${ownerId}, ${row.itemId}, ${row.storageKey}, ${row.fileName}, ${row.contentType}, ${row.size}, ${row.kind})`);
}

export async function deleteProfileAttachmentRow(ownerId: string, id: string): Promise<boolean> {
  await ensureTables();
  const result = await getDb().execute(sql`DELETE FROM profile_library_attachments WHERE owner_id = ${ownerId} AND id = ${id}`);
  return affectedRows(result) !== 0;
}
