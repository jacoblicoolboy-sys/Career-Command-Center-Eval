export interface NotepadCacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface NotepadCacheResult {
  status: "ok" | "missing" | "corrupt" | "incompatible" | "unavailable";
  items: Array<Record<string, unknown>>;
  config: Record<string, unknown>;
  savedAt: string;
  error: string;
}

export const NOTEPAD_CACHE_KEY: string;
export function readNotepadCache(storage: NotepadCacheStorage | null, key?: string): NotepadCacheResult;
export function writeNotepadCache(storage: NotepadCacheStorage | null, items: unknown[], config: Record<string, unknown>, savedAt?: string, key?: string): { ok: boolean; error: string };
export function createRequestCoordinator(): {
  begin(): { request: number; revision: number };
  mutate(): void;
  accepts(token: { request: number; revision: number }): boolean;
  isCurrent(token: { request: number; revision: number }): boolean;
};
export function createHoldGate(options: {
  thresholdMs?: number;
  moveTolerance?: number;
  onPending?(): void;
  onStart?(): void;
  onCancelChange?(cancelled: boolean): void;
  onFinish?(started: boolean, cancelled: boolean): void;
}): {
  begin(id: string | number, x: number, y: number): boolean;
  move(id: string | number, x: number, y: number, inside?: boolean): void;
  end(id: string | number): boolean;
  cancel(id?: string | number): boolean;
  state(): { active: boolean; started: boolean; cancelled: boolean; pointerId: string | number | null };
};
export function fingerprintItems(items: Array<Record<string, unknown>>): string;
