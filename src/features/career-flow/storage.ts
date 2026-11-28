import { useCallback, useRef, useState } from "react";
import { CAREER_FLOW_DATA_VERSION } from "./types";

export type StorageStatus =
  | "ok"
  | "empty"
  | "partial"
  | "corrupt"
  | "unsupported-version"
  | "unavailable";

export interface CollectionLoadResult<T> {
  items: T[];
  status: StorageStatus;
  dropped: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    const storage = window.localStorage;
    // 某些隐私模式允许读取但禁止写入；这里只探测对象可用性，不写入垃圾键。
    if (!storage || typeof storage.getItem !== "function") return null;
    return storage;
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

/** FNV-1a 32 位哈希，仅用于生成稳定的本地关联 ID，不用于安全场景。 */
export function hashText(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function createLocalId(prefix: string, input: string): string {
  return `${prefix}_${hashText(input)}`;
}

export function readCollection<T>(
  key: string,
  collectionKey: string,
  validate: (value: unknown) => T | null,
  storage: StorageLike | null = getBrowserStorage(),
): CollectionLoadResult<T> {
  if (!storage) return { items: [], status: "unavailable", dropped: 0 };

  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { items: [], status: "unavailable", dropped: 0 };
  }
  if (raw === null || raw.trim() === "") {
    return { items: [], status: "empty", dropped: 0 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { items: [], status: "corrupt", dropped: 0 };
  }
  if (!isRecord(parsed)) {
    return { items: [], status: "corrupt", dropped: 0 };
  }
  if (parsed.version !== CAREER_FLOW_DATA_VERSION) {
    return { items: [], status: "unsupported-version", dropped: 0 };
  }
  const rawItems = parsed[collectionKey];
  if (!Array.isArray(rawItems)) {
    return { items: [], status: "corrupt", dropped: 0 };
  }

  const items: T[] = [];
  let dropped = 0;
  for (const rawItem of rawItems) {
    try {
      const item = validate(rawItem);
      if (item) items.push(item);
      else dropped += 1;
    } catch {
      dropped += 1;
    }
  }
  return {
    items,
    status: dropped > 0 ? "partial" : "ok",
    dropped,
  };
}

export function writeCollection<T>(
  key: string,
  collectionKey: string,
  items: T[],
  storage: StorageLike | null = getBrowserStorage(),
): { ok: boolean; status: StorageStatus } {
  if (!storage) return { ok: false, status: "unavailable" };
  try {
    const payload = {
      version: CAREER_FLOW_DATA_VERSION,
      [collectionKey]: items,
    };
    storage.setItem(key, JSON.stringify(payload));
    return { ok: true, status: "ok" };
  } catch {
    return { ok: false, status: "unavailable" };
  }
}

export function loadJson<T>(
  key: string,
  fallback: T,
  storage: StorageLike | null = getBrowserStorage(),
): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface PersistentCollection<T> {
  items: T[];
  status: StorageStatus;
  dropped: number;
  writeError: boolean;
  update: (updater: T[] | ((current: T[]) => T[])) => boolean;
  /** 将已通过校验的内存记录重新写回，清除坏条目/旧结构警告。 */
  repair: () => boolean;
  /** 只清空当前模块对应的集合，不触碰其他 localStorage 键。 */
  reset: () => boolean;
}

/**
 * 只在用户修改后写入，避免首次读取到损坏数据时立刻覆盖原值。
 * 单条坏记录由 readCollection 过滤，不会让整个模块崩溃。
 */
export function usePersistentCollection<T>(
  key: string,
  collectionKey: string,
  validate: (value: unknown) => T | null,
): PersistentCollection<T> {
  const [initial] = useState(() => readCollection(key, collectionKey, validate));
  const [items, setItems] = useState<T[]>(initial.items);
  const itemsRef = useRef(items);
  const [status, setStatus] = useState<StorageStatus>(initial.status);
  const [dropped, setDropped] = useState(initial.dropped);
  const [writeError, setWriteError] = useState(false);

  const markWritten = useCallback((ok: boolean) => {
    setWriteError(!ok);
    if (ok) {
      setStatus("ok");
      setDropped(0);
    }
  }, []);

  const update = useCallback(
    (updater: T[] | ((current: T[]) => T[])) => {
      const current = itemsRef.current;
      const next = typeof updater === "function"
        ? (updater as (current: T[]) => T[])(current)
        : updater;
      itemsRef.current = next;
      setItems(next);
      const result = writeCollection(key, collectionKey, next);
      markWritten(result.ok);
      return result.ok;
    },
    [collectionKey, key, markWritten],
  );

  const repair = useCallback(() => {
    const result = writeCollection(key, collectionKey, itemsRef.current);
    markWritten(result.ok);
    return result.ok;
  }, [collectionKey, key, markWritten]);

  const reset = useCallback(() => {
    itemsRef.current = [];
    setItems([]);
    const result = writeCollection(key, collectionKey, []);
    markWritten(result.ok);
    return result.ok;
  }, [collectionKey, key, markWritten]);

  return {
    items,
    status,
    dropped,
    writeError,
    update,
    repair,
    reset,
  };
}

export function storageNotice(status: StorageStatus, dropped = 0): string {
  switch (status) {
    case "empty":
      return "";
    case "partial":
      return `本地数据中有 ${dropped} 条记录无法识别，已跳过；其余记录仍可使用。`;
    case "corrupt":
      return "本地数据已损坏或结构不完整，当前以空数据展示；进行修改后会重置为可用结构。";
    case "unsupported-version":
      return "本地数据版本不受当前页面支持，当前以空数据展示；原存储未被自动覆盖。";
    case "unavailable":
      return "浏览器本地存储不可用，当前修改只保留在页面内存中，刷新后会丢失。";
    default:
      return "";
  }
}
