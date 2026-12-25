import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isAllowedMediaFile,
  sanitizeDisplayFilename,
  InitiateUploadSchema,
  CompleteUploadSchema,
  MAX_FILE_SIZE_BYTES,
} from '@cutcraft/shared';
import { assertKeyOwnership, buildOriginalStorageKey } from './lib/storage.js';

describe('media upload validation & security helpers', () => {
  it('accepts supported video, audio, and image types with matching extensions', () => {
    assert.equal(isAllowedMediaFile('clip.mp4', 'video/mp4').valid, true);
    assert.equal(isAllowedMediaFile('scene.MOV', 'video/quicktime').valid, true);
    assert.equal(isAllowedMediaFile('demo.webm', 'video/webm').valid, true);
    assert.equal(isAllowedMediaFile('voice.mp3', 'audio/mpeg').valid, true);
    assert.equal(isAllowedMediaFile('sfx.wav', 'audio/wav').valid, true);
    assert.equal(isAllowedMediaFile('frame.jpeg', 'image/jpeg').valid, true);
    assert.equal(isAllowedMediaFile('overlay.png', 'image/png').valid, true);
  });

  it('rejects unsupported MIME types and mismatched extensions', () => {
    assert.equal(isAllowedMediaFile('malware.exe', 'application/octet-stream').valid, false);
    assert.equal(isAllowedMediaFile('script.mp4', 'text/plain').valid, false);
    assert.equal(isAllowedMediaFile('fake.png', 'video/mp4').valid, false);
    assert.equal(isAllowedMediaFile('noext', 'video/mp4').valid, false);
  });

  it('sanitizes filenames against path traversal and special chars', () => {
    assert.equal(sanitizeDisplayFilename('../../etc/passwd.mp4'), 'passwd.mp4');
    assert.equal(sanitizeDisplayFilename('C:\\temp\\my video<>?.mp4'), 'my video___.mp4');
  });

  it('enforces unique traversal-proof object keys scoped to ownerId', () => {
    const key = buildOriginalStorageKey('user123', 'asset456', '.mp4');
    assert.ok(key.startsWith('users/user123/assets/asset456/original_'));
    assert.ok(key.endsWith('.mp4'));
    assert.doesNotThrow(() => assertKeyOwnership(key, 'user123'));
    assert.throws(() => assertKeyOwnership(key, 'otherUser'));
    assert.throws(() => assertKeyOwnership('users/user123/assets/../../secret', 'user123'));
  });

  it('validates InitiateUploadSchema and CompleteUploadSchema bounds', () => {
    assert.equal(
      InitiateUploadSchema.safeParse({
        filename: 'intro.mp4',
        mimeType: 'video/mp4',
        fileSizeBytes: 1024,
      }).success,
      true,
    );
    assert.equal(
      InitiateUploadSchema.safeParse({
        filename: 'huge.mp4',
        mimeType: 'video/mp4',
        fileSizeBytes: MAX_FILE_SIZE_BYTES + 1,
      }).success,
      false,
    );
    assert.equal(
      CompleteUploadSchema.safeParse({ parts: [] }).success,
      false,
    );
  });
});
