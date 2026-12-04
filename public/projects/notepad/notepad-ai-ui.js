(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (typeof window !== "undefined" ? window : globalThis).NotepadAiUi = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  let app = null;
  let mounted = false;

  const assessmentState = {
    overview: { seq: 0, signature: "", result: null },
    board: { seq: 0, signature: "", result: null },
  };

  const draftState = {
    open: false,
    kind: "todo",
    drafts: [],
    sourceText: "",
    submitting: false,
    seq: 0,
    notice: "",
  };

  function $(selector) { return app.$(selector); }
  function $$(selector) { return app.$$(selector); }
  function esc(value) { return app.esc(value); }

  function boardScopedItems() {
    return app.state.board === "note"
      ? app.state.items.filter(item => item.kind === "note")
      : app.state.items.filter(item => item.kind !== "note");
  }

  function assessmentSignature(items) {
    return JSON.stringify((items || []).map(item => [
      item.id, item.title, item.brief, item.detail, item.due, item.done, item.bucket, item.tags,
    ]));
  }

  function assessmentListHtml(title, values, ordered) {
    if (!values || !values.length) return "";
    const tag = ordered ? "ol" : "ul";
    return '<section class="assessment-section"><h4>' + esc(title) + "</h4><" + tag + ">"
      + values.map(value => "<li>" + esc(value) + "</li>").join("")
      + "</" + tag + "></section>";
  }

  function renderAssessmentResult(container, key, result, label, count) {
    const generated = result.generatedAt ? new Date(result.generatedAt) : new Date();
    const time = Number.isFinite(generated.getTime())
      ? generated.toLocaleString("zh-CN", { hour12: false })
      : "刚刚";
    container.classList.remove("hidden", "stale");
    container.innerHTML =
      '<div class="assessment-head"><div><strong>' + esc(label) + "</strong>"
      + '<span class="meta"><span class="assessment-badge">AI 建议，供参考</span> '
      + "数据范围：" + count + " 条已有事项 · 生成时间：" + esc(time) + "</span></div>"
      + '<button type="button" class="assessment-close" data-act="close-assessment" aria-label="关闭评估">×</button></div>'
      + '<section class="assessment-section"><h4>简短总结</h4><p>' + esc(result.summary || "") + "</p></section>"
      + assessmentListHtml("重点关注", result.highlights || [], false)
      + assessmentListHtml("建议怎么做（最多三条）", (result.suggestions || []).slice(0, 3), true)
      + '<div class="assessment-stale" data-testid="assessment-stale">生成后事项已变化，旧结论仅供参考，建议重新生成。</div>'
      + '<div class="assessment-actions"><button type="button" class="btn tiny" data-act="retry-assessment">重新生成</button>'
      + '<button type="button" class="btn tiny ghost" data-act="close-assessment">关闭</button></div>';

    container.querySelector('[data-act="retry-assessment"]').addEventListener("click", () => requestAssessment(key));
    container.querySelector('[data-act="close-assessment"]').addEventListener("click", () => container.classList.add("hidden"));
  }

  function renderAssessmentError(container, key, message) {
    const previous = assessmentState[key].result;
    if (previous) {
      renderAssessmentResult(
        container,
        key,
        previous,
        assessmentState[key].lastLabel || "已有评估",
        assessmentState[key].lastCount || 0,
      );
      const banner = document.createElement("div");
      banner.className = "draft-error";
      banner.setAttribute("role", "alert");
      banner.style.marginTop = "10px";
      banner.textContent = "重新生成失败：" + (message || "请稍后重试。") + " 下方保留上一次只读结果。";
      container.insertBefore(banner, container.firstChild);
      return;
    }
    container.classList.remove("hidden");
    container.classList.remove("stale");
    container.innerHTML =
      '<div class="assessment-head"><div><strong>AI 评估暂不可用</strong>'
      + '<span class="meta">原事项未被修改，也不会写入评估结论。</span></div>'
      + '<button type="button" class="assessment-close" data-act="close-assessment" aria-label="关闭">×</button></div>'
      + '<div class="draft-error">' + esc(message || "请稍后重试。") + "</div>"
      + '<div class="assessment-actions"><button type="button" class="btn tiny primary" data-act="retry-assessment">重试评估</button>'
      + '<button type="button" class="btn tiny ghost" data-act="close-assessment">关闭</button></div>';
    container.querySelector('[data-act="retry-assessment"]').addEventListener("click", () => requestAssessment(key));
    container.querySelector('[data-act="close-assessment"]').addEventListener("click", () => container.classList.add("hidden"));
  }

  async function requestAssessment(scope) {
    const key = scope === "board" ? "board" : "overview";
    const button = $(key === "board" ? "#btnAssessBoard" : "#btnAssessOverview");
    const container = $(key === "board" ? "#boardAssessment" : "#overviewAssessment");
    const items = key === "board" ? boardScopedItems() : app.state.items;
    const label = key === "board"
      ? (app.state.board === "note" ? "记录区域评估" : "待办区域评估")
      : "记事本总览评估";

    if (!items.length) {
      assessmentState[key].result = null;
      container.classList.remove("hidden", "stale");
      container.innerHTML =
        '<div class="assessment-head"><div><strong>' + esc(label) + "</strong></div>"
        + '<button type="button" class="assessment-close" data-act="close-assessment">×</button></div>'
        + '<div class="draft-notice">当前范围没有已有事项，信息不足，无法生成评估；请先添加待办或记录。</div>';
      container.querySelector('[data-act="close-assessment"]').addEventListener("click", () => container.classList.add("hidden"));
      return;
    }

    const requestSeq = ++assessmentState[key].seq;
    const signature = assessmentSignature(items);
    if (button) button.disabled = true;
    container.classList.remove("hidden", "stale");
    container.innerHTML =
      '<div class="assessment-head"><strong>正在生成' + esc(label) + "…</strong></div>"
      + '<p class="assessment-hint">仅发送当前已有事项用于分析，结果不会自动写回列表。</p>';

    try {
      const result = await app.api("POST", "/api/ai/assessment", {
        scope: key,
        board: app.state.board,
        items,
      });
      if (requestSeq !== assessmentState[key].seq) return;
      assessmentState[key].signature = signature;
      assessmentState[key].result = result;
      assessmentState[key].lastLabel = label;
      assessmentState[key].lastCount = items.length;
      renderAssessmentResult(container, key, result, label, items.length);
    } catch (error) {
      if (requestSeq !== assessmentState[key].seq) return;
      renderAssessmentError(container, key, error && error.message ? error.message : "评估请求失败");
    } finally {
      if (requestSeq === assessmentState[key].seq && button) button.disabled = false;
    }
  }

  function updateAssessmentFreshness() {
    ["overview", "board"].forEach(key => {
      const panel = $(key === "overview" ? "#overviewAssessment" : "#boardAssessment");
      const saved = assessmentState[key];
      if (!panel || !saved.result) return;
      const current = key === "overview" ? app.state.items : boardScopedItems();
      panel.classList.toggle("stale", saved.signature !== assessmentSignature(current));
    });
  }

  function makeClientId(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function fallbackDrafts(text, kind, localTitle) {
    if (kind === "note") {
      return [{
        clientId: makeClientId("local-note"), kind,
        title: localTitle(text), brief: "", detail: text, due: "", tags: [],
      }];
    }
    return [{ clientId: makeClientId("local-todo"), kind, title: "", brief: "", detail: text, due: "", tags: [] }];
  }

  function draftCardHtml(draft, index, kind) {
    const titleLabel = kind === "note" ? "记录标题" : "待办标题";
    return '<article class="draft-item" data-draft-index="' + index + '" data-client-id="' + esc(draft.clientId) + '">'
      + "<h4>草稿 " + (index + 1) + " · " + (kind === "note" ? "记录" : "待办") + "</h4>"
      + '<div class="draft-grid">'
      + '<label class="field full"><span>' + titleLabel + ' *</span><input name="title" maxlength="60" value="' + esc(draft.title || "") + '" data-testid="draft-title"></label>'
      + (kind === "todo" ? '<label class="field"><span>简介</span><input name="brief" maxlength="120" value="' + esc(draft.brief || "") + '" data-testid="draft-brief"></label>' : "")
      + (kind === "todo" ? '<label class="field"><span>时间（可留空）</span><input name="due" type="datetime-local" value="' + esc(draft.due || "") + '" data-testid="draft-due"></label>' : "")
      + '<label class="field full"><span>' + (kind === "note" ? "记录正文（保留原文语义，可编辑）" : "详情") + '</span><textarea name="detail" rows="4" data-testid="draft-detail">' + esc(draft.detail || "") + "</textarea></label>"
      + (kind === "todo" ? '<label class="health-check full"><input type="checkbox" name="healthTag" value="健康" ' + ((draft.tags || []).includes("健康") ? "checked" : "") + ' data-testid="draft-health"><span>健康标签</span></label>' : "")
      + "</div></article>";
  }

  function renderDraftModal(loadingMessage) {
    $("#draftTitle").textContent = draftState.kind === "note" ? "确认 AI 记录草稿" : "确认 AI 待办草稿";
    $("#btnDraftConfirm").disabled = draftState.submitting || Boolean(loadingMessage);
    $("#btnDraftCancel").disabled = draftState.submitting;
    const error = $("#draftError");
    error.classList.add("hidden");
    error.textContent = "";
    const notice = $("#draftNotice");
    if (draftState.notice) {
      notice.textContent = draftState.notice;
      notice.classList.remove("hidden");
    } else {
      notice.classList.add("hidden");
      notice.textContent = "";
    }
    $("#draftList").innerHTML = loadingMessage
      ? '<div class="draft-notice">' + esc(loadingMessage) + "</div>"
      : draftState.drafts.map((draft, index) => draftCardHtml(draft, index, draftState.kind)).join("");
    $("#draftOverlay").classList.remove("hidden");
  }

  function closeDraftModal() {
    if (draftState.submitting) return;
    $("#draftOverlay").classList.add("hidden");
    draftState.open = false;
  }

  async function openStructurePreview() {
    const input = $("#aiInput");
    const text = input.value.trim();
    if (!text) {
      app.toast("先写点什么吧");
      input.focus();
      return;
    }
    if (app.state.draftSubmitting || draftState.submitting) return;

    const kind = app.state.board === "note" ? "note" : "todo";
    const seq = ++draftState.seq;
    draftState.open = true;
    draftState.kind = kind;
    draftState.sourceText = text;
    draftState.drafts = [];
    draftState.notice = "";
    draftState.submitting = false;
    renderDraftModal("正在调用 AI 结构化能力…");

    try {
      const result = await app.api("POST", "/api/ai/structure", { text, kind });
      if (seq !== draftState.seq) return;
      const drafts = Array.isArray(result.drafts) ? result.drafts : [];
      if (!drafts.length) throw new Error("返回草稿为空");
      draftState.drafts = drafts.map((draft, index) => ({
        clientId: String(draft.clientId || makeClientId(kind + "-" + index)),
        kind,
        title: String(draft.title || ""),
        brief: String(draft.brief || ""),
        detail: String(draft.detail || text),
        due: String(draft.due || ""),
        tags: Array.isArray(draft.tags) ? draft.tags.filter(tag => tag === "健康") : [],
      }));
      renderDraftModal();
    } catch (error) {
      if (seq !== draftState.seq) return;
      draftState.drafts = fallbackDrafts(text, kind, app.localRecordTitle);
      draftState.notice = "AI 结构化暂不可用：" + (error && error.message ? error.message : "请求失败")
        + "。原文已保留在输入框和草稿详情中，可手动补全后保存。";
      renderDraftModal();
    }
  }

  function readDraftForm() {
    return $$("#draftList .draft-item").map(card => {
      const value = name => {
        const el = card.querySelector('[name="' + name + '"]');
        return el ? el.value.trim() : "";
      };
      const health = card.querySelector('[name="healthTag"]');
      return {
        clientId: card.dataset.clientId || makeClientId("draft"),
        kind: draftState.kind,
        title: value("title"),
        brief: value("brief"),
        detail: value("detail"),
        due: value("due"),
        tags: health && health.checked ? ["健康"] : [],
      };
    });
  }

  async function confirmDraft() {
    if (draftState.submitting) return;
    const drafts = readDraftForm();
    if (!drafts.length) {
      $("#draftError").textContent = "没有可保存的草稿。";
      $("#draftError").classList.remove("hidden");
      return;
    }
    if (drafts.some(draft => !draft.title)) {
      $("#draftError").textContent = "每条草稿都需要标题；AI 无法确定标题时可手动填写，或取消后保留原文。";
      $("#draftError").classList.remove("hidden");
      return;
    }

    draftState.submitting = true;
    app.state.draftSubmitting = true;
    $("#btnDraftConfirm").disabled = true;
    $("#btnDraftCancel").disabled = true;
    $("#draftError").classList.add("hidden");
    $("#btnDraftConfirm").textContent = "正在保存…";

    let savedIndex = 0;
    const savedItems = [];
    try {
      let savedCount = 0;
      for (const draft of drafts) {
        const response = await app.api("POST", "/api/items", {
          title: draft.title,
          brief: draft.brief,
          detail: draft.detail,
          due: draft.due,
          tags: draft.tags,
          kind: draft.kind,
          source: app.mic.voiceTranscript ? "voice" : "ai",
          client_id: draft.clientId,
        });
        if (response && response.item) {
          savedCount += 1;
          savedItems.push(response.item);
        }
        savedIndex += 1;
      }

      savedItems.forEach(item => {
        const exists = app.state.items.some(existing =>
          existing.id === item.id || (item.client_id && existing.client_id === item.client_id));
        if (exists) return;
        if (item.kind === "note") app.state.items.push(item);
        else app.state.items.unshift(item);
      });
      if (app.persistCurrentCache) app.persistCurrentCache();

      $("#draftOverlay").classList.add("hidden");
      draftState.open = false;
      draftState.drafts = [];
      const input = $("#aiInput");
      input.value = "";
      app.mic.voiceTranscript = "";
      app.mic.voiceTranscriptAt = 0;
      app.syncClearBtn();
      app.toast("已确认保存 " + savedCount + " 项");
      await app.load({ forceNetwork: true });
      app.showReply("已保存确认后的草稿", "AI 不会在用户确认前自动写入事项。", false);
    } catch (error) {
      $("#draftError").textContent = "第 " + (savedIndex + 1) + " 条草稿保存失败：" + (error && error.message ? error.message : "请重试")
        + "。前 " + savedIndex + " 条可能已保存；草稿和原文仍保留，重试时相同草稿 ID 由服务端幂等去重，不会重复创建。";
      $("#draftError").classList.remove("hidden");
    } finally {
      draftState.submitting = false;
      app.state.draftSubmitting = false;
      $("#btnDraftConfirm").disabled = false;
      $("#btnDraftCancel").disabled = false;
      $("#btnDraftConfirm").textContent = "确认保存";
    }
  }

  function bind() {
    if (mounted) return;
    mounted = true;

    $("#btnAssessOverview").addEventListener("click", () => requestAssessment("overview"));
    $("#btnAssessBoard").addEventListener("click", () => requestAssessment("board"));
    new MutationObserver(() => updateAssessmentFreshness()).observe($("#list"), { childList: true, subtree: true });

    $("#btnDraftConfirm").addEventListener("click", confirmDraft);
    $("#btnDraftCancel").addEventListener("click", closeDraftModal);
    $("#draftOverlay").addEventListener("mousedown", event => {
      if (event.target === $("#draftOverlay")) closeDraftModal();
    });
  }

  function mount(host) {
    app = host;
    bind();
  }

  function openPreview() {
    if (!app) return Promise.reject(new Error("Notepad AI UI host is not ready"));
    return openStructurePreview();
  }

  const api = {
    mount,
    openPreview,
    assessmentSignature,
    fallbackDrafts,
    shouldCapSuggestions: values => (values || []).slice(0, 3),
  };

  if (typeof window !== "undefined") {
    (typeof window !== "undefined" ? window : globalThis).NotepadAiUi = api;
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        if (window.NotepadApp) mount(window.NotepadApp);
      });
    } else if (window.NotepadApp) {
      mount(window.NotepadApp);
    }
  }

  return api;
});
