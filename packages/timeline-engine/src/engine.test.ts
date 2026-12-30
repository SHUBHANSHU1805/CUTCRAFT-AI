import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SequenceState } from '@cutcraft/shared';
import {
  applyBatchOperations,
  applyOperation,
  mapSourceToTimelineTime,
  mapTimelineToSourceTime,
  TimelineValidationError,
} from './index.js';

function createBaseSequence(): SequenceState {
  return {
    id: 'seq_1',
    name: 'Main Sequence',
    aspectRatio: '16:9',
    resolution: { width: 1920, height: 1080 },
    frameRate: 30,
    duration: 20,
    tracks: [
      { id: 't_v1', type: 'video', name: 'Video 1', order: 0, muted: false, locked: false, visible: true, volume: 1 },
      { id: 't_a1', type: 'audio', name: 'Audio 1', order: 1, muted: false, locked: false, visible: true, volume: 1 },
    ],
    clips: [
      {
        id: 'c_1',
        assetId: 'a_1',
        trackId: 't_v1',
        label: 'Intro Clip',
        timelineStart: 0,
        timelineEnd: 20,
        sourceStart: 5,
        sourceEnd: 25,
        playbackSpeed: 1,
        volume: 1,
        muted: false,
        enabled: true,
        transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, cropX: 0.5, cropY: 0.5 },
        effects: [],
        keyframes: [],
        transitionIn: null,
        transitionOut: null,
        captionData: null,
      },
    ],
  };
}

describe('timeline-engine', () => {
  it('maps timeline <-> source timestamps respecting offset and speed', () => {
    const seq = createBaseSequence();
    const clip = { ...seq.clips[0], playbackSpeed: 2, timelineEnd: 10 };
    assert.equal(mapTimelineToSourceTime(clip, 4), 13);
    assert.equal(mapSourceToTimelineTime(clip, 13), 4);
    assert.equal(mapTimelineToSourceTime(clip, 12), null);
  });

  it('splits a clip and reverses cleanly via inverse operations', () => {
    const seq = createBaseSequence();
    const split = applyOperation(seq, {
      type: 'SPLIT_CLIP',
      clipId: 'c_1',
      splitTime: 8,
      newClipId: 'c_2',
    });

    assert.equal(split.state.clips.length, 2);
    assert.equal(split.requiresSnapshot, false);
    const left = split.state.clips.find((c) => c.id === 'c_1')!;
    const right = split.state.clips.find((c) => c.id === 'c_2')!;
    assert.equal(left.timelineEnd, 8);
    assert.equal(left.sourceEnd, 13);
    assert.equal(right.timelineStart, 8);
    assert.equal(right.sourceStart, 13);

    const undone = applyBatchOperations(split.state, split.inverse);
    assert.equal(undone.state.clips.length, 1);
    assert.equal(undone.state.clips[0].timelineStart, 0);
    assert.equal(undone.state.clips[0].timelineEnd, 20);
    assert.equal(undone.state.clips[0].sourceEnd, 25);
  });

  it('rejects operations on locked tracks', () => {
    const seq = createBaseSequence();
    seq.tracks[0].locked = true;
    assert.throws(
      () => applyOperation(seq, { type: 'DELETE_CLIP', clipId: 'c_1' }),
      TimelineValidationError,
    );
  });

  it('rolls back atomically when a batch operation fails', () => {
    const seq = createBaseSequence();
    assert.throws(() =>
      applyBatchOperations(seq, [
        { type: 'CHANGE_ASPECT_RATIO', aspectRatio: '9:16' },
        { type: 'DELETE_CLIP', clipId: 'does_not_exist' },
      ]),
    );
    assert.equal(seq.aspectRatio, '16:9');
    assert.equal(seq.clips.length, 1);
  });

  it('rejects REMOVE_SILENCE when a locked track is affected', () => {
    const seq = createBaseSequence();
    seq.tracks[0].locked = true;
    assert.throws(
      () =>
        applyOperation(seq, {
          type: 'REMOVE_SILENCE',
          ranges: [{ start: 2, end: 5 }],
        }),
      (err: unknown) => err instanceof TimelineValidationError && err.code === 'TRACK_LOCKED',
    );
  });

  it('merges overlapping REMOVE_SILENCE cuts, prevents ID collisions, and marks requiresSnapshot', () => {
    const seq = createBaseSequence();
    const res = applyOperation(seq, {
      type: 'REMOVE_SILENCE',
      ranges: [
        { start: 2, end: 5 },
        { start: 4, end: 7 }, // overlaps first cut
        { start: 12, end: 14 },
      ],
    });
    assert.equal(res.requiresSnapshot, true);
    assert.equal(res.state.clips.length, 3);
    const ids = new Set(res.state.clips.map((c) => c.id));
    assert.equal(ids.size, 3);
    // Removed 5s (2..7) + 2s (12..14) = 7s => 20s -> 13s
    assert.equal(res.state.duration, 13);
  });

  it('flags requiresSnapshot for mixed batches containing ADD_TRACK or new APPLY_EFFECT', () => {
    const seq = createBaseSequence();
    const res = applyBatchOperations(seq, [
      { type: 'CHANGE_ASPECT_RATIO', aspectRatio: '9:16' },
      {
        type: 'APPLY_EFFECT',
        clipId: 'c_1',
        effect: { id: 'fx_1', type: 'blur', enabled: true, params: { amount: 4 } },
      },
    ]);
    assert.equal(res.requiresSnapshot, true);
  });

  it('enforces playback speed/duration invariant on TRIM_CLIP', () => {
    const seq = createBaseSequence();
    assert.throws(
      () =>
        applyOperation(seq, {
          type: 'TRIM_CLIP',
          clipId: 'c_1',
          newTimelineStart: 0,
          newTimelineEnd: 10,
          newSourceStart: 5,
          newSourceEnd: 25, // 20s source at 1x != 10s timeline
        }),
      (err: unknown) => err instanceof TimelineValidationError && err.code === 'SPEED_DURATION_MISMATCH',
    );
  });
});
