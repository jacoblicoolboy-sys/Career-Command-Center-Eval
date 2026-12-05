/**
 * 记事本最近成功数据缓存（R2）。
 *
 * 这个文件由 public/projects/notepad/index.html 以普通 script 加载，同时可在
 * Node 测试里用 vm 执行，避免把缓存边界只写在浏览器里无法回归。
 *
 * 原则：
 * - 只有请求成功后才写缓存；
 * - 缓存带版本号，损坏 / 版本不兼容 / 存储不可用都返回明确状态；
 * - 不做离线编辑，不把缓存当成新的写入队列。
 */
(function (root) {
  'use strict';

  var CACHE_VERSION = 1;
  var DEFAULT_KEY = 'career-ops-notepad-cache-v1';
  var EVAL_CACHE_KEY = 'career-ops-notepad-eval-cache-v1';
  var BOARDS = ['todo', 'note'];
  var FILTERS = ['all', 'now', 'waiting', 'done'];

  function text(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max || 4000);
  }

  function sanitizeItem(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var id = text(raw.id, 100);
    var title = text(raw.title, 120);
    if (!id || !title) return null;
    var item = {};
    for (var key in raw) {
      if (Object.prototype.hasOwnProperty.call(raw, key)) item[key] = raw[key];
    }
    item.id = id;
    item.title = title;
    item.brief = text(raw.brief, 120);
    item.detail = text(raw.detail, 3000);
    item.due = text(raw.due, 40);
    item.done = raw.done === true;
    item.done_at = text(raw.done_at, 40);
    item.created = text(raw.created, 40);
    item.source = text(raw.source, 20) || 'manual';
    item.kind = raw.kind === 'note' ? 'note' : 'todo';
    item.tags = Array.isArray(raw.tags)
      ? raw.tags.filter(function (tag) { return typeof tag === 'string'; }).slice(0, 20)
      : [];
    if (typeof raw.bucket === 'string') item.bucket = raw.bucket;
    return item;
  }

  function sanitizeConfig(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return {
      has_key: raw.has_key === true,
      base_url: text(raw.base_url, 300),
      model: text(raw.model, 200),
      stt_provider: raw.stt_provider === 'funasr-local' ? 'funasr-local' : 'siliconflow',
      stt_model: text(raw.stt_model, 200),
      stt_base_url: text(raw.stt_base_url, 300),
      has_stt_key: raw.has_stt_key === true,
      has_stt_local_token: raw.has_stt_local_token === true,
      api_key_masked: text(raw.api_key_masked, 80),
      ai_enabled: raw.ai_enabled !== false,
      stt_auto_send: raw.stt_auto_send === true
    };
  }


  /** 每日评估缓存：按 board:filter 存结果、日期和事项指纹。 */
  function createEvalCache(options) {
    options = options || {};
    var storage = options.storage || null;
    var key = options.key || EVAL_CACHE_KEY;
    var now = options.now || function () { return new Date().toISOString(); };

    function unavailable(message) {
      return { available: false, entries: {}, error: message || '当前浏览器不可用本地存储，无法缓存自动评估。' };
    }

    function read() {
      if (!storage) return unavailable();
      var raw;
      try { raw = storage.getItem(key); } catch (err) { return unavailable('读取自动评估缓存失败，将重新生成。'); }
      if (raw === null || String(raw).trim() === '') return { available: true, entries: {}, error: '' };
      var parsed;
      try { parsed = JSON.parse(raw); } catch (err) {
        return { available: true, entries: {}, error: '自动评估缓存已损坏，将重新生成。' };
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.entries || typeof parsed.entries !== 'object') {
        return { available: true, entries: {}, error: '自动评估缓存结构不符合预期，将重新生成。' };
      }
      if (parsed.version !== CACHE_VERSION) {
        return { available: true, entries: {}, error: '自动评估缓存版本不兼容，将重新生成。' };
      }
      var entries = {};
      var dropped = 0;
      for (var name in parsed.entries) {
        if (!Object.prototype.hasOwnProperty.call(parsed.entries, name)) continue;
        var entry = parsed.entries[name];
        if (!entry || typeof entry !== 'object' || typeof entry.date !== 'string' || typeof entry.signature !== 'string' || !entry.result || typeof entry.result !== 'object') {
          dropped += 1;
          continue;
        }
        entries[name] = entry;
      }
      return {
        available: true,
        entries: entries,
        error: dropped ? '已忽略 ' + dropped + ' 条损坏的自动评估缓存。' : ''
      };
    }

    function write(entries) {
      if (!storage) return { ok: false, error: '当前浏览器不可用本地存储，自动评估不会缓存。' };
      try {
        storage.setItem(key, JSON.stringify({
          version: CACHE_VERSION,
          savedAt: now(),
          entries: entries && typeof entries === 'object' ? entries : {}
        }));
        return { ok: true, error: '' };
      } catch (err) {
        return { ok: false, error: '写入自动评估缓存失败，本次结果仍会展示。' };
      }
    }

    return { read: read, write: write, key: key };
  }

  function createCache(options) {
    options = options || {};
    var storage = options.storage || null;
    var key = options.key || DEFAULT_KEY;
    var now = options.now || function () { return new Date().toISOString(); };

    function unavailable(message) {
      return {
        status: 'unavailable',
        available: false,
        items: [],
        savedAt: '',
        board: 'todo',
        filter: 'all',
        config: {},
        dropped: 0,
        error: message || '当前浏览器不可用本地存储，无法读取缓存。'
      };
    }

    function read() {
      if (!storage) return unavailable();
      var raw;
      try {
        raw = storage.getItem(key);
      } catch (err) {
        return unavailable('读取本地缓存失败，已回退到现有加载流程。');
      }
      if (raw === null || String(raw).trim() === '') {
        return { status: 'empty', available: true, items: [], savedAt: '', board: 'todo', filter: 'all', config: {}, dropped: 0, error: '' };
      }
      var parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        return { status: 'corrupt', available: true, items: [], savedAt: '', board: 'todo', filter: 'all', config: {}, dropped: 0, error: '本地缓存 JSON 已损坏，已忽略；正在从服务端重新加载。' };
      }
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
        return { status: 'corrupt', available: true, items: [], savedAt: '', board: 'todo', filter: 'all', config: {}, dropped: 0, error: '本地缓存结构不符合预期，已忽略；正在从服务端重新加载。' };
      }
      if (parsed.version !== CACHE_VERSION) {
        return { status: 'version-mismatch', available: true, items: [], savedAt: '', board: 'todo', filter: 'all', config: {}, dropped: 0, error: '本地缓存版本不兼容，已忽略旧缓存；正在从服务端重新加载。' };
      }
      var items = [];
      var dropped = 0;
      for (var i = 0; i < parsed.items.length; i++) {
        var item = sanitizeItem(parsed.items[i]);
        if (item) items.push(item);
        else dropped += 1;
      }
      return {
        status: 'ok',
        available: true,
        items: items,
        savedAt: typeof parsed.savedAt === 'string' && !Number.isNaN(Date.parse(parsed.savedAt)) ? parsed.savedAt : '',
        board: BOARDS.indexOf(parsed.board) >= 0 ? parsed.board : 'todo',
        filter: FILTERS.indexOf(parsed.filter) >= 0 ? parsed.filter : 'all',
        config: sanitizeConfig(parsed.config),
        dropped: dropped,
        error: dropped ? '已忽略 ' + dropped + ' 条损坏的缓存记录，其余内容可继续使用。' : ''
      };
    }

    function write(payload) {
      if (!storage) return { ok: false, error: '当前浏览器不可用本地存储，缓存未写入。' };
      payload = payload || {};
      try {
        storage.setItem(key, JSON.stringify({
          version: CACHE_VERSION,
          savedAt: now(),
          items: Array.isArray(payload.items) ? payload.items : [],
          board: BOARDS.indexOf(payload.board) >= 0 ? payload.board : 'todo',
          filter: FILTERS.indexOf(payload.filter) >= 0 ? payload.filter : 'all',
          config: sanitizeConfig(payload.config)
        }));
        return { ok: true, error: '' };
      } catch (err) {
        return { ok: false, error: '写入本地缓存失败；本次内容仍可正常使用，只是下次进入不能先展示缓存。' };
      }
    }

    return { read: read, write: write, key: key, version: CACHE_VERSION };
  }

  /** 只让最后一次请求落地，旧请求返回后不能覆盖新数据。 */
  function createRequestGate() {
    var current = 0;
    return {
      begin: function () { current += 1; return current; },
      isCurrent: function (id) { return id === current; },
      invalidate: function () { current += 1; }
    };
  }

  root.NotepadCache = {
    CACHE_VERSION: CACHE_VERSION,
    DEFAULT_KEY: DEFAULT_KEY,
    EVAL_CACHE_KEY: EVAL_CACHE_KEY,
    sanitizeItem: sanitizeItem,
    createCache: createCache,
    createEvalCache: createEvalCache,
    createRequestGate: createRequestGate
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
