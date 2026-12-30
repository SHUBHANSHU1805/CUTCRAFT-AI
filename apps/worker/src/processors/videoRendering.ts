import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import type { Job } from 'bullmq';
import type { SequenceState } from '@cutcraft/shared';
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

// Registry of active FFmpeg child processes for immediate Redis-signaled cancellation
const activeProcesses = new Map<string, ChildProcess>();
const cancelledJobIds = new Set<string>();

export function cancelActiveRender(jobId: string): boolean {
  cancelledJobIds.add(jobId);
  const child = activeProcesses.get(jobId);
  if (!child) return false;
  try {
    child.kill('SIGTERM');
    setTimeout(() => {
      if (!child.killed) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Process already exited
        }
      }
    }, 2000).unref();
    return true;
  } catch {
    return false;
  }
}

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

interface SnapshotPayload {
  sequence?: SequenceState;
}

function runFFmpegWithProgress(
  jobId: string,
  args: string[],
  durationSeconds: number,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (cancelledJobIds.has(jobId)) {
      reject(new Error('RENDER_CANCELLED'));
      return;
    }

    const child = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    activeProcesses.set(jobId, child);
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('FFmpeg render timed out'));
    }, 1_800_000);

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
      activeProcesses.delete(jobId);
      reject(new Error(`Failed to execute FFmpeg: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      activeProcesses.delete(jobId);
      if (cancelledJobIds.has(jobId)) {
        reject(new Error('RENDER_CANCELLED'));
        return;
      }
      if (code !== 0) {
        reject(new Error(`FFmpeg render exited with code ${code}: ${stderr.slice(-600)}`));
        return;
      }
      resolve();
    });
  });
}

async function isJobCancelled(jobId: string): Promise<boolean> {
  if (cancelledJobIds.has(jobId)) return true;
  const doc = await WorkerRenderJobModel.findById(jobId).select('status').lean<{ status?: string } | null>();
  return doc?.status === 'cancelled';
}

export async function processVideoRendering(job: Job<VideoRenderJobData>) {
  const { jobId, projectId, sequenceId, ownerId, settings } = job.data;

  // Conditional transition: never start a cancelled or already-completed job
  const renderJob = await WorkerRenderJobModel.findOneAndUpdate(
    { _id: jobId, userId: ownerId, status: { $in: ['queued', 'processing'] } },
    { $set: { status: 'processing', progress: 5, error: null } },
    { new: true },
  );
  if (!renderJob) {
    return { skipped: true, reason: 'Job not found, unauthorized, or already terminal' };
  }

  const tempDir = await createSafeTempDir(`render-${jobId}`);
  const outputPath = path.join(tempDir, 'export.mp4');
  const outputKey = `users/${ownerId}/renders/${projectId}/${jobId}.mp4`;

  try {
    await publishRenderEvent({
      event: 'render:progress',
      jobId,
      projectId,
      ownerId,
      status: 'processing',
      progress: 5,
      timestamp: new Date().toISOString(),
    });

    // Prefer IMMUTABLE timeline snapshot captured at render creation
    const snapshot = renderJob.timelineSnapshot as SnapshotPayload | null;
    let aspectRatio: '16:9' | '9:16' | '1:1' | '4:5';
    let trackList: Array<{ trackId: string; type: 'video' | 'overlay' | 'audio' | 'caption' | 'image'; order: number; muted: boolean; visible: boolean; volume: number }>;
    let clipList: Array<{ clipId: string; trackId: string; assetId: string | null; timelineStart: number; timelineEnd: number; sourceStart: number; sourceEnd: number; playbackSpeed: number; volume: number; muted: boolean }>;

    if (snapshot?.sequence) {
      aspectRatio = snapshot.sequence.aspectRatio;
      trackList = snapshot.sequence.tracks.map((t) => ({
        trackId: t.id,
        type: t.type,
        order: t.order,
        muted: Boolean(t.muted),
        visible: t.visible !== false,
        volume: t.volume,
      }));
      clipList = snapshot.sequence.clips
        .filter((c) => c.enabled !== false)
        .map((c) => ({
          clipId: c.id,
          trackId: c.trackId,
          assetId: c.assetId,
          timelineStart: c.timelineStart,
          timelineEnd: c.timelineEnd,
          sourceStart: c.sourceStart,
          sourceEnd: c.sourceEnd,
          playbackSpeed: c.playbackSpeed,
          volume: c.volume,
          muted: c.muted,
        }));
    } else {
      // Legacy fallback for pre-5.1 render jobs without snapshot
      const [seq, tracks, clips] = await Promise.all([
        WorkerSequenceModel.findOne({ sequenceId }).lean<{ aspectRatio: '16:9' | '9:16' | '1:1' | '4:5' } | null>(),
        WorkerTrackModel.find({ sequenceId }).lean<Array<{ trackId: string; type: 'video' | 'overlay' | 'audio' | 'caption' | 'image'; order: number; muted: boolean; visible: boolean; volume: number }>>(),
        WorkerClipModel.find({ sequenceId, enabled: { $ne: false } }).lean<Array<{ clipId: string; trackId: string; assetId: string | null; timelineStart: number; timelineEnd: number; sourceStart: number; sourceEnd: number; playbackSpeed: number; volume: number; muted: boolean }>>(),
      ]);
      if (!seq) throw new Error(`Sequence "${sequenceId}" not found`);
      aspectRatio = seq.aspectRatio;
      trackList = tracks;
      clipList = clips;
    }

    if (clipList.length === 0) {
      throw new Error('Cannot render an empty sequence');
    }

    const trackMap = new Map(trackList.map((t) => [t.trackId, t]));
    const uniqueAssetIds = Array.from(
      new Set(clipList.map((c) => c.assetId).filter((id): id is string => Boolean(id))),
    );

    // STRICT ownership re-verification inside worker!
    const assetDocs = await WorkerAssetModel.find({
      _id: { $in: uniqueAssetIds },
      ownerId,
      processingState: { $ne: 'DELETING' },
    }).lean<
      Array<{
        _id: { toString(): string };
        storageKey: string;
        type: 'video' | 'audio' | 'image';
        metadata?: { hasVideo?: boolean; hasAudio?: boolean };
      }>
    >();

    if (assetDocs.length !== uniqueAssetIds.length) {
      throw new Error('One or more referenced assets are missing, deleted, or not owned by the render requester.');
    }

    const assetMap = new Map(assetDocs.map((a) => [a._id.toString(), a]));

    // Download ORIGINAL high-resolution assets
    const localAssetPaths = new Map<string, string>();
    let dlIdx = 0;
    for (const assetId of uniqueAssetIds) {
      if (await isJobCancelled(jobId)) {
        throw new Error('RENDER_CANCELLED');
      }
      const asset = assetMap.get(assetId)!;
      const ext = path.extname(asset.storageKey) || '.mp4';
      const localPath = path.join(tempDir, `src_${dlIdx}${ext}`);
      dlIdx += 1;
      await downloadObjectToFile(asset.storageKey, localPath);
      localAssetPaths.set(assetId, localPath);
    }

    const renderClips: RenderClipInput[] = [];
    for (const clip of clipList) {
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
      throw new Error('No renderable media clips found in snapshot');
    }

    const plan = buildRenderPlan({
      clips: renderClips,
      aspectRatio,
      resolution: settings.resolution,
      frameRate: settings.frameRate,
      outputPath,
    });

    let lastPct = 10;
    await runFFmpegWithProgress(jobId, plan.args, plan.durationSeconds, (pct) => {
      const overall = Math.min(95, 10 + Math.round(pct * 0.85));
      if (overall >= lastPct + 5) {
        lastPct = overall;
        void job.updateProgress(overall);
        void WorkerRenderJobModel.updateOne(
          { _id: jobId, status: 'processing' },
          { $set: { progress: overall } },
        );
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

    if (await isJobCancelled(jobId)) {
      throw new Error('RENDER_CANCELLED');
    }

    await uploadFileToObject(outputPath, outputKey, 'video/mp4');

    // Conditional completion update: NEVER overwrite terminal cancelled status
    const completed = await WorkerRenderJobModel.findOneAndUpdate(
      { _id: jobId, status: { $nin: ['cancelled', 'completed'] } },
      { $set: { status: 'completed', progress: 100, outputKey, error: null } },
      { new: true },
    );

    if (completed) {
      await publishRenderEvent({
        event: 'render:completed',
        jobId,
        projectId,
        ownerId,
        status: 'completed',
        progress: 100,
        timestamp: new Date().toISOString(),
      });
    }

    return { ok: true, outputKey };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const wasCancelled = message === 'RENDER_CANCELLED' || cancelledJobIds.has(jobId);

    if (!wasCancelled) {
      // Conditional failure update: never overwrite terminal cancelled/completed status
      const failed = await WorkerRenderJobModel.findOneAndUpdate(
        { _id: jobId, status: { $nin: ['cancelled', 'completed'] } },
        { $set: { status: 'failed', error: message } },
        { new: true },
      );
      if (failed) {
        await publishRenderEvent({
          event: 'job:failed',
          jobId,
          projectId,
          ownerId,
          status: 'failed',
          progress: failed.progress,
          error: message,
          timestamp: new Date().toISOString(),
        });
      }
      throw err;
    }

    return { cancelled: true, jobId };
  } finally {
    cancelledJobIds.delete(jobId);
    activeProcesses.delete(jobId);
    await removeTempDir(tempDir);
  }
}
