import type { SequenceState } from '@cutcraft/shared';
import type { TimelineSnapPoint } from './timelineSnap';

/**
 * Typed adapter layer translating CUTCRAFT AI's authoritative SequenceState
 * into pure UI snap targets without creating a second state store.
 */
export function collectCutcraftSnapPoints(
  sequence: SequenceState,
  playhead: number,
  excludeClipIds: string[] = [],
): TimelineSnapPoint[] {
  const excluded = new Set(excludeClipIds);
  const points: TimelineSnapPoint[] = [
    { time: 0, track: 'timeline', id: 'origin', edge: 'start' },
  ];

  if (sequence.duration > 0) {
    points.push({ time: sequence.duration, track: 'timeline', id: 'end', edge: 'end' });
  }
  if (playhead > 0) {
    points.push({ time: playhead, track: 'playhead', id: 'playhead', edge: 'playhead' });
  }

  for (const clip of sequence.clips) {
    if (excluded.has(clip.id)) continue;
    points.push(
      { time: clip.timelineStart, track: clip.trackId, id: clip.id, edge: 'start' },
      { time: clip.timelineEnd, track: clip.trackId, id: clip.id, edge: 'end' },
    );
  }

  return points;
}
