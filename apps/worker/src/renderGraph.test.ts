import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAtempoChain, buildRenderPlan } from './lib/renderGraph.js';

describe('FFmpeg render graph compiler', () => {
  it('chains atempo filters cleanly for extreme playback speeds', () => {
    assert.deepEqual(buildAtempoChain(1), ['atempo=1.0000']);
    assert.deepEqual(buildAtempoChain(4), ['atempo=2.0', 'atempo=2.0000']);
    assert.deepEqual(buildAtempoChain(0.25), ['atempo=0.5', 'atempo=0.5000']);
  });

  it('compiles multi-track timeline clips into safe FFmpeg argv array', () => {
    const plan = buildRenderPlan({
      aspectRatio: '9:16',
      resolution: '1080p',
      frameRate: 30,
      outputPath: '/tmp/out.mp4',
      clips: [
        {
          clipId: 'c1',
          trackType: 'video',
          trackOrder: 0,
          trackMuted: false,
          trackVisible: true,
          trackVolume: 1,
          localPath: '/tmp/a.mp4',
          hasVideo: true,
          hasAudio: true,
          timelineStart: 0,
          timelineEnd: 10,
          sourceStart: 2,
          sourceEnd: 12,
          playbackSpeed: 1,
          volume: 1,
          muted: false,
        },
        {
          clipId: 'c2',
          trackType: 'audio',
          trackOrder: 2,
          trackMuted: false,
          trackVisible: true,
          trackVolume: 0.8,
          localPath: '/tmp/music.mp3',
          hasVideo: false,
          hasAudio: true,
          timelineStart: 1,
          timelineEnd: 10,
          sourceStart: 0,
          sourceEnd: 9,
          playbackSpeed: 1,
          volume: 0.5,
          muted: false,
        },
      ],
    });

    assert.equal(plan.width, 1080);
    assert.equal(plan.height, 1920);
    assert.equal(plan.hasVideo, true);
    assert.equal(plan.hasAudio, true);
    assert.ok(plan.args.includes('-filter_complex'));
    assert.ok(plan.args.includes('libx264'));
    assert.ok(plan.args.includes('+faststart'));
    const fc = plan.args[plan.args.indexOf('-filter_complex') + 1];
    assert.ok(fc.includes('color=c=black:s=1080x1920'));
    assert.ok(fc.includes('trim=start=2.000:end=12.000'));
    assert.ok(fc.includes('amix=inputs=2'));
    assert.ok(fc.includes('adelay=1000|1000'));
  });
});
