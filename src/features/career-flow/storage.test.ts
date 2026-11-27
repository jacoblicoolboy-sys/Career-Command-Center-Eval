import { describe, expect, it } from "vitest";
import { readCollection, writeCollection } from "./storage";
import { MemoryStorage, unavailableStorage } from "@/test/memoryStorage";

const key = "test-collection-v1";
const validate = (value: unknown) => {
  if (typeof value !== "object" || value === null) return null;
  const item = value as { id?: unknown };
  return typeof item.id === "string" ? { id: item.id } : null;
};

describe("versioned local collection storage", () => {
  it("returns empty data for missing keys and round-trips valid records", () => {
    const storage = new MemoryStorage();
    expect(readCollection(key, "items", validate, storage)).toMatchObject({ items: [], status: "empty" });
    expect(writeCollection(key, "items", [{ id: "a" }], storage)).toEqual({ ok: true, status: "ok" });
    expect(readCollection(key, "items", validate, storage).items).toEqual([{ id: "a" }]);
  });

  it("handles corrupt JSON, wrong root, missing collection and unsupported versions", () => {
    const cases: Array<[string, string, string]> = [
      ["{", "corrupt", "bad json"],
      ["[]", "corrupt", "wrong root"],
      [JSON.stringify({ version: 1 }), "corrupt", "missing collection"],
      [JSON.stringify({ version: 2, items: [] }), "unsupported-version", "future version"],
    ];
    for (const [raw, status, label] of cases) {
      const result = readCollection(key, "items", validate, new MemoryStorage({ [key]: raw }));
      expect(result.status, label).toBe(status);
      expect(result.items, label).toEqual([]);
    }
  });

  it("does not throw when storage access is unavailable", () => {
    expect(readCollection(key, "items", validate, unavailableStorage).status).toBe("unavailable");
    expect(writeCollection(key, "items", [], unavailableStorage).ok).toBe(false);
  });

  it("keeps valid entries when one record is malformed", () => {
    const storage = new MemoryStorage({
      [key]: JSON.stringify({ version: 1, items: [{ id: "ok" }, { noId: true }, null] }),
    });
    const result = readCollection(key, "items", validate, storage);
    expect(result.status).toBe("partial");
    expect(result.dropped).toBe(2);
    expect(result.items).toEqual([{ id: "ok" }]);
  });
});
