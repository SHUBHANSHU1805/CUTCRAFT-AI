/**
 * Adapted from MartinDelophy/ai-video-editor (src/lib/timelineSnap.js, commit 1a42b5bf)
 * License: MIT (Copyright (c) 2026 MartinDelophy) — see THIRD_PARTY_NOTICES.md
 */

export interface TimelineSnapPoint {
  time: number;
  track: string;
  id: string;
  edge: 'start' | 'end' | 'playhead';
}

export interface TimelineSnapGuide {
  time: number;
  label: string;
  targetTrack: string;
  targetEdge: TimelineSnapPoint['edge'];
  movingEdge: 'start' | 'end' | '';
}

export function formatTimelineSnapTime(value: number): string {
  const time = Math.max(0, Number(value) || 0);
  const minutes = Math.floor(time / 60);
  const seconds = (time % 60).toFixed(2).padStart(5, '0');
  return `${String(minutes).padStart(2, '0')}:${seconds}`;
}

export function createTimelineSnapGuide(
  point: TimelineSnapPoint | null,
  movingEdge: 'start' | 'end' | '' = '',
): TimelineSnapGuide | null {
  if (!point) return null;
  return {
    time: point.time,
    label: formatTimelineSnapTime(point.time),
    targetTrack: point.track,
    targetEdge: point.edge,
    movingEdge,
  };
}

export function findClosestTimelineSnap(
  value: number,
  points: TimelineSnapPoint[],
  thresholdSeconds: number,
): (TimelineSnapPoint & { distance: number }) | null {
  let closest: (TimelineSnapPoint & { distance: number }) | null = null;
  for (const point of points) {
    const distance = Math.abs(point.time - value);
    if (distance <= thresholdSeconds && (!closest || distance < closest.distance)) {
      closest = { ...point, distance };
    }
  }
  return closest;
}

export function snapTimelineRange(
  start: number,
  duration: number,
  points: TimelineSnapPoint[],
  thresholdSeconds: number,
): { start: number; guide: TimelineSnapGuide | null } {
  const startSnap = findClosestTimelineSnap(start, points, thresholdSeconds);
  const endSnap = findClosestTimelineSnap(start + duration, points, thresholdSeconds);
  const snap = !startSnap
    ? endSnap
    : !endSnap
      ? startSnap
      : startSnap.distance <= endSnap.distance
        ? startSnap
        : endSnap;

  if (!snap) return { start: Math.max(0, start), guide: null };
  const movingEdge: 'start' | 'end' = snap === endSnap ? 'end' : 'start';
  const snappedStart = movingEdge === 'end' ? snap.time - duration : snap.time;
  return {
    start: Math.max(0, snappedStart),
    guide: createTimelineSnapGuide(snap, movingEdge),
  };
}
