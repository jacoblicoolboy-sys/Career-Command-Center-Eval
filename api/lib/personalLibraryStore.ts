import { randomUUID } from "node:crypto";
import { decryptLibraryJson, encryptLibraryJson } from "./personalLibraryCrypto";

export type LibraryCategory = "education" | "body" | "checkup" | "vehicle" | "other";

export interface LibraryAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  storageKey: string;
  uploadedAt: string;
}

export interface LibraryRecord {
  id: string;
  userId: string;
  category: LibraryCategory;
  title: string;
  fields: Record<string, unknown>;
  attachments: LibraryAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface LibraryUserRow {
  userId: string;
  passwordHash: string;
  payloadCiphertext: string;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryRepository {
  getUser(userId: string): Promise<LibraryUserRow | null>;
  upsertAuth(userId: string, passwordHash: string): Promise<void>;
  savePayload(userId: string, payload: { records: LibraryRecord[] }): Promise<void>;
}

export const LIBRARY_CATEGORIES: LibraryCategory[] = ["education", "body", "checkup", "vehicle", "other"];

export function emptyLibraryPayload(): { records: LibraryRecord[] } {
  return { records: [] };
}

export class MemoryLibraryRepository implements LibraryRepository {
  private rows = new Map<string, LibraryUserRow>();

  async getUser(userId: string): Promise<LibraryUserRow | null> {
    return this.rows.get(userId) ?? null;
  }

  async upsertAuth(userId: string, passwordHash: string): Promise<void> {
    const now = new Date().toISOString();
    const existing = this.rows.get(userId);
    this.rows.set(userId, {
      userId,
      passwordHash,
      payloadCiphertext: existing?.payloadCiphertext ?? encryptLibraryJson(emptyLibraryPayload(), "test-library-key"),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
  }

  async savePayload(userId: string, payload: { records: LibraryRecord[] }): Promise<void> {
    const existing = this.rows.get(userId);
    if (!existing) throw new Error("library auth must be initialized before payload save");
    existing.payloadCiphertext = encryptLibraryJson(payload, "test-library-key");
    existing.updatedAt = new Date().toISOString();
  }
}

export function decodeLibraryPayload(row: LibraryUserRow): { records: LibraryRecord[] } {
  const payload = decryptLibraryJson<{ records: LibraryRecord[] }>(row.payloadCiphertext);
  if (!payload || !Array.isArray(payload.records)) return emptyLibraryPayload();
  return payload;
}

export function newLibraryId(prefix = "lib"): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 18)}`;
}
