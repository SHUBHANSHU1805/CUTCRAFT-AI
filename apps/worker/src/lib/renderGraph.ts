import { resolveRenderDimensions, type AspectRatio, type RenderResolution } from '@cutcraft/shared';

export interface RenderClipInput {
  clipId: string;
  trackType: 'video' | 'overlay' | 'audio' | 'caption' | 'image';
  trackOrder: number;
  trackMuted: boolean;
  trackVisible: boolean;
  trackVolume: number;
  localPath: string;
  hasVideo: boolean;
  hasAudio: boolean;
  timelineStart: number;
  timelineEnd: number;
  sourceStart: number;
  sourceEnd: number;
  playbackSpeed: number;
  volume: number;
  muted: boolean;
}

export interface RenderPlan {
  args: string[];
  width: number;
  height: number;
  durationSeconds: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

/**
 * Builds an FFmpeg `atempo` chain supporting speeds outside [0.5, 2.0].
 */
export function buildAtempoChain(speed: number): string[] {
  const filters: string[] = [];
  let remaining = Math.max(0.1, Math.min(16, speed));
  while (remaining > 2.0) {
    filters.push('atempo=2.0');
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  filters.push(`atempo=${remaining.toFixed(4)}`);
  return filters;
}

/**
 * Pure compiler converting timeline clips into a safe FFmpeg argv array.
 * Uses explicit argument arrays (never shell interpolation) to prevent command injection.
 */
export function buildRenderPlan(params: {
  clips: RenderClipInput[];
  aspectRatio: AspectRatio;
  resolution: RenderResolution;
  frameRate: number;
  outputPath: string;
}): RenderPlan {
  const { clips, aspectRatio, resolution, frameRate, outputPath } = params;
  const { width, height } = resolveRenderDimensions(aspectRatio, resolution);
  const fps = Math.max(15, Math.min(60, Math.round(frameRate)));

  const durationSeconds = Math.max(
    0.5,
    clips.reduce((max, c) => Math.max(max, c.timelineEnd), 0),
  );

  // Assign a unique FFmpeg input index per unique local file path
  const uniquePaths: string[] = [];
  const pathToIndex = new Map<string, number>();
  for (const clip of clips) {
    if (!pathToIndex.has(clip.localPath)) {
      pathToIndex.set(clip.localPath, uniquePaths.length);
      uniquePaths.push(clip.localPath);
    }
  }

  const args: string[] = ['-y'];
  for (const p of uniquePaths) {
    args.push('-i', p);
  }

  const filterParts: string[] = [];

  // 1. Base black canvas spanning full sequence duration
  filterParts.push(
    `color=c=black:s=${width}x${height}:r=${fps}:d=${durationSeconds.toFixed(3)}[base]`,
  );

  // 2. Video & image visual overlays sorted by track order ascending (higher order drawn on top)
  const visualClips = clips
    .filter(
      (c) =>
        c.trackVisible &&
        (c.trackType === 'video' || c.trackType === 'overlay' || c.trackType === 'image') &&
        c.hasVideo &&
        c.timelineEnd > c.timelineStart,
    )
    .sort((a, b) => a.trackOrder - b.trackOrder || a.timelineStart - b.timelineStart);

  let prevVideoLabel = '[base]';
  visualClips.forEach((clip, idx) => {
    const inputIdx = pathToIndex.get(clip.localPath)!;
    const speed = Math.max(0.1, Math.min(16, clip.playbackSpeed || 1));
    const vLabel = `[v${idx}]`;
    const outLabel = `[comp${idx}]`;

    if (clip.trackType === 'image') {
      const clipDur = Math.max(0.05, clip.timelineEnd - clip.timelineStart);
      filterParts.push(
        `[${inputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${fps},` +
          `loop=loop=-1:size=1:start=0,trim=duration=${clipDur.toFixed(3)},` +
          `setpts=PTS-STARTPTS+${clip.timelineStart.toFixed(3)}/TB${vLabel}`,
      );
    } else {
      filterParts.push(
        `[${inputIdx}:v]trim=start=${clip.sourceStart.toFixed(3)}:end=${clip.sourceEnd.toFixed(3)},` +
          `setpts=(PTS-STARTPTS)/${speed.toFixed(4)}+${clip.timelineStart.toFixed(3)}/TB,` +
          `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${fps}${vLabel}`,
      );
    }

    filterParts.push(
      `${prevVideoLabel}${vLabel}overlay=0:0:enable='between(t,${clip.timelineStart.toFixed(3)},${clip.timelineEnd.toFixed(3)})':eof_action=pass${outLabel}`,
    );
    prevVideoLabel = outLabel;
  });

  // 3. Audio mixing from video clips + dedicated audio tracks
  const audioClips = clips.filter(
    (c) =>
      c.hasAudio &&
      !c.muted &&
      !c.trackMuted &&
      c.volume * c.trackVolume > 0.001 &&
      c.timelineEnd > c.timelineStart &&
      (c.trackType === 'audio' || c.trackType === 'video' || c.trackType === 'overlay'),
  );

  const audioLabels: string[] = [];
  audioClips.forEach((clip, idx) => {
    const inputIdx = pathToIndex.get(clip.localPath)!;
    const speed = Math.max(0.1, Math.min(16, clip.playbackSpeed || 1));
    const gain = Math.max(0, Math.min(4, clip.volume * clip.trackVolume));
    const delayMs = Math.max(0, Math.round(clip.timelineStart * 1000));
    const aLabel = `[a${idx}]`;

    const chain = [
      `atrim=start=${clip.sourceStart.toFixed(3)}:end=${clip.sourceEnd.toFixed(3)}`,
      'asetpts=PTS-STARTPTS',
      ...buildAtempoChain(speed),
      `volume=${gain.toFixed(3)}`,
      `adelay=${delayMs}|${delayMs}`,
    ];
    filterParts.push(`[${inputIdx}:a]${chain.join(',')}${aLabel}`);
    audioLabels.push(aLabel);
  });

  let finalAudioLabel: string | null = null;
  if (audioLabels.length === 1) {
    filterParts.push(`${audioLabels[0]}apad=whole_dur=${durationSeconds.toFixed(3)}[aout]`);
    finalAudioLabel = '[aout]';
  } else if (audioLabels.length > 1) {
    filterParts.push(
      `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=longest:dropout_transition=0:normalize=0,` +
        `atrim=duration=${durationSeconds.toFixed(3)}[aout]`,
    );
    finalAudioLabel = '[aout]';
  }

  args.push('-filter_complex', filterParts.join(';'));
  args.push('-map', prevVideoLabel);

  if (finalAudioLabel) {
    args.push('-map', finalAudioLabel, '-c:a', 'aac', '-b:a', '192k');
  } else {
    args.push('-an');
  }

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-t',
    durationSeconds.toFixed(3),
    '-progress',
    'pipe:1',
    '-nostats',
    outputPath,
  );

  return {
    args,
    width,
    height,
    durationSeconds,
    hasVideo: visualClips.length > 0,
    hasAudio: Boolean(finalAudioLabel),
  };
}
