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
    // Original state must remain untouched
    assert.equal(seq.aspectRatio, '16:9');
    assert.equal(seq.clips.length, 1);
  });
});
