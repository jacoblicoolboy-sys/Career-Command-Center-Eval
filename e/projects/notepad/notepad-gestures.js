(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NotepadGestures = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const HOLD_ARM_MS = 240;
  const MOVE_SLOP_PX = 10;
  const SLIDE_CANCEL_PX = 56;
  const QUICK_MOVE_WINDOW_MS = 180;

  function createHoldState() {
    return {
      pointerId: null,
      active: false,
      armed: false,
      ending: false,
      startX: 0,
      startY: 0,
      startTime: 0,
      thresholdTimer: null,
      cancelArmed: false,
    };
  }

  function shouldCancelPremove(dx, dy, elapsedMs) {
    return elapsedMs <= QUICK_MOVE_WINDOW_MS && Math.abs(dy) > MOVE_SLOP_PX + 2;
  }

  function shouldCancelSlide(deltaY) {
    return deltaY < -SLIDE_CANCEL_PX;
  }

  function movementDelta(startX, startY, clientX, clientY) {
    return { dx: Number(clientX || 0) - startX, dy: Number(clientY || 0) - startY };
  }

  return {
    HOLD_ARM_MS,
    MOVE_SLOP_PX,
    SLIDE_CANCEL_PX,
    QUICK_MOVE_WINDOW_MS,
    createHoldState,
    shouldCancelPremove,
    shouldCancelSlide,
    movementDelta,
  };
});
