import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SequenceState } from '@cutcraft/shared';
import { validateAndAnnotatePlan } from './lib/ai/planner.js';

function makeSequence(): SequenceState {
  return {
    id: 'seq_ai',
    name: 'Main Sequence',
    aspectRatio: '16:9',
    resolution: { width: 1920, height: 1080 },
    frameRate: 30,
    duration: 20,
    tracks: [
      { id: 't_v1', type: 'video', name: 'Video 1', order: 0, muted: false, locked: false, visible: true, volume: 1 },
    ],
    clips: [
      {
        id: 'c_1',
        assetId: 'a_1',
        trackId: 't_v1',
        label: 'Main Clip',
        timelineStart: 0,
        timelineEnd: 20,
        sourceStart: 0,
        sourceEnd: 20,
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

describe('AI edit planner validation pipeline', () => {
  it('validates structured LLM plans and flags destructive operations', () => {
    const raw = JSON.stringify({
      summary: 'Convert to vertical 9:16 and remove main clip',
      operations: [
        { type: 'CHANGE_ASPECT_RATIO', aspectRatio: '9:16' },
        { type: 'DELETE_CLIP', clipId: 'c_1' },
      ],
    });
    const plan = validateAndAnnotatePlan(raw, makeSequence(), 'gemini');
    assert.equal(plan.provider, 'gemini');
    assert.equal(plan.operations.length, 2);
    assert.equal(plan.operations[0].destructive, false);
    assert.equal(plan.operations[1].destructive, true);
    assert.deepEqual(plan.operations[1].affectedClipIds, ['c_1']);
  });

  it('rejects plans referencing non-existent clips (dry-run validation)', () => {
    const raw = JSON.stringify({
      summary: 'Delete phantom clip',
      operations: [{ type: 'DELETE_CLIP', clipId: 'non_existent' }],
    });
    assert.throws(() => validateAndAnnotatePlan(raw, makeSequence(), 'openai'));
  });

  it('rejects malformed JSON and disallowed operation types', () => {
    assert.throws(() => validateAndAnnotatePlan('not json', makeSequence(), 'openai'));
    assert.throws(() =>
      validateAndAnnotatePlan(
        JSON.stringify({ summary: 'Shell hack', operations: [{ type: 'RUN_FFMPEG', cmd: 'rm -rf /' }] }),
        makeSequence(),
        'openai',
      ),
    );
  });
});
