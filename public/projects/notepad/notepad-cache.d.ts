export interface CacheStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CachedItem {
  id: string;
  title: string;
  brief?: string;
  detail?: string;
  due?: string;
  done?: boolean;
  kind?: "todo" | "note";
  tags?: string[];
  bucket?: "now" | "waiting";
  [key: string]: unknown;
}

export interface CacheReadResult {
  ok: boolean;
  available: boolean;
  exists: boolean;
  corrupted: boolean;
  reason?: string;
  items: CachedItem[];
  savedAt: string;
  board?: "todo" | "note";
  filter?: "all" | "now" | "waiting" | "done";
}

export interface RequestGuard {
  next(): number;
  isLatest(id: number): boolean;
  readonly latest: number;
}

export const CACHE_KEY: string;
export const CACHE_VERSION: number;
export function memoryStorage(): CacheStorageLike;
export function isStorageAvailable(storage: unknown): boolean;
export function sanitizeItem(raw: unknown, index: number): CachedItem | null;
export function readCache(storage: CacheStorageLike | null | undefined): CacheReadResult;
export function writeCache(
  storage: CacheStorageLike | null | undefined,
  payload: { items: CachedItem[]; board?: string; filter?: string; savedAt?: string },
): boolean;
export function createRequestGuard(): RequestGuard;
export function isMutationRace(startMutationSeq: number, currentMutationSeq: number): boolean;
export function formatCachedAt(value: string): string;
