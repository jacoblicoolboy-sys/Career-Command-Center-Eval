(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NotepadCache = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const STORAGE_KEY = "career-command-notepad-cache-v2";
  const CACHE_VERSION = 2;

  function getStorage(candidate) {
    if (candidate !== undefined) return candidate;
    try {
      if (typeof window === "undefined" || !window.localStorage) return null;
      const probe = "__notepad_cache_probe__";
      window.localStorage.setItem(probe, "1");
      window.localStorage.removeItem(probe);
      return window.localStorage;
    } catch (_error) {
      return null;
    }
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function sanitizeItems(rawItems) {
    if (!Array.isArray(rawItems)) return null;
    return rawItems.slice(0, 2000).map((raw, index) => {
      if (!isRecord(raw)) return { invalid: true };
      const id = String(raw.id ?? `cached-${index}`).slice(0, 160);
      const title = String(raw.title ?? "").trim().slice(0, 120) || "未命名事项";
      return { ...raw, id, title };
    }).filter(item => !item.invalid);
  }

  function readCache(storage) {
    const store = getStorage(storage);
    if (!store) {
      return { ok: false, available: false, reason: "storage-unavailable", data: null, warning: "本地存储不可用，将直接请求最新数据。" };
    }

    let raw = null;
    try {
      raw = store.getItem(STORAGE_KEY);
    } catch (_error) {
      return { ok: false, available: false, reason: "storage-read-failed", data: null, warning: "浏览器阻止读取本地缓存，将直接请求最新数据。" };
    }
    if (!raw) return { ok: false, available: true, reason: "empty", data: null, warning: "" };

    let envelope;
    try {
      envelope = JSON.parse(raw);
    } catch (_error) {
      removeCache(store);
      return { ok: false, available: true, reason: "corrupt-json", data: null, warning: "本地缓存已损坏，已忽略并等待最新数据。" };
    }

    if (!isRecord(envelope) || envelope.version !== CACHE_VERSION || !isRecord(envelope.state)) {
      removeCache(store);
      return { ok: false, available: true, reason: "version-or-shape", data: null, warning: "缓存版本或结构不兼容，已忽略旧缓存。" };
    }

    const items = sanitizeItems(envelope.state.items);
    if (!items || !isRecord(envelope.state.config)) {
      removeCache(store);
      return { ok: false, available: true, reason: "missing-fields", data: null, warning: "缓存缺少必要字段，已忽略不完整缓存。" };
    }

    const cachedAt = typeof envelope.cachedAt === "string" && Number.isFinite(Date.parse(envelope.cachedAt))
      ? envelope.cachedAt
      : null;
    if (!cachedAt) {
      removeCache(store);
      return { ok: false, available: true, reason: "missing-time", data: null, warning: "缓存时间无效，已忽略缓存。" };
    }

    return {
      ok: true,
      available: true,
      reason: "hit",
      warning: "",
      cachedAt,
      data: {
        ...envelope.state,
        items,
        config: envelope.state.config,
      },
    };
  }

  function writeCache(state, storage) {
    const store = getStorage(storage);
    if (!store || !isRecord(state) || !Array.isArray(state.items) || !isRecord(state.config)) {
      return { ok: false, reason: !store ? "storage-unavailable" : "invalid-state" };
    }
    const envelope = {
      version: CACHE_VERSION,
      cachedAt: new Date().toISOString(),
      state: {
        items: state.items,
        config: state.config,
        server_time: state.server_time || null,
      },
    };
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(envelope));
      return { ok: true, cachedAt: envelope.cachedAt };
    } catch (_error) {
      return { ok: false, reason: "write-failed" };
    }
  }

  function removeCache(storage) {
    const store = getStorage(storage);
    if (!store) return false;
    try {
      store.removeItem(STORAGE_KEY);
      return true;
    } catch (_error) {
      return false;
    }
  }

  function createRequestCoordinator() {
    let latestId = 0;
    const controllers = new Set();
    return {
      begin(controller) {
        latestId += 1;
        const id = latestId;
        if (controller) {
          controllers.add(controller);
          controller.signal.addEventListener("abort", () => controllers.delete(controller), { once: true });
        }
        return id;
      },
      isLatest(id) {
        return id === latestId;
      },
      get latestId() {
        return latestId;
      },
      abortPrevious(keepId) {
        for (const controller of controllers) {
          if (controller.__requestId !== keepId) controller.abort();
        }
      },
      reset() {
        for (const controller of controllers) controller.abort();
        controllers.clear();
        latestId = 0;
      },
    };
  }

  function formatCacheTime(value, now = new Date()) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "最近成功时间未知";
    const sameDay = date.toDateString() === now.toDateString();
    const pad = n => String(n).padStart(2, "0");
    const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    return sameDay ? `今天 ${time}` : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`;
  }

  return {
    STORAGE_KEY,
    CACHE_VERSION,
    getStorage,
    readCache,
    writeCache,
    removeCache,
    createRequestCoordinator,
    formatCacheTime,
    sanitizeItems,
  };
});
