export const NOTEPAD_CACHE_KEY = 'career-ops-notepad-success-v1';
export const NOTEPAD_ASSESSMENT_CACHE_KEY = 'career-ops-notepad-assessment-v1';

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

function string(value, max = 5000) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function normalizeItem(value) {
  if (!record(value)) return null;
  var id = string(value.id, 100).trim();
  var title = string(value.title, 60).trim();
  if (!id || !title) return null;
  return {
    id: id,
    title: title,
    brief: string(value.brief, 120),
    detail: string(value.detail, 3000),
    due: string(value.due, 30),
    done: value.done === true,
    done_at: string(value.done_at, 30),
    created: string(value.created, 30),
    source: string(value.source, 20) || 'manual',
    kind: value.kind === 'note' ? 'note' : 'todo',
    tags: Array.isArray(value.tags) ? value.tags.filter(function (tag) { return typeof tag === 'string'; }).slice(0, 10) : [],
    bucket: value.bucket === 'waiting' ? 'waiting' : 'now',
    client_token: string(value.client_token, 100) || undefined,
    request_id: string(value.request_id, 100) || undefined
  };
}

export function readNotepadCache(storage, key = NOTEPAD_CACHE_KEY) {
  if (!storage) return { status: 'unavailable', items: [], config: {}, savedAt: '', error: '浏览器存储不可用，将直接加载最新数据。' };
  var raw;
  try { raw = storage.getItem(key); } catch (error) {
    return { status: 'unavailable', items: [], config: {}, savedAt: '', error: '读取本地缓存失败，将直接加载最新数据。' };
  }
  if (!raw) return { status: 'missing', items: [], config: {}, savedAt: '', error: '' };
  try {
    var parsed = JSON.parse(raw);
    if (!record(parsed) || !Array.isArray(parsed.items)) return { status: 'corrupt', items: [], config: {}, savedAt: '', error: '本地缓存结构损坏，已忽略并重新加载。' };
    if (parsed.version !== 1) return { status: 'incompatible', items: [], config: {}, savedAt: '', error: '本地缓存版本不兼容，已忽略并重新加载。' };
    var items = parsed.items.map(normalizeItem).filter(Boolean);
    var savedAt = string(parsed.savedAt, 40);
    if (!savedAt || Number.isNaN(Date.parse(savedAt))) return { status: 'corrupt', items: [], config: {}, savedAt: '', error: '本地缓存时间无效，已忽略并重新加载。' };
    return { status: 'ok', items: items, config: record(parsed.config) ? parsed.config : {}, savedAt: savedAt, error: items.length === parsed.items.length ? '' : '部分损坏缓存记录已忽略。' };
  } catch (error) {
    return { status: 'corrupt', items: [], config: {}, savedAt: '', error: '本地缓存无法解析，已忽略并重新加载。' };
  }
}

export function writeNotepadCache(storage, items, config, savedAt = new Date().toISOString(), key = NOTEPAD_CACHE_KEY) {
  if (!storage) return { ok: false, error: '浏览器存储不可用，本次数据未缓存。' };
  var normalized = Array.isArray(items) ? items.map(normalizeItem).filter(Boolean) : [];
  try {
    storage.setItem(key, JSON.stringify({ version: 1, savedAt: savedAt, items: normalized, config: record(config) ? config : {} }));
    return { ok: true, error: '' };
  } catch (error) {
    return { ok: false, error: '本地缓存写入失败，不影响记事本正常使用。' };
  }
}

function validAssessment(value) {
  if (!record(value)) return null;
  var summary = string(value.summary, 300).trim();
  var focus = string(value.focus, 300).trim();
  var advice = Array.isArray(value.advice) ? value.advice.slice(0, 3).map(function (item) { return string(item, 120).trim(); }).filter(Boolean) : [];
  if (!summary || !focus || !advice.length || !string(value.generated_at)) return null;
  return { summary: summary, focus: focus, advice: advice, generated_at: string(value.generated_at, 40), count: Number(value.count) || 0, readonly: true };
}

export function readDailyAssessment(storage, board, fingerprint, day, key = NOTEPAD_ASSESSMENT_CACHE_KEY) {
  if (!storage) return { hit: false, result: null, error: '浏览器存储不可用，将请求最新评估。' };
  try {
    var raw = storage.getItem(key);
    if (!raw) return { hit: false, result: null, error: '' };
    var parsed = JSON.parse(raw);
    if (!record(parsed) || parsed.version !== 1 || parsed.date !== day || !record(parsed.boards)) return { hit: false, result: null, error: '' };
    var entry = parsed.boards[board];
    if (!record(entry) || entry.fingerprint !== fingerprint) return { hit: false, result: null, error: '' };
    var result = validAssessment(entry.result);
    return result ? { hit: true, result: result, error: '' } : { hit: false, result: null, error: '当日评估缓存已损坏，将重新生成。' };
  } catch (error) {
    return { hit: false, result: null, error: '当日评估缓存不可用，将重新生成。' };
  }
}

export function writeDailyAssessment(storage, board, fingerprint, result, day, key = NOTEPAD_ASSESSMENT_CACHE_KEY) {
  if (!storage) return { ok: false, error: '浏览器存储不可用，本次评估未缓存。' };
  var valid = validAssessment(result);
  if (!valid) return { ok: false, error: '评估结果结构无效，未写入缓存。' };
  var envelope = { version: 1, date: day, boards: {} };
  try {
    var raw = storage.getItem(key);
    if (raw) {
      var parsed = JSON.parse(raw);
      if (record(parsed) && parsed.version === 1 && parsed.date === day && record(parsed.boards)) envelope.boards = parsed.boards;
    }
    envelope.boards[board] = { fingerprint: fingerprint, result: valid };
    storage.setItem(key, JSON.stringify(envelope));
    return { ok: true, error: '' };
  } catch (error) {
    return { ok: false, error: '当日评估缓存写入失败，不影响使用。' };
  }
}

export function createRequestCoordinator() {
  var request = 0;
  var revision = 0;
  return {
    begin: function () { request += 1; return { request: request, revision: revision }; },
    mutate: function () { revision += 1; request += 1; },
    accepts: function (token) { return !!token && token.request === request && token.revision === revision; },
    isCurrent: function (token) { return !!token && token.request === request; }
  };
}

export function createHoldGate(options) {
  var threshold = options.thresholdMs || 350;
  var tolerance = options.moveTolerance || 12;
  var active = false;
  var started = false;
  var cancelled = false;
  var pointerId = null;
  var startX = 0;
  var startY = 0;
  var timer = null;
  function clear() { if (timer !== null) clearTimeout(timer); timer = null; }
  function reset() { clear(); active = false; started = false; cancelled = false; pointerId = null; }
  return {
    begin: function (id, x, y) {
      if (active) return false;
      active = true;
      started = false;
      cancelled = false;
      pointerId = id;
      startX = Number(x) || 0;
      startY = Number(y) || 0;
      options.onPending?.();
      timer = setTimeout(function () {
        if (!active) return;
        timer = null;
        started = true;
        options.onStart?.();
      }, threshold);
      return true;
    },
    move: function (id, x, y, inside) {
      if (!active || id !== pointerId) return;
      var currentX = Number(x) || 0;
      var currentY = Number(y) || 0;
      if (!started && Math.hypot(currentX - startX, currentY - startY) > tolerance) {
        this.cancel(id);
        return;
      }
      if (!started) return;
      var next = inside === false || currentY - startY < -56;
      if (next !== cancelled) { cancelled = next; options.onCancelChange?.(cancelled); }
    },
    end: function (id) {
      if (!active || id !== pointerId) return false;
      var wasStarted = started;
      var wasCancelled = cancelled;
      reset();
      options.onFinish?.(wasStarted, wasCancelled);
      return true;
    },
    cancel: function (id) {
      if (!active || (id !== undefined && id !== pointerId)) return false;
      var wasStarted = started;
      reset();
      options.onFinish?.(wasStarted, true);
      return true;
    },
    state: function () { return { active: active, started: started, cancelled: cancelled, pointerId: pointerId }; }
  };
}

export function fingerprintItems(items) {
  return JSON.stringify((Array.isArray(items) ? items : []).map(function (item) {
    return [item.id, item.title, item.brief, item.detail, item.due, item.done, item.done_at, item.kind, item.bucket, (Array.isArray(item.tags) ? item.tags : []).join(',')];
  }).sort(function (left, right) { return String(left[0]).localeCompare(String(right[0])); }));
}
