import path from 'node:path';
import { spawn } from 'node:child_process';
import type { Job } from 'bullmq';
import { WorkerAssetModel } from '../lib/assetModel.js';
import {
  WorkerClipModel,
  WorkerRenderJobModel,
  WorkerSequenceModel,
  WorkerTrackModel,
} from '../lib/renderModel.js';
import {
  createSafeTempDir,
  downloadObjectToFile,
  removeTempDir,
  uploadFileToObject,
} from '../lib/storage.js';
import { buildRenderPlan, type RenderClipInput } from '../lib/renderGraph.js';
import { publishRenderEvent } from '../lib/events.js';

const FFMPEG_PATH = process.env.FFMPEG_PATH || 'ffmpeg';

export interface VideoRenderJobData {
  jobId: string;
  projectId: string;
  sequenceId: string;
  ownerId: string;
  settings: {
    format: 'mp4';
    codec: 'h264';
    resolution: '720p' | '1080p';
    frameRate: number;
  };
}

function runFFmpegWithProgress(
  args: string[],
  durationSeconds: number,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('FFmpeg render timed out'));
    }, 1_800_000); // 30 minutes max

    child.stdout.on('data', (chunk) => {
      const text = String(chunk);
      const match = /out_time_us=(\d+)/.exec(text);
      if (match && durationSeconds > 0) {
        const curSec = Number(match[1]) / 1_000_000;
        const pct = Math.min(98, Math.max(1, Math.round((curSec / durationSeconds) * 100)));
        onProgress(pct);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to execute FFmpeg: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`FFmpeg render exited with code ${code}: ${stderr.slice(-600)}`));
        return;
      }
      resolve();
    });
  });
}

export async function processVideoRendering(job: Job<VideoRenderJobData>) {
  const { jobId, projectId, sequenceId, ownerId, settings } = job.data;
  const renderJob = await WorkerRenderJobModel.findById(jobId);
  if (!renderJob) return { skipped: true, reason: 'RenderJob not found' };

  if (renderJob.status === 'cancelled' || renderJob.status === 'completed') {
    return { skipped: true, reason: `Job already ${renderJob.status}` };
  }

  const tempDir = await createSafeTempDir(`render-${jobId}`);
  const outputPath = path.join(tempDir, 'export.mp4');
  const outputKey = `users/${ownerId}/renders/${projectId}/${jobId}.mp4`;

  try {
    renderJob.status = 'processing';
    renderJob.progress = 5;
    renderJob.error = null;
    await renderJob.save();

    await publishRenderEvent({
      event: 'render:progress',
      jobId,
      projectId,
      ownerId,
      status: 'processing',
      progress: 5,
      timestamp: new Date().toISOString(),
    });

    const [seq, tracks, clips] = await Promise.all([
      WorkerSequenceModel.findOne({ sequenceId }).lean<{ aspectRatio: '16:9' | '9:16' | '1:1' | '4:5'; frameRate: number; duration: number } | null>(),
      WorkerTrackModel.find({ sequenceId }).lean<Array<{ trackId: string; type: 'video' | 'overlay' | 'audio' | 'caption' | 'image'; order: number; muted: boolean; visible: boolean; volume: number }>>(),
      WorkerClipModel.find({ sequenceId, enabled: { $ne: false } }).lean<Array<{ clipId: string; trackId: string; assetId: string | null; timelineStart: number; timelineEnd: number; sourceStart: number; sourceEnd: number; playbackSpeed: number; volume: number; muted: boolean }>>(),
    ]);

    if (!seq) {
      throw new Error(`Sequence "${sequenceId}" not found`);
    }
    if (clips.length === 0) {
      throw new Error('Cannot render an empty sequence');
    }

    const trackMap = new Map(tracks.map((t) => [t.trackId, t]));
    const uniqueAssetIds = Array.from(
      new Set(clips.map((c) => c.assetId).filter((id): id is string => Boolean(id))),
    );
    const assetDocs = await WorkerAssetModel.find({ _id: { $in: uniqueAssetIds } }).lean<
      Array<{
        _id: { toString(): string };
        storageKey: string;
        type: 'video' | 'audio' | 'image';
        metadata?: { hasVideo?: boolean; hasAudio?: boolean };
      }>
    >();
    const assetMap = new Map(assetDocs.map((a) => [a._id.toString(), a]));

    // Download ORIGINAL high-resolution assets (never proxies!) for final export
    const localAssetPaths = new Map<string, string>();
    let dlIdx = 0;
    for (const assetId of uniqueAssetIds) {
      const asset = assetMap.get(assetId);
      if (!asset) continue;
      const ext = path.extname(asset.storageKey) || '.mp4';
      const localPath = path.join(tempDir, `src_${dlIdx}${ext}`);
      dlIdx += 1;
      await downloadObjectToFile(asset.storageKey, localPath);
      localAssetPaths.set(assetId, localPath);
    }

    const renderClips: RenderClipInput[] = [];
    for (const clip of clips) {
      if (!clip.assetId) continue;
      const track = trackMap.get(clip.trackId);
      const asset = assetMap.get(clip.assetId);
      const localPath = localAssetPaths.get(clip.assetId);
      if (!track || !asset || !localPath) continue;

      renderClips.push({
        clipId: clip.clipId,
        trackType: track.type,
        trackOrder: track.order,
        trackMuted: Boolean(track.muted),
        trackVisible: track.visible !== false,
        trackVolume: typeof track.volume === 'number' ? track.volume : 1,
        localPath,
        hasVideo: Boolean(asset.metadata?.hasVideo) || asset.type === 'image',
        hasAudio: Boolean(asset.metadata?.hasAudio) || asset.type === 'audio',
        timelineStart: clip.timelineStart,
        timelineEnd: clip.timelineEnd,
        sourceStart: clip.sourceStart,
        sourceEnd: clip.sourceEnd,
        playbackSpeed: clip.playbackSpeed || 1,
        volume: typeof clip.volume === 'number' ? clip.volume : 1,
        muted: Boolean(clip.muted),
      });
    }

    if (renderClips.length === 0) {
      throw new Error('No renderable media clips found in sequence');
    }

    const plan = buildRenderPlan({
      clips: renderClips,
      aspectRatio: seq.aspectRatio,
      resolution: settings.resolution,
      frameRate: settings.frameRate,
      outputPath,
    });

    let lastPct = 10;
    await runFFmpegWithProgress(plan.args, plan.durationSeconds, (pct) => {
      const overall = Math.min(95, 10 + Math.round(pct * 0.85));
      if (overall >= lastPct + 5) {
        lastPct = overall;
        void job.updateProgress(overall);
        void WorkerRenderJobModel.updateOne({ _id: jobId }, { $set: { progress: overall } });
        void publishRenderEvent({
          event: 'render:progress',
          jobId,
          projectId,
          ownerId,
          status: 'processing',
          progress: overall,
          timestamp: new Date().toISOString(),
        });
      }
    });

    await uploadFileToObject(outputPath, outputKey, 'video/mp4');

    renderJob.status = 'completed';
    renderJob.progress = 100;
    renderJob.outputKey = outputKey;
    renderJob.error = null;
    await renderJob.save();

    await publishRenderEvent({
      event: 'render:completed',
      jobId,
      projectId,
      ownerId,
      status: 'completed',
      progress: 100,
      timestamp: new Date().toISOString(),
    });

    return { ok: true, outputKey };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    renderJob.status = 'failed';
    renderJob.error = message;
    await renderJob.save();

    await publishRenderEvent({
      event: 'job:failed',
      jobId,
      projectId,
      ownerId,
      status: 'failed',
      progress: renderJob.progress,
      error: message,
      timestamp: new Date().toISOString(),
    });
    throw err;
  } finally {
    await removeTempDir(tempDir);
  }
}
