/* 语音对话真实页面逻辑：VAD 门控、流式 LLM、分句 TTS 队列、可失效打断状态机。
 * 该文件由 index.html 以经典脚本加载；不依赖构建工具，修改后请同步更新 index.html 的版本参数。
 */
(function () {
  "use strict";

  var API_BASE = "/api/voice";
  var VAD = {
    activationMs: 170,          // 普通聆听：持续约 170ms 有声才开始把音频送入 ASR
    bargeActivationMs: 300,     // 模型/播报进行中：需要更持续的人声才允许打断
    windowMs: 520,
    endpointSilenceMs: 620,     // 本地尾点：最后一次有声后多久视为说完
    preRollMs: 280,             // 确认前缓存少量音频，确认后补送，避免吃掉首字
    minUtteranceMs: 170,
    keepAliveMs: 450,
    earlyCommitMs: 240,
    duplicateWindowMs: 2600,
    echoWindowMs: 2600,
    maxSegmentMs: 24000,
    prefetchChunks: 2,
    ttsFirstChunk: 42,
    ttsChunk: 82
  };

  var STATE_TEXT = {
    off: "准备就绪",
    starting: "正在启动…",
    listening: "我在听，随时可以说话…",
    hearing: "检测到人声，正在确认…",
    recognizing: "正在识别这句话…",
    thinking: "正在思考…",
    speaking: "正在播报…",
    error: "出现问题，请检查提示"
  };

  var FILLER_WORDS = [
    "嗯嗯嗯嗯", "嗯嗯嗯", "嗯嗯", "嗯哼", "嗯",
    "啊啊啊啊", "啊啊啊", "啊啊", "啊",
    "呃呃呃", "呃呃", "呃", "额额额", "额额", "额",
    "哦哦哦", "哦哦", "噢噢", "噢", "哦", "喔",
    "唉", "哎", "诶", "喂喂", "那个那个", "那个", "这个这个", "这个",
    "就是说", "就是", "然后呢", "然后", "对对对"
  ];
  var SHORT_VALID = new Set(["好", "行", "是", "对", "要", "不", "停", "说", "讲", "喂", "在", "有", "没", "继续", "开始", "可以"]);
  var NORMAL_MOCK_UTTERANCES = [
    "你好，帮我简单介绍一下这个语音对话功能。",
    "我想测试一下响应速度和分句播报。",
    "今天求职进度里，哪件事最应该优先处理？"
  ];
  var BARGE_MOCK_UTTERANCES = [
    "停一下，我想换个问题。",
    "先别说了，听我说。",
    "打断一下，刚才那段不用继续了。"
  ];

  function $(id) { return document.getElementById(id); }
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function isAbortError(err) { return !!err && (err.name === "AbortError" || err.code === 20 || /aborted/i.test(err.message || "")); }
  function abortError() { var err = new Error("aborted"); err.name = "AbortError"; return err; }
  function wait(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(abortError()); return; }
      var timer = setTimeout(function () {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(timer);
        reject(abortError());
      }
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  function normalizeForCompare(value) {
    return String(value || "").toLowerCase()
      .replace(/[\s　]+/g, "")
      .replace(/[，。！？!?；;：:、,.~～…\-_—()（）\[\]{}"'“”‘’<>《》\\/|*#`]/g, "");
  }

  function stripFillers(normalized) {
    var result = normalized;
    var changed = true;
    while (changed) {
      changed = false;
      for (var i = 0; i < FILLER_WORDS.length; i += 1) {
        var word = FILLER_WORDS[i];
        if (result.indexOf(word) >= 0) {
          result = result.split(word).join("");
          changed = true;
        }
      }
    }
    return result;
  }

  function bigramSet(value) {
    var set = new Set();
    if (!value) return set;
    if (value.length === 1) set.add(value);
    for (var i = 0; i < value.length - 1; i += 1) set.add(value.slice(i, i + 2));
    return set;
  }

  function textSimilarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    var A = bigramSet(a);
    var B = bigramSet(b);
    if (!A.size || !B.size) return 0;
    var intersection = 0;
    A.forEach(function (gram) { if (B.has(gram)) intersection += 1; });
    return (2 * intersection) / (A.size + B.size);
  }

  function isMeaningfulTranscript(text, durationMs) {
    var raw = normalizeForCompare(text);
    if (!raw) return { ok: false, reason: "empty", normalized: raw, residual: "" };
    var residual = stripFillers(raw);
    if (!residual) return { ok: false, reason: "filler", normalized: raw, residual: residual };

    if (residual.length === 1 && !SHORT_VALID.has(residual)) {
      return { ok: false, reason: "short", normalized: raw, residual: residual };
    }
    if (durationMs && durationMs < VAD.minUtteranceMs && raw.length <= 2 && residual.length <= 1) {
      return { ok: false, reason: "too-short-audio", normalized: raw, residual: residual };
    }
    return { ok: true, reason: "valid", normalized: raw, residual: residual };
  }

  function splitSpeechTextClient(input, maxChars, firstMaxChars) {
    var text = String(input || "").replace(/\s+/g, " ").trim();
    if (!text) return [];
    var max = clamp(Number(maxChars) || VAD.ttsChunk, 24, 140);
    var firstMax = clamp(Number(firstMaxChars) || max, 24, max);
    var units = text.match(/[\s\S]+?[。！？!?；;，、,：:\n]|[\s\S]+$/g) || [text];
    var chunks = [];
    var current = "";
    var limit = firstMax;

    function pushCurrent() {
      var value = current.trim();
      if (value) chunks.push(value);
      current = "";
      limit = max;
    }

    units.forEach(function (rawUnit) {
      var unit = String(rawUnit || "").trim();
      while (unit && Array.from(unit).length > limit) {
        if (current) pushCurrent();
        var chars = Array.from(unit);
        var windowChars = chars.slice(0, limit);
        var windowText = windowChars.join("");
        var cut = -1;
        ["，", "、", "；", ",", ":", "：", " "].forEach(function (sep) {
          var index = windowText.lastIndexOf(sep);
          if (index > cut) cut = index;
        });
        var cutChars = cut >= Math.floor(limit * 0.45) ? Array.from(windowText.slice(0, cut + 1)).length : limit;
        var cutStringLength = chars.slice(0, cutChars).join("").length;
        chunks.push(unit.slice(0, cutStringLength).trim());
        unit = unit.slice(cutStringLength).trim();
        limit = max;
      }
      if (!unit) return;
      if (current && Array.from(current + unit).length > limit) pushCurrent();
      current += unit;
      if (Array.from(current).length >= limit) pushCurrent();
    });
    if (current.trim()) pushCurrent();
    return chunks.filter(Boolean);
  }

  function createSpeechChunker() {
    var buffer = "";
    var firstPending = true;
    var weakPunctuation = /[，、,：:]/;
    var strongPunctuation = /[。！？!?；;\n]/;

    function cutAt(index) {
      var piece = buffer.slice(0, index + 1);
      buffer = buffer.slice(index + 1);
      var limit = firstPending ? VAD.ttsFirstChunk : VAD.ttsChunk;
      var pieces = splitSpeechTextClient(piece, VAD.ttsChunk, limit);
      if (pieces.length) firstPending = false;
      return pieces;
    }

    return {
      push: function (delta) {
        buffer += String(delta || "");
        var result = [];
        var guard = 0;
        while (buffer && guard < 20) {
          guard += 1;
          var chars = Array.from(buffer);
          var target = firstPending ? VAD.ttsFirstChunk : VAD.ttsChunk;
          var strongIndex = -1;
          for (var i = 0; i < chars.length; i += 1) {
            if (strongPunctuation.test(chars[i])) { strongIndex = getStringIndex(buffer, chars, i); break; }
          }
          if (strongIndex >= 0) {
            result.push.apply(result, cutAt(strongIndex));
            continue;
          }
          if (chars.length >= target + 18) {
            var cutChar = -1;
            for (var j = Math.min(target, chars.length - 1); j >= Math.floor(target * 0.45); j -= 1) {
              if (weakPunctuation.test(chars[j - 1])) { cutChar = j; break; }
            }
            if (cutChar < 0) cutChar = target;
            var stringIndex = chars.slice(0, cutChar).join("").length - 1;
            result.push.apply(result, cutAt(stringIndex));
            continue;
          }
          break;
        }
        return result;
      },
      flush: function () {
        var rest = buffer;
        buffer = "";
        if (!rest.trim()) return [];
        var limit = firstPending ? VAD.ttsFirstChunk : VAD.ttsChunk;
        var pieces = splitSpeechTextClient(rest, VAD.ttsChunk, limit);
        firstPending = false;
        return pieces;
      }
    };
  }

  function getStringIndex(fullString, chars, charIndex) {
    // Array.from handles code points; map character index back to UTF-16 string index.
    return chars.slice(0, charIndex + 1).join("").length - 1;
  }

  function createVadState() {
    return {
      noiseFloor: 0.012,
      calibratedAt: 0,
      frames: [],
      preRoll: [],
      preRollMs: 0,
      active: false,
      sustained: false,
      lastSustainedAt: 0,
      segmentStartAt: 0,
      voiceStartAt: 0,
      lastVoiceAt: 0,
      lastSpeechEndAt: 0,
      lastSpeechDurationMs: 0,
      segmentMaxRms: 0,
      startedAt: 0,
      lastNoiseWarnAt: 0,
      maxSegmentTimer: null
    };
  }

  function createMetrics(speechEndAt, source) {
    return {
      source: source || "asr",
      speechEndAt: speechEndAt || now(),
      submitAt: now(),
      firstTokenAt: 0,
      firstSentenceAt: 0,
      firstTtsStartAt: 0,
      firstAudioReadyAt: 0,
      firstPlayAt: 0,
      chunkCount: 0,
      retryCount: 0,
      failedChunks: 0,
      fallback: "",
      mode: "stream",
      model: "",
      interrupted: false
    };
  }

  var vc = {
    running: false,
    sessionId: 0,
    turnId: 0,
    state: "off",
    statusDetail: "",
    forceMock: new URLSearchParams(location.search).get("mock") === "1",
    localEnvironment: isLocalEnvironment(),
    status: null,
    localMock: false,
    asrMode: null,
    ws: null,
    asrReconnectTimer: null,
    asrAttempts: 0,
    mockAsrTimers: [],
    stream: null,
    audioCtx: null,
    cueCtx: null,
    sourceNode: null,
    filterNode: null,
    processor: null,
    pcmQueue: [],
    queuedSamples: 0,
    sendTimer: null,
    lastPcmSentAt: 0,
    threshold: 0.04,
    vad: createVadState(),
    messages: [],
    interimRow: null,
    interimBubble: null,
    streamRow: null,
    streamBubble: null,
    lastAssistantText: "",
    lastAssistantRow: null,
    turnController: null,
    speech: null,
    asrSegments: new Map(),
    latestInterim: null,
    earlyCommitTimer: null,
    earlyCommitWaits: 0,
    committedIndexes: new Map(),
    recentCommits: [],
    bargeIndex: -1,
    echoGuard: { text: "", chunks: [], current: "", active: false, endedAt: 0 },
    metrics: null,
    filterTimer: null,
    mockPhraseIndex: 0,
    debugAudioFrames: 0
  };

  function isLocalEnvironment() {
    return location.protocol === "file:" || ["localhost", "127.0.0.1", ""].indexOf(location.hostname) >= 0;
  }

  function currentSession(sessionId) {
    return vc.running && vc.sessionId === sessionId;
  }

  function currentTurn(turnId, sessionId) {
    return currentSession(sessionId) && vc.turnId === turnId;
  }

  function isOutputActive() {
    return Boolean(vc.turnController || vc.speech || vc.state === "thinking" || vc.state === "speaking");
  }

  function transition(nextState, detail) {
    vc.state = nextState;
    vc.statusDetail = typeof detail === "string" ? detail : "";
    renderState();
  }

  function renderState() {
    var box = $("vcState");
    if (!box) return;
    var text = vc.statusDetail || STATE_TEXT[vc.state] || STATE_TEXT.off;
    var tone = vc.state === "listening" || vc.state === "hearing" ? "listening"
      : vc.state === "thinking" || vc.state === "recognizing" || vc.state === "starting" ? "busy"
      : vc.state === "speaking" ? "speaking"
      : vc.state === "error" ? "error" : "";
    box.className = "state" + (tone ? " " + tone : "");
    var label = box.querySelector("span");
    if (label) label.textContent = text;
  }

  function addChatMsg(role, text, options) {
    options = options || {};
    var area = $("chatArea");
    var row = document.createElement("div");
    row.className = "chat-msg " + role + (options.interim ? " interim" : "") + (options.streaming ? " streaming-row" : "");
    var bubble = document.createElement("div");
    bubble.className = "chat-bubble" + (options.streaming ? " streaming" : "");
    bubble.textContent = text || "";
    row.appendChild(bubble);
    area.appendChild(row);
    area.scrollTop = area.scrollHeight;
    return { row: row, bubble: bubble };
  }

  function addBubbleNote(bubble, note, className) {
    if (!bubble || bubble.querySelector(".bubble-note")) return;
    var el = document.createElement("div");
    el.className = "bubble-note " + (className || "");
    el.textContent = note;
    bubble.appendChild(el);
  }

  function showInterimBubble(text) {
    if (!vc.interimBubble) {
      var ref = addChatMsg("user", text || "…", { interim: true });
      vc.interimRow = ref.row;
      vc.interimBubble = ref.bubble;
    } else {
      vc.interimBubble.textContent = text || "…";
    }
    $("chatArea").scrollTop = $("chatArea").scrollHeight;
  }

  function finalizeInterimBubble(text) {
    if (vc.interimBubble) {
      vc.interimBubble.textContent = text;
      if (vc.interimRow) vc.interimRow.classList.remove("interim");
      vc.interimBubble = null;
      vc.interimRow = null;
      return;
    }
    addChatMsg("user", text);
  }

  function removeInterimBubble() {
    if (vc.interimRow && vc.interimRow.parentNode) vc.interimRow.parentNode.removeChild(vc.interimRow);
    vc.interimBubble = null;
    vc.interimRow = null;
  }

  function ensureStreamBubble() {
    if (!vc.streamBubble) {
      var ref = addChatMsg("assistant", "", { streaming: true });
      vc.streamRow = ref.row;
      vc.streamBubble = ref.bubble;
    }
    return vc.streamBubble;
  }

  function updateStreamBubble(text) {
    var bubble = ensureStreamBubble();
    bubble.textContent = text;
    $("chatArea").scrollTop = $("chatArea").scrollHeight;
  }

  function markStreamInterrupted(reason, didInterruptOutput) {
    if (vc.streamBubble) {
      if (!vc.streamBubble.textContent.trim()) {
        if (vc.streamRow && vc.streamRow.parentNode) vc.streamRow.parentNode.removeChild(vc.streamRow);
      } else {
        vc.streamBubble.classList.remove("streaming");
        addBubbleNote(vc.streamBubble, "已打断，未完成的生成已停止", "warn");
      }
      vc.streamBubble = null;
      vc.streamRow = null;
    } else if (didInterruptOutput && reason !== "replay" && vc.lastAssistantBubble) {
      addBubbleNote(vc.lastAssistantBubble, "播报已打断，残余音频与队列已清空", "warn");
    }
  }

  function finalizeAssistantBubble(text) {
    if (vc.streamBubble) {
      vc.streamBubble.textContent = text;
      vc.streamBubble.classList.remove("streaming");
      addReplayAction(vc.streamRow, text);
      vc.lastAssistantBubble = vc.streamBubble;
      vc.lastAssistantRow = vc.streamRow;
      vc.streamBubble = null;
      vc.streamRow = null;
    } else {
      var ref = addChatMsg("assistant", text);
      addReplayAction(ref.row, text);
      vc.lastAssistantBubble = ref.bubble;
      vc.lastAssistantRow = ref.row;
    }
    $("chatArea").scrollTop = $("chatArea").scrollHeight;
  }

  function addReplayAction(row, text) {
    if (!row) return;
    var actions = document.createElement("div");
    actions.className = "msg-actions";
    var button = document.createElement("button");
    button.type = "button";
    button.className = "msg-replay";
    button.textContent = "重播本段";
    button.addEventListener("click", function () {
      void replayAssistantText(text);
    });
    actions.appendChild(button);
    row.appendChild(actions);
  }

  function recordFiltered(text, reason) {
    var labels = {
      empty: "空识别",
      filler: "语气词/无意义短音",
      short: "单字杂音",
      "too-short-audio": "过短声音",
      echo: "扬声器回声",
      stale: "缺少近期人声",
      "noise-feature": "稳态噪声/非人声学特征",
      duplicate: "重复结果"
    };
    var label = labels[reason] || "无效声音";
    var preview = String(text || "").slice(0, 18);
    var message = "已过滤" + label + (preview ? "：“" + preview + "”" : "");
    var el = $("filterInfo");
    if (el) {
      el.textContent = message;
      el.title = message;
      el.classList.add("show");
      clearTimeout(vc.filterTimer);
      vc.filterTimer = setTimeout(function () {
        el.classList.remove("show");
        el.textContent = "";
      }, 4200);
    }
    console.debug("[voice] filtered:", reason, text);
  }

  function renderMetrics() {
    var box = $("metricsLine");
    if (!box || !vc.metrics) return;
    var m = vc.metrics;
    function line(label, value) {
      var span = document.createElement("span");
      span.className = "metric";
      span.textContent = label + " " + (value == null ? "—" : Math.round(value) + "ms");
      return span;
    }
    box.textContent = "";
    box.hidden = false;
    var total = m.firstPlayAt ? m.firstPlayAt - m.speechEndAt : null;
    box.appendChild(line("说完→提交", m.submitAt - m.speechEndAt));
    box.appendChild(line("提交→首句", m.firstSentenceAt ? m.firstSentenceAt - m.submitAt : (m.firstTokenAt ? m.firstTokenAt - m.submitAt : null)));
    box.appendChild(line("首句合成", m.firstAudioReadyAt && m.firstTtsStartAt ? m.firstAudioReadyAt - m.firstTtsStartAt : null));
    box.appendChild(line("起播等待", m.firstPlayAt && m.firstAudioReadyAt ? m.firstPlayAt - m.firstAudioReadyAt : null));
    var totalEl = line("说完→首音", total);
    totalEl.classList.add("total");
    box.appendChild(totalEl);
    if (m.retryCount) {
      var retry = document.createElement("span");
      retry.className = "metric retry";
      retry.textContent = "TTS 重试 " + m.retryCount + " 次";
      box.appendChild(retry);
    }
    if (m.fallback) {
      var fb = document.createElement("span");
      fb.className = "metric fallback";
      fb.textContent = "兜底：" + (m.fallback === "browser-tts" ? "浏览器朗读" : m.fallback);
      box.appendChild(fb);
    }
  }

  function updateVolumeBar(rms, threshold, zcr) {
    var fill = $("volFill");
    if (fill) {
      fill.style.width = clamp((rms / 0.22) * 100, 0, 100) + "%";
      var speechLike = zcr >= 0.004 && zcr <= 0.46;
      fill.style.background = rms >= threshold && speechLike ? "var(--live)" : (rms >= threshold ? "var(--warn)" : "#52635e");
    }
    var info = $("vadInfo");
    if (info) {
      var speechLikeMs = vc.vad.frames.reduce(function (sum, frame) { return sum + (frame.speechLike ? frame.durationMs : 0); }, 0);
      info.textContent = "底噪 " + vc.vad.noiseFloor.toFixed(3)
        + " · 触发 " + threshold.toFixed(3)
        + " · 类人声 " + Math.round(speechLikeMs) + "ms"
        + " · 过零率 " + (zcr || 0).toFixed(3);
    }
  }

  function computeThreshold() {
    var floor = vc.vad.noiseFloor || 0.01;
    var adaptive = floor * 2.1 + 0.006;
    var threshold = Math.max(vc.threshold, adaptive);
    if (vc.state === "speaking") threshold *= 1.12; // 外放时给回声残留留一点余量
    return clamp(threshold, 0.012, 0.22);
  }

  function downsampleTo16k(input, inputRate) {
    if (inputRate === 16000) return floatToPcm16(input);
    var ratio = inputRate / 16000;
    var length = Math.max(1, Math.round(input.length / ratio));
    var output = new Int16Array(length);
    var inputOffset = 0;
    for (var i = 0; i < length; i += 1) {
      var nextOffset = Math.min(input.length, Math.round((i + 1) * ratio));
      var sum = 0;
      var count = 0;
      for (var j = inputOffset; j < nextOffset; j += 1) { sum += input[j]; count += 1; }
      var sample = count ? sum / count : input[Math.min(input.length - 1, Math.floor(i * ratio))] || 0;
      output[i] = floatToPcm16Sample(sample);
      inputOffset = nextOffset;
    }
    return output;
  }

  function floatToPcm16(input) {
    var output = new Int16Array(input.length);
    for (var i = 0; i < input.length; i += 1) output[i] = floatToPcm16Sample(input[i]);
    return output;
  }

  function floatToPcm16Sample(sample) {
    var s = clamp(sample, -1, 1);
    return s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }

  function computeRms(data) {
    var sum = 0;
    for (var i = 0; i < data.length; i += 1) sum += data[i] * data[i];
    return Math.sqrt(sum / Math.max(1, data.length));
  }

  function computeZcrPcm(pcm) {
    var crossings = 0;
    for (var i = 1; i < pcm.length; i += 1) {
      if ((pcm[i - 1] < 0 && pcm[i] >= 0) || (pcm[i - 1] >= 0 && pcm[i] < 0)) crossings += 1;
    }
    return crossings / Math.max(1, pcm.length - 1);
  }

  function processAudioBuffer(data, inputRate) {
    if (!vc.running || !data || !data.length) return;
    var sampleRate = inputRate || (vc.audioCtx && vc.audioCtx.sampleRate) || 16000;
    var frameMs = (data.length / sampleRate) * 1000;
    var rms = computeRms(data);
    var pcm16 = downsampleTo16k(data, sampleRate);
    var zcr = computeZcrPcm(pcm16);
    var t = now();
    var threshold = computeThreshold();
    // 85Hz 高通后，人声通常不会长期落在极低/极高过零率区间；白噪声约 0.5。
    var speechLike = rms >= threshold && zcr >= 0.004 && zcr <= 0.46;
    updateVolumeBar(rms, threshold, zcr);

    var vad = vc.vad;
    if (!vad.startedAt) vad.startedAt = t;

    // 只从低于门限的安静帧学习底噪；不能用用户开口的第一帧直接抬高噪声底。
    // 启动后的短校准窗内学习快一些，之后慢速跟踪环境变化；播报/思考时冻结，避免学入回声。
    if (!vad.active && !isOutputActive() && rms < threshold * 0.9) {
      var calibrationWindow = t - vad.startedAt < 1200;
      var alpha = calibrationWindow ? 0.18 : 0.05;
      vad.noiseFloor = clamp(
        vad.noiseFloor * (1 - alpha) + Math.max(0.0008, rms) * alpha,
        0.0008,
        0.08
      );
      if (calibrationWindow) vad.calibratedAt = t;
    }

    vad.frames.push({ t: t, durationMs: frameMs, voiced: rms >= threshold, speechLike: speechLike, rms: rms, zcr: zcr });
    while (vad.frames.length && t - vad.frames[0].t > VAD.windowMs) vad.frames.shift();
    var voicedWindowMs = vad.frames.reduce(function (sum, frame) {
      return sum + (frame.voiced ? frame.durationMs : 0);
    }, 0);
    var speechLikeWindowMs = vad.frames.reduce(function (sum, frame) {
      return sum + (frame.speechLike ? frame.durationMs : 0);
    }, 0);

    if (!vad.active) {
      vad.preRoll.push({ samples: pcm16, durationMs: frameMs, t: t });
      vad.preRollMs += frameMs;
      while (vad.preRollMs > VAD.preRollMs && vad.preRoll.length > 1) {
        var old = vad.preRoll.shift();
        vad.preRollMs -= old.durationMs;
      }

      var nonSpeechVoicedMs = Math.max(0, voicedWindowMs - speechLikeWindowMs);
      if (nonSpeechVoicedMs >= VAD.activationMs && t - (vad.lastNoiseWarnAt || 0) > 1800) {
        vad.lastNoiseWarnAt = t;
        recordFiltered("", "noise-feature");
      }

      if (speechLikeWindowMs >= VAD.activationMs && speechLike) {
        vad.active = true;
        vad.sustained = speechLikeWindowMs >= (isOutputActive() ? VAD.bargeActivationMs : VAD.activationMs);
        if (vad.sustained) vad.lastSustainedAt = t;
        vad.segmentStartAt = vad.preRoll.length ? vad.preRoll[0].t : t;
        vad.voiceStartAt = t;
        vad.lastVoiceAt = t;
        vad.segmentMaxRms = rms;
        vad.preRoll.forEach(function (chunk) { enqueuePcm(chunk.samples); });
        vad.preRoll = [];
        vad.preRollMs = 0;
        onSpeechStart();
      }
    } else {
      enqueuePcm(pcm16);
      vad.segmentMaxRms = Math.max(vad.segmentMaxRms, rms);
      if (rms >= threshold) {
        vad.lastVoiceAt = t;
        if (!vad.sustained) {
          var required = isOutputActive() ? VAD.bargeActivationMs : VAD.activationMs;
          if (speechLikeWindowMs >= required) {
            vad.sustained = true;
            vad.lastSustainedAt = t;
            onSustainedVoice();
          }
        }
      }

      var reachedEnd = t - vad.lastVoiceAt >= VAD.endpointSilenceMs;
      var tooLong = t - vad.segmentStartAt >= VAD.maxSegmentMs;
      if (reachedEnd || tooLong) {
        var durationMs = Math.max(frameMs, vad.lastVoiceAt - vad.segmentStartAt);
        vad.active = false;
        vad.sustained = false;
        for (var s = 0; s < 6; s += 1) enqueueSilence(110); // 给服务端 VAD 送尾静音
        onSpeechEnd({ durationMs: durationMs, endAt: vad.lastVoiceAt, maxRms: vad.segmentMaxRms });
        vad.frames = [];
      }
    }
  }

  function onSpeechStart() {
    if (isOutputActive()) {
      transition(vc.state, "听到人声，需持续约 0.3 秒并识别为有效语句才打断…");
    } else {
      transition(STATE_LISTENING_OR_HEARING(), "听到声音，正在确认是否为有效语音…");
    }
  }

  function STATE_LISTENING_OR_HEARING() {
    return vc.state === "recognizing" ? "recognizing" : "hearing";
  }

  function onSustainedVoice() {
    if (isOutputActive()) {
      transition(vc.state, "持续人声确认中，等待识别文本排除杂音/回声…");
    }
  }

  function onSpeechEnd(info) {
    var vad = vc.vad;
    vad.lastSpeechEndAt = info.endAt || now();
    vad.lastSpeechDurationMs = info.durationMs || 0;

    if (vc.asrMode === "mock") {
      if (!isOutputActive()) transition("recognizing", "模拟识别中…");
      simulateMockRecognition(vad.lastSpeechDurationMs);
    } else if (vc.asrMode === "real") {
      scheduleEarlyCommit();
      if (!isOutputActive()) transition("recognizing", "正在识别这句话…");
      else transition(vc.state, "人声结束，等待识别确认是否打断…");
    } else {
      transition("listening", "文本模拟模式：点击“模拟一句”注入识别结果");
    }
  }

  function enqueuePcm(samples) {
    if (!samples || !samples.length) return;
    vc.pcmQueue.push(samples);
    vc.queuedSamples += samples.length;
    var maxSamples = 16000 * 8;
    while (vc.queuedSamples > maxSamples && vc.pcmQueue.length > 1) {
      var removed = vc.pcmQueue.shift();
      vc.queuedSamples -= removed.length;
    }
  }

  function enqueueSilence(durationMs) {
    var length = Math.round(16000 * durationMs / 1000);
    enqueuePcm(new Int16Array(length));
  }

  function flushPcmQueue() {
    if (!vc.running || vc.asrMode !== "real" || !vc.ws || vc.ws.readyState !== WebSocket.OPEN) return;
    var t = now();
    if (vc.pcmQueue.length) {
      var total = 0;
      vc.pcmQueue.forEach(function (chunk) { total += chunk.length; });
      var merged = new Int16Array(total);
      var offset = 0;
      vc.pcmQueue.forEach(function (chunk) { merged.set(chunk, offset); offset += chunk.length; });
      vc.pcmQueue = [];
      vc.queuedSamples = 0;
      try { vc.ws.send(merged.buffer); } catch (err) { console.debug("[voice] send pcm failed", err); }
      vc.lastPcmSentAt = t;
    } else if (t - vc.lastPcmSentAt > VAD.keepAliveMs) {
      var silence = new Int16Array(Math.round(16000 * 0.1));
      try { vc.ws.send(silence.buffer); } catch (err) {}
      vc.lastPcmSentAt = t;
    }
  }

  async function startVoiceChat(options) {
    if (vc.running) return;
    options = options || {};
    unlockAudioPlayback();
    vc.running = true;
    vc.sessionId += 1;
    vc.turnId += 1;
    resetSessionState();
    $("btnStart").disabled = true;
    $("btnStop").hidden = false;
    $("btnReplay").disabled = true;

    if (options.virtualAudio) {
      initMockAsr("虚拟音频注入模式：可通过 window.__voiceTest 注入音频帧");
      return;
    }

    if (options.textOnly || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      startTextOnlySession(options.textOnly ? "文本/模拟输入模式：可点击“模拟一句”" : "当前浏览器不支持麦克风，已进入文本模拟模式");
      return;
    }

    transition("starting", "正在请求麦克风权限…");
    var sessionId = vc.sessionId;
    var stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (err) {
      if (!currentSession(sessionId)) return;
      var canMock = vc.forceMock || vc.localMock || (vc.status && vc.status.mock && vc.status.mock.asr) || vc.localEnvironment;
      if (canMock) {
        startTextOnlySession("麦克风不可用，已进入文本/模拟输入模式；可点“模拟一句”");
      } else {
        stopVoiceChat("麦克风权限被拒绝或不可用，请在浏览器地址栏允许麦克风，或打开独立 demo.html 体验。", "error");
      }
      return;
    }

    if (!currentSession(sessionId)) {
      stream.getTracks().forEach(function (track) { track.stop(); });
      return;
    }

    vc.stream = stream;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      vc.audioCtx = new Ctx({ sampleRate: 16000 });
      if (vc.audioCtx.state === "suspended") await vc.audioCtx.resume().catch(function () {});
      var source = vc.audioCtx.createMediaStreamSource(stream);
      var highpass = vc.audioCtx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 85;
      highpass.Q.value = 0.7;
      var processor = vc.audioCtx.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = function (event) {
        try {
          processAudioBuffer(event.inputBuffer.getChannelData(0), event.inputBuffer.sampleRate || vc.audioCtx.sampleRate);
        } catch (err) { console.error("[voice] audio process error", err); }
      };
      source.connect(highpass);
      highpass.connect(processor);
      processor.connect(vc.audioCtx.destination);
      vc.sourceNode = source;
      vc.filterNode = highpass;
      vc.processor = processor;
      vc.vad.calibratedAt = 0;
      startAsrConnection();
    } catch (err) {
      console.error(err);
      var allowMock = vc.forceMock || vc.localEnvironment || (vc.status && vc.status.mock && vc.status.mock.asr);
      if (allowMock) startTextOnlySession("音频图初始化失败，已进入文本/模拟输入模式");
      else stopVoiceChat("音频初始化失败，请更换 Chrome/Edge 后重试。", "error");
    }
  }

  function resetSessionState() {
    clearTimeout(vc.asrReconnectTimer);
    clearTimeout(vc.earlyCommitTimer);
    vc.mockAsrTimers.forEach(clearTimeout);
    vc.mockAsrTimers = [];
    vc.asrReconnectTimer = null;
    vc.earlyCommitTimer = null;
    vc.earlyCommitWaits = 0;
    vc.asrAttempts = 0;
    vc.asrMode = null;
    vc.ws = null;
    vc.pcmQueue = [];
    vc.queuedSamples = 0;
    vc.lastPcmSentAt = now();
    vc.vad = createVadState();
    vc.asrSegments = new Map();
    vc.latestInterim = null;
    vc.committedIndexes = new Map();
    vc.recentCommits = [];
    vc.bargeIndex = -1;
    vc.echoGuard = { text: "", chunks: [], current: "", active: false, endedAt: 0 };
    vc.metrics = null;
    vc.lastAssistantText = "";
    vc.lastAssistantBubble = null;
    vc.lastAssistantRow = null;
    removeInterimBubble();
    if (vc.streamBubble && vc.streamRow && vc.streamRow.parentNode) vc.streamRow.parentNode.removeChild(vc.streamRow);
    vc.streamBubble = null;
    vc.streamRow = null;
    $("metricsLine").hidden = true;
    $("metricsLine").textContent = "";
    $("btnReplay").disabled = true;
  }

  function startTextOnlySession(detail) {
    vc.asrMode = "injection";
    vc.lastPcmSentAt = now();
    playCue(620, 0.1, 0.08);
    transition("listening", detail || "文本模拟模式：点击“模拟一句”注入识别结果");
  }

  async function startAsrConnection() {
    if (!vc.running) return;
    var sessionId = vc.sessionId;
    if (vc.forceMock) {
      initMockAsr("已通过 ?mock=1 启用前端模拟识别");
      return;
    }

    transition("starting", "正在连接实时识别…");
    var sign = null;
    var response = null;
    try {
      response = await fetch(API_BASE + "/asr-sign", { signal: AbortSignal.timeout(8000) });
      sign = await response.json().catch(function () { return null; });
    } catch (err) {
      if (!currentSession(sessionId)) return;
      if (canUseClientMock()) initMockAsr("识别签名接口不可达，已切换前端模拟识别");
      else stopVoiceChat("无法连接语音识别签名服务，请检查网络后重试，或打开 demo.html 体验。", "error");
      return;
    }

    if (!currentSession(sessionId)) return;
    if (response.ok && sign && sign.url) {
      initRealAsr(sign.url, sessionId);
    } else if (sign && sign.mock || canUseClientMock()) {
      initMockAsr((sign && sign.error) || "服务端未配置 ASR，已切换模拟识别");
    } else {
      stopVoiceChat((sign && sign.error) || "语音识别服务连接失败。", "error");
    }
  }

  function canUseClientMock() {
    return vc.forceMock || vc.localEnvironment || vc.localMock || (vc.status && vc.status.mock && vc.status.mock.asr);
  }

  function initRealAsr(url, sessionId) {
    var ws;
    try { ws = new WebSocket(url); } catch (err) {
      scheduleAsrReconnect(sessionId);
      return;
    }
    vc.ws = ws;
    vc.asrMode = "real";
    ws.binaryType = "arraybuffer";

    ws.onopen = function () {
      if (!currentSession(sessionId)) { try { ws.close(); } catch (e) {} return; }
      vc.asrAttempts = 0;
      vc.asrSegments = new Map();
      vc.committedIndexes = new Map();
      vc.lastPcmSentAt = now();
      clearInterval(vc.sendTimer);
      vc.sendTimer = setInterval(flushPcmQueue, 90);
      playCue(600, 0.1, 0.08);
      transition("listening");
    };

    ws.onmessage = function (event) {
      try {
        var data = JSON.parse(event.data);
        if (data.code && data.code !== 0) {
          console.debug("[voice] asr error", data);
          transition(vc.state === "off" ? "listening" : vc.state, "识别服务提示：" + String(data.message || data.code).slice(0, 80));
          return;
        }
        var result = data.result;
        if (!result || result.voice_text_str === undefined) return;
        var text = String(result.voice_text_str || "").trim();
        var index = Number(result.index || 0);
        var isFinal = Number(result.slice_type) === 2;
        handleAsrTranscript({ text: text, index: index, isFinal: isFinal, source: "asr" });
      } catch (err) { console.debug("[voice] bad asr message", err); }
    };

    ws.onerror = function () {
      if (currentSession(sessionId)) transition(vc.state, "识别连接异常，将自动重连…");
    };

    ws.onclose = function () {
      clearInterval(vc.sendTimer);
      vc.sendTimer = null;
      if (vc.ws === ws) vc.ws = null;
      if (currentSession(sessionId) && vc.running) scheduleAsrReconnect(sessionId);
    };
  }

  function scheduleAsrReconnect(sessionId) {
    clearTimeout(vc.asrReconnectTimer);
    if (!currentSession(sessionId) || !vc.running) return;
    vc.asrAttempts += 1;
    var delay = Math.min(8000, 500 * Math.pow(1.7, Math.min(5, vc.asrAttempts - 1)));
    transition("starting", "识别连接断开，" + Math.round(delay / 100) / 10 + "s 后重连…");
    vc.asrReconnectTimer = setTimeout(function () {
      if (currentSession(sessionId) && vc.running) startAsrConnection();
    }, delay);
  }

  function initMockAsr(reason) {
    vc.asrMode = "mock";
    vc.ws = null;
    clearInterval(vc.sendTimer);
    vc.sendTimer = null;
    playCue(600, 0.1, 0.08);
    transition("listening", "模拟识别驱动就绪：持续人声结束后会生成模拟文本");
    if (reason) console.info("[voice] mock asr:", reason);
  }

  function scheduleEarlyCommit() {
    clearTimeout(vc.earlyCommitTimer);
    vc.earlyCommitWaits = 0;
    var startedAt = now();
    var tick = function () {
      if (!vc.running) return;
      var latest = vc.latestInterim;
      if (!latest || vc.committedIndexes.has(latest.index)) return;
      if (now() - latest.at < 150 && vc.earlyCommitWaits < 3) {
        vc.earlyCommitWaits += 1;
        vc.earlyCommitTimer = setTimeout(tick, 150);
        return;
      }
      var check = isMeaningfulTranscript(latest.text, vc.vad.lastSpeechDurationMs);
      if (!check.ok) return;
      vc.committedIndexes.set(latest.index, normalizeForCompare(latest.text));
      commitUserUtterance(latest.text, {
        index: latest.index,
        source: "early-asr",
        speechEndAt: vc.vad.lastSpeechEndAt || startedAt
      });
    };
    vc.earlyCommitTimer = setTimeout(tick, VAD.earlyCommitMs);
  }

  function handleAsrTranscript(payload) {
    if (!vc.running) return;
    var text = String(payload.text || "").trim();
    var index = Number.isFinite(payload.index) ? payload.index : 0;
    var isFinal = !!payload.isFinal;
    var source = payload.source || "asr";
    var t = now();

    if (source === "asr") {
      var recentSpeech = vc.vad.active || (vc.vad.lastSpeechEndAt && t - vc.vad.lastSpeechEndAt < 3200);
      if (!recentSpeech) {
        recordFiltered(text, "stale");
        return;
      }
    }

    if (text && isLikelyEcho(text)) {
      recordFiltered(text, "echo");
      return;
    }

    if (!isFinal) {
      if (!text) return;
      vc.asrSegments.set(index, { text: text, at: t });
      vc.latestInterim = { index: index, text: text, at: t };
      showInterimBubble(text);

      if (isOutputActive()) {
        var meaning = isMeaningfulTranscript(text, vc.vad.lastSpeechDurationMs);
        var sustainedRecently = vc.vad.sustained
          || (vc.vad.lastSustainedAt && t - vc.vad.lastSustainedAt < 2600)
          || source === "button" || source === "mock";
        if (meaning.ok && sustainedRecently && vc.bargeIndex !== index) {
          confirmBargeIn(text, index);
        }
      }
      return;
    }

    if (vc.earlyCommitTimer) {
      clearTimeout(vc.earlyCommitTimer);
      vc.earlyCommitTimer = null;
    }

    var segment = vc.asrSegments.get(index);
    var finalText = text || (segment && segment.text) || "";
    vc.asrSegments.delete(index);
    var check = isMeaningfulTranscript(finalText, payload.durationMs || vc.vad.lastSpeechDurationMs);

    if (!check.ok) {
      vc.committedIndexes.set(index, normalizeForCompare(finalText));
      removeInterimBubble();
      recordFiltered(finalText, check.reason);
      if (!isOutputActive()) transition("listening", "短音/语气词已过滤，请继续说…");
      return;
    }

    var committedText = vc.committedIndexes.get(index);
    if (committedText) {
      var finalNorm = normalizeForCompare(finalText);
      var similarity = textSimilarity(committedText, finalNorm);
      var prefixMatch = finalNorm.indexOf(committedText.slice(0, Math.min(12, committedText.length))) === 0;
      if (similarity >= 0.68 || prefixMatch) {
        removeInterimBubble();
        return;
      }
      if (vc.turnController && vc.metrics && !vc.metrics.firstSentenceAt && !vc.metrics.firstTokenAt) {
        abortActiveTurn("asr-final-reconcile");
        removeInterimBubble();
        vc.committedIndexes.delete(index);
        vc.committedIndexes.set(index, finalNorm);
        finalizeInterimBubble(finalText);
        commitUserUtterance(finalText, { index: index, source: "asr-final-reconcile", speechEndAt: vc.vad.lastSpeechEndAt });
        return;
      }
      removeInterimBubble();
      return;
    }

    var norm = normalizeForCompare(finalText);
    var duplicate = vc.recentCommits.some(function (item) {
      return t - item.at < VAD.duplicateWindowMs && textSimilarity(item.norm, norm) >= 0.86;
    });
    if (duplicate) {
      vc.committedIndexes.set(index, norm);
      removeInterimBubble();
      recordFiltered(finalText, "duplicate");
      return;
    }

    vc.committedIndexes.set(index, norm);
    vc.recentCommits.push({ norm: norm, at: t, index: index });
    while (vc.recentCommits.length > 8) vc.recentCommits.shift();
    finalizeInterimBubble(finalText);
    void commitUserUtterance(finalText, {
      index: index,
      source: source,
      speechEndAt: vc.vad.lastSpeechEndAt || t
    });
  }

  function confirmBargeIn(text, index) {
    if (vc.bargeIndex === index && vc.state === "hearing") return;
    vc.bargeIndex = index;
    abortActiveTurn("barge-in");
    transition("hearing", "已确认持续有效人声，停止播报并清空残余音频…");
    playCue(520, 0.08, 0.06);
  }

  function isLikelyEcho(text) {
    var guard = vc.echoGuard;
    var recent = guard.active || (guard.endedAt && now() - guard.endedAt < VAD.echoWindowMs);
    if (!recent || !guard.chunks.length) return false;
    var normalized = normalizeForCompare(text);
    if (normalized.length < 2) return false;

    for (var i = guard.chunks.length - 1; i >= 0; i -= 1) {
      var chunk = guard.chunks[i];
      if (now() - chunk.at > VAD.echoWindowMs) continue;
      if (chunk.norm.length >= 3 && chunk.norm.indexOf(normalized) >= 0 && normalized.length >= 3) return true;
      if (normalized.length >= 4 && normalized.indexOf(chunk.norm) >= 0 && chunk.norm.length >= 6) return true;
      if (textSimilarity(normalized, chunk.norm) >= 0.72) return true;
    }
    if (guard.text.length > normalized.length && guard.text.slice(-240).indexOf(normalized) >= 0 && normalized.length >= 4) return true;
    return false;
  }

  async function commitUserUtterance(userText, meta) {
    meta = meta || {};
    var text = String(userText || "").trim();
    var check = isMeaningfulTranscript(text, vc.vad.lastSpeechDurationMs);
    if (!check.ok) {
      recordFiltered(text, check.reason);
      if (!isOutputActive()) transition("listening", "短音/语气词已过滤，请继续说…");
      return;
    }

    // 去重已在 handleAsrTranscript 写入 recentCommits 前完成；这里不能再查一次，
    // 否则当前结果会命中自己刚写入的记录，导致真实 ASR 文本永远不进入模型。
    abortActiveTurn("new-utterance");
    var turnId = vc.turnId + 1;
    vc.turnId = turnId;
    var sessionId = vc.sessionId;
    var controller = new AbortController();
    vc.turnController = controller;

    vc.messages.push({ role: "user", content: text });
    if (vc.messages.length > 24) vc.messages = vc.messages.slice(-24);

    var submittedAt = now();
    vc.metrics = createMetrics(meta.speechEndAt || submittedAt, meta.source || "asr");
    vc.metrics.submitAt = submittedAt;
    renderMetrics();
    $("btnReplay").disabled = true;
    transition("thinking", "正在请求模型…");

    var speech = createSpeechSession(turnId, sessionId, controller.signal, vc.metrics);
    try {
      var fullText = "";
      var mode = "stream";
      var streamOk = false;

      if (shouldUseLocalMockChat()) {
        mode = "local-mock";
        fullText = await consumeLocalMockChat(text, speech, turnId, sessionId, controller.signal);
      } else {
        try {
          fullText = await consumeChatStream(speech, turnId, sessionId, controller.signal, vc.metrics);
          streamOk = true;
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted || !currentTurn(turnId, sessionId)) throw err;
          if (vc.metrics.firstTokenAt) {
            throw err;
          }
          console.warn("[voice] stream failed, fallback to /llm-chat", err);
          transition("thinking", "流式接口不可用，降级为整段回复…");
          mode = "non-stream";
          fullText = await requestFullChat(controller.signal);
          vc.metrics.mode = mode;
        }
      }

      if (!currentTurn(turnId, sessionId)) return;
      fullText = String(fullText || "").trim();
      if (!fullText) throw new Error("模型没有返回文本");

      if (!streamOk && mode !== "local-mock") {
        updateStreamBubble(fullText);
        var chunks = splitSpeechTextClient(fullText, VAD.ttsChunk, VAD.ttsFirstChunk);
        for (var i = 0; i < chunks.length; i += 1) {
          if (controller.signal.aborted) throw abortError();
          if (!vc.metrics.firstSentenceAt) vc.metrics.firstSentenceAt = now();
          await submitSpeechText(speech, chunks[i]);
        }
        closeSpeechQueue(speech);
      } else if (mode === "local-mock") {
        // consumeLocalMockChat already enqueues and closes.
      }

      vc.messages.push({ role: "assistant", content: fullText });
      vc.lastAssistantText = fullText;
      finalizeAssistantBubble(fullText);
      $("btnReplay").disabled = false;
      renderMetrics();
      await speech.done;

      if (!currentTurn(turnId, sessionId)) return;
      vc.turnController = null;
      if (speech.failedChunks > 0 && speech.spokenChars === 0) {
        transition("error", "语音合成和浏览器朗读都失败了；文字已保留，可点“重播本段”重试。");
      } else if (speech.failedChunks > 0) {
        transition("listening", "部分段落云端合成失败，已用浏览器朗读兜底；可点“重播本段”。");
      } else {
        transition("listening");
      }
      renderMetrics();
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || !currentTurn(turnId, sessionId)) {
        // 打断路径已经完成状态切换；这里不能用旧轮次覆盖新状态。
        return;
      }
      console.error("[voice] turn failed", err);
      cancelSpeechPlayback();
      if (vc.streamBubble && vc.streamBubble.textContent.trim()) {
        vc.streamBubble.classList.remove("streaming");
        addBubbleNote(vc.streamBubble, "生成中断：" + (err.message || "请重试"), "error");
        vc.streamBubble = null;
        vc.streamRow = null;
      } else {
        removeEmptyStreamRow();
      }
      vc.turnController = null;
      transition("error", err.message || "模型调用失败，请继续说或点“模拟一句”。");
    }
  }

  function removeEmptyStreamRow() {
    if (vc.streamRow && vc.streamRow.parentNode && !vc.streamBubble.textContent.trim()) {
      vc.streamRow.parentNode.removeChild(vc.streamRow);
    }
    vc.streamBubble = null;
    vc.streamRow = null;
  }

  function shouldUseLocalMockChat() {
    if (vc.forceMock) return true;
    if (vc.status && vc.status.mock && vc.status.mock.llm) return false; // 服务端模拟驱动仍走 HTTP
    return vc.localMock && vc.localEnvironment;
  }

  async function requestFullChat(signal) {
    var response = await fetch(API_BASE + "/llm-chat", {
      method: "POST",
      signal: signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(chatRequestBody())
    });
    var data = await response.json().catch(function () { return ({}); });
    if (!response.ok || !data.text) {
      var err = new Error(data.error || "模型回复失败");
      err.status = response.status;
      throw err;
    }
    if (data.model) updateModelTitle(data.model, data.fallback, data.mock);
    return data.text;
  }

  function chatRequestBody() {
    return {
      messages: vc.messages.slice(-24),
      search: $("searchToggle").checked,
      model: $("voiceModelSelect").value
    };
  }

  async function consumeChatStream(speech, turnId, sessionId, signal, metrics) {
    var response = await fetch(API_BASE + "/llm-stream", {
      method: "POST",
      signal: signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(chatRequestBody())
    });

    if (!response.ok) {
      var errorData = await response.json().catch(function () { return ({}); });
      var httpError = new Error(errorData.error || "流式对话失败（" + response.status + "）");
      httpError.canFallback = response.status >= 500 || response.status === 404 || response.status === 503;
      httpError.status = response.status;
      throw httpError;
    }
    if (!response.body || !response.body.getReader) {
      var unsupported = new Error("浏览器不支持流式读取");
      unsupported.canFallback = true;
      throw unsupported;
    }

    var reader = response.body.getReader();
    var decoder = new TextDecoder();
    var buffer = "";
    var fullText = "";
    var chunker = createSpeechChunker();
    var metaReceived = false;

    while (true) {
      var read = await reader.read();
      if (read.done) break;
      buffer += decoder.decode(read.value, { stream: true });
      var separator = buffer.indexOf("\n\n");
      while (separator >= 0) {
        var rawEvent = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf("\n\n");
        var dataLines = rawEvent.split(/\r?\n/).filter(function (line) { return line.indexOf("data:") === 0; });
        if (!dataLines.length) continue;
        var event;
        try {
          event = JSON.parse(dataLines.map(function (line) { return line.slice(5).trim(); }).join("\n"));
        } catch (err) { continue; }

        if (event.type === "meta") {
          metaReceived = true;
          metrics.model = event.model || "";
          updateModelTitle(event.model, event.fallback, event.mock);
        } else if (event.type === "delta") {
          var delta = event.text || "";
          if (!delta) continue;
          if (!metrics.firstTokenAt) metrics.firstTokenAt = now();
          fullText += delta;
          updateStreamBubble(fullText);
          var pieces = chunker.push(delta);
          for (var i = 0; i < pieces.length; i += 1) {
            if (!metrics.firstSentenceAt) metrics.firstSentenceAt = now();
            await submitSpeechText(speech, pieces[i]);
          }
        } else if (event.type === "done") {
          if (event.text && event.text.length >= fullText.length) fullText = event.text;
        } else if (event.type === "error") {
          var streamError = new Error(event.error || "流式对话失败");
          streamError.canFallback = !!event.canFallback && !metrics.firstTokenAt;
          streamError.partialText = event.partialText || "";
          throw streamError;
        }
      }
    }

    var tailPieces = chunker.flush();
    for (var j = 0; j < tailPieces.length; j += 1) {
      if (!metrics.firstSentenceAt) metrics.firstSentenceAt = now();
      await submitSpeechText(speech, tailPieces[j]);
    }
    closeSpeechQueue(speech);
    if (!metaReceived) metrics.mode = "stream";
    return fullText.trim();
  }

  async function consumeLocalMockChat(userText, speech, turnId, sessionId, signal) {
    var reply = localMockReply(userText);
    var chunker = createSpeechChunker();
    updateStreamBubble("");
    var chars = Array.from(reply);
    for (var i = 0; i < chars.length; i += 3) {
      if (signal.aborted || !currentTurn(turnId, sessionId)) throw abortError();
      var piece = chars.slice(i, i + 3).join("");
      updateStreamBubble((vc.streamBubble ? vc.streamBubble.textContent : "") + piece);
      var pieces = chunker.push(piece);
      for (var j = 0; j < pieces.length; j += 1) {
        if (!vc.metrics.firstSentenceAt) vc.metrics.firstSentenceAt = now();
        await submitSpeechText(speech, pieces[j]);
      }
      await wait(18, signal).catch(function (err) { throw err; });
    }
    var tail = chunker.flush();
    for (var k = 0; k < tail.length; k += 1) await submitSpeechText(speech, tail[k]);
    closeSpeechQueue(speech);
    vc.metrics.mode = "local-mock";
    vc.metrics.firstTokenAt = vc.metrics.firstTokenAt || now();
    return reply;
  }

  function localMockReply(userText) {
    var q = String(userText || "").replace(/\s+/g, " ").slice(0, 70);
    return "我收到了你的模拟问题：" + q + "。当前前端离线模拟驱动不会请求真实模型。回答会按句切开，第一句优先播报，后续句子排队预取。你可以继续说话打断，系统会停止音频、清空队列并回到聆听。";
  }

  function createSpeechSession(turnId, sessionId, signal, metrics) {
    var session = {
      turnId: turnId,
      sessionId: sessionId,
      signal: signal,
      metrics: metrics,
      items: [],
      waiters: [],
      capacityWaiters: [],
      closed: false,
      audio: null,
      failedChunks: 0,
      failedTexts: [],
      spokenChars: 0,
      resolveDone: null,
      done: null
    };
    session.done = new Promise(function (resolve) { session.resolveDone = resolve; });
    vc.speech = session;
    session.worker = runSpeechWorker(session);
    return session;
  }

  async function submitSpeechText(session, text) {
    if (session.signal.aborted) throw abortError();
    while (session.items.length >= VAD.prefetchChunks && !session.closed && !session.signal.aborted) {
      await new Promise(function (resolve) { session.capacityWaiters.push(resolve); });
    }
    if (session.signal.aborted) throw abortError();
    if (session.closed) throw new Error("语音播放队列已关闭");

    session.metrics.chunkCount += 1;
    if (!session.metrics.firstTtsStartAt) session.metrics.firstTtsStartAt = now();
    var audioPromise = requestTtsAudio(text, session.signal, session.metrics);
    audioPromise.catch(function () { /* worker handles rejection; avoid unhandled rejection on cancel */ });
    session.items.push({ text: text, audioPromise: audioPromise });
    if (session.waiters.length) {
      var resolveWaiter = session.waiters.shift();
      resolveWaiter();
    }
  }

  function closeSpeechQueue(session) {
    if (session.closed) return;
    session.closed = true;
    while (session.waiters.length) session.waiters.shift()(null);
    while (session.capacityWaiters.length) session.capacityWaiters.shift()();
  }

  function nextSpeechItem(session) {
    return new Promise(function (resolve) {
      function tryResolve() {
        if (session.items.length) {
          var item = session.items.shift();
          pumpCapacity(session);
          resolve(item);
          return true;
        }
        if (session.closed || session.signal.aborted) {
          pumpCapacity(session);
          resolve(null);
          return true;
        }
        return false;
      }
      if (tryResolve()) return;
      var waiter = function () {
        if (tryResolve()) {
          var index = session.waiters.indexOf(waiter);
          if (index >= 0) session.waiters.splice(index, 1);
        }
      };
      session.waiters.push(waiter);
      session.signal.addEventListener("abort", function onAbort() {
        session.signal.removeEventListener("abort", onAbort);
        var index = session.waiters.indexOf(waiter);
        if (index >= 0) session.waiters.splice(index, 1);
        pumpCapacity(session);
        resolve(null);
      }, { once: true });
    });
  }

  function pumpCapacity(session) {
    while (session.capacityWaiters.length && session.items.length < VAD.prefetchChunks) {
      session.capacityWaiters.shift()();
    }
  }

  async function runSpeechWorker(session) {
    try {
      while (!session.signal.aborted) {
        var item = await nextSpeechItem(session);
        if (!item) break;
        if (session.signal.aborted || !speechSessionCurrent(session)) break;
        transition("speaking", "正在合成并播放语音…");

        var playable = null;
        try {
          playable = await item.audioPromise;
          if (session.signal.aborted || !speechSessionCurrent(session)) break;
          if (!session.metrics.firstAudioReadyAt) session.metrics.firstAudioReadyAt = now();
          await playAudioData(session, item.text, playable);
          session.spokenChars += Array.from(item.text).length;
        } catch (err) {
          if (isAbortError(err) || session.signal.aborted || !speechSessionCurrent(session)) break;
          try {
            session.metrics.fallback = "browser-tts";
            await playBrowserTts(session, item.text);
            session.spokenChars += Array.from(item.text).length;
          } catch (fallbackErr) {
            if (isAbortError(fallbackErr) || session.signal.aborted) break;
            session.failedChunks += 1;
            session.failedTexts.push(item.text);
            session.metrics.failedChunks += 1;
            console.error("[voice] chunk playback failed", err, fallbackErr);
          }
        }
        renderMetrics();
      }
    } catch (err) {
      if (!isAbortError(err)) console.error("[voice] speech worker error", err);
    } finally {
      // 任何原因退出 worker 都要释放生产端可能在等待的预取名额，避免流式生产端永久阻塞。
      session.closed = true;
      while (session.capacityWaiters.length) session.capacityWaiters.shift()();
      while (session.waiters.length) session.waiters.shift()(null);
      if (vc.speech === session) vc.speech = null;
      if (session.resolveDone) session.resolveDone();
    }
  }

  function speechSessionCurrent(session) {
    return vc.running && vc.sessionId === session.sessionId && vc.turnId === session.turnId && vc.speech === session;
  }

  async function requestTtsAudio(text, signal, metrics) {
    var lastError = null;
    for (var attempt = 0; attempt < 3; attempt += 1) {
      if (signal.aborted) throw abortError();
      try {
        var response = await fetch(API_BASE + "/tts", {
          method: "POST",
          signal: signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: text, voice_type: Number($("voiceModelSelect").dataset.voiceType || 0) || undefined })
        });
        var data = await response.json().catch(function () { return ({}); });
        if (signal.aborted) throw abortError();
        if (!response.ok || !data.audio) {
          var error = new Error(data.error || "语音合成失败（" + response.status + "）");
          error.status = response.status;
          error.retryable = response.status === 429 || response.status >= 500 || response.status === 0;
          throw error;
        }
        return { audio: data.audio, mime: data.mime || "audio/mpeg", mock: !!data.mock };
      } catch (err) {
        if (isAbortError(err) || signal.aborted) throw abortError();
        lastError = err;
        var retryable = err.retryable !== false;
        if (!retryable || attempt === 2) throw err;
        metrics.retryCount += 1;
        transition(vc.state, "合成请求失败，正在第 " + (attempt + 1) + " 次重试…");
        await wait(420 * (attempt + 1), signal);
      }
    }
    throw lastError || new Error("语音合成失败");
  }

  function playAudioData(session, text, data) {
    return new Promise(function (resolve, reject) {
      if (session.signal.aborted) { reject(abortError()); return; }
      var audio = new Audio();
      audio.preload = "auto";
      audio.src = "data:" + (data.mime || "audio/mpeg") + ";base64," + data.audio;
      session.audio = audio;
      vc.currentAudio = audio;
      var settled = false;
      var echoMarked = false;
      var watchdog = setTimeout(function () {
        if (!settled) {
          cleanup();
          reject(new Error("audio playback timeout"));
        }
      }, Math.max(12000, Array.from(text).length * 260 + 5000));

      function cleanup() {
        clearTimeout(watchdog);
        audio.onended = null;
        audio.onerror = null;
        audio.onplaying = null;
        if (session.audio === audio) session.audio = null;
        if (vc.currentAudio === audio) vc.currentAudio = null;
      }
      function stopForAbort() {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          audio.pause();
          audio.removeAttribute("src");
          audio.load();
        } catch (e) {}
        reject(abortError());
      }

      session.signal.addEventListener("abort", stopForAbort, { once: true });
      audio.onplaying = function () {
        if (!echoMarked) {
          echoMarked = true;
          beginEchoGuard(text);
          if (!session.metrics.firstPlayAt) session.metrics.firstPlayAt = now();
          renderMetrics();
        }
      };
      audio.onended = function () {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        cleanup();
        endEchoGuard();
        session.signal.removeEventListener("abort", stopForAbort);
        resolve();
      };
      audio.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        cleanup();
        endEchoGuard();
        session.signal.removeEventListener("abort", stopForAbort);
        reject(new Error("audio decode/playback error"));
      };

      audio.play().then(function () {
        if (!echoMarked) {
          echoMarked = true;
          beginEchoGuard(text);
          if (!session.metrics.firstPlayAt) session.metrics.firstPlayAt = now();
          renderMetrics();
        }
      }).catch(function (err) {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        cleanup();
        endEchoGuard();
        session.signal.removeEventListener("abort", stopForAbort);
        if (session.signal.aborted) reject(abortError());
        else reject(err instanceof Error ? err : new Error("浏览器阻止了自动播放"));
      });
    });
  }

  function beginEchoGuard(text) {
    var norm = normalizeForCompare(text);
    if (!norm) return;
    vc.echoGuard.active = true;
    vc.echoGuard.current = norm;
    vc.echoGuard.text = (vc.echoGuard.text + norm).slice(-900);
    vc.echoGuard.chunks.push({ norm: norm, at: now() });
    while (vc.echoGuard.chunks.length > 6) vc.echoGuard.chunks.shift();
  }

  function endEchoGuard() {
    vc.echoGuard.active = false;
    vc.echoGuard.endedAt = now();
  }

  function pickChineseVoice() {
    if (!("speechSynthesis" in window)) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    return voices.find(function (voice) { return /zh[-_]?(CN|Hans)/i.test(voice.lang + " " + voice.name); })
      || voices.find(function (voice) { return /^zh/i.test(voice.lang); })
      || null;
  }

  function playBrowserTts(session, text) {
    return new Promise(function (resolve, reject) {
      if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
        reject(new Error("speechSynthesis unavailable"));
        return;
      }
      if (session.signal.aborted) { reject(abortError()); return; }

      var utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "zh-CN";
      utterance.rate = 1.03;
      utterance.pitch = 1;
      var voice = pickChineseVoice();
      if (voice) utterance.voice = voice;

      var settled = false;
      var keepAlive = setInterval(function () {
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) window.speechSynthesis.resume();
        } catch (e) {}
      }, 4000);
      var watchdog = setTimeout(function () {
        finish(new Error("browser tts timeout"));
        try { window.speechSynthesis.cancel(); } catch (e) {}
      }, Math.max(10000, Array.from(text).length * 260 + 5000));

      function cleanup() {
        clearInterval(keepAlive);
        clearTimeout(watchdog);
        try { utterance.onend = null; utterance.onerror = null; utterance.onstart = null; } catch (e) {}
      }
      function finish(err) {
        if (settled) return;
        settled = true;
        cleanup();
        endEchoGuard();
        session.signal.removeEventListener("abort", onAbort);
        if (err) reject(err);
        else resolve();
      }
      function onAbort() {
        try { window.speechSynthesis.cancel(); } catch (e) {}
        finish(abortError());
      }

      session.signal.addEventListener("abort", onAbort, { once: true });
      utterance.onstart = function () {
        beginEchoGuard(text);
        if (!session.metrics.firstPlayAt) session.metrics.firstPlayAt = now();
        renderMetrics();
      };
      utterance.onend = function () { finish(null); };
      utterance.onerror = function (event) {
        if (session.signal.aborted || /cancel|interrupt/i.test((event && event.error) || "")) finish(abortError());
        else finish(new Error("browser tts error: " + ((event && event.error) || "unknown")));
      };

      try {
        window.speechSynthesis.cancel(); // 清掉残留队列，避免上一轮句子串音
        window.speechSynthesis.speak(utterance);
      } catch (err) {
        finish(err instanceof Error ? err : new Error("browser tts failed"));
      }
    });
  }

  function cancelSpeechPlayback() {
    var session = vc.speech;
    if (session) {
      session.closed = true;
      while (session.waiters.length) {
        var waiter = session.waiters.shift();
        waiter();
      }
      while (session.capacityWaiters.length) {
        var capacityWaiter = session.capacityWaiters.shift();
        capacityWaiter();
      }
      if (session.audio) silenceAudioElement(session.audio);
      if (session.resolveDone) {
        try { session.resolveDone(); } catch (e) {}
      }
      vc.speech = null;
    }
    if (vc.currentAudio) silenceAudioElement(vc.currentAudio);
    vc.currentAudio = null;
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    vc.echoGuard.active = false;
    vc.echoGuard.endedAt = now();
  }

  function silenceAudioElement(audio) {
    try {
      audio.onended = null;
      audio.onerror = null;
      audio.onplaying = null;
      audio.pause();
      audio.currentTime = 0;
      audio.removeAttribute("src");
      audio.load();
    } catch (e) {}
  }

  function abortActiveTurn(reason) {
    var hadOutput = isOutputActive() || Boolean(vc.earlyCommitTimer) || Boolean(vc.speech);
    var hadPlayback = Boolean(vc.speech || vc.currentAudio || vc.state === "speaking");
    vc.turnId += 1;
    if (vc.metrics && (reason === "barge-in" || reason === "new-utterance" || reason === "replay")) {
      vc.metrics.interrupted = reason !== "replay";
    }
    if (vc.turnController) {
      var controller = vc.turnController;
      vc.turnController = null;
      try { controller.abort(); } catch (e) {}
    }
    cancelSpeechPlayback();
    if (vc.earlyCommitTimer) {
      clearTimeout(vc.earlyCommitTimer);
      vc.earlyCommitTimer = null;
    }
    markStreamInterrupted(reason, hadOutput && (hadPlayback || reason === "barge-in" || reason === "new-utterance"));
    if (hadOutput && vc.running && reason !== "replay") {
      transition("hearing", reason === "new-utterance" ? "收到新的有效语音，已切换到新一轮…" : "已确认人声打断：停止播报、清空残余音频…");
    }
    return hadOutput;
  }

  async function replayAssistantText(text) {
    if (!text) return;
    if (!vc.running) {
      await startVoiceChat({ textOnly: true });
    }
    abortActiveTurn("replay");
    var turnId = vc.turnId + 1;
    vc.turnId = turnId;
    var sessionId = vc.sessionId;
    var controller = new AbortController();
    vc.turnController = controller;
    vc.metrics = createMetrics(now(), "replay");
    var speech = createSpeechSession(turnId, sessionId, controller.signal, vc.metrics);
    transition("speaking", "重播上一条回答…");
    try {
      var chunks = splitSpeechTextClient(text, VAD.ttsChunk, VAD.ttsFirstChunk);
      for (var i = 0; i < chunks.length; i += 1) {
        await submitSpeechText(speech, chunks[i]);
      }
      closeSpeechQueue(speech);
      await speech.done;
      if (!currentTurn(turnId, sessionId)) return;
      vc.turnController = null;
      transition("listening");
    } catch (err) {
      if (isAbortError(err)) return;
      vc.turnController = null;
      transition("error", "重播失败，可再点一次“重播本段”。");
    }
  }

  function stopVoiceChat(message, tone) {
    if (!vc.running && vc.state === "off") {
      // 允许重复点击结束时仍清理一次 UI。
    }
    vc.running = false;
    vc.sessionId += 1;
    vc.turnId += 1;
    clearInterval(vc.sendTimer);
    vc.sendTimer = null;
    clearTimeout(vc.asrReconnectTimer);
    clearTimeout(vc.earlyCommitTimer);
    vc.mockAsrTimers.forEach(clearTimeout);
    vc.mockAsrTimers = [];
    if (vc.turnController) {
      try { vc.turnController.abort(); } catch (e) {}
      vc.turnController = null;
    }
    cancelSpeechPlayback();

    if (vc.ws) {
      try {
        if (vc.ws.readyState === WebSocket.OPEN) vc.ws.send(JSON.stringify({ type: "end" }));
        vc.ws.close();
      } catch (e) {}
      vc.ws = null;
    }
    if (vc.processor) {
      try { vc.processor.disconnect(); } catch (e) {}
      vc.processor.onaudioprocess = null;
      vc.processor = null;
    }
    if (vc.sourceNode) {
      try { vc.sourceNode.disconnect(); } catch (e) {}
      vc.sourceNode = null;
    }
    if (vc.filterNode) {
      try { vc.filterNode.disconnect(); } catch (e) {}
      vc.filterNode = null;
    }
    if (vc.audioCtx) {
      try { vc.audioCtx.close(); } catch (e) {}
      vc.audioCtx = null;
    }
    if (vc.cueCtx) {
      try { vc.cueCtx.close(); } catch (e) {}
      vc.cueCtx = null;
    }
    if (vc.stream) {
      vc.stream.getTracks().forEach(function (track) { try { track.stop(); } catch (e) {} });
      vc.stream = null;
    }

    vc.pcmQueue = [];
    vc.queuedSamples = 0;
    removeInterimBubble();
    if (vc.streamBubble && vc.streamBubble.textContent.trim()) {
      vc.streamBubble.classList.remove("streaming");
      addBubbleNote(vc.streamBubble, "会话已结束", "");
    } else {
      removeEmptyStreamRow();
    }
    vc.streamBubble = null;
    vc.streamRow = null;
    vc.asrMode = null;
    vc.turnController = null;
    $("btnStart").disabled = false;
    $("btnStop").hidden = true;
    $("btnReplay").disabled = true;
    $("volFill").style.width = "0";
    if (tone === "error") transition("error", message || "已结束");
    else transition("off", message || "已结束，可再次开始对话");
    $("vadInfo").textContent = "底噪校准后显示 · 杂音/短音不会送入识别";
  }

  function unlockAudioPlayback() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        var ctx = new Ctx();
        ctx.resume().catch(function () {});
        setTimeout(function () { try { ctx.close(); } catch (e) {} }, 1200);
      }
    } catch (e) {}
    try {
      var blob = new Blob([makeSilentWavBuffer()], { type: "audio/wav" });
      var url = URL.createObjectURL(blob);
      var audio = new Audio(url);
      audio.volume = 0;
      audio.play().then(function () {
        setTimeout(function () {
          try { audio.pause(); URL.revokeObjectURL(url); } catch (e) {}
        }, 250);
      }).catch(function () { try { URL.revokeObjectURL(url); } catch (e) {} });
    } catch (e) {}
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.getVoices();
        window.speechSynthesis.resume();
      } catch (e) {}
    }
  }

  function makeSilentWavBuffer() {
    var buffer = new ArrayBuffer(48);
    var view = new DataView(buffer);
    function writeString(offset, value) {
      for (var i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
    }
    writeString(0, "RIFF");
    view.setUint32(4, 40, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, 4, true);
    return buffer;
  }

  function playCue(frequency, duration, volume) {
    try {
      var ctx = vc.audioCtx && vc.audioCtx.state !== "closed" ? vc.audioCtx : vc.cueCtx;
      if (!ctx || ctx.state === "closed") {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        ctx = new Ctx();
        vc.cueCtx = ctx;
      }
      if (ctx.state === "suspended") ctx.resume().catch(function () {});
      var oscillator = ctx.createOscillator();
      var gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(volume || 0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + duration);
      oscillator.onended = function () {
        try { oscillator.disconnect(); gain.disconnect(); } catch (e) {}
      };
    } catch (e) {}
  }

  async function loadVoiceStatus() {
    var select = $("voiceModelSelect");
    try {
      var response = await fetch(API_BASE + "/status", { signal: AbortSignal.timeout(6000) });
      var data = await response.json().catch(function () { return null; });
      if (!response.ok || !data) throw new Error("bad status");
      vc.status = data;
      vc.localMock = false;
      renderServiceStatus(data);
      var company = select.querySelector('option[value="company"]');
      if (company && data.model) company.textContent = data.model + " · 内部接口";
      var free = select.querySelector('option[value="free"]');
      if (free && data.fallbackModel) free.textContent = shortModel(data.fallbackModel) + " · 免费备用";
      select.dataset.voiceType = data.voiceType || "";
      if (data.mock && (data.mock.asr || data.mock.llm || data.mock.tts)) {
        var modes = [];
        if (data.mock.asr) modes.push("识别模拟");
        if (data.mock.llm) modes.push("模型模拟");
        if (data.mock.tts) modes.push("播报模拟");
        $("speechMode").textContent = "本地驱动：" + modes.join(" / ") + (data.mock.forced ? "（VOICE_MOCK 强制）" : "（缺 Key 自动模拟）");
      } else {
        $("speechMode").textContent = "云端驱动：实时识别 / 流式模型 / 分句合成";
      }
      if (!data.configured.asr || !data.configured.llm || !data.configured.tts) {
        if (!(data.mock && data.mock.asr && data.mock.llm && data.mock.tts)) {
          transition("off", "部分语音服务未配置；可点“模拟一句”或打开独立 demo.html");
        }
      }
    } catch (err) {
      vc.status = null;
      vc.localMock = vc.localEnvironment;
      setServiceBadge("asrService", false, vc.localEnvironment);
      setServiceBadge("llmService", false, vc.localEnvironment);
      setServiceBadge("ttsService", false, vc.localEnvironment);
      $("speechMode").textContent = vc.localEnvironment
        ? "状态接口不可达：本机可使用前端模拟输入与浏览器朗读"
        : "状态接口不可达；请通过站点访问或打开独立 demo.html";
      if (vc.localEnvironment) transition("off", "本地离线模式：点“开始对话”后再点“模拟一句”");
    }
  }

  function shortModel(model) {
    return String(model || "").split("/").pop().replace(/-\d{4}.*$/, "").slice(0, 24) || "备用模型";
  }

  function renderServiceStatus(data) {
    var c = data.configured || {};
    var m = data.mock || {};
    setServiceBadge("asrService", !!c.asr, !!m.asr);
    setServiceBadge("llmService", !!c.llm, !!m.llm);
    setServiceBadge("ttsService", !!c.tts, !!m.tts);
  }

  function setServiceBadge(id, ok, mock) {
    var el = $(id);
    if (!el) return;
    el.classList.toggle("ok", !!ok);
    el.classList.toggle("mock", !ok && !!mock);
    el.classList.toggle("bad", !ok && !mock);
    var tag = el.querySelector(".mock-tag");
    if (tag) tag.hidden = !(mock && !ok);
    el.title = ok ? "服务端已配置真实驱动" : mock ? "未配置 Key，当前使用本地模拟驱动" : "服务端未配置且未启用模拟驱动";
  }

  function updateModelTitle(model, fallback, mock) {
    var select = $("voiceModelSelect");
    if (!select) return;
    select.title = "本次模型：" + (model || "未知") + (fallback ? "（备用）" : "") + (mock ? "（模拟）" : "");
  }

  function nextMockPhrase(barge) {
    var list = barge ? BARGE_MOCK_UTTERANCES : NORMAL_MOCK_UTTERANCES;
    var phrase = list[vc.mockPhraseIndex % list.length];
    vc.mockPhraseIndex += 1;
    return phrase;
  }

  function simulateInjectedUtterance(text) {
    var outputActive = isOutputActive();
    vc.vad.active = true;
    vc.vad.sustained = true;
    vc.vad.lastSpeechDurationMs = outputActive ? 720 : 980;
    vc.vad.lastSpeechEndAt = now();
    vc.vad.segmentStartAt = now() - 900;
    var index = Date.now() % 100000;
    var chars = Array.from(text);
    var partial = chars.slice(0, Math.max(2, Math.floor(chars.length * 0.45))).join("");
    handleAsrTranscript({ text: partial, index: index, isFinal: false, source: "button" });
    var timer1 = setTimeout(function () {
      handleAsrTranscript({ text: text, index: index, isFinal: false, source: "button" });
    }, 260);
    var timer2 = setTimeout(function () {
      vc.vad.active = false;
      handleAsrTranscript({ text: text, index: index, isFinal: true, source: "button", durationMs: outputActive ? 720 : 980 });
    }, outputActive ? 620 : 760);
    vc.mockAsrTimers.push(timer1, timer2);
  }

  function simulateMockRecognition(durationMs) {
    var outputActive = isOutputActive();
    var text = nextMockPhrase(outputActive);
    var index = Date.now() % 100000;
    var chars = Array.from(text);
    var partial1 = chars.slice(0, Math.max(2, Math.floor(chars.length * 0.35))).join("");
    var partial2 = chars.slice(0, Math.max(4, Math.floor(chars.length * 0.72))).join("");
    var delay = clamp(durationMs * 0.18, 120, 360);

    var t1 = setTimeout(function () {
      handleAsrTranscript({ text: partial1, index: index, isFinal: false, source: "mock" });
    }, delay);
    var t2 = setTimeout(function () {
      handleAsrTranscript({ text: partial2, index: index, isFinal: false, source: "mock" });
    }, delay + 260);
    var t3 = setTimeout(function () {
      handleAsrTranscript({ text: text, index: index, isFinal: true, source: "mock", durationMs: durationMs });
    }, delay + 620);
    vc.mockAsrTimers.push(t1, t2, t3);
  }

  async function onMockButtonClick() {
    if (!vc.running) {
      await startVoiceChat({ textOnly: true });
    }
    var phrase = nextMockPhrase(isOutputActive());
    simulateInjectedUtterance(phrase);
  }

  function bindEvents() {
    $("btnStart").addEventListener("click", function () { void startVoiceChat({ textOnly: false }); });
    $("btnStop").addEventListener("click", function () { stopVoiceChat(); });
    $("btnMock").addEventListener("click", function () { void onMockButtonClick(); });
    $("btnReplay").addEventListener("click", function () { void replayAssistantText(vc.lastAssistantText); });
    $("volThreshold").addEventListener("input", function (event) {
      vc.threshold = parseInt(event.target.value, 10) / 100;
      $("volLabel").textContent = vc.threshold.toFixed(2);
    });
    window.addEventListener("beforeunload", function () { stopVoiceChat(); });

    // 便于无麦克风/自动化验证：
    // await __voiceTest.startVirtualMic(); await __voiceTest.speech(800); await __voiceTest.silence(750);
    window.__voiceTest = {
      startVirtualMic: function () { return startVoiceChat({ virtualAudio: true }); },
      tone: async function (durationMs, rms, frequency) {
        var rate = 16000;
        var totalBlocks = Math.max(1, Math.ceil((durationMs || 800) / 64));
        var amplitude = Math.max(0.001, (rms || 0.09) * Math.SQRT2);
        for (var block = 0; block < totalBlocks; block += 1) {
          var count = Math.round(rate * 0.064);
          var data = new Float32Array(count);
          for (var i = 0; i < count; i += 1) {
            var sampleIndex = block * count + i;
            data[i] = amplitude * (
              0.75 * Math.sin(2 * Math.PI * (frequency || 180) * sampleIndex / rate)
              + 0.2 * Math.sin(2 * Math.PI * 360 * sampleIndex / rate)
            );
          }
          processAudioBuffer(data, rate);
          await wait(64);
        }
      },
      noise: async function (durationMs, rms) {
        var rate = 16000;
        var totalBlocks = Math.max(1, Math.ceil((durationMs || 900) / 64));
        var amplitude = Math.max(0.001, (rms || 0.1) * 1.4);
        for (var block = 0; block < totalBlocks; block += 1) {
          var count = Math.round(rate * 0.064);
          var data = new Float32Array(count);
          for (var i = 0; i < count; i += 1) data[i] = amplitude * (Math.random() * 2 - 1);
          processAudioBuffer(data, rate);
          await wait(64);
        }
      },
      silence: async function (durationMs) {
        var rate = 16000;
        var totalBlocks = Math.max(1, Math.ceil((durationMs || 720) / 64));
        for (var block = 0; block < totalBlocks; block += 1) {
          processAudioBuffer(new Float32Array(Math.round(rate * 0.064)), rate);
          await wait(64);
        }
      },
      utterance: function (text) { simulateInjectedUtterance(text || nextMockPhrase(isOutputActive())); },
      state: function () { return vc.state; },
      vc: vc
    };
  }

  function init() {
    bindEvents();
    renderState();
    addChatMsg("assistant", "你好，我是语音助手。点击「开始对话」并允许麦克风；也可以点「模拟一句」先体验状态机、分句播报和打断。");
    loadVoiceStatus();
    if ("BroadcastChannel" in window) {
      var modelChannel = new BroadcastChannel("career-model-settings");
      modelChannel.addEventListener("message", function (event) {
        if (event.data && (event.data.target === "voice-company" || event.data.target === "voice-fallback")) {
          loadVoiceStatus();
        }
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
