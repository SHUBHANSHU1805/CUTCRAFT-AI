import type { Clip, SequenceState } from '@cutcraft/shared';

const EPSILON = 1e-4;

/**
 * Computes the total duration of a sequence from its clips.
 */
export function computeSequenceDuration(clips: Clip[]): number {
  let maxEnd = 0;
  for (const clip of clips) {
    if (clip.timelineEnd > maxEnd) {
      maxEnd = clip.timelineEnd;
    }
  }
  return roundTime(maxEnd);
}

/**
 * Rounds timestamps to millisecond precision to avoid floating-point drift.
 */
export function roundTime(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/**
 * Maps a timeline timestamp to the corresponding source timestamp inside a clip.
 * Returns null if the timeline time falls outside [timelineStart, timelineEnd].
 */
export function mapTimelineToSourceTime(clip: Clip, timelineTime: number): number | null {
  if (timelineTime < clip.timelineStart - EPSILON || timelineTime > clip.timelineEnd + EPSILON) {
    return null;
  }
  const offset = Math.max(0, timelineTime - clip.timelineStart);
  const sourceTime = clip.sourceStart + offset * clip.playbackSpeed;
  return roundTime(Math.min(clip.sourceEnd, sourceTime));
}

/**
 * Maps a source media timestamp to the timeline timestamp inside a clip.
 * Returns null if the source time falls outside [sourceStart, sourceEnd].
 */
export function mapSourceToTimelineTime(clip: Clip, sourceTime: number): number | null {
  if (sourceTime < clip.sourceStart - EPSILON || sourceTime > clip.sourceEnd + EPSILON) {
    return null;
  }
  const offset = Math.max(0, sourceTime - clip.sourceStart);
  const timelineTime = clip.timelineStart + offset / clip.playbackSpeed;
  return roundTime(Math.min(clip.timelineEnd, timelineTime));
}

/**
 * Finds all clips across a sequence that overlap a given source range for a specific asset.
 */
export function findClipsForSourceRange(
  state: SequenceState,
  assetId: string,
  sourceStart: number,
  sourceEnd: number,
): Array<{ clip: Clip; timelineStart: number; timelineEnd: number }> {
  const matches: Array<{ clip: Clip; timelineStart: number; timelineEnd: number }> = [];
  for (const clip of state.clips) {
    if (clip.assetId !== assetId) continue;
    const overlapStart = Math.max(clip.sourceStart, sourceStart);
    const overlapEnd = Math.min(clip.sourceEnd, sourceEnd);
    if (overlapEnd - overlapStart > EPSILON) {
      const tStart = mapSourceToTimelineTime(clip, overlapStart);
      const tEnd = mapSourceToTimelineTime(clip, overlapEnd);
      if (tStart !== null && tEnd !== null) {
        matches.push({ clip, timelineStart: tStart, timelineEnd: tEnd });
      }
    }
  }
  return matches;
}
