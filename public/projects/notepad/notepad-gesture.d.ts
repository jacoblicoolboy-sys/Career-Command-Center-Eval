export interface Point {
  startX?: number;
  startY?: number;
  currentX?: number;
  currentY?: number;
  elapsedMs?: number;
}

export interface GestureDecision {
  action: "start" | "scroll" | "cancel" | "pending";
  dx: number;
  dy: number;
  distance: number;
}

export function classifyPendingPress(input: Point): GestureDecision;
export function isActiveSlideCancel(input: { deltaY?: number }): boolean;
export function shouldIgnoreRepeatedStop(stopRequested: boolean, recorderState?: string): boolean;

export const LONG_PRESS_MS: number;
export const SCROLL_SLOP_PX: number;
export const QUICK_CANCEL_DISTANCE_PX: number;
export const SLIDE_CANCEL_DY_PX: number;
