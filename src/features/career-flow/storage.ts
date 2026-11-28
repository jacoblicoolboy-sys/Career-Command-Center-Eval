import { useRef, useState, type SetStateAction } from "react";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type StorageReadStatus = "ok" | "empty" | "volatile" | "invalid" | "unavailable";

export interface StorageRead<T> {
  value: T;
  warning: string;
  status: StorageReadStatus;
}

export interface StorageWrite {
  warning: string;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const volatileByStorage = new WeakMap<StorageLike, Map<string, unknown>>();
const volatileWithoutStorage = new Map<string, unknown>();

function volatileStore(storage: StorageLike | null): Map<string, unknown> {
  if (!storage) return volatileWithoutStorage;
  let values = volatileByStorage.get(storage);
  if (!values) {
    values = new Map<string, unknown>();
    volatileByStorage.set(storage, values);
  }
  return values;
}

export function readVersioned<T>(
  key: string,
  version: number,
  fallback: T,
  normalize: (value: unknown) => T,
  storage: StorageLike | null = browserStorage(),
): StorageRead<T> {
  const volatile = volatileStore(storage);
  if (volatile.has(key)) {
    try {
      const value = volatile.get(key);
      if (isRecord(value) && value.version === version) {
        return { value: normalize(value), warning: "浏览器持久化不可用；当前会话修改仍可读取，刷新或关闭后会丢失。", status: "volatile" };
      }
    } catch {
      volatile.delete(key);
    }
  }
  if (!storage) return { value: fallback, warning: "浏览器存储不可用；修改仅在当前会话有效。", status: "unavailable" };
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { value: fallback, warning: `${key} 无法读取；为避免覆盖已有数据，请先恢复浏览器存储。`, status: "unavailable" };
  }
  if (raw === null || raw === "") return { value: fallback, warning: "", status: "empty" };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== version) {
      return { value: fallback, warning: `${key} 的版本不兼容或结构损坏，已隔离；请通过明确的修改操作保存当前版本。`, status: "invalid" };
    }
    return { value: normalize(parsed), warning: "", status: "ok" };
  } catch {
    return { value: fallback, warning: `${key} 的 JSON 或记录结构损坏，已隔离异常数据。`, status: "invalid" };
  }
}

export function writeSessionVersioned(
  key: string,
  value: unknown,
  storage: StorageLike | null = browserStorage(),
): StorageWrite {
  volatileStore(storage).set(key, value);
  return { warning: "已有浏览器数据暂时无法安全读取；本次岗位快照仅在当前会话可用，刷新或关闭后会丢失。" };
}

export function writeVersioned(
  key: string,
  value: unknown,
  storage: StorageLike | null = browserStorage(),
): StorageWrite {
  const volatile = volatileStore(storage);
  if (!storage) {
    volatile.set(key, value);
    return { warning: "浏览器存储不可用；修改仅在当前会话有效，刷新或关闭后会丢失。" };
  }
  try {
    storage.setItem(key, JSON.stringify(value));
    volatile.delete(key);
    return { warning: "" };
  } catch {
    volatile.set(key, value);
    return { warning: "浏览器存储写入失败；修改仅在当前会话有效，刷新或关闭后会丢失。请检查隐私模式或存储空间。" };
  }
}

export type PersistentStateUpdate<T> = (next: SetStateAction<T>) => StorageWrite;

export function usePersistentState<T>(
  key: string,
  version: number,
  fallback: T,
  normalize: (value: unknown) => T,
): [T, PersistentStateUpdate<T>, string] {
  const [initial] = useState(() => readVersioned(key, version, fallback, normalize));
  const [value, setValue] = useState(initial.value);
  const [warning, setWarning] = useState(initial.warning);
  const valueRef = useRef(initial.value);
  const update: PersistentStateUpdate<T> = next => {
    const resolved = typeof next === "function" ? (next as (previous: T) => T)(valueRef.current) : next;
    valueRef.current = resolved;
    // 跳转可能立即卸载模块，因此在状态提交时同步持久化，而不是等 effect。
    const result = writeVersioned(key, resolved);
    setWarning(result.warning);
    setValue(resolved);
    return result;
  };

  return [value, update, warning];
}

let idCounter = 0;
export function createLocalId(prefix: string): string {
  idCounter += 1;
  const uuid = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${idCounter}`;
  return `${prefix}-${uuid}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
