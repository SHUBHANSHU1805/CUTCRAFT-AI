import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BatchOperationsRequestSchema, EditOperationSchema } from '@cutcraft/shared';
import { applyBatchOperations, type OperationResult } from '@cutcraft/timeline-engine';
import type { SequenceState } from '@cutcraft/shared';

function makeSequence(): SequenceState {
  return {
    id: 'seq_test',
    name: 'Main Sequence',
    aspectRatio: '16:9',
    resolution: { width: 1920, height: 1080 },
    frameRate: 30,
    duration: 15,
    tracks: [
      { id: 'trk_v1', type: 'video', name: 'Video 1', order: 0, muted: false, locked: false, visible: true, volume: 1 },
      { id: 'trk_a1', type: 'audio', name: 'Audio 1', order: 1, muted: false, locked: false, visible: true, volume: 1 },
    ],
    clips: [
      {
        id: 'clp_1',
        assetId: 'asset_1',
        trackId: 'trk_v1',
        label: 'A-Roll',
        timelineStart: 0,
        timelineEnd: 15,
        sourceStart: 0,
        sourceEnd: 15,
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

describe('timeline API operation contracts', () => {
  it('validates batch operation request payloads with baseRevision', () => {
    const parsed = BatchOperationsRequestSchema.safeParse({
      baseRevision: 3,
      label: 'Trim and mute',
      operations: [
        { type: 'CHANGE_VOLUME', clipId: 'clp_1', muted: true },
        { type: 'CHANGE_ASPECT_RATIO', aspectRatio: '9:16' },
      ],
    });
    assert.equal(parsed.success, true);
  });

  it('rejects negative baseRevision or empty operation batch', () => {
    assert.equal(
      BatchOperationsRequestSchema.safeParse({ baseRevision: -1, operations: [] }).success,
      false,
    );
    assert.equal(
      EditOperationSchema.safeParse({ type: 'UNKNOWN_OP', foo: 'bar' }).success,
      false,
    );
  });

  it('executes multi-step edit batch and produces reversible inverse', () => {
    const initial = makeSequence();
    const res: OperationResult = applyBatchOperations(initial, [
      { type: 'SPLIT_CLIP', clipId: 'clp_1', splitTime: 5, newClipId: 'clp_2' },
      { type: 'CHANGE_VOLUME', clipId: 'clp_2', volume: 0.4, muted: false },
      { type: 'MOVE_CLIP', clipId: 'clp_2', targetTrackId: 'trk_v1', newTimelineStart: 6 },
    ]);

    assert.equal(res.state.clips.length, 2);
    const right = res.state.clips.find((c) => c.id === 'clp_2')!;
    assert.equal(right.timelineStart, 6);
    assert.equal(right.volume, 0.4);
    assert.equal(res.state.duration, 16);

    const undone = applyBatchOperations(res.state, res.inverse);
    assert.equal(undone.state.clips.length, 1);
    assert.equal(undone.state.clips[0].timelineEnd, 15);
    assert.equal(undone.state.clips[0].volume, 1);
  });
});
