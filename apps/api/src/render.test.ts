import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CreateRenderJobSchema, resolveRenderDimensions } from '@cutcraft/shared';

describe('render API contracts & dimension resolution', () => {
  it('validates default and explicit render job requests', () => {
    const def = CreateRenderJobSchema.parse({});
    assert.equal(def.resolution, '1080p');
    assert.equal(def.frameRate, 30);
    assert.equal(def.format, 'mp4');
    assert.equal(def.codec, 'h264');

    const custom = CreateRenderJobSchema.safeParse({ resolution: '720p', frameRate: 60 });
    assert.equal(custom.success, true);

    const invalid = CreateRenderJobSchema.safeParse({ resolution: '4k', frameRate: 240 });
    assert.equal(invalid.success, false);
  });

  it('computes even H.264-compatible output dimensions for all aspect ratios', () => {
    assert.deepEqual(resolveRenderDimensions('16:9', '1080p'), { width: 1920, height: 1080 });
    assert.deepEqual(resolveRenderDimensions('16:9', '720p'), { width: 1280, height: 720 });
    assert.deepEqual(resolveRenderDimensions('9:16', '1080p'), { width: 1080, height: 1920 });
    assert.deepEqual(resolveRenderDimensions('1:1', '720p'), { width: 720, height: 720 });
    assert.deepEqual(resolveRenderDimensions('4:5', '1080p'), { width: 1080, height: 1350 });
  });
});
