import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { ProfileAttachment, ProfileItem, ProfileType } from "@contracts/profileLibrary";
import { decryptProfileJson, decryptProfileText, encryptProfileJson, encryptProfileText } from "./profileSecurity";
import { getDb } from "../queries/connection";

export interface ProfileSecurityState {
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: number | null;
}

export interface ProfileRepository {
  getSecurity(userId: string): Promise<ProfileSecurityState | null>;
  saveSecurity(userId: string, state: ProfileSecurityState): Promise<void>;
  listItems(userId: string, type?: ProfileType): Promise<ProfileItem[]>;
  getItem(userId: string, id: string): Promise<ProfileItem | null>;
  findByRequest(userId: string, requestId: string): Promise<ProfileItem | null>;
  createItem(userId: string, type: ProfileType, payload: Record<string, unknown>, requestId: string): Promise<ProfileItem>;
  updateItem(userId: string, id: string, payload: Record<string, unknown>): Promise<ProfileItem | null>;
  deleteItem(userId: string, id: string): Promise<boolean>;
  listAttachments(userId: string, itemId: string): Promise<ProfileAttachment[]>;
  getAttachment(userId: string, id: string): Promise<(ProfileAttachment & { storageKey: string }) | null>;
  addAttachment(userId: string, itemId: string, input: { name: string; storageKey: string; contentType: string; size: number }): Promise<ProfileAttachment>;
  deleteAttachment(userId: string, id: string): Promise<boolean>;
}

type RawRow = Record<string, unknown>;

function rowsOf(result: unknown): RawRow[] {
  const rows = Array.isArray(result) ? result[0] : result;
  return Array.isArray(rows) ? rows as RawRow[] : [];
}

function iso(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

function encryptedColumn(row: RawRow, prefix: string): { ciphertext: string; iv: string; tag: string } {
  return { ciphertext: String(row[`${prefix}_ciphertext`] || ""), iv: String(row[`${prefix}_iv`] || ""), tag: String(row[`${prefix}_tag`] || "") };
}

let ready: Promise<void> | null = null;

async function init(): Promise<void> {
  await getDb().execute(sql`CREATE TABLE IF NOT EXISTS profile_security (
    user_id VARCHAR(100) PRIMARY KEY,
    password_hash VARCHAR(100) NOT NULL,
    failed_attempts INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`);
  await getDb().execute(sql`CREATE TABLE IF NOT EXISTS profile_items (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(100) NOT NULL,
    type VARCHAR(32) NOT NULL,
    payload_ciphertext MEDIUMTEXT NOT NULL,
    payload_iv VARCHAR(32) NOT NULL,
    payload_tag VARCHAR(64) NOT NULL,
    request_id VARCHAR(100) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY profile_item_request (user_id, request_id),
    KEY profile_item_owner_type (user_id, type)
  )`);
  await getDb().execute(sql`CREATE TABLE IF NOT EXISTS profile_attachments (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(100) NOT NULL,
    item_id VARCHAR(36) NOT NULL,
    storage_key VARCHAR(512) NOT NULL,
    name_ciphertext TEXT NOT NULL,
    name_iv VARCHAR(32) NOT NULL,
    name_tag VARCHAR(64) NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    size INT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY profile_attachment_key (storage_key),
    KEY profile_attachment_item (user_id, item_id),
    CONSTRAINT profile_attachment_item_fk FOREIGN KEY (item_id) REFERENCES profile_items(id) ON DELETE CASCADE
  )`);
}

function ensureReady(): Promise<void> {
  if (!ready) ready = init().catch(error => { ready = null; throw error; });
  return ready;
}

function mapItem(row: RawRow): ProfileItem {
  return {
    id: String(row.id),
    type: String(row.type) as ProfileItem["type"],
    payload: decryptProfileJson<Record<string, unknown>>({ ciphertext: String(row.payload_ciphertext || ""), iv: String(row.payload_iv || ""), tag: String(row.payload_tag || "") }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapAttachment(row: RawRow): ProfileAttachment & { storageKey: string } {
  return {
    id: String(row.id),
    itemId: String(row.item_id),
    name: decryptProfileText(encryptedColumn(row, "name")),
    storageKey: String(row.storage_key),
    contentType: String(row.content_type),
    size: Number(row.size) || 0,
    createdAt: iso(row.created_at),
  };
}

export class DrizzleProfileRepository implements ProfileRepository {
  async getSecurity(userId: string): Promise<ProfileSecurityState | null> {
    await ensureReady();
    const row = rowsOf(await getDb().execute(sql`SELECT * FROM profile_security WHERE user_id = ${userId} LIMIT 1`))[0];
    if (!row) return null;
    return { passwordHash: String(row.password_hash), failedAttempts: Number(row.failed_attempts) || 0, lockedUntil: row.locked_until ? new Date(String(row.locked_until)).getTime() : null };
  }

  async saveSecurity(userId: string, state: ProfileSecurityState): Promise<void> {
    await ensureReady();
    const lockedUntil = state.lockedUntil ? new Date(state.lockedUntil) : null;
    await getDb().execute(sql`INSERT INTO profile_security (user_id, password_hash, failed_attempts, locked_until)
      VALUES (${userId}, ${state.passwordHash}, ${state.failedAttempts}, ${lockedUntil})
      ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), failed_attempts = VALUES(failed_attempts), locked_until = VALUES(locked_until)`);
  }

  async listItems(userId: string, type?: ProfileType): Promise<ProfileItem[]> {
    await ensureReady();
    const result = type
      ? await getDb().execute(sql`SELECT * FROM profile_items WHERE user_id = ${userId} AND type = ${type} ORDER BY updated_at DESC`)
      : await getDb().execute(sql`SELECT * FROM profile_items WHERE user_id = ${userId} ORDER BY updated_at DESC`);
    return rowsOf(result).map(mapItem);
  }

  async getItem(userId: string, id: string): Promise<ProfileItem | null> {
    await ensureReady();
    const row = rowsOf(await getDb().execute(sql`SELECT * FROM profile_items WHERE user_id = ${userId} AND id = ${id} LIMIT 1`))[0];
    return row ? mapItem(row) : null;
  }

  async findByRequest(userId: string, requestId: string): Promise<ProfileItem | null> {
    await ensureReady();
    const row = rowsOf(await getDb().execute(sql`SELECT * FROM profile_items WHERE user_id = ${userId} AND request_id = ${requestId} LIMIT 1`))[0];
    return row ? mapItem(row) : null;
  }

  async createItem(userId: string, type: ProfileType, payload: Record<string, unknown>, requestId: string): Promise<ProfileItem> {
    await ensureReady();
    const id = randomUUID();
    const encrypted = encryptProfileJson(payload);
    try {
      await getDb().execute(sql`INSERT INTO profile_items (id, user_id, type, payload_ciphertext, payload_iv, payload_tag, request_id)
        VALUES (${id}, ${userId}, ${type}, ${encrypted.ciphertext}, ${encrypted.iv}, ${encrypted.tag}, ${requestId})`);
    } catch (error) {
      const code = (error as { cause?: { code?: string }; code?: string }).cause?.code || (error as { code?: string }).code;
      if (code === "ER_DUP_ENTRY") {
        const existing = await this.findByRequest(userId, requestId);
        if (existing) return existing;
      }
      throw error;
    }
    const item = await this.getItem(userId, id);
    if (!item) throw new Error("资料保存后无法读取");
    return item;
  }

  async updateItem(userId: string, id: string, payload: Record<string, unknown>): Promise<ProfileItem | null> {
    await ensureReady();
    const encrypted = encryptProfileJson(payload);
    await getDb().execute(sql`UPDATE profile_items SET payload_ciphertext = ${encrypted.ciphertext}, payload_iv = ${encrypted.iv}, payload_tag = ${encrypted.tag}, updated_at = CURRENT_TIMESTAMP WHERE user_id = ${userId} AND id = ${id}`);
    return this.getItem(userId, id);
  }

  async deleteItem(userId: string, id: string): Promise<boolean> {
    await ensureReady();
    await getDb().execute(sql`DELETE FROM profile_items WHERE user_id = ${userId} AND id = ${id}`);
    return true;
  }

  async listAttachments(userId: string, itemId: string): Promise<ProfileAttachment[]> {
    await ensureReady();
    return rowsOf(await getDb().execute(sql`SELECT * FROM profile_attachments WHERE user_id = ${userId} AND item_id = ${itemId} ORDER BY created_at DESC`)).map(mapAttachment);
  }

  async getAttachment(userId: string, id: string): Promise<(ProfileAttachment & { storageKey: string }) | null> {
    await ensureReady();
    const row = rowsOf(await getDb().execute(sql`SELECT * FROM profile_attachments WHERE user_id = ${userId} AND id = ${id} LIMIT 1`))[0];
    return row ? mapAttachment(row) : null;
  }

  async addAttachment(userId: string, itemId: string, input: { name: string; storageKey: string; contentType: string; size: number }): Promise<ProfileAttachment> {
    await ensureReady();
    const id = randomUUID();
    const encrypted = encryptProfileText(input.name);
    await getDb().execute(sql`INSERT INTO profile_attachments (id, user_id, item_id, storage_key, name_ciphertext, name_iv, name_tag, content_type, size)
      VALUES (${id}, ${userId}, ${itemId}, ${input.storageKey}, ${encrypted.ciphertext}, ${encrypted.iv}, ${encrypted.tag}, ${input.contentType}, ${input.size})`);
    const attachment = await this.getAttachment(userId, id);
    if (!attachment) throw new Error("附件保存后无法读取");
    return attachment;
  }

  async deleteAttachment(userId: string, id: string): Promise<boolean> {
    await ensureReady();
    await getDb().execute(sql`DELETE FROM profile_attachments WHERE user_id = ${userId} AND id = ${id}`);
    return true;
  }
}
