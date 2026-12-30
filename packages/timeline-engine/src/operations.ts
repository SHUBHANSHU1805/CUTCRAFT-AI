import {
  ASPECT_RATIO_DIMENSIONS,
  EditOperationSchema,
  type Clip,
  type EditOperation,
  type SequenceState,
  type Track,
} from '@cutcraft/shared';
import { computeSequenceDuration, mapTimelineToSourceTime, roundTime } from './time.js';

export interface OperationResult {
  state: SequenceState;
  inverse: EditOperation[];
  requiresSnapshot: boolean;
  affectedClipIds: string[];
}

export class TimelineValidationError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'TIMELINE_VALIDATION_ERROR',
  ) {
    super(message);
    this.name = 'TimelineValidationError';
  }
}

const SPEED_DURATION_TOLERANCE_SEC = 0.2;

function cloneState(state: SequenceState): SequenceState {
  return {
    ...state,
    resolution: { ...state.resolution },
    tracks: state.tracks.map((t) => ({ ...t })),
    clips: state.clips.map((c) => ({
      ...c,
      transform: { ...c.transform },
      effects: c.effects.map((e) => ({ ...e, params: { ...e.params } })),
      keyframes: c.keyframes.map((k) => ({ ...k })),
      transitionIn: c.transitionIn ? { ...c.transitionIn } : null,
      transitionOut: c.transitionOut ? { ...c.transitionOut } : null,
      captionData: c.captionData
        ? {
            ...c.captionData,
            words: c.captionData.words.map((w) => ({ ...w })),
            style: { ...c.captionData.style },
          }
        : null,
    })),
  };
}

function assertFiniteNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new TimelineValidationError(`${label} must be a finite non-negative number.`, 'INVALID_TIMESTAMP');
  }
}

function assertClipExists(state: SequenceState, clipId: string): Clip {
  const clip = state.clips.find((c) => c.id === clipId);
  if (!clip) {
    throw new TimelineValidationError(`Clip "${clipId}" does not exist.`, 'CLIP_NOT_FOUND');
  }
  return clip;
}

function assertTrackExists(state: SequenceState, trackId: string): Track {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) {
    throw new TimelineValidationError(`Track "${trackId}" does not exist.`, 'TRACK_NOT_FOUND');
  }
  if (track.locked) {
    throw new TimelineValidationError(`Track "${track.name}" is locked.`, 'TRACK_LOCKED');
  }
  return track;
}

function validateClipBounds(clip: Clip, track?: Track): void {
  assertFiniteNonNegative(clip.timelineStart, `Clip "${clip.id}" timelineStart`);
  assertFiniteNonNegative(clip.timelineEnd, `Clip "${clip.id}" timelineEnd`);
  assertFiniteNonNegative(clip.sourceStart, `Clip "${clip.id}" sourceStart`);
  assertFiniteNonNegative(clip.sourceEnd, `Clip "${clip.id}" sourceEnd`);

  if (clip.timelineEnd <= clip.timelineStart) {
    throw new TimelineValidationError(
      `Clip "${clip.id}" timelineEnd must be greater than timelineStart.`,
      'INVALID_CLIP_BOUNDS',
    );
  }
  if (clip.sourceEnd < clip.sourceStart) {
    throw new TimelineValidationError(
      `Clip "${clip.id}" sourceEnd cannot be less than sourceStart.`,
      'INVALID_SOURCE_BOUNDS',
    );
  }

  // Enforce speed/duration invariant for timed media clips (skip static image & caption clips)
  const isTimedMedia =
    track &&
    (track.type === 'video' || track.type === 'audio') &&
    clip.sourceEnd > clip.sourceStart &&
    clip.playbackSpeed > 0;

  if (isTimedMedia) {
    const expectedTlDur = (clip.sourceEnd - clip.sourceStart) / clip.playbackSpeed;
    const actualTlDur = clip.timelineEnd - clip.timelineStart;
    if (Math.abs(expectedTlDur - actualTlDur) > SPEED_DURATION_TOLERANCE_SEC) {
      throw new TimelineValidationError(
        `Clip "${clip.id}" violates speed invariant: expected timeline duration ${expectedTlDur.toFixed(2)}s, got ${actualTlDur.toFixed(2)}s.`,
        'SPEED_DURATION_MISMATCH',
      );
    }
  }
}

function makeUniqueClipId(baseId: string, usedIds: Set<string>): string {
  if (!usedIds.has(baseId)) {
    usedIds.add(baseId);
    return baseId;
  }
  let counter = 1;
  while (usedIds.has(`${baseId}_cut_${counter}`)) {
    counter += 1;
  }
  const unique = `${baseId}_cut_${counter}`;
  usedIds.add(unique);
  return unique;
}

/**
 * Validates and applies a single structured EditOperation to a SequenceState.
 * Pure function: never mutates the input state.
 * Returns the new state, inverse operations, and `requiresSnapshot` flag for operations
 * that must be reversed via snapshot restoration inside mixed batches.
 */
export function applyOperation(
  inputState: SequenceState,
  rawOperation: EditOperation,
): OperationResult {
  const parsed = EditOperationSchema.safeParse(rawOperation);
  if (!parsed.success) {
    throw new TimelineValidationError(
      `Invalid operation schema: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
      'INVALID_OPERATION_SCHEMA',
    );
  }

  const op = parsed.data;
  const state = cloneState(inputState);
  let inverse: EditOperation[] = [];
  let requiresSnapshot = false;
  let affectedClipIds: string[] = [];

  switch (op.type) {
    case 'ADD_TRACK': {
      if (state.tracks.some((t) => t.id === op.track.id)) {
        throw new TimelineValidationError(`Track "${op.track.id}" already exists.`, 'DUPLICATE_TRACK');
      }
      state.tracks.push({ ...op.track });
      state.tracks.sort((a, b) => a.order - b.order);
      inverse = [];
      requiresSnapshot = true;
      break;
    }

    case 'ADD_CLIP':
    case 'ADD_BROLL':
    case 'ADD_IMAGE':
    case 'ADD_AUDIO': {
      const track = assertTrackExists(state, op.clip.trackId);
      validateClipBounds(op.clip, track);
      if (state.clips.some((c) => c.id === op.clip.id)) {
        throw new TimelineValidationError(`Clip "${op.clip.id}" already exists.`, 'DUPLICATE_CLIP');
      }
      state.clips.push({ ...op.clip });
      inverse = [{ type: 'DELETE_CLIP', clipId: op.clip.id }];
      affectedClipIds = [op.clip.id];
      break;
    }

    case 'DELETE_CLIP': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      state.clips = state.clips.filter((c) => c.id !== op.clipId);
      inverse = [{ type: 'ADD_CLIP', clip }];
      affectedClipIds = [op.clipId];
      break;
    }

    case 'TRIM_CLIP': {
      const clip = assertClipExists(state, op.clipId);
      const track = assertTrackExists(state, clip.trackId);
      const prev = { ...clip };
      clip.timelineStart = roundTime(op.newTimelineStart);
      clip.timelineEnd = roundTime(op.newTimelineEnd);
      clip.sourceStart = roundTime(op.newSourceStart);
      clip.sourceEnd = roundTime(op.newSourceEnd);
      validateClipBounds(clip, track);
      inverse = [
        {
          type: 'TRIM_CLIP',
          clipId: clip.id,
          newTimelineStart: prev.timelineStart,
          newTimelineEnd: prev.timelineEnd,
          newSourceStart: prev.sourceStart,
          newSourceEnd: prev.sourceEnd,
        },
      ];
      affectedClipIds = [clip.id];
      break;
    }

    case 'SPLIT_CLIP': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      const splitTime = roundTime(op.splitTime);
      assertFiniteNonNegative(splitTime, 'Split time');
      if (splitTime <= clip.timelineStart + 0.01 || splitTime >= clip.timelineEnd - 0.01) {
        throw new TimelineValidationError(
          `Split time ${splitTime}s must lie strictly within clip bounds (${clip.timelineStart}s - ${clip.timelineEnd}s).`,
          'INVALID_SPLIT_TIME',
        );
      }
      if (state.clips.some((c) => c.id === op.newClipId)) {
        throw new TimelineValidationError(`Clip "${op.newClipId}" already exists.`, 'DUPLICATE_CLIP');
      }
      const sourceSplit = mapTimelineToSourceTime(clip, splitTime);
      if (sourceSplit === null) {
        throw new TimelineValidationError('Failed to map split time to source bounds.');
      }
      const original = {
        ...clip,
        transitionIn: clip.transitionIn ? { ...clip.transitionIn } : null,
        transitionOut: clip.transitionOut ? { ...clip.transitionOut } : null,
      };
      const rightClip: Clip = {
        ...clip,
        id: op.newClipId,
        timelineStart: splitTime,
        timelineEnd: clip.timelineEnd,
        sourceStart: sourceSplit,
        sourceEnd: clip.sourceEnd,
        transitionIn: null,
      };
      clip.timelineEnd = splitTime;
      clip.sourceEnd = sourceSplit;
      clip.transitionOut = null;
      state.clips.push(rightClip);
      inverse = [
        { type: 'DELETE_CLIP', clipId: rightClip.id },
        {
          type: 'TRIM_CLIP',
          clipId: clip.id,
          newTimelineStart: original.timelineStart,
          newTimelineEnd: original.timelineEnd,
          newSourceStart: original.sourceStart,
          newSourceEnd: original.sourceEnd,
        },
        {
          type: 'ADD_TRANSITION',
          clipId: clip.id,
          edge: 'out',
          transition: original.transitionOut,
        },
      ];
      affectedClipIds = [clip.id, rightClip.id];
      break;
    }

    case 'MOVE_CLIP': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      assertTrackExists(state, op.targetTrackId);
      assertFiniteNonNegative(op.newTimelineStart, 'newTimelineStart');
      const prevTrackId = clip.trackId;
      const prevStart = clip.timelineStart;
      const duration = roundTime(clip.timelineEnd - clip.timelineStart);
      clip.trackId = op.targetTrackId;
      clip.timelineStart = roundTime(op.newTimelineStart);
      clip.timelineEnd = roundTime(op.newTimelineStart + duration);
      inverse = [
        {
          type: 'MOVE_CLIP',
          clipId: clip.id,
          targetTrackId: prevTrackId,
          newTimelineStart: prevStart,
        },
      ];
      affectedClipIds = [clip.id];
      break;
    }

    case 'DUPLICATE_CLIP': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      if (state.clips.some((c) => c.id === op.newClipId)) {
        throw new TimelineValidationError(`Clip "${op.newClipId}" already exists.`, 'DUPLICATE_CLIP');
      }
      const duration = roundTime(clip.timelineEnd - clip.timelineStart);
      const offset = op.offsetSeconds > 0 ? op.offsetSeconds : duration;
      const duplicated: Clip = {
        ...clip,
        id: op.newClipId,
        timelineStart: roundTime(clip.timelineStart + offset),
        timelineEnd: roundTime(clip.timelineEnd + offset),
        label: `${clip.label} (Copy)`,
      };
      state.clips.push(duplicated);
      inverse = [{ type: 'DELETE_CLIP', clipId: duplicated.id }];
      affectedClipIds = [clip.id, duplicated.id];
      break;
    }

    case 'CHANGE_SPEED': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      const prevSpeed = clip.playbackSpeed;
      const sourceDuration = clip.sourceEnd - clip.sourceStart;
      clip.playbackSpeed = op.playbackSpeed;
      clip.timelineEnd = roundTime(clip.timelineStart + sourceDuration / op.playbackSpeed);
      inverse = [{ type: 'CHANGE_SPEED', clipId: clip.id, playbackSpeed: prevSpeed }];
      affectedClipIds = [clip.id];
      break;
    }

    case 'CHANGE_VOLUME': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      const prevVolume = clip.volume;
      const prevMuted = clip.muted;
      if (op.volume !== undefined) clip.volume = op.volume;
      if (op.muted !== undefined) clip.muted = op.muted;
      inverse = [
        { type: 'CHANGE_VOLUME', clipId: clip.id, volume: prevVolume, muted: prevMuted },
      ];
      affectedClipIds = [clip.id];
      break;
    }

    case 'ADD_TRANSITION': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      const prevTransition = op.edge === 'in' ? clip.transitionIn : clip.transitionOut;
      if (op.edge === 'in') {
        clip.transitionIn = op.transition ? { ...op.transition } : null;
      } else {
        clip.transitionOut = op.transition ? { ...op.transition } : null;
      }
      inverse = [
        {
          type: 'ADD_TRANSITION',
          clipId: clip.id,
          edge: op.edge,
          transition: prevTransition,
        },
      ];
      affectedClipIds = [clip.id];
      break;
    }

    case 'APPLY_EFFECT': {
      const clip = assertClipExists(state, op.clipId);
      assertTrackExists(state, clip.trackId);
      const existingIdx = clip.effects.findIndex((e) => e.id === op.effect.id);
      if (existingIdx >= 0) {
        const prevEffect = { ...clip.effects[existingIdx], params: { ...clip.effects[existingIdx].params } };
        clip.effects[existingIdx] = { ...op.effect };
        inverse = [{ type: 'APPLY_EFFECT', clipId: clip.id, effect: prevEffect }];
      } else {
        clip.effects.push({ ...op.effect });
        inverse = [];
        requiresSnapshot = true;
      }
      affectedClipIds = [clip.id];
      break;
    }

    case 'CHANGE_ASPECT_RATIO': {
      const prevAspectRatio = state.aspectRatio;
      state.aspectRatio = op.aspectRatio;
      state.resolution = { ...ASPECT_RATIO_DIMENSIONS[op.aspectRatio] };
      inverse = [{ type: 'CHANGE_ASPECT_RATIO', aspectRatio: prevAspectRatio }];
      break;
    }

    case 'ADD_CAPTIONS': {
      const track = assertTrackExists(state, op.trackId);
      const addedIds: string[] = [];
      for (const capClip of op.clips) {
        validateClipBounds(capClip, track);
        if (state.clips.some((c) => c.id === capClip.id)) {
          throw new TimelineValidationError(`Caption clip "${capClip.id}" already exists.`, 'DUPLICATE_CLIP');
        }
        state.clips.push({ ...capClip, trackId: op.trackId });
        addedIds.push(capClip.id);
      }
      inverse = addedIds.map((id) => ({ type: 'DELETE_CLIP', clipId: id }));
      affectedClipIds = addedIds;
      break;
    }

    case 'REMOVE_SILENCE': {
      // Strictly validate all cut ranges first
      for (const r of op.ranges) {
        assertFiniteNonNegative(r.start, 'Silence range start');
        assertFiniteNonNegative(r.end, 'Silence range end');
        if (r.end <= r.start) {
          throw new TimelineValidationError(
            `Silence range end (${r.end}s) must be greater than start (${r.start}s).`,
            'INVALID_SILENCE_RANGE',
          );
        }
      }

      // Check locked tracks BEFORE modifying any clip
      const trackMap = new Map(state.tracks.map((t) => [t.id, t]));
      const sorted = [...op.ranges].sort((a, b) => a.start - b.start);
      const merged: Array<{ start: number; end: number }> = [];
      for (const r of sorted) {
        const last = merged[merged.length - 1];
        if (last && r.start <= last.end) {
          last.end = Math.max(last.end, r.end);
        } else {
          merged.push({ start: r.start, end: r.end });
        }
      }

      for (const clip of state.clips) {
        const track = trackMap.get(clip.trackId);
        if (!track?.locked) continue;
        const affectedByCut = merged.some((cut) => cut.start < clip.timelineEnd && cut.end > clip.timelineStart);
        const affectedByRipple = merged.some((cut) => cut.end <= clip.timelineStart);
        if (affectedByCut || affectedByRipple) {
          throw new TimelineValidationError(
            `Cannot apply REMOVE_SILENCE: locked track "${track.name}" contains clip "${clip.id}" affected by cut or ripple.`,
            'TRACK_LOCKED',
          );
        }
      }

      const nextClips: Clip[] = [];
      const usedIds = new Set<string>();

      for (const clip of state.clips) {
        let segments: Array<{ start: number; end: number }> = [
          { start: clip.timelineStart, end: clip.timelineEnd },
        ];
        for (const cut of merged) {
          const updated: Array<{ start: number; end: number }> = [];
          for (const seg of segments) {
            if (cut.end <= seg.start || cut.start >= seg.end) {
              updated.push(seg);
            } else {
              if (seg.start < cut.start) updated.push({ start: seg.start, end: cut.start });
              if (cut.end < seg.end) updated.push({ start: cut.end, end: seg.end });
            }
          }
          segments = updated;
        }

        segments.forEach((seg, segIdx) => {
          if (seg.end - seg.start < 0.05) return;
          const removedBefore = merged.reduce((acc, cut) => {
            if (cut.end <= seg.start) return acc + (cut.end - cut.start);
            if (cut.start < seg.start) return acc + (seg.start - cut.start);
            return acc;
          }, 0);
          const srcStart = mapTimelineToSourceTime(clip, seg.start) ?? clip.sourceStart;
          const srcEnd = mapTimelineToSourceTime(clip, seg.end) ?? clip.sourceEnd;
          const id = makeUniqueClipId(segIdx === 0 ? clip.id : `${clip.id}_cut_${segIdx}`, usedIds);
          nextClips.push({
            ...clip,
            id,
            timelineStart: roundTime(seg.start - removedBefore),
            timelineEnd: roundTime(seg.end - removedBefore),
            sourceStart: srcStart,
            sourceEnd: srcEnd,
            transitionIn: segIdx === 0 ? clip.transitionIn : null,
            transitionOut: segIdx === segments.length - 1 ? clip.transitionOut : null,
          });
          affectedClipIds.push(id);
        });
      }

      state.clips = nextClips;
      inverse = [];
      requiresSnapshot = true;
      break;
    }
  }

  state.duration = computeSequenceDuration(state.clips);
  return { state, inverse, requiresSnapshot, affectedClipIds };
}

/**
 * Applies a batch of operations atomically.
 * If any operation fails validation, throws without returning a partially modified state.
 * Sets `requiresSnapshot = true` whenever ANY operation in the batch cannot be purely inverted.
 */
export function applyBatchOperations(
  initialState: SequenceState,
  operations: EditOperation[],
): OperationResult {
  let current = cloneState(initialState);
  const allInverses: EditOperation[] = [];
  const affected = new Set<string>();
  let requiresSnapshot = false;

  for (const op of operations) {
    const result = applyOperation(current, op);
    current = result.state;
    if (result.requiresSnapshot) {
      requiresSnapshot = true;
    }
    allInverses.unshift(...result.inverse);
    for (const id of result.affectedClipIds) {
      affected.add(id);
    }
  }

  return {
    state: current,
    inverse: allInverses,
    requiresSnapshot,
    affectedClipIds: Array.from(affected),
  };
}
