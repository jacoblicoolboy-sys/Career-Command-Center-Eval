(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NotepadGesture = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LONG_PRESS_MS = 220;
  const SCROLL_SLOP_PX = 10;
  const QUICK_CANCEL_DISTANCE_PX = 18;
  const SLIDE_CANCEL_DY_PX = 56;

  function distance(x1, y1, x2, y2) {
    const dx = Number(x2 || 0) - Number(x1 || 0);
    const dy = Number(y2 || 0) - Number(y1 || 0);
    return { dx, dy, distance: Math.hypot(dx, dy) };
  }

  /**
   * 阈值前的手势分类。返回 start 才允许请求麦克风；scroll 明确交给浏览器
   * 做纵向滚动；cancel 表示明显斜向/快速滑动，不应启动录音。
   */
  function classifyPendingPress(input) {
    const elapsedMs = Math.max(0, Number(input?.elapsedMs || 0));
    const movement = distance(input?.startX, input?.startY, input?.currentX, input?.currentY);
    if (elapsedMs >= LONG_PRESS_MS && movement.distance <= QUICK_CANCEL_DISTANCE_PX * 2) {
      return { action: "start", ...movement };
    }
    if (Math.abs(movement.dy) > SCROLL_SLOP_PX && Math.abs(movement.dy) >= Math.abs(movement.dx) * 0.75) {
      return { action: "scroll", ...movement };
    }
    if (movement.distance > QUICK_CANCEL_DISTANCE_PX) {
      return { action: "cancel", ...movement };
    }
    if (elapsedMs >= LONG_PRESS_MS) return { action: "start", ...movement };
    return { action: "pending", ...movement };
  }

  function isActiveSlideCancel(input) {
    const dy = Number(input?.deltaY || 0);
    return dy < -SLIDE_CANCEL_DY_PX;
  }

  function shouldIgnoreRepeatedStop(stopRequested, recorderState) {
    if (stopRequested) return true;
    return recorderState === "inactive";
  }

  return {
    LONG_PRESS_MS,
    SCROLL_SLOP_PX,
    QUICK_CANCEL_DISTANCE_PX,
    SLIDE_CANCEL_DY_PX,
    classifyPendingPress,
    isActiveSlideCancel,
    shouldIgnoreRepeatedStop,
  };
});
