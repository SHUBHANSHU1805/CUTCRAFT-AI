import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateClipAssetCompatibility } from './lib/timelineAuth.js';
import { AppError } from './lib/errors.js';

describe('Phase 5.1 timeline asset compatibility & authorization rules', () => {
  it('accepts valid video, audio, and image placements within asset duration', () => {
    assert.doesNotThrow(() =>
      validateClipAssetCompatibility({
        clipId: 'c1',
        trackType: 'video',
        assetType: 'video',
        sourceStart: 0,
        sourceEnd: 10,
        assetDuration: 15,
      }),
    );
    assert.doesNotThrow(() =>
      validateClipAssetCompatibility({
        clipId: 'c2',
        trackType: 'audio',
        assetType: 'audio',
        sourceStart: 2,
        sourceEnd: 8,
        assetDuration: 10,
      }),
    );
    assert.doesNotThrow(() =>
      validateClipAssetCompatibility({
        clipId: 'c3',
        trackType: 'overlay',
        assetType: 'image',
        sourceStart: 0,
        sourceEnd: 5,
        assetDuration: null,
      }),
    );
  });

  it('rejects incompatible media types on tracks', () => {
    assert.throws(
      () =>
        validateClipAssetCompatibility({
          clipId: 'bad1',
          trackType: 'video',
          assetType: 'audio',
          sourceStart: 0,
          sourceEnd: 5,
          assetDuration: 10,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'INCOMPATIBLE_MEDIA_TYPE',
    );
    assert.throws(
      () =>
        validateClipAssetCompatibility({
          clipId: 'bad2',
          trackType: 'audio',
          assetType: 'image',
          sourceStart: 0,
          sourceEnd: 5,
          assetDuration: null,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'INCOMPATIBLE_MEDIA_TYPE',
    );
  });

  it('rejects source timestamps beyond asset duration', () => {
    assert.throws(
      () =>
        validateClipAssetCompatibility({
          clipId: 'oob1',
          trackType: 'video',
          assetType: 'video',
          sourceStart: 0,
          sourceEnd: 25,
          assetDuration: 12,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'SOURCE_RANGE_OUT_OF_BOUNDS',
    );
  });
});
