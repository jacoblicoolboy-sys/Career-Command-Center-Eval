import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

function loadUmd(relativePath: string) {
  const filename = path.resolve(__dirname, "../..", relativePath);
  const code = fs.readFileSync(filename, "utf8");
  const module = { exports: {} as Record<string, unknown> };
  const sandbox = {
    module,
    exports: module.exports,
    console,
    setTimeout,
    clearTimeout,
    Date,
    JSON,
    Math,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return module.exports as any;
}

const NotepadCache = loadUmd("public/projects/notepad/notepad-cache.js");
const NotepadGestures = loadUmd("public/projects/notepad/notepad-gestures.js");
const NotepadAiUi = loadUmd("public/projects/notepad/notepad-ai-ui.js");

class MemoryStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string) { return this.map.has(key) ? this.map.get(key)! : null; }
  setItem(key: string, value: string) { this.map.set(key, value); }
  removeItem(key: string) { this.map.delete(key); }
}

describe("R2 记事本本地缓存", () => {
  it("写入最近成功状态并可读取缓存时间", () => {
    const storage = new MemoryStorage();
    const state = {
      items: [{ id: "a", title: "复查血压", kind: "todo" }],
      config: { has_key: true, stt_provider: "siliconflow" },
      server_time: "2026-12-04T08:00:00.000Z",
    };
    const write = NotepadCache.writeCache(state, storage);
    expect(write.ok).toBe(true);

    const read = NotepadCache.readCache(storage);
    expect(read.ok).toBe(true);
    expect(read.data.items).toHaveLength(1);
    expect(read.data.config.stt_provider).toBe("siliconflow");
    expect(Date.parse(read.cachedAt)).toBeGreaterThan(0);
    expect(NotepadCache.formatCacheTime(read.cachedAt, new Date(read.cachedAt))).toContain("今天");
  });

  it("处理损坏 JSON、版本不兼容、字段缺失和存储不可用", () => {
    const corrupt = new MemoryStorage();
    corrupt.setItem(NotepadCache.STORAGE_KEY, "{bad-json");
    const corruptResult = NotepadCache.readCache(corrupt);
    expect(corruptResult.ok).toBe(false);
    expect(corruptResult.reason).toBe("corrupt-json");
    expect(corrupt.getItem(NotepadCache.STORAGE_KEY)).toBeNull();

    const wrongVersion = new MemoryStorage();
    wrongVersion.setItem(NotepadCache.STORAGE_KEY, JSON.stringify({ version: 1, state: {} }));
    expect(NotepadCache.readCache(wrongVersion).reason).toBe("version-or-shape");

    const missing = new MemoryStorage();
    missing.setItem(NotepadCache.STORAGE_KEY, JSON.stringify({
      version: NotepadCache.CACHE_VERSION,
      cachedAt: new Date().toISOString(),
      state: { items: [], config: null },
    }));
    expect(NotepadCache.readCache(missing).reason).toBe("missing-fields");

    expect(NotepadCache.readCache(null).available).toBe(false);
    expect(NotepadCache.writeCache({ items: [], config: {} }, null).ok).toBe(false);
  });

  it("请求协调器只允许最新请求覆盖状态", () => {
    const coordinator = NotepadCache.createRequestCoordinator();
    const first = coordinator.begin();
    const second = coordinator.begin();
    expect(coordinator.isLatest(first)).toBe(false);
    expect(coordinator.isLatest(second)).toBe(true);
  });
});

describe("R3 长按手势阈值", () => {
  it("使用明确的长按、滑出和误触阈值", () => {
    expect(NotepadGestures.HOLD_ARM_MS).toBeGreaterThanOrEqual(180);
    expect(NotepadGestures.SLIDE_CANCEL_PX).toBeGreaterThan(40);
    expect(NotepadGestures.shouldCancelSlide(-70)).toBe(true);
    expect(NotepadGestures.shouldCancelSlide(-20)).toBe(false);
    expect(NotepadGestures.shouldCancelPremove(1, 18, 100)).toBe(true);
    expect(NotepadGestures.shouldCancelPremove(1, 18, 400)).toBe(false);
    const delta = NotepadGestures.movementDelta(10, 20, 14, -45);
    expect(delta).toEqual({ dx: 4, dy: -65 });
  });
});

describe("R4 自动评估前端契约", () => {
  it("使用稳定指纹识别事项变化，并使用每日评估缓存键", () => {
    const fingerprint = NotepadAiUi.__test.fingerprint;
    const a = [{ id: "1", title: "复诊", done: false, tags: [] }];
    const b = [{ id: "1", title: "复诊", done: true, tags: [] }];
    expect(fingerprint(a)).not.toBe(fingerprint(b));
    expect(fingerprint(a)).toBe(fingerprint([...a]));
    expect(NotepadAiUi.__test.DAILY_CACHE_KEY).toContain("assessment");
    expect(typeof NotepadAiUi.__test.loadCache).toBe("function");
  });
});
