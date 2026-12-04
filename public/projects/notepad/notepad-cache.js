(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NotepadCache = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CACHE_KEY = "career-ops-notepad-state-cache-v1";
  const CACHE_VERSION = 1;

  function memoryStorage() {
    const map = new Map();
    return {
      getItem(key) { return map.has(key) ? map.get(key) : null; },
      setItem(key, value) { map.set(key, String(value)); },
      removeItem(key) { map.delete(key); },
      clear() { map.clear(); },
    };
  }

  function isStorageAvailable(storage) {
    if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
      return false;
    }
    try {
      const probeKey = "__notepad_cache_probe__";
      storage.setItem(probeKey, "1");
      storage.removeItem(probeKey);
      return true;
    } catch {
      return false;
    }
  }

  function sanitizeItem(raw, index) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const title = String(raw.title || "").trim();
    const id = String(raw.id || `cached-${index}`).trim();
    if (!title && !String(raw.detail || "").trim()) return null;
    return {
      id,
      title: title || "未命名事项",
      brief: String(raw.brief || ""),
      detail: String(raw.detail || ""),
      due: String(raw.due || ""),
      done: Boolean(raw.done),
      done_at: String(raw.done_at || ""),
      created: String(raw.created || ""),
      source: String(raw.source || "cache"),
      kind: raw.kind === "note" ? "note" : "todo",
      tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
      bucket: raw.bucket === "waiting" ? "waiting" : "now",
    };
  }

  function readCache(storage) {
    if (!isStorageAvailable(storage)) {
      return { ok: false, available: false, exists: false, corrupted: false, items: [], savedAt: "" };
    }
    let raw = null;
    try {
      raw = storage.getItem(CACHE_KEY);
    } catch {
      return { ok: false, available: false, exists: false, corrupted: false, items: [], savedAt: "" };
    }
    if (!raw) {
      return { ok: false, available: true, exists: false, corrupted: false, items: [], savedAt: "" };
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, available: true, exists: true, corrupted: true, reason: "invalid-json", items: [], savedAt: "" };
    }

    const envelope = Array.isArray(parsed)
      ? { version: CACHE_VERSION, items: parsed, savedAt: "" }
      : parsed;
    if (!envelope || envelope.version !== CACHE_VERSION || !Array.isArray(envelope.items)) {
      return { ok: false, available: true, exists: true, corrupted: true, reason: "version-or-shape", items: [], savedAt: "" };
    }

    const items = envelope.items.map(sanitizeItem).filter(Boolean);
    if (envelope.items.length > 0 && items.length === 0) {
      return { ok: false, available: true, exists: true, corrupted: true, reason: "invalid-items", items: [], savedAt: "" };
    }
    return {
      ok: true,
      available: true,
      exists: true,
      corrupted: false,
      items,
      savedAt: String(envelope.savedAt || envelope.cachedAt || ""),
      board: envelope.board === "note" ? "note" : "todo",
      filter: ["all", "now", "waiting", "done"].includes(envelope.filter) ? envelope.filter : "all",
    };
  }

  function writeCache(storage, payload) {
    if (!isStorageAvailable(storage)) return false;
    const items = Array.isArray(payload?.items) ? payload.items : [];
    const envelope = {
      version: CACHE_VERSION,
      savedAt: payload?.savedAt || new Date().toISOString(),
      board: payload?.board === "note" ? "note" : "todo",
      filter: ["all", "now", "waiting", "done"].includes(payload?.filter) ? payload.filter : "all",
      items,
    };
    try {
      storage.setItem(CACHE_KEY, JSON.stringify(envelope));
      return true;
    } catch {
      return false;
    }
  }

  function createRequestGuard() {
    let latestId = 0;
    return {
      next() {
        latestId += 1;
        return latestId;
      },
      isLatest(id) {
        return id === latestId;
      },
      get latest() {
        return latestId;
      },
    };
  }

  function isMutationRace(startMutationSeq, currentMutationSeq) {
    return Number(startMutationSeq || 0) !== Number(currentMutationSeq || 0);
  }

  function formatCachedAt(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return "本机缓存";
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  return {
    CACHE_KEY,
    CACHE_VERSION,
    memoryStorage,
    isStorageAvailable,
    sanitizeItem,
    readCache,
    writeCache,
    createRequestGuard,
    isMutationRace,
    formatCachedAt,
  };
});
