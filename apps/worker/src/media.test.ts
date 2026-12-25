import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeWaveformPeaks, parseFFprobeOutput, parseFrameRate } from './lib/media.js';

describe('worker media analysis helpers', () => {
  it('parses FFprobe rational frame rates cleanly', () => {
    assert.equal(parseFrameRate('30000/1001'), 29.97);
    assert.equal(parseFrameRate('60/1'), 60);
    assert.equal(parseFrameRate('0/0'), null);
    assert.equal(parseFrameRate(undefined), null);
  });

  it('extracts normalized metadata from FFprobe JSON output', () => {
    const meta = parseFFprobeOutput({
      format: {
        duration: '12.3456',
        bit_rate: '2400000',
        format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
      },
      streams: [
        {
          index: 0,
          codec_type: 'video',
          codec_name: 'h264',
          width: 1920,
          height: 1080,
          avg_frame_rate: '30/1',
        },
        {
          index: 1,
          codec_type: 'audio',
          codec_name: 'aac',
          sample_rate: '48000',
          channels: 2,
        },
      ],
    });

    assert.equal(meta.duration, 12.346);
    assert.equal(meta.width, 1920);
    assert.equal(meta.height, 1080);
    assert.equal(meta.frameRate, 30);
    assert.equal(meta.videoCodec, 'h264');
    assert.equal(meta.audioCodec, 'aac');
    assert.equal(meta.hasVideo, true);
    assert.equal(meta.hasAudio, true);
    assert.equal(meta.streams.length, 2);
  });

  it('computes normalized PCM waveform peak buckets', () => {
    const samples = 40;
    const buf = Buffer.alloc(samples * 2);
    buf.writeInt16LE(16384, 0); // ~0.5
    buf.writeInt16LE(-32768, 20 * 2); // 1.0
    const peaks = computeWaveformPeaks(buf, 4);
    assert.equal(peaks.length, 4);
    assert.equal(peaks[0], 0.5);
    assert.equal(peaks[2], 1);
    assert.equal(peaks[3], 0);
  });
});
