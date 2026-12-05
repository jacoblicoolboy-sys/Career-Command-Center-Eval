import { sql } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { encryptLibraryJson } from "./personalLibraryCrypto";
import { emptyLibraryPayload, type LibraryRecord, type LibraryRepository, type LibraryUserRow } from "./personalLibraryStore";

export class MySqlLibraryRepository implements LibraryRepository {
  private ready: Promise<void> | null = null;

  private ensure(): Promise<void> {
    if (!this.ready) {
      this.ready = getDb().execute(sql`CREATE TABLE IF NOT EXISTS personal_library_user (
        user_id VARCHAR(64) PRIMARY KEY,
        password_hash VARCHAR(120) NOT NULL,
        payload_ciphertext MEDIUMTEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )`).then(() => undefined).catch((error) => { this.ready = null; throw error; });
    }
    return this.ready;
  }

  async getUser(userId: string): Promise<LibraryUserRow | null> {
    await this.ensure();
    const result = await getDb().execute(sql`SELECT user_id, password_hash, payload_ciphertext, created_at, updated_at FROM personal_library_user WHERE user_id = ${userId} LIMIT 1`);
    const rawRows = Array.isArray(result) ? result : (result as unknown[])[0];
    const rows = rawRows as unknown as Array<Record<string, unknown>>;
    const row = rows[0];
    if (!row) return null;
    return {
      userId: String(row.user_id),
      passwordHash: String(row.password_hash),
      payloadCiphertext: String(row.payload_ciphertext),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async upsertAuth(userId: string, passwordHash: string): Promise<void> {
    await this.ensure();
    const payload = encryptLibraryJson(emptyLibraryPayload());
    await getDb().execute(sql`INSERT INTO personal_library_user (user_id, password_hash, payload_ciphertext)
      VALUES (${userId}, ${passwordHash}, ${payload})
      ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)`);
  }

  async savePayload(userId: string, payload: { records: LibraryRecord[] }): Promise<void> {
    await this.ensure();
    const ciphertext = encryptLibraryJson(payload);
    await getDb().execute(sql`UPDATE personal_library_user SET payload_ciphertext = ${ciphertext} WHERE user_id = ${userId}`);
  }
}
