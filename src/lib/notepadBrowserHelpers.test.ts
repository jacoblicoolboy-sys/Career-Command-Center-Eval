import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

function loadPublicScript(relativePath: string, sandbox: Record<string, unknown>) {
  const code = readFileSync(new URL(`../../public/projects/notepad/${relativePath}`, import.meta.url), "utf8");
  const context = {
    console,
    Date,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    setTimeout,
    clearTimeout,
    ...sandbox,
  } as Record<string, unknown>;
  context.globalThis = context;
  vm.runInNewContext(code, context);
  return context;
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe("R2 notepad cache helper", () => {
  const context = loadPublicScript("notepad-cache.js", {});
  const NotepadCache = context.NotepadCache as {
    createCache: (options: { storage: unknown; now?: () => string }) => {
      read: () => { status: string; items: Array<{ id: string; title: string }>; error: string; dropped: number; board: string; filter: string; savedAt: string; available: boolean };
      write: (payload: Record<string, unknown>) => { ok: boolean; error: string };
    };
    createRequestGate: () => { begin: () => number; isCurrent: (id: number) => boolean; invalidate: () => void };
    createEvalCache: (options: { storage: unknown }) => {
      read: () => { available: boolean; entries: Record<string, { date: string; signature: string; result: { summary: string } }>; error: string };
      write: (entries: Record<string, unknown>) => { ok: boolean; error: string };
    };
  };

  it("round-trips items, board and filter and records savedAt", () => {
    const storage = memoryStorage();
    const cache = NotepadCache.createCache({ storage, now: () => "2026-12-04T01:02:03.000Z" });
    const items = [{ id: "a", title: "A", kind: "todo", done: false, tags: ["健康"] }];
    expect(cache.write({ items, board: "note", filter: "done" }).ok).toBe(true);
    const read = cache.read();
    expect(read.status).toBe("ok");
    expect(read.items).toHaveLength(1);
    expect(read.board).toBe("note");
    expect(read.filter).toBe("done");
    expect(read.savedAt).toBe("2026-12-04T01:02:03.000Z");
  });

  it("reports empty, corrupt and incompatible version states without throwing", () => {
    const storage = memoryStorage();
    const cache = NotepadCache.createCache({ storage });
    expect(cache.read().status).toBe("empty");
    storage.data.set("career-ops-notepad-cache-v1", "{oops");
    expect(cache.read().status).toBe("corrupt");
    storage.data.set("career-ops-notepad-cache-v1", JSON.stringify({ version: 99, items: [] }));
    expect(cache.read().status).toBe("version-mismatch");
  });

  it("drops only bad cached items and keeps good ones", () => {
    const storage = memoryStorage();
    const cache = NotepadCache.createCache({ storage });
    storage.data.set("career-ops-notepad-cache-v1", JSON.stringify({
      version: 1,
      savedAt: "2026-12-04T01:02:03.000Z",
      items: [{ id: "ok", title: "保留", kind: "todo" }, { title: "缺少 id" }, null],
    }));
    const read = cache.read();
    expect(read.items.map(item => item.id)).toEqual(["ok"]);
    expect(read.dropped).toBe(2);
    expect(read.error).toContain("忽略 2 条");
  });

  it("handles missing and failing storage as unavailable", () => {
    const missing = NotepadCache.createCache({ storage: null });
    expect(missing.read().available).toBe(false);
    expect(missing.write({ items: [] }).ok).toBe(false);
    const failing = NotepadCache.createCache({
      storage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } },
    });
    expect(failing.read().available).toBe(false);
    expect(failing.write({ items: [] }).ok).toBe(false);
  });

  it("round-trips daily evaluation cache and rejects corrupt/old versions", () => {
    const storage = memoryStorage();
    const cache = NotepadCache.createEvalCache({ storage });
    expect(cache.write({ "todo:all": { date: "2026-12-05", signature: "abc12345", result: { summary: "总结" } } }).ok).toBe(true);
    const read = cache.read();
    expect(read.available).toBe(true);
    expect(read.entries["todo:all"]?.signature).toBe("abc12345");
    storage.data.set("career-ops-notepad-eval-cache-v1", "{broken");
    expect(cache.read().entries).toEqual({});
    expect(cache.read().error).toContain("损坏");
    storage.data.set("career-ops-notepad-eval-cache-v1", JSON.stringify({ version: 0, entries: { x: {} } }));
    expect(cache.read().entries).toEqual({});
    expect(cache.read().error).toContain("版本");
    expect(NotepadCache.createEvalCache({ storage: null }).read().available).toBe(false);
  });

  it("only lets the newest request win", () => {
    const gate = NotepadCache.createRequestGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
    gate.invalidate();
    expect(gate.isCurrent(second)).toBe(false);
  });
});

describe("R3 hold gesture state machine", () => {
  const context = loadPublicScript("hold-gesture.js", {});
  const Hold = context.NotepadHoldGesture as {
    createHoldGesture: (options: Record<string, unknown>) => {
      down: (input: { x: number; y: number; pointerId?: number }) => boolean;
      move: (input: { x: number; y: number; rect?: { left: number; right: number; top: number; bottom: number } }) => string;
      up: () => string;
      abort: (reason?: string) => string;
      info: () => { state: string; cancelArmed: boolean };
    };
  };

  function makeGesture() {
    const calls: string[] = [];
    const timers: Array<(() => void) | null> = [];
    const gesture = Hold.createHoldGesture({
      thresholdMs: 380,
      setTimeoutFn: (fn: () => void) => { timers.push(fn); return timers.length - 1; },
      clearTimeoutFn: (id: number) => { timers[id] = null; },
      onPending: () => calls.push("pending"),
      onStart: () => calls.push("start"),
      onShort: () => calls.push("short"),
      onArmChange: (armed: boolean) => calls.push(armed ? "armed" : "disarmed"),
      onEnd: () => calls.push("end"),
      onCancel: () => calls.push("cancel"),
    });
    return {
      gesture,
      calls,
      fire: () => { const fn = timers.find(Boolean); timers.length = 0; fn?.(); },
    };
  }

  it("does not start recording on a short press; releases without starting", () => {
    const { gesture, calls, fire } = makeGesture();
    expect(gesture.down({ x: 10, y: 10 })).toBe(true);
    expect(calls).toEqual(["pending"]);
    expect(gesture.up()).toBe("short");
    fire();
    expect(calls).toEqual(["pending", "short"]);
    expect(gesture.info().state).toBe("idle");
  });

  it("starts only after the threshold and ends exactly once", () => {
    const { gesture, calls, fire } = makeGesture();
    gesture.down({ x: 10, y: 10 });
    fire();
    expect(calls).toEqual(["pending", "start"]);
    expect(gesture.up()).toBe("ended");
    expect(gesture.up()).toBe("ignored");
    expect(calls).toEqual(["pending", "start", "end"]);
  });

  it("cancels pending recording when the finger moves like a scroll", () => {
    const { gesture, calls, fire } = makeGesture();
    gesture.down({ x: 10, y: 10 });
    expect(gesture.move({ x: 10, y: 40 })).toBe("pending-cancelled");
    fire();
    expect(calls).toEqual(["pending", "short"]);
  });

  it("arms cancel on slide up or leaving the button and does not upload", () => {
    const { gesture, calls, fire } = makeGesture();
    gesture.down({ x: 50, y: 100 });
    fire();
    expect(gesture.move({ x: 50, y: 20 })).toBe("armed");
    expect(gesture.up()).toBe("cancelled");
    expect(calls).toEqual(["pending", "start", "armed", "cancel"]);
  });

  it("cancels when pointer leaves the button area and clears on abort", () => {
    const first = makeGesture();
    first.gesture.down({ x: 50, y: 100 });
    first.fire();
    const rect = { left: 0, right: 100, top: 80, bottom: 140 };
    expect(first.gesture.move({ x: 140, y: 100, rect })).toBe("armed");
    expect(first.gesture.up()).toBe("cancelled");

    const second = makeGesture();
    second.gesture.down({ x: 50, y: 100 });
    second.fire();
    expect(second.gesture.abort("pagehide")).toBe("aborted");
    expect(second.calls).toEqual(["pending", "start", "cancel"]);
    second.fire();
    expect(second.calls).toEqual(["pending", "start", "cancel"]);
    expect(second.gesture.info().state).toBe("idle");
  });

  it("can be reused after a cancelled recording", () => {
    const { gesture, fire } = makeGesture();
    gesture.down({ x: 1, y: 1 });
    fire();
    gesture.move({ x: 1, y: -100 });
    expect(gesture.up()).toBe("cancelled");
    expect(gesture.down({ x: 1, y: 1 })).toBe(true);
  });
});
