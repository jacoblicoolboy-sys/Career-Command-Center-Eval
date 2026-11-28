import { describe, expect, it } from "vitest";
import { readVersioned, writeVersioned, type StorageLike } from "./storage";

type Envelope = { version: 1; items: string[] };
const normalize = (value: unknown): Envelope => {
  if (!value || typeof value !== "object" || !("items" in value) || !Array.isArray(value.items)) return { version: 1, items: [] };
  return { version: 1, items: value.items.filter((item): item is string => typeof item === "string") };
};
const empty: Envelope = { version: 1, items: [] };

describe("session fallback for unavailable browser persistence", () => {
  it("keeps the latest value readable across module remounts without claiming persistence", () => {
    const storage: StorageLike = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    const key = "test-volatile-report-remount";
    expect(writeVersioned(key, { version: 1, items: ["new report"] }, storage).warning).toContain("当前会话");
    const restored = readVersioned(key, 1, empty, normalize, storage);
    expect(restored.value.items).toEqual(["new report"]);
    expect(restored.warning).toContain("刷新或关闭后会丢失");
  });

  it("clears volatile state after a later successful persistent write", () => {
    let value: string | null = null;
    let unavailable = true;
    const storage: StorageLike = {
      getItem: () => value,
      setItem: (_key, next) => { if (unavailable) throw new Error("blocked"); value = next; },
    };
    const key = "test-volatile-recovery";
    writeVersioned(key, { version: 1, items: ["temporary"] }, storage);
    unavailable = false;
    expect(writeVersioned(key, { version: 1, items: ["persisted"] }, storage).warning).toBe("");
    expect(readVersioned(key, 1, empty, normalize, storage)).toEqual({ value: { version: 1, items: ["persisted"] }, warning: "" });
  });

  it("uses the same explicit boundary when no storage object exists", () => {
    const key = "test-no-storage-object";
    expect(writeVersioned(key, { version: 1, items: ["session"] }, null).warning).toContain("当前会话");
    expect(readVersioned(key, 1, empty, normalize, null).value.items).toEqual(["session"]);
  });
});
