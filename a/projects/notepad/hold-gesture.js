/**
 * 按住说话手势状态机（R3）。
 *
 * 浏览器用普通 script 加载；Node 测试用 vm 执行。把阈值、移动取消防误触、
 * 滑出取消、松手只结束一次拆成可验证的状态机，页面只负责麦克风与 UI。
 */
(function (root) {
  'use strict';

  var DEFAULTS = {
    thresholdMs: 380,
    moveCancelPx: 12,
    slideCancelPx: 56,
    edgeMarginPx: 24
  };

  function createHoldGesture(options) {
    options = options || {};
    var thresholdMs = options.thresholdMs || DEFAULTS.thresholdMs;
    var moveCancelPx = options.moveCancelPx || DEFAULTS.moveCancelPx;
    var slideCancelPx = options.slideCancelPx || DEFAULTS.slideCancelPx;
    var edgeMarginPx = options.edgeMarginPx || DEFAULTS.edgeMarginPx;
    var setTimeoutFn = options.setTimeoutFn || setTimeout;
    var clearTimeoutFn = options.clearTimeoutFn || clearTimeout;

    var state = 'idle'; // idle | pending | recording
    var timer = null;
    var downAt = 0;
    var startX = 0;
    var startY = 0;
    var pointerId = null;
    var cancelArmed = false;
    var ended = false;

    function clearTimer() {
      if (timer !== null) {
        clearTimeoutFn(timer);
        timer = null;
      }
    }

    function notify(name, value) {
      if (typeof options[name] === 'function') options[name](value);
    }

    function reset() {
      clearTimer();
      state = 'idle';
      downAt = 0;
      startX = 0;
      startY = 0;
      pointerId = null;
      cancelArmed = false;
      ended = false;
    }

    function down(input) {
      input = input || {};
      if (state !== 'idle') return false;
      state = 'pending';
      downAt = Date.now();
      startX = Number(input.x) || 0;
      startY = Number(input.y) || 0;
      pointerId = input.pointerId == null ? null : input.pointerId;
      cancelArmed = false;
      ended = false;
      notify('onPending');
      timer = setTimeoutFn(function () {
        timer = null;
        if (state !== 'pending') return;
        state = 'recording';
        notify('onStart', { pointerId: pointerId, elapsedMs: Date.now() - downAt });
      }, thresholdMs);
      return true;
    }

    function isOutside(rect, x, y) {
      if (!rect) return false;
      return x < rect.left - edgeMarginPx
        || x > rect.right + edgeMarginPx
        || y < rect.top - edgeMarginPx
        || y > rect.bottom + edgeMarginPx;
    }

    function move(input) {
      input = input || {};
      if (state === 'idle') return 'idle';
      var x = Number(input.x) || 0;
      var y = Number(input.y) || 0;
      var dx = x - startX;
      var dy = y - startY;
      if (state === 'pending') {
        if (Math.abs(dx) > moveCancelPx || Math.abs(dy) > moveCancelPx) {
          reset();
          notify('onShort');
          return 'pending-cancelled';
        }
        return 'pending';
      }
      if (state !== 'recording') return state;
      var nextArmed = cancelArmed
        || dy < -slideCancelPx
        || isOutside(input.rect, x, y);
      if (nextArmed !== cancelArmed) {
        cancelArmed = nextArmed;
        notify('onArmChange', cancelArmed);
      }
      return cancelArmed ? 'armed' : 'recording';
    }

    function up() {
      if (state === 'idle') return 'ignored';
      if (state === 'pending') {
        reset();
        notify('onShort');
        return 'short';
      }
      if (ended) return 'ignored';
      ended = true;
      var cancelled = cancelArmed;
      reset();
      notify(cancelled ? 'onCancel' : 'onEnd', cancelled ? true : false);
      return cancelled ? 'cancelled' : 'ended';
    }

    function abort(reason) {
      if (state === 'idle') return 'idle';
      var wasRecording = state === 'recording';
      var cancelled = cancelArmed || wasRecording || reason === 'cancel';
      var short = state === 'pending';
      reset();
      if (short) notify('onShort');
      else notify('onCancel', cancelled ? true : false);
      return short ? 'short' : 'aborted';
    }

    function info() {
      return { state: state, cancelArmed: cancelArmed, ended: ended, pointerId: pointerId };
    }

    return { down: down, move: move, up: up, abort: abort, reset: reset, info: info };
  }

  root.NotepadHoldGesture = {
    DEFAULTS: DEFAULTS,
    createHoldGesture: createHoldGesture
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
