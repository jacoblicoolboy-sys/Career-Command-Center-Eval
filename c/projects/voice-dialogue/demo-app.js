/* 语音对话独立 Demo 的模拟状态机。所有服务均在浏览器内模拟，不发起网络请求。 */
(function () {
  "use strict";

  var CFG = {
    activationMs: 170,
    bargeMs: 300,
    endpointGapMs: 620,
    earlyCommitMs: 260,
    chunkChars: 78,
    prefetch: 2
  };

  var STATE_TEXT = {
    idle: "未开始",
    listening: "聆听中：可注入噪声、语气词或正常语音",
    detecting: "人声确认中：检查持续时长与声学特征",
    recognizing: "流式识别中：中间结果已显示",
    thinking: "模型流式生成中：首句完成后立即合成",
    speaking: "分句合成与播放队列进行中",
    cleaning: "打断清理中：停音频、清队列、作废旧请求",
    error: "出现可恢复错误，已记录兜底路径"
  };

  var FILLERS = ["嗯嗯嗯", "嗯嗯", "嗯", "啊啊啊", "啊啊", "啊", "呃呃", "呃", "额", "哦哦", "哦", "喔", "唉", "哎", "诶", "那个", "这个", "就是", "然后"];
  var SHORT_VALID = new Set(["好", "行", "是", "对", "要", "不", "停", "说", "喂", "在", "有", "没", "继续", "开始", "可以"]);
  var NORMAL_PHRASES = [
    "帮我看看最近的求职进度，先讲最重要的一件事。",
    "我想验证首句优先播报和打断是否干净。",
    "今天有哪些行动待办需要优先处理？"
  ];
  var BARGE_PHRASES = [
    "停一下，先听我说新的问题。",
    "别说了，我要打断一下。",
    "等一下，刚才那段不用继续了。"
  ];

  var $ = function (id) { return document.getElementById(id); };
  var now = function () { return performance && performance.now ? performance.now() : Date.now(); };
  var clamp = function (v, min, max) { return Math.min(max, Math.max(min, v)); };
  var CANCEL = new Error("turn-cancelled");
  CANCEL.name = "AbortError";

  var pageStart = now();
  var chatEl = $("chat");
  var logBox = $("logBox");

  var running = false;
  var sessionTimers = new Set();
  var activeTurn = null;
  var acousticBusy = false;
  var vadActive = false;
  var sustained = false;
  var threshold = 0.04;
  var noiseFloor = 0.012;
  var asrIndex = 0;
  var segments = new Map();
  var interimRef = null;
  var streamRef = null;
  var lastAssistantText = "";
  var lastAssistantRef = null;
  var phraseCursor = 0;
  var autoRunId = 0;
  var autoRunning = false;
  var audioCtx = null;
  var lastState = "idle";

  function normalize(text) {
    return String(text || "").toLowerCase().replace(/[\s　]+/g, "")
      .replace(/[，。！？!?；;：:、,.~～…\-_—()（）\[\]{}"'“”‘’<>《》\\/|*#`]/g, "");
  }

  function stripFillers(text) {
    var result = text;
    var changed = true;
    while (changed) {
      changed = false;
      FILLERS.forEach(function (word) {
        if (result.indexOf(word) >= 0) {
          result = result.split(word).join("");
          changed = true;
        }
      });
    }
    return result;
  }

  function meaningful(text, durationMs) {
    var raw = normalize(text);
    if (!raw) return { ok: false, reason: "空识别", raw: raw };
    var rest = stripFillers(raw);
    if (!rest) return { ok: false, reason: "纯语气词", raw: raw };
    if (rest.length === 1 && !SHORT_VALID.has(rest)) return { ok: false, reason: "无意义短音", raw: raw };
    if (durationMs && durationMs < CFG.activationMs && raw.length <= 2) return { ok: false, reason: "语音过短", raw: raw };
    return { ok: true, reason: "有效语句", raw: raw };
  }

  function bigrams(s) {
    var set = new Set();
    if (s.length === 1) set.add(s);
    for (var i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2));
    return set;
  }

  function similarity(a, b) {
    if (!a || !b) return 0;
    var A = bigrams(a), B = bigrams(b), hit = 0;
    A.forEach(function (g) { if (B.has(g)) hit += 1; });
    return 2 * hit / (A.size + B.size);
  }

  function splitSentences(text) {
    var parts = String(text || "").match(/[^。！？!?；;\n]+[。！？!?；;\n]?/g) || [String(text || "")];
    var result = [];
    parts.forEach(function (part) {
      var value = part.trim();
      if (!value) return;
      if (value.length <= CFG.chunkChars + 12) {
        result.push(value);
        return;
      }
      var buffer = "";
      var units = value.match(/[\s\S]+?[，、,：:]|[\s\S]+$/g) || [value];
      units.forEach(function (unit) {
        if (buffer && (buffer + unit).length > CFG.chunkChars) {
          result.push(buffer.trim());
          buffer = "";
        }
        buffer += unit;
        if (buffer.length >= CFG.chunkChars) {
          result.push(buffer.trim());
          buffer = "";
        }
      });
      if (buffer.trim()) result.push(buffer.trim());
    });
    return result.filter(Boolean);
  }

  function log(category, message) {
    var line = document.createElement("div");
    line.className = "log-line";
    var time = document.createElement("span");
    time.className = "log-time";
    time.textContent = "+" + ((now() - pageStart) / 1000).toFixed(1) + "s";
    var cat = document.createElement("span");
    cat.className = "log-cat " + category;
    cat.textContent = category;
    var msg = document.createElement("span");
    msg.className = "log-msg";
    msg.textContent = message;
    line.append(time, cat, msg);
    logBox.appendChild(line);
    while (logBox.children.length > 170) logBox.removeChild(logBox.firstChild);
    logBox.scrollTop = logBox.scrollHeight;
  }

  function addMessage(role, text, options) {
    options = options || {};
    var row = document.createElement("div");
    row.className = "msg " + role + (options.interim ? " interim" : "") + (options.streaming ? " streaming-row" : "");
    var bubble = document.createElement("div");
    bubble.className = "bubble" + (options.streaming ? " streaming" : "");
    bubble.textContent = text || "";
    row.appendChild(bubble);
    chatEl.appendChild(row);
    chatEl.scrollTop = chatEl.scrollHeight;
    return { row: row, bubble: bubble };
  }

  function showInterim(text) {
    if (!interimRef) {
      var ref = addMessage("user", text, { interim: true });
      interimRef = ref;
    } else {
      interimRef.bubble.textContent = text;
    }
    chatEl.scrollTop = chatEl.scrollHeight;
  }

  function finalizeInterim(text) {
    if (interimRef) {
      interimRef.bubble.textContent = text;
      interimRef.row.classList.remove("interim");
      interimRef = null;
    } else {
      addMessage("user", text);
    }
  }

  function removeInterim() {
    if (interimRef && interimRef.row.parentNode) interimRef.row.parentNode.removeChild(interimRef.row);
    interimRef = null;
  }

  function ensureStreamBubble() {
    if (!streamRef) streamRef = addMessage("assistant", "", { streaming: true });
    return streamRef;
  }

  function updateStream(text) {
    var ref = ensureStreamBubble();
    ref.bubble.textContent = text;
    chatEl.scrollTop = chatEl.scrollHeight;
  }

  function markStreamInterrupted(reason) {
    if (streamRef) {
      if (!streamRef.bubble.textContent.trim()) {
        if (streamRef.row.parentNode) streamRef.row.parentNode.removeChild(streamRef.row);
      } else {
        streamRef.bubble.classList.remove("streaming");
        var note = document.createElement("div");
        note.className = "note";
        note.textContent = reason === "replay" ? "已停止旧播报" : "已被有效人声打断：生成与待播队列已取消";
        streamRef.bubble.appendChild(note);
      }
      streamRef = null;
    } else if (reason !== "replay" && lastAssistantRef && lastAssistantRef.bubble && !lastAssistantRef.bubble.querySelector(".note")) {
      var oldNote = document.createElement("div");
      oldNote.className = "note";
      oldNote.textContent = "播报被有效人声打断，残余音频与队列已清空";
      lastAssistantRef.bubble.appendChild(oldNote);
    }
  }

  function finishStream(text) {
    var ref = streamRef || addMessage("assistant", "", {});
    ref.bubble.textContent = text;
    ref.bubble.classList.remove("streaming");
    var actions = document.createElement("div");
    actions.className = "msg-actions";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mini-btn";
    btn.textContent = "模拟重播";
    btn.addEventListener("click", function () { void replayText(text); });
    actions.appendChild(btn);
    ref.row.appendChild(actions);
    streamRef = null;
    lastAssistantText = text;
    lastAssistantRef = ref;
  }

  function setState(state, hint) {
    var changed = lastState !== state;
    lastState = state;
    $("stateLine").dataset.state = state;
    $("stateText").textContent = hint || STATE_TEXT[state] || state;
    $("fsmHint").textContent = STATE_TEXT[state] || state;
    document.querySelectorAll(".fsm-node").forEach(function (node) {
      node.classList.toggle("active", node.dataset.state === state);
    });
    var branch = $("interruptBranch");
    branch.classList.toggle("flash", state === "cleaning");
    if (changed) log("STATE", "状态切换 → " + state + (hint ? "（" + hint + "）" : ""));
  }

  function later(ms, fn) {
    var id = setTimeout(function () {
      sessionTimers.delete(id);
      if (running) fn();
    }, ms);
    sessionTimers.add(id);
    return id;
  }

  function clearSessionTimers() {
    sessionTimers.forEach(function (id) { clearTimeout(id); });
    sessionTimers.clear();
  }

  function ensureAudio() {
    try {
      if (!audioCtx) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) audioCtx = new Ctx();
      }
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
    } catch (e) { audioCtx = null; }
  }

  function createTurn(userText) {
    var waiters = new Set();
    var audioNodes = new Set();
    var turn = {
      id: ++asrIndex + Date.now() % 100000,
      userText: userText,
      cancelled: false,
      queue: [],
      chunks: [],
      producerDone: false,
      current: null,
      activeSynthesis: 0,
      nextSynthIndex: 0,
      metrics: {
        speechEndAt: now(), submitAt: now(), firstTokenAt: 0, firstSentenceAt: 0,
        ttsStartAt: 0, audioReadyAt: 0, firstPlayAt: 0, retries: 0, fallback: "", chunks: 0
      },
      resolveDone: null,
      done: null,
      wait: function (ms) {
        return new Promise(function (resolve, reject) {
          var timer = setTimeout(function () {
            waiters.delete(waiter);
            resolve();
          }, ms);
          var waiter = { timer: timer, reject: reject };
          waiters.add(waiter);
        });
      },
      cancel: function () {
        if (turn.cancelled) return;
        turn.cancelled = true;
        waiters.forEach(function (w) {
          clearTimeout(w.timer);
          w.reject(CANCEL);
        });
        waiters.clear();
        audioNodes.forEach(function (node) { try { node.stop(); } catch (e) {} });
        audioNodes.clear();
        try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch (e) {}
        if (turn.resolveDone) turn.resolveDone();
      },
      addTone: function (node) { audioNodes.add(node); },
      removeTone: function (node) { audioNodes.delete(node); }
    };
    turn.done = new Promise(function (resolve) { turn.resolveDone = resolve; });
    return turn;
  }

  function isCurrent(turn) {
    return running && activeTurn === turn && !turn.cancelled;
  }

  function cancelActiveTurn(reason) {
    if (!activeTurn) return 0;
    var turn = activeTurn;
    var pending = turn.chunks.filter(function (c) {
      return ["queued", "synthesizing", "retry", "playing"].indexOf(c.status) >= 0;
    }).length;
    renderClearedQueue(turn, pending);
    turn.cancel();
    activeTurn = null;
    markStreamInterrupted(reason || "new-utterance");
    log("PLAYER", "旧轮次 Token 失效：AbortController/等待中的 TTS 与播放定时器已中止，残余音频节点已停止（" + pending + " 段）");
    return pending;
  }

  function renderQueue() {
    var list = $("queueList");
    var notice = $("queueNotice");
    notice.textContent = "";
    if (!activeTurn || !activeTurn.chunks.length) {
      list.innerHTML = '<div class="queue-empty">等待首句切分…</div>';
      return;
    }
    list.textContent = "";
    activeTurn.chunks.forEach(function (chunk, index) {
      var row = document.createElement("div");
      row.className = "queue-item " + chunk.status;
      var idx = document.createElement("span");
      idx.className = "queue-index";
      idx.textContent = String(index + 1);
      var text = document.createElement("span");
      text.className = "queue-text";
      text.textContent = chunk.text;
      var status = document.createElement("span");
      status.className = "queue-status";
      status.textContent = statusLabel(chunk.status);
      row.append(idx, text, status);
      list.appendChild(row);
    });
    list.scrollTop = list.scrollHeight;
  }

  function statusLabel(status) {
    return {
      queued: "排队",
      synthesizing: "合成中",
      retry: "重试中",
      ready: "待播",
      playing: "播放中",
      done: "已播",
      failed: "失败兜底",
      cleared: "已清空"
    }[status] || status;
  }

  function renderClearedQueue(turn, pendingCount) {
    var list = $("queueList");
    list.textContent = "";
    turn.chunks.forEach(function (chunk, index) {
      var row = document.createElement("div");
      row.className = "queue-item " + (chunk.status === "done" ? "done" : "cleared");
      var idx = document.createElement("span");
      idx.className = "queue-index";
      idx.textContent = String(index + 1);
      var text = document.createElement("span");
      text.className = "queue-text";
      text.textContent = chunk.text;
      var status = document.createElement("span");
      status.className = "queue-status";
      status.textContent = chunk.status === "done" ? "已播" : "已清空";
      row.append(idx, text, status);
      list.appendChild(row);
    });
    $("queueNotice").textContent = pendingCount
      ? "打断完成：已停止当前音频，并清空 " + pendingCount + " 段合成/待播内容。"
      : "打断完成：没有待播音频，状态已复位。";
  }

  function renderMetrics(turn) {
    var box = $("metricsBox");
    var m = turn.metrics;
    function chip(label, value, extraClass) {
      var span = document.createElement("span");
      span.className = "metric" + (extraClass ? " " + extraClass : "");
      span.textContent = label + " " + (value == null ? "—" : Math.round(value) + "ms");
      return span;
    }
    box.textContent = "";
    box.appendChild(chip("说完→提交", m.submitAt - m.speechEndAt));
    box.appendChild(chip("提交→首句", m.firstSentenceAt ? m.firstSentenceAt - m.submitAt : (m.firstTokenAt ? m.firstTokenAt - m.submitAt : null)));
    box.appendChild(chip("首句合成", m.audioReadyAt && m.ttsStartAt ? m.audioReadyAt - m.ttsStartAt : null));
    box.appendChild(chip("起播等待", m.firstPlayAt && m.audioReadyAt ? m.firstPlayAt - m.audioReadyAt : null));
    box.appendChild(chip("说完→首音", m.firstPlayAt ? m.firstPlayAt - m.speechEndAt : null, "total"));
    if (m.retries) {
      var retry = document.createElement("span");
      retry.className = "metric warn";
      retry.textContent = "合成/播放重试 " + m.retries + " 次";
      box.appendChild(retry);
    }
    if (m.fallback) {
      var fb = document.createElement("span");
      fb.className = "metric";
      fb.textContent = "兜底：" + m.fallback;
      box.appendChild(fb);
    }
  }

  function resetVadUI() {
    vadActive = false;
    sustained = false;
    $("vadFill").style.width = "0%";
    $("vadRms").textContent = "0.000";
    $("vadZcr").textContent = "0.000";
    $("vadSpeechMs").textContent = "0ms";
    var gate = $("gateStatus");
    gate.className = "gate closed";
    gate.textContent = "门控关闭";
  }

  function animateVad(profile) {
    var started = now();
    function frame() {
      var elapsed = now() - started;
      var progress = clamp(elapsed / profile.duration, 0, 1);
      var fade = progress < 0.12 ? progress / 0.12 : progress > 0.82 ? Math.max(0.2, (1 - progress) / 0.18) : 1;
      var wobble = 0.72 + 0.28 * Math.abs(Math.sin(elapsed / 55));
      var level = profile.rms * fade * wobble;
      $("vadFill").style.width = clamp(level / 0.22 * 100, 0, 100) + "%";
      $("vadFill").style.background = profile.speechLike ? "var(--safe)" : "var(--warn)";
      $("vadRms").textContent = level.toFixed(3);
      $("vadZcr").textContent = profile.zcr.toFixed(3);
      $("vadSpeechMs").textContent = profile.speechLike ? Math.round(Math.min(elapsed, profile.duration)) + "ms" : "0ms（声学特征不符）";
      if (elapsed < profile.duration + 70 && running) later(60, frame);
    }
    frame();
  }

  function startSession() {
    if (running) return;
    ensureAudio();
    running = true;
    $("startBtn").disabled = true;
    $("stopBtn").hidden = false;
    setState("listening");
    log("SYS", "模拟会话开始：ASR/LLM/TTS/播放器均为内置模拟驱动");
  }

  function stopSession() {
    autoRunId += 1;
    autoRunning = false;
    $("autoBtn").disabled = false;
    $("autoBtn").textContent = "▶ 自动演示";
    running = false;
    clearSessionTimers();
    if (activeTurn) cancelActiveTurn("stop");
    acousticBusy = false;
    segments.clear();
    if (interimRef) removeInterim();
    if (streamRef) markStreamInterrupted("stop");
    resetVadUI();
    $("startBtn").disabled = false;
    $("stopBtn").hidden = true;
    $("queueList").innerHTML = '<div class="queue-empty">会话已结束</div>';
    $("queueNotice").textContent = "";
    setState("idle", "会话已结束；可重新开始或清空重置");
    log("SYS", "会话结束：会话定时器、音频节点、TTS 队列和旧轮次均已清理");
  }

  function nextPhrase(barge) {
    var list = barge ? BARGE_PHRASES : NORMAL_PHRASES;
    var phrase = list[phraseCursor % list.length];
    phraseCursor += 1;
    return phrase;
  }

  function injectAcoustic(kind, customText) {
    if (!running) startSession();
    if (acousticBusy) {
      log("VAD", "上一段声音尚未完成尾点判定，请稍候再注入", "warn");
      return;
    }

    var custom = String(customText || "").trim();
    var outputActive = !!activeTurn;
    var phrase;
    var profile;

    if (custom) {
      var customChars = Array.from(custom);
      profile = { duration: clamp(520 + customChars.length * 85, 620, 2200), rms: 0.11, zcr: 0.13, speechLike: true };
      phrase = custom;
    } else if (kind === "click") {
      profile = { duration: 80, rms: 0.13, zcr: 0.21, speechLike: false };
      phrase = "";
    } else if (kind === "noise") {
      profile = { duration: 900, rms: 0.11, zcr: 0.49, speechLike: false };
      phrase = "";
    } else if (kind === "filler") {
      profile = { duration: 420, rms: 0.085, zcr: 0.085, speechLike: true };
      phrase = "嗯嗯。";
    } else {
      profile = { duration: 1100, rms: 0.12, zcr: 0.14, speechLike: true };
      phrase = nextPhrase(outputActive);
    }

    if (profile.rms < threshold) {
      log("FILTER", "RMS≈" + profile.rms.toFixed(3) + " 低于当前阈值 " + threshold.toFixed(3) + "，门控未打开。可调低阈值后重试。");
      var startedAt0 = now();
      animateVad(profile);
      later(profile.duration + 80, resetVadUI);
      if (!activeTurn) setState("listening");
      return;
    }

    acousticBusy = true;
    vadActive = true;
    sustained = false;
    var index = ++asrIndex;
    var startedAt = now();
    var endAt = startedAt + profile.duration;
    var segment = { index: index, text: phrase, duration: profile.duration, endAt: endAt, committed: false, barged: false };
    segments.set(index, segment);

    animateVad(profile);
    log("VAD", "检测到声音：RMS≈" + profile.rms.toFixed(3) + "，ZCR≈" + profile.zcr.toFixed(3) + "，持续 " + profile.duration + "ms");

    if (kind === "click") {
      later(profile.duration + 130, function () {
        acousticBusy = false;
        resetVadUI();
        $("gateStatus").className = "gate closed";
        $("gateStatus").textContent = "门控拒绝：时长不足";
        log("FILTER", "时长不足：仅持续 80ms（< " + CFG.activationMs + "ms），判定为碰撞/咔哒短噪；音频未送入 ASR。");
        if (!activeTurn) setState("listening");
      });
      return;
    }

    if (kind === "noise") {
      later(230, function () {
        $("gateStatus").className = "gate closed";
        $("gateStatus").textContent = "门控拒绝：非人声特征";
        log("FILTER", "能量虽超过阈值，但 ZCR≈0.49 接近白噪声，且缺少人声调制；声学门控拒绝送识别，播报不被打断。");
      });
      later(profile.duration + 130, function () {
        acousticBusy = false;
        resetVadUI();
        if (activeTurn) setState("speaking", "杂音已过滤，继续播报…");
        else setState("listening");
      });
      return;
    }

    // 人声/语气词：170ms 后 VAD 门控打开，预滚音频补送 ASR。
    later(CFG.activationMs, function () {
      $("gateStatus").className = "gate open";
      $("gateStatus").textContent = "门控放行：预滚 280ms";
      log("VAD", "持续类人声达到 " + CFG.activationMs + "ms，门控打开；预滚缓冲补送，避免吞掉首字。");
      if (!activeTurn) setState("detecting");
    });

    later(CFG.bargeMs, function () {
      sustained = true;
      if (activeTurn) {
        log("VAD", "人声已持续 ≥" + CFG.bargeMs + "ms，进入可打断候选；仍需有效 ASR 文本排除语气词/回声。");
      }
    });

    var partial1 = Array.from(phrase).slice(0, Math.max(2, Math.floor(Array.from(phrase).length * 0.38))).join("");
    later(330, function () {
      handleInterim(segment, partial1);
    });
    if (profile.duration > 850) {
      var partial2 = Array.from(phrase).slice(0, Math.max(4, Math.floor(Array.from(phrase).length * 0.72))).join("");
      later(680, function () {
        if (!segment.committed) handleInterim(segment, partial2);
      });
    }

    later(profile.duration, function () {
      vadActive = false;
      log("VAD", "检测到尾静音，本地端点计时 " + CFG.endpointGapMs + "ms；准备提前提交稳定中间结果。");
    });

    later(profile.duration + CFG.earlyCommitMs, function () {
      if (!running || segment.committed) return;
      var check = meaningful(segment.text, profile.duration);
      if (check.ok) {
        commitSegment(segment, "early-asr");
      } else {
        log("FILTER", "提前提交前校验未通过（" + check.reason + "），等待最终识别结果确认。");
      }
    });

    later(profile.duration + CFG.endpointGapMs, function () {
      acousticBusy = false;
      resetVadUI();
      if (!running || segment.committed) return;
      commitSegment(segment, "final-asr");
    });
  }

  function handleInterim(segment, text) {
    if (!running || segment.committed) return;
    segment.latest = text;
    showInterim(text);
    log("ASR", "流式中间结果：“" + text + "”");

    if (activeTurn && sustained) {
      var check = meaningful(text, 0);
      if (check.ok && !segment.barged) {
        segment.barged = true;
        var pending = cancelActiveTurn("barge-in");
        setState("cleaning", "持续有效人声 + 识别文本“" + text + "”确认打断；清理 " + pending + " 段残余音频…");
        log("STATE", "打断确认：不是单声巨响；VAD 持续时长、声学特征和 ASR 有效文本均通过。");
        later(460, function () {
          if (running && !activeTurn && lastState === "cleaning") {
            setState("listening", "旧输出已清空，继续听完整句…");
          }
        });
      } else if (!check.ok) {
        log("FILTER", "中间结果“" + text + "”为语气词/无效短音，不触发打断，播报继续。");
      }
    }
  }

  function commitSegment(segment, source) {
    if (segment.committed) return;
    segment.committed = true;
    var check = meaningful(segment.text, segment.duration || CFG.activationMs);
    segments.set(segment.index, { text: normalize(segment.text), committedAt: now() });

    if (!check.ok) {
      removeInterim();
      log("FILTER", "最终文本“" + segment.text + "”被过滤：" + check.reason + "；不进入对话模型。");
      if (activeTurn) setState("speaking", "语气词/短音已忽略，继续当前播报…");
      else setState("listening", "已过滤无效语音，继续聆听…");
      return;
    }

    finalizeInterim(segment.text);
    log("ASR", (source === "early-asr" ? "本地尾点 + 稳定中间结果提前提交" : "ASR 最终结果提交") + "：“" + segment.text + "”");
    submitUserTurn(segment.text, { endAt: segment.endAt, source: source });
  }

  function submitUserTurn(text, meta) {
    meta = meta || {};
    if (activeTurn) cancelActiveTurn("new-utterance");
    var turn = createTurn(text);
    turn.metrics.speechEndAt = meta.endAt || now();
    turn.metrics.submitAt = now();
    activeTurn = turn;
    renderQueue();
    renderMetrics(turn);
    setState("thinking");
    log("LLM", "POST /llm-stream（模拟 SSE）：消息历史 " + Math.min(6, 6) + " 条，等待首个 token…");
    void runTurn(turn, text);
  }

  async function runTurn(turn, userText) {
    var fullText = buildReply(userText);
    var sentences = splitSentences(fullText);
    var streamed = "";
    var worker = runTtsWorker(turn);

    try {
      for (var s = 0; s < sentences.length; s += 1) {
        if (!isCurrent(turn)) throw CANCEL;
        var sentence = sentences[s];
        var chars = Array.from(sentence);
        for (var i = 0; i < chars.length; i += 2) {
          await turn.wait(18);
          if (!isCurrent(turn)) throw CANCEL;
          streamed += chars.slice(i, i + 2).join("");
          if (!turn.metrics.firstTokenAt) {
            turn.metrics.firstTokenAt = now();
            log("LLM", "收到首个流式 token；模型仍在生成后续句子。");
          }
          updateStream(streamed);
        }
        if (!turn.metrics.firstSentenceAt) {
          turn.metrics.firstSentenceAt = now();
          log("LLM", "第一句已切分完成：立即送入 TTS，不等整段回答。");
        }
        enqueueChunk(turn, sentence);
        renderMetrics(turn);
      }

      turn.producerDone = true;
      finishStream(fullText);
      log("LLM", "模型流完成，共切分为 " + turn.chunks.length + " 个播报块；后续块继续预取/播放。");
      await turn.done;
      if (!isCurrent(turn)) return;

      activeTurn = null;
      var failed = turn.chunks.some(function (c) { return c.status === "failed"; });
      if (failed) setState("listening", "云端合成失败段已用兜底朗读完成，可点重播");
      else setState("listening");
      renderMetrics(turn);
      log("SYS", "本轮播报队列正常结束，状态机回到聆听。");
    } catch (err) {
      if (err === CANCEL || turn.cancelled) {
        log("SYS", "旧模型/播报轮次的异步循环已按 Token 退出，不会覆盖新状态。");
        return;
      }
      console.error(err);
      setState("error", "模拟流程异常：" + (err.message || err));
    } finally {
      try { await worker; } catch (e) {}
    }
  }

  function buildReply(userText) {
    var q = String(userText || "").replace(/\s+/g, " ").slice(0, 60);
    if (/停|打断|别说|暂停/.test(q)) {
      return "好的，我已经停下。当前音频和待播队列都已清空。你可以直接说新的问题，状态机会从聆听重新开始。";
    }
    if (/慢|延迟|响应|卡/.test(q)) {
      return "这是流式首句优先的模拟回答。第一句生成后会立刻合成语音，不必等待整段模型输出。后续句子在播放时并行预取，因此首音等待更短。";
    }
    if (/杂音|噪音|过滤|语气词|嗯/.test(q)) {
      return "短噪声会在时长门控处被丢弃。持续白噪声还会经过过零率等声学特征判断。语气词即使被识别出来，也会在语义过滤层被拦截，不会进入对话模型。";
    }
    if (/播报|没声音|失败|重试|兜底/.test(q)) {
      return "云端合成失败时会按错误类型重试。重试仍失败，则切换到浏览器朗读或模拟播放兜底。播放结束、出错和被打断都会同步更新界面状态。";
    }
    return "我收到了你的模拟语句：“" + q + "”。这是一段用于演示分句播报的回答。第一句会优先合成并播放，后面的句子排队预取。你可以在播报中点击持续人声打断，观察清理流程。";
  }

  function enqueueChunk(turn, text) {
    var chunk = {
      text: text,
      status: "queued",
      attempts: 0,
      mode: "cloud",
      started: false,
      readyPromise: null
    };
    turn.chunks.push(chunk);
    turn.queue.push(chunk);
    renderQueue();
    pumpSynthesis(turn);
  }

  function pumpSynthesis(turn) {
    while (!turn.cancelled && turn.activeSynthesis < CFG.prefetch && turn.nextSynthIndex < turn.chunks.length) {
      var chunk = turn.chunks[turn.nextSynthIndex];
      turn.nextSynthIndex += 1;
      if (!chunk || chunk.started) continue;
      chunk.started = true;
      turn.activeSynthesis += 1;
      chunk.readyPromise = synthesizeChunk(turn, chunk)
        .catch(function () { return { cancelled: turn.cancelled }; })
        .then(function (result) {
          turn.activeSynthesis = Math.max(0, turn.activeSynthesis - 1);
          pumpSynthesis(turn);
          return result;
        });
      chunk.readyPromise.catch(function () { /* 兜底：避免取消时出现未处理拒绝 */ });
    }
  }

  async function synthesizeChunk(turn, chunk) {
    var index = turn.chunks.indexOf(chunk);
    if (index === 0 && !turn.metrics.ttsStartAt) turn.metrics.ttsStartAt = now();

    for (var attempt = 1; attempt <= 3; attempt += 1) {
      if (turn.cancelled) {
        chunk.status = "cleared";
        return { cancelled: true };
      }
      chunk.attempts = attempt;
      chunk.status = attempt === 1 ? "synthesizing" : "retry";
      renderQueue();

      // 在请求发出前消费故障开关，保证“下一次合成”确定性地落在最先调度的块上。
      var failOnce = attempt === 1 && $("failTtsOnce").checked;
      if (failOnce) $("failTtsOnce").checked = false;
      var failAlways = $("failTtsAlways").checked;
      var latency = index === 0 ? 620 : 420;
      await turn.wait(latency);
      if (turn.cancelled) {
        chunk.status = "cleared";
        return { cancelled: true };
      }

      if (failOnce) {
        turn.metrics.retries += 1;
        chunk.status = "retry";
        log("TTS", "第 " + (index + 1) + " 段首次合成模拟失败（可重试错误）；退避后重试。");
        renderMetrics(turn);
        await turn.wait(360);
        continue;
      }
      if (failAlways && attempt < 3) {
        turn.metrics.retries += 1;
        log("TTS", "第 " + (index + 1) + " 段云端持续失败（第 " + attempt + " 次）；准备重试/兜底。");
        renderMetrics(turn);
        await turn.wait(300);
        continue;
      }
      if (failAlways && attempt === 3) {
        chunk.status = "failed";
        chunk.mode = "browser-fallback";
        turn.metrics.fallback = "浏览器/模拟朗读";
        if (index === 0 && !turn.metrics.audioReadyAt) turn.metrics.audioReadyAt = now();
        log("TTS", "第 " + (index + 1) + " 段重试后仍失败，切换浏览器朗读/模拟音频兜底，避免“有文字无声”。");
        renderQueue();
        renderMetrics(turn);
        return { fallback: true };
      }

      chunk.status = "ready";
      if (index === 0 && !turn.metrics.audioReadyAt) turn.metrics.audioReadyAt = now();
      log("TTS", "第 " + (index + 1) + " 段合成完成（" + Math.round(Array.from(chunk.text).length * 0.08) + "KB 模拟音频）。");
      renderQueue();
      return { audio: true };
    }
    chunk.status = "failed";
    chunk.mode = "browser-fallback";
    return { fallback: true };
  }

  async function runTtsWorker(turn) {
    try {
      while (!turn.cancelled) {
        if (!turn.queue.length) {
          if (turn.producerDone) break;
          await turn.wait(80);
          continue;
        }
        var chunk = turn.queue.shift();
        turn.current = chunk;
        setState("speaking", "首句已合成，正在按队列播报；后续句子并行预取…");
        if (!chunk.readyPromise) pumpSynthesis(turn);
        var audio = await chunk.readyPromise;
        if (turn.cancelled || (audio && audio.cancelled)) break;
        await playChunk(turn, chunk);
        if (turn.cancelled) break;
        chunk.status = "done";
        renderQueue();
      }
    } catch (err) {
      if (err !== CANCEL && !turn.cancelled) console.error("tts worker error", err);
    } finally {
      turn.current = null;
      if (turn.resolveDone) turn.resolveDone();
    }
  }

  async function playChunk(turn, chunk) {
    var chars = Array.from(chunk.text).length;
    var duration = clamp(720 + chars * 48, 900, 3600);
    var playAttempt = 0;

    while (playAttempt < 2) {
      playAttempt += 1;
      chunk.status = "playing";
      renderQueue();
      if (!turn.metrics.firstPlayAt) {
        turn.metrics.firstPlayAt = now();
        renderMetrics(turn);
        log("PLAYER", "首段音频已起播；后续块在队列中按顺序播放并继续预取。");
      }

      var shouldFailPlay = $("failPlayOnce").checked && playAttempt === 1;
      if (shouldFailPlay) {
        $("failPlayOnce").checked = false;
        turn.metrics.retries += 1;
        log("PLAYER", "音频元素播放被拒绝/解码失败；260ms 后重试当前段，必要时切换浏览器朗读。");
        renderMetrics(turn);
        await stopToneAndWait(turn, 260);
        continue;
      }

      var tone = startTone(turn, duration, turn.chunks.indexOf(chunk));
      try {
        await turn.wait(duration);
        if (tone) turn.removeTone(tone);
        return;
      } catch (err) {
        if (tone) { try { tone.stop(); } catch (e) {} turn.removeTone(tone); }
        throw err;
      }
    }

    // 播放重试仍失败：用模拟浏览器朗读兜底（Demo 中仍以提示音表示）。
    chunk.mode = "browser-fallback";
    turn.metrics.fallback = "浏览器/模拟朗读";
    log("PLAYER", "播放重试未成功，已切换兜底朗读并保持状态一致。");
    var fallbackTone = startTone(turn, Math.min(2200, duration), 3);
    await turn.wait(Math.min(2200, duration));
    if (fallbackTone) turn.removeTone(fallbackTone);
  }

  async function stopToneAndWait(turn, ms) {
    await turn.wait(ms);
  }

  function startTone(turn, durationMs, index) {
    if (!$("soundOn").checked || !audioCtx) return null;
    try {
      var oscillator = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      var frequency = 196 + (index % 4) * 28;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      var currentTime = audioCtx.currentTime;
      gain.gain.setValueAtTime(0.0001, currentTime);
      gain.gain.exponentialRampToValueAtTime(0.035, currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, currentTime + durationMs / 1000);
      oscillator.connect(gain);
      gain.connect(audioCtx.destination);
      oscillator.start(currentTime);
      oscillator.stop(currentTime + durationMs / 1000 + 0.04);
      var node = {
        stop: function () { try { oscillator.stop(); } catch (e) {} try { oscillator.disconnect(); gain.disconnect(); } catch (e2) {} }
      };
      oscillator.onended = function () { turn.removeTone(node); };
      turn.addTone(node);
      return node;
    } catch (e) {
      return null;
    }
  }

  async function replayText(text) {
    if (!text) return;
    if (!running) startSession();
    if (activeTurn) cancelActiveTurn("replay");
    var turn = createTurn("replay");
    activeTurn = turn;
    turn.metrics.speechEndAt = now();
    turn.metrics.submitAt = now();
    setState("speaking", "重播上一条回答（模拟 TTS 队列）");
    var worker = runTtsWorker(turn);
    splitSentences(text).forEach(function (sentence) { enqueueChunk(turn, sentence); });
    turn.producerDone = true;
    await turn.done;
    await worker.catch(function () {});
    if (activeTurn === turn) {
      activeTurn = null;
      setState("listening");
    }
  }

  function waitForState(target, timeoutMs, runId) {
    return new Promise(function (resolve) {
      var started = now();
      var timer = setInterval(function () {
        if (runId !== autoRunId || !running) { clearInterval(timer); resolve(false); return; }
        if (lastState === target) { clearInterval(timer); resolve(true); return; }
        if (now() - started > timeoutMs) { clearInterval(timer); resolve(false); }
      }, 160);
    });
  }

  function autoWait(ms, runId) {
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(runId === autoRunId && running); }, ms);
    });
  }

  async function runAutoDemo() {
    if (autoRunning) return;
    startSession();
    autoRunning = true;
    var runId = ++autoRunId;
    $("autoBtn").disabled = true;
    $("autoBtn").textContent = "自动演示中…";
    log("SYS", "自动演示开始：短噪 → 语气词 → 正常提问 → 噪声不打断 → 持续人声打断");

    var alive = await autoWait(650, runId);
    if (!alive) return finishAuto(runId);

    injectAcoustic("click");
    alive = await autoWait(1450, runId);
    if (!alive) return finishAuto(runId);

    injectAcoustic("filler");
    alive = await autoWait(1950, runId);
    if (!alive) return finishAuto(runId);

    $("failTtsOnce").checked = true;
    injectAcoustic("speech", "帮我看看最近求职进度，先讲最重要的一件事。");
    await waitForState("speaking", 10000, runId);
    alive = await autoWait(1800, runId);
    if (!alive) return finishAuto(runId);

    injectAcoustic("click");
    alive = await autoWait(1250, runId);
    if (!alive) return finishAuto(runId);

    injectAcoustic("noise");
    alive = await autoWait(1800, runId);
    if (!alive) return finishAuto(runId);

    injectAcoustic("speech", "停一下，先听我说新的问题。");
    alive = await autoWait(11000, runId);
    if (!alive) return finishAuto(runId);

    log("SYS", "自动演示完成。可继续点击左侧场景按钮，或勾选故障注入后重试。");
    finishAuto(runId);
  }

  function finishAuto(runId) {
    if (runId === autoRunId) {
      autoRunning = false;
      $("autoBtn").disabled = false;
      $("autoBtn").textContent = "▶ 自动演示";
    }
  }

  function resetAll() {
    stopSession();
    chatEl.textContent = "";
    addMessage("assistant", "你好，这是语音对话状态机模拟 Demo。点击「开始模拟对话」，再注入短噪声、语气词或正常语音；助手播报时可尝试用持续人声打断。所有识别、模型和语音均为模拟数据。");
    $("metricsBox").innerHTML = '<span class="metric">开始一轮语音后显示</span>';
    $("queueList").innerHTML = '<div class="queue-empty">尚未开始播报</div>';
    $("queueNotice").textContent = "";
    logBox.textContent = "";
    segments.clear();
    phraseCursor = 0;
    log("SYS", "Demo 已重置");
  }

  function bind() {
    $("startBtn").addEventListener("click", startSession);
    $("stopBtn").addEventListener("click", stopSession);
    $("resetBtn").addEventListener("click", resetAll);
    $("autoBtn").addEventListener("click", function () { void runAutoDemo(); });
    $("clearLogBtn").addEventListener("click", function () { logBox.textContent = ""; });

    document.querySelectorAll("[data-kind]").forEach(function (button) {
      button.addEventListener("click", function () {
        injectAcoustic(button.dataset.kind);
      });
    });

    $("textForm").addEventListener("submit", function (event) {
      event.preventDefault();
      var input = $("customText");
      var value = input.value.trim();
      if (!value) return;
      injectAcoustic("custom", value);
      input.value = "";
    });

    var range = $("thresholdRange");
    range.addEventListener("input", function () {
      threshold = Number(range.value) / 100;
      $("thresholdValue").textContent = threshold.toFixed(3);
      $("thresholdMarker").style.left = clamp(threshold / 0.22 * 100, 2, 96) + "%";
    });

    window.addEventListener("beforeunload", function () {
      running = false;
      if (activeTurn) activeTurn.cancel();
      clearSessionTimers();
    });
  }

  addMessage("assistant", "你好，这是语音对话状态机模拟 Demo。点击「开始模拟对话」，再注入短噪声、语气词或正常语音；助手播报时可尝试用持续人声打断。所有识别、模型和语音均为模拟数据。");
  log("SYS", "Demo 就绪：无网络请求、无 API Key；建议先点「自动演示」。");
  bind();
  setState("idle");
})();
