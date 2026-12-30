/**
 * Adapted from MartinDelophy/ai-video-editor (src/lib/timelineEdgeAutoScroll.js, commit 1a42b5bf)
 * License: MIT (Copyright (c) 2026 MartinDelophy) — see THIRD_PARTY_NOTICES.md
 */

export interface EdgeAutoScrollOptions {
  threshold?: number;
  forwardMaxStep?: number;
  backwardMaxStep?: number;
  minStep?: number;
  curvePower?: number;
}

export function getTimelineEdgeAutoScrollStep(
  clientX: number,
  rect: { left: number; right: number; width: number },
  options: EdgeAutoScrollOptions = {},
): number {
  const {
    threshold = 48,
    forwardMaxStep = 14,
    backwardMaxStep = 8,
    minStep = 0.35,
    curvePower = 2,
  } = options;

  if (!rect || !Number.isFinite(clientX) || rect.width <= 0) return 0;

  const computeStep = (distanceFromEdge: number, maxStep: number): number => {
    const strength = Math.min(1, Math.max(0, (threshold - Math.max(0, distanceFromEdge)) / threshold));
    if (strength <= 0) return 0;
    return Math.max(0, minStep, strength ** curvePower * maxStep);
  };

  if (clientX < rect.left + threshold) {
    return -computeStep(clientX - rect.left, backwardMaxStep);
  }
  if (clientX > rect.right - threshold) {
    return computeStep(rect.right - clientX, forwardMaxStep);
  }
  return 0;
}

export interface HorizontalEdgeAutoScroller {
  update: (clientX: number) => void;
  stop: () => void;
}

export function createHorizontalEdgeAutoScroller(
  scrollElement: HTMLElement | null,
  onScrollDelta?: (deltaPx: number, clientX: number) => void,
  options?: EdgeAutoScrollOptions,
): HorizontalEdgeAutoScroller {
  let frameId = 0;
  let latestClientX = 0;

  const tick = () => {
    frameId = 0;
    if (!scrollElement) return;
    const rect = scrollElement.getBoundingClientRect();
    const step = getTimelineEdgeAutoScrollStep(latestClientX, rect, options);
    if (!step) return;

    const before = scrollElement.scrollLeft;
    const maxScroll = Math.max(0, scrollElement.scrollWidth - scrollElement.clientWidth);
    scrollElement.scrollLeft = Math.max(0, Math.min(maxScroll, before + step));
    const delta = scrollElement.scrollLeft - before;
    if (delta !== 0) {
      onScrollDelta?.(delta, latestClientX);
    }

    const after = scrollElement.scrollLeft;
    if (!frameId && ((step < 0 && after > 0) || (step > 0 && after < maxScroll))) {
      frameId = window.requestAnimationFrame(tick);
    }
  };

  return {
    update(clientX: number) {
      latestClientX = clientX;
      if (scrollElement && !frameId) {
        frameId = window.requestAnimationFrame(tick);
      }
    },
    stop() {
      if (frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
    },
  };
}
