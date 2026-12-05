(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NotepadAiUi = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DAILY_CACHE_KEY = "career-command-notepad-assessments-v2";
  const CACHE_VERSION = 2;

  let app = null;
  let mounted = false;
  const inflight = { todo: null, note: null };
  const requestSeq = { todo: 0, note: 0 };
  const debounceTimers = { todo: null, note: null };
  let activeBoard = "todo";

  function $(selector) { return app.$(selector); }
  function esc(value) { return app.esc(value); }

  function todayKey() {
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
  }

  function emptyCache() {
    return { version: CACHE_VERSION, date: todayKey(), boards: {} };
  }

  function loadCache() {
    try {
      const raw = window.localStorage.getItem(DAILY_CACHE_KEY);
      if (!raw) return emptyCache();
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== CACHE_VERSION || parsed.date !== todayKey() || !parsed.boards) {
        return emptyCache();
      }
      return parsed;
    } catch (_error) {
      return emptyCache();
    }
  }

  let cache = loadCache();

  function saveCache() {
    try {
      cache.date = todayKey();
      window.localStorage.setItem(DAILY_CACHE_KEY, JSON.stringify(cache));
    } catch (_error) {
      // 评估缓存不可用不能影响记事本主流程；本次会话仍可自动请求和展示。
    }
  }

  function boardOf(board) {
    return board === "note" ? "note" : "todo";
  }

  function boardItems(board) {
    const b = boardOf(board);
    return app.state.items.filter(item => b === "note" ? item.kind === "note" : item.kind !== "note");
  }

  function fingerprint(items) {
    return JSON.stringify((items || []).map(item => [
      item.id, item.title, item.brief, item.detail, item.due,
      item.done, item.bucket, item.tags, item.updatedAt || "",
    ]));
  }

  function boardTitle(board) {
    return boardOf(board) === "note" ? "记录区域 AI 评估" : "待办区域 AI 评估";
  }

  function formatTime(value) {
    const date = value ? new Date(value) : new Date();
    if (!Number.isFinite(date.getTime())) return "刚刚";
    return date.toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  function panel() {
    return $("#boardAssessment");
  }

  function shell(board, bodyHtml, extraClass) {
    return '<div class="assessment-head">'
      + "<div><strong>" + esc(boardTitle(board)) + "</strong>"
      + '<span class="meta">每日自动更新 · 只读分析，不会新增、修改或删除事项</span></div>'
      + '<button type="button" class="assessment-close" data-act="refresh-assessment" aria-label="重新生成区域评估" title="重新生成">↻</button>'
      + "</div>"
      + '<div class="assessment-body ' + (extraClass || "") + '">' + bodyHtml + "</div>";
  }

  function renderLoading(board) {
    const el = panel();
    if (!el || activeBoard !== board) return;
    el.classList.remove("hidden", "stale");
    el.innerHTML = shell(board, '<p class="assessment-loading">正在根据当前事项自动生成评估…</p>');
  }

  function renderEmpty(board) {
    const el = panel();
    if (!el || activeBoard !== board) return;
    el.classList.remove("hidden", "stale");
    const label = board === "note" ? "记录" : "待办";
    el.innerHTML = shell(board, '<div class="draft-notice">当前' + esc(label) + "区域暂无事项；新增或语音保存后会自动评估。</div>");
  }

  function renderError(board, message, previous) {
    const el = panel();
    if (!el || activeBoard !== board) return;
    if (previous && previous.result) {
      renderResult(board, previous.result, previous.generatedAt, true);
      const banner = document.createElement("div");
      banner.className = "draft-error";
      banner.setAttribute("role", "alert");
      banner.style.marginTop = "10px";
      banner.textContent = "自动刷新失败：" + (message || "请稍后重试") + "；下方保留最近一次只读评估。";
      el.insertBefore(banner, el.firstChild);
      return;
    }
    el.classList.remove("hidden");
    el.innerHTML = shell(board,
      '<div class="draft-error" role="alert">评估暂不可用：' + esc(message || "请稍后重试") + "。记事本浏览、新增和编辑不受影响。</div>"
      + '<div class="assessment-actions"><button type="button" class="btn tiny primary" data-act="refresh-assessment">重试</button></div>');
  }

  function listHtml(title, values, ordered) {
    if (!values || !values.length) return "";
    const tag = ordered ? "ol" : "ul";
    return '<section class="assessment-section"><h4>' + esc(title) + "</h4><" + tag + ">"
      + values.slice(0, ordered ? 3 : 4).map(value => "<li>" + esc(value) + "</li>").join("")
      + "</" + tag + "></section>";
  }

  function renderResult(board, result, generatedAt, stale) {
    const el = panel();
    if (!el || activeBoard !== board) return;
    el.classList.remove("hidden");
    el.classList.toggle("stale", Boolean(stale));
    const body = '<section class="assessment-section"><h4>简短总结</h4><p>' + esc(result.summary || "") + "</p></section>"
      + listHtml("重点关注", result.highlights || [], false)
      + listHtml("建议怎么做（最多三条）", (result.suggestions || []).slice(0, 3), true)
      + '<div class="assessment-foot"><span class="assessment-badge">AI 建议，供参考</span>'
      + "<span>数据范围：" + (result.count ?? boardItems(board).length) + " 条 · 生成时间：" + esc(formatTime(generatedAt)) + "</span></div>"
      + (stale ? '<div class="assessment-stale">事项已变化，正在自动刷新；旧结论仅供参考。</div>' : "");
    el.innerHTML = shell(board, body);
  }

  function renderActive() {
    const board = boardOf(app.state.board || activeBoard);
    activeBoard = board;
    const entry = cache.boards[board];
    if (inflight[board]) renderLoading(board);
    else if (!boardItems(board).length) renderEmpty(board);
    else if (entry && entry.status === "success") renderResult(board, entry.result, entry.generatedAt, false);
    else if (entry && entry.status === "error") renderError(board, entry.error, entry.previous);
    else panel()?.classList.add("hidden");
  }

  async function ensureBoard(board, options = {}) {
    const b = boardOf(board);
    const background = options.background === true;
    if (!background) activeBoard = b;
    const items = boardItems(b);
    const fp = fingerprint(items);
    const cached = cache.boards[b];

    if (!items.length) {
      cache.boards[b] = { status: "empty", fingerprint: fp, date: todayKey() };
      saveCache();
      renderEmpty(b);
      return null;
    }

    if (!options.force && cached && cached.status === "success" && cached.fingerprint === fp && cached.date === todayKey()) {
      renderResult(b, cached.result, cached.generatedAt, false);
      return cached.result;
    }

    if (inflight[b]) return inflight[b];
    const seq = ++requestSeq[b];
    inflight[b] = (async () => {
      renderLoading(b);
      try {
        const result = await app.api("POST", "/api/ai/assessment", { scope: "board", board: b, items });
        if (seq !== requestSeq[b]) return result;
        cache.boards[b] = {
          status: "success",
          fingerprint: fp,
          result,
          generatedAt: new Date().toISOString(),
          date: todayKey(),
        };
        saveCache();
        renderResult(b, result, cache.boards[b].generatedAt, false);
        return result;
      } catch (error) {
        if (seq === requestSeq[b]) {
          const message = error && error.message ? error.message : "评估请求失败";
          const previous = cached && cached.status === "success" ? cached : null;
          cache.boards[b] = previous
            ? { ...previous, status: "success", date: todayKey() }
            : { status: "error", fingerprint: fp, error: message, date: todayKey() };
          saveCache();
          renderError(b, message, previous);
        }
        return null;
      } finally {
        inflight[b] = null;
      }
    })();

    return inflight[b];
  }

  function schedule(board, delay = 1000) {
    const b = boardOf(board || app.state.board || activeBoard);
    if (debounceTimers[b]) clearTimeout(debounceTimers[b]);
    debounceTimers[b] = setTimeout(() => {
      debounceTimers[b] = null;
      void ensureBoard(b);
    }, delay);
  }

  function onBoardChange(board) {
    activeBoard = boardOf(board);
    renderActive();
    void ensureBoard(activeBoard);
  }

  function onServerData() {
    const current = boardOf(app.state.board || activeBoard);
    activeBoard = current;
    renderActive();
    void ensureBoard(current);
    const other = current === "todo" ? "note" : "todo";
    setTimeout(() => { void ensureBoard(other, { background: true }); }, 1800);
  }

  function bindPanel() {
    const el = panel();
    if (!el || el.dataset.bound === "1") return;
    el.dataset.bound = "1";
    el.addEventListener("click", event => {
      const button = event.target.closest('[data-act="refresh-assessment"]');
      if (!button) return;
      event.preventDefault();
      void ensureBoard(activeBoard, { force: true });
    });
  }

  function mount(host) {
    app = host;
    activeBoard = boardOf(app.state.board);
    bindPanel();
    mounted = true;
    renderActive();
  }

  return {
    mount,
    schedule,
    onBoardChange,
    onServerData,
    ensureBoard,
    refresh: board => ensureBoard(board, { force: true }),
    __test: {
      DAILY_CACHE_KEY,
      loadCache,
      fingerprint,
      boardItems,
    },
  };
});
