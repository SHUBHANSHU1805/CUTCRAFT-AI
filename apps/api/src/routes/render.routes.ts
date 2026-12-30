import mongoose from 'mongoose';
import { Router } from 'express';
import { Redis } from 'ioredis';
import {
  CreateRenderJobSchema,
  REDIS_RENDER_CANCEL_CHANNEL,
  type RenderCancelSignalPayload,
  type RenderJobDTO,
} from '@cutcraft/shared';
import { ProjectModel, RenderJobModel, type IRenderJob } from '../models/index.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { enqueueVideoRender, getVideoRenderingQueue } from '../lib/queues.js';
import { signDownloadUrl } from '../lib/storage.js';
import { emitRenderEvent } from '../socket.js';
import { logger } from '../lib/logger.js';
import { authorizeTimelineAssets } from '../lib/timelineAuth.js';
import { loadCommittedSequenceState } from '../lib/timelinePersistence.js';

export const projectRenderRouter = Router({ mergeParams: true });
export const renderRouter = Router();

projectRenderRouter.use(requireAuth);
renderRouter.use(requireAuth);

let cancelPublisher: Redis | null = null;
function getCancelPublisher(): Redis {
  if (!cancelPublisher) {
    cancelPublisher = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  }
  return cancelPublisher;
}

function paramId(req: { params: Record<string, string | undefined> }, key = 'id'): string {
  return req.params[key] ?? '';
}

async function toRenderJobDTO(job: IRenderJob): Promise<RenderJobDTO> {
  let downloadUrl: string | null = null;
  if (job.status === 'completed' && job.outputKey) {
    downloadUrl = await signDownloadUrl(job.outputKey).catch(() => null);
  }
  return {
    id: job._id.toString(),
    projectId: job.projectId.toString(),
    sequenceId: job.sequenceId,
    userId: job.userId.toString(),
    status: job.status,
    progress: job.progress,
    settings: job.settings,
    downloadUrl,
    error: job.error,
    createdAt: (job as unknown as { createdAt: Date }).createdAt?.toISOString?.() ?? new Date().toISOString(),
    updatedAt: (job as unknown as { updatedAt: Date }).updatedAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

// POST /api/v1/projects/:id/render
projectRenderRouter.post('/', async (req, res, next) => {
  try {
    const projectId = paramId(req, 'id');
    if (!mongoose.isValidObjectId(projectId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid project identifier');
    }

    const input = CreateRenderJobSchema.parse(req.body ?? {});
    const project = await ProjectModel.findOne({ _id: projectId, ownerId: req.auth!.userId });
    if (!project) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }
    if (!project.activeSequenceId) {
      throw new AppError(400, 'NO_SEQUENCE', 'Project has no active sequence to render');
    }

    // Load committed immutable timeline revision & authorize all referenced assets
    const sequenceSnapshot = await loadCommittedSequenceState(project);
    const enabledClips = sequenceSnapshot.clips.filter((c) => c.enabled !== false);
    if (enabledClips.length === 0) {
      throw new AppError(400, 'EMPTY_TIMELINE', 'Cannot render an empty timeline. Add at least one clip first.');
    }

    const authorizedAssets = await authorizeTimelineAssets(sequenceSnapshot, req.auth!.userId);
    const referencedAssetIds = Array.from(authorizedAssets.keys());

    // Capture immutable snapshot inside RenderJob so live edits never affect this export
    const renderJob = await RenderJobModel.create({
      projectId: project._id,
      sequenceId: sequenceSnapshot.id,
      userId: req.auth!.userId,
      status: 'queued',
      progress: 0,
      settings: {
        format: input.format,
        codec: input.codec,
        resolution: input.resolution,
        frameRate: input.frameRate,
      },
      timelineRevision: project.revision,
      timelineSnapshot: {
        sequence: sequenceSnapshot,
        assets: Array.from(authorizedAssets.values()),
        capturedAt: new Date().toISOString(),
      },
      referencedAssetIds,
      outputKey: null,
      error: null,
      bullJobId: null,
    });

    try {
      const bullJobId = await enqueueVideoRender({
        jobId: renderJob._id.toString(),
        projectId: project._id.toString(),
        sequenceId: sequenceSnapshot.id,
        ownerId: req.auth!.userId,
        settings: renderJob.settings,
      });
      renderJob.bullJobId = bullJobId;
      await renderJob.save();

      emitRenderEvent({
        event: 'render:progress',
        jobId: renderJob._id.toString(),
        projectId: project._id.toString(),
        ownerId: req.auth!.userId,
        status: 'queued',
        progress: 0,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const msg = 'Queue unavailable: failed to schedule FFmpeg render job.';
      logger.error('Failed to enqueue video render job', {
        jobId: renderJob._id.toString(),
        error: err instanceof Error ? err.message : String(err),
      });
      renderJob.status = 'failed';
      renderJob.error = msg;
      await renderJob.save();
    }

    res.status(202).json({
      success: true,
      data: await toRenderJobDTO(renderJob),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/render
renderRouter.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const filter = { userId: req.auth!.userId };

    const [jobs, total] = await Promise.all([
      RenderJobModel.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      RenderJobModel.countDocuments(filter),
    ]);

    const dtos = await Promise.all(jobs.map(toRenderJobDTO));
    res.json({
      success: true,
      data: dtos,
      meta: { page, limit, total },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/render/:jobId
renderRouter.get('/:jobId', async (req, res, next) => {
  try {
    const jobId = paramId(req, 'jobId');
    if (!mongoose.isValidObjectId(jobId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid render job identifier');
    }
    const job = await RenderJobModel.findOne({ _id: jobId, userId: req.auth!.userId });
    if (!job) {
      throw new AppError(404, 'RENDER_JOB_NOT_FOUND', 'Render job not found');
    }
    res.json({ success: true, data: await toRenderJobDTO(job) });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/render/:jobId/download
renderRouter.get('/:jobId/download', async (req, res, next) => {
  try {
    const jobId = paramId(req, 'jobId');
    if (!mongoose.isValidObjectId(jobId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid render job identifier');
    }
    const job = await RenderJobModel.findOne({ _id: jobId, userId: req.auth!.userId });
    if (!job) {
      throw new AppError(404, 'RENDER_JOB_NOT_FOUND', 'Render job not found');
    }
    if (job.status !== 'completed' || !job.outputKey) {
      throw new AppError(409, 'RENDER_NOT_READY', 'Render output is not ready for download');
    }
    const url = await signDownloadUrl(job.outputKey);
    res.json({
      success: true,
      data: { url, jobId: job._id.toString(), filename: `cutcraft_export_${job._id}.mp4` },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/render/:jobId/cancel
renderRouter.post('/:jobId/cancel', async (req, res, next) => {
  try {
    const jobId = paramId(req, 'jobId');
    if (!mongoose.isValidObjectId(jobId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid render job identifier');
    }

    // Conditional state transition so completed/failed jobs cannot be overwritten
    const job = await RenderJobModel.findOneAndUpdate(
      {
        _id: jobId,
        userId: req.auth!.userId,
        status: { $in: ['queued', 'processing'] },
      },
      { $set: { status: 'cancelled', error: 'Cancelled by user' } },
      { new: true },
    );

    if (!job) {
      const existing = await RenderJobModel.findOne({ _id: jobId, userId: req.auth!.userId });
      if (!existing) {
        throw new AppError(404, 'RENDER_JOB_NOT_FOUND', 'Render job not found');
      }
      res.json({ success: true, data: await toRenderJobDTO(existing) });
      return;
    }

    // Remove queued BullMQ job if still waiting
    if (job.bullJobId) {
      const queue = getVideoRenderingQueue();
      const bullJob = await queue.getJob(job.bullJobId).catch(() => null);
      if (bullJob) {
        await bullJob.remove().catch(() => undefined);
      }
    }

    // Broadcast active cancellation signal to workers running FFmpeg
    const signal: RenderCancelSignalPayload = {
      jobId: job._id.toString(),
      projectId: job.projectId.toString(),
      ownerId: req.auth!.userId,
      timestamp: new Date().toISOString(),
    };
    await getCancelPublisher()
      .publish(REDIS_RENDER_CANCEL_CHANNEL, JSON.stringify(signal))
      .catch(() => undefined);

    emitRenderEvent({
      event: 'job:failed',
      jobId: job._id.toString(),
      projectId: job.projectId.toString(),
      ownerId: req.auth!.userId,
      status: 'cancelled',
      progress: job.progress,
      error: 'Cancelled by user',
      timestamp: new Date().toISOString(),
    });

    res.json({ success: true, data: await toRenderJobDTO(job) });
  } catch (err) {
    next(err);
  }
});
