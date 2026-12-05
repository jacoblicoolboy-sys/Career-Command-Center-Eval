import { describe, expect, it } from "vitest";
import * as Gesture from "../../public/projects/notepad/notepad-gesture.js";

describe("notepad touch gesture classifier", () => {
  it("keeps a short press pending before threshold", () => {
    const decision = Gesture.classifyPendingPress({
      startX: 100, startY: 200, currentX: 101, currentY: 201, elapsedMs: 80,
    });
    expect(decision.action).toBe("pending");
  });

  it("hands vertical movement to browser scrolling instead of capturing mic", () => {
    const decision = Gesture.classifyPendingPress({
      startX: 100, startY: 200, currentX: 102, currentY: 168, elapsedMs: 120,
    });
    expect(decision.action).toBe("scroll");
  });

  it("cancels fast diagonal movement before long-press threshold", () => {
    const decision = Gesture.classifyPendingPress({
      startX: 100, startY: 200, currentX: 126, currentY: 178, elapsedMs: 130,
    });
    expect(["scroll", "cancel"]).toContain(decision.action);
  });

  it("starts after threshold when movement remains small", () => {
    const decision = Gesture.classifyPendingPress({
      startX: 100, startY: 200, currentX: 103, currentY: 198, elapsedMs: 260,
    });
    expect(decision.action).toBe("start");
  });

  it("detects active slide-up cancel and repeated stop guard", () => {
    expect(Gesture.isActiveSlideCancel({ deltaY: -70 })).toBe(true);
    expect(Gesture.isActiveSlideCancel({ deltaY: -20 })).toBe(false);
    expect(Gesture.shouldIgnoreRepeatedStop(true, "recording")).toBe(true);
    expect(Gesture.shouldIgnoreRepeatedStop(false, "inactive")).toBe(true);
    expect(Gesture.shouldIgnoreRepeatedStop(false, "recording")).toBe(false);
  });
});
