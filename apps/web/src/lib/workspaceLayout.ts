/**
 * Adapted from MartinDelophy/ai-video-editor (src/lib/workspaceLayout.js, commit 1a42b5bf)
 * License: MIT (Copyright (c) 2026 MartinDelophy) — see THIRD_PARTY_NOTICES.md
 */

export const MIN_MEDIA_PANEL_WIDTH = 216;
export const MIN_INSPECTOR_PANEL_WIDTH = 256;
export const MIN_PREVIEW_WIDTH = 360;
export const MIN_TIMELINE_HEIGHT = 180;
export const MIN_TOP_WORKSPACE_HEIGHT = 240;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, max));

export interface WorkspaceLayoutPreferences {
  media?: number;
  inspector?: number;
  timeline?: number;
  leftCollapsed?: boolean;
  rightCollapsed?: boolean;
}

export interface ComputedWorkspaceLayout {
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  leftBounds: { min: number; max: number };
  rightBounds: { min: number; max: number };
  timelineBounds: { min: number; max: number };
}

/**
 * Computes responsive panel sizes without overwriting saved user preferences
 * when the browser window temporarily narrows (e.g. 1280x720 or split-screen).
 */
export function computeWorkspaceLayout(
  viewportWidth: number,
  viewportHeight: number,
  saved: WorkspaceLayoutPreferences,
): ComputedWorkspaceLayout {
  const leftActive = !saved.leftCollapsed;
  const rightActive = !saved.rightCollapsed;
  const headerAndDividers = 56;
  const panelBudget = Math.max(
    MIN_PREVIEW_WIDTH,
    viewportWidth - (leftActive ? MIN_PREVIEW_WIDTH : 0) - 8,
  );

  const defaultMedia = viewportWidth >= 1600 ? clamp(viewportWidth * 0.19, 280, 360) : clamp(viewportWidth * 0.19, 240, 300);
  const defaultInspector = viewportWidth >= 1600 ? clamp(viewportWidth * 0.21, 300, 380) : clamp(viewportWidth * 0.22, 268, 320);

  let leftWidth = leftActive ? clamp(saved.media ?? defaultMedia, MIN_MEDIA_PANEL_WIDTH, 440) : 0;
  let rightWidth = rightActive ? clamp(saved.inspector ?? defaultInspector, MIN_INSPECTOR_PANEL_WIDTH, 440) : 0;

  if (leftActive && rightActive && leftWidth + rightWidth > panelBudget) {
    const room = Math.max(0, panelBudget - MIN_MEDIA_PANEL_WIDTH - MIN_INSPECTOR_PANEL_WIDTH);
    const excessSum = Math.max(1, leftWidth - MIN_MEDIA_PANEL_WIDTH + (rightWidth - MIN_INSPECTOR_PANEL_WIDTH));
    const ratio = (leftWidth - MIN_MEDIA_PANEL_WIDTH) / excessSum;
    leftWidth = MIN_MEDIA_PANEL_WIDTH + Math.round(room * ratio);
    rightWidth = Math.max(MIN_INSPECTOR_PANEL_WIDTH, panelBudget - leftWidth);
  }

  const maxTimeline = clamp(
    viewportHeight - headerAndDividers - MIN_TOP_WORKSPACE_HEIGHT,
    MIN_TIMELINE_HEIGHT,
    460,
  );
  const defaultTimeline = viewportHeight >= 900 ? 276 : viewportHeight >= 768 ? 244 : 210;
  const timelineHeight = clamp(saved.timeline ?? defaultTimeline, MIN_TIMELINE_HEIGHT, maxTimeline);

  return {
    leftWidth,
    rightWidth,
    timelineHeight,
    leftBounds: {
      min: MIN_MEDIA_PANEL_WIDTH,
      max: Math.max(MIN_MEDIA_PANEL_WIDTH, Math.min(440, panelBudget - rightWidth)),
    },
    rightBounds: {
      min: MIN_INSPECTOR_PANEL_WIDTH,
      max: Math.max(MIN_INSPECTOR_PANEL_WIDTH, Math.min(440, panelBudget - leftWidth)),
    },
    timelineBounds: { min: MIN_TIMELINE_HEIGHT, max: maxTimeline },
  };
}
