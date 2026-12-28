import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router } from 'express';
import {
  BatchOperationsRequestSchema,
  EditOperationSchema,
  SequenceStateSchema,
  SocketEvents,
  type Clip,
  type EditOperation,
  type SequenceState,
  type Track,
} from '@cutcraft/shared';
import { applyBatchOperations, applyOperation } from '@cutcraft/timeline-engine';
import { z } from 'zod';
import {
  ClipModel,
  EditOperationLogModel,
  ProjectModel,
  SequenceModel,
  TrackModel,
  type IProject,
} from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { emitProjectEvent } from '../socket.js';

export const timelineRouter = Router({ mergeParams: true });
export const operationsRouter = Router({ mergeParams: true });
timelineRouter.use(requireAuth);
operationsRouter.use(requireAuth);

function paramId(req: { params: Record<string, string | undefined> }): string {
  return req.params.id ?? '';
}

const SingleOperationRequestSchema = z.object({
  baseRevision: z.number().int().min(0),
  operation: EditOperationSchema,
  label: z.string().max(120).optional(),
});

const SaveTimelineRequestSchema = z.object({
  baseRevision: z.number().int().min(0),
  sequence: SequenceStateSchema,
});

async function getOwnedProject(projectId: string, ownerId: string): Promise<IProject> {
  if (!mongoose.isValidObjectId(projectId)) {
    throw new AppError(400, 'INVALID_ID', 'Invalid project identifier');
  }
  const project = await ProjectModel.findOne({ _id: projectId, ownerId });
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  return project;
}

async function ensureActiveSequence(project: IProject): Promise<string> {
  if (project.activeSequenceId) {
    const exists = await SequenceModel.exists({
      sequenceId: project.activeSequenceId,
      projectId: project._id,
    });
    if (exists) return project.activeSequenceId;
  }

  const sequenceId = `seq_${crypto.randomBytes(8).toString('hex')}`;
  await SequenceModel.create({
    sequenceId,
    projectId: project._id,
    name: 'Main Sequence',
    aspectRatio: project.aspectRatio,
    resolution: project.resolution,
    frameRate: project.frameRate,
    duration: 0,
    isPrimary: true,
  });

  await TrackModel.insertMany([
    {
      trackId: `trk_v1_${crypto.randomBytes(4).toString('hex')}`,
      projectId: project._id,
      sequenceId,
      type: 'video',
      name: 'Video 1',
      order: 0,
    },
    {
      trackId: `trk_v2_${crypto.randomBytes(4).toString('hex')}`,
      projectId: project._id,
      sequenceId,
      type: 'overlay',
      name: 'Overlay / B-Roll',
      order: 1,
    },
    {
      trackId: `trk_c1_${crypto.randomBytes(4).toString('hex')}`,
      projectId: project._id,
      sequenceId,
      type: 'caption',
      name: 'Captions',
      order: 2,
    },
    {
      trackId: `trk_a1_${crypto.randomBytes(4).toString('hex')}`,
      projectId: project._id,
      sequenceId,
      type: 'audio',
      name: 'Audio 1',
      order: 3,
    },
  ]);

  project.activeSequenceId = sequenceId;
  await project.save();
  return sequenceId;
}

async function loadSequenceState(project: IProject): Promise<SequenceState> {
  const sequenceId = await ensureActiveSequence(project);
  const [seqDoc, trackDocs, clipDocs] = await Promise.all([
    SequenceModel.findOne({ sequenceId, projectId: project._id }).lean(),
    TrackModel.find({ sequenceId, projectId: project._id }).sort({ order: 1 }).lean(),
    ClipModel.find({ sequenceId, projectId: project._id }).sort({ timelineStart: 1 }).lean(),
  ]);

  if (!seqDoc) {
    throw new AppError(404, 'SEQUENCE_NOT_FOUND', 'Active sequence not found');
  }

  const tracks: Track[] = trackDocs.map((t) => ({
    id: t.trackId,
    type: t.type,
    name: t.name,
    order: t.order,
    muted: Boolean(t.muted),
    locked: Boolean(t.locked),
    visible: t.visible !== false,
    volume: typeof t.volume === 'number' ? t.volume : 1,
  }));

  const clips: Clip[] = clipDocs.map((c) => ({
    id: c.clipId,
    assetId: c.assetId ?? null,
    trackId: c.trackId,
    label: c.label ?? 'Clip',
    timelineStart: c.timelineStart,
    timelineEnd: c.timelineEnd,
    sourceStart: c.sourceStart,
    sourceEnd: c.sourceEnd,
    playbackSpeed: typeof c.playbackSpeed === 'number' ? c.playbackSpeed : 1,
    volume: typeof c.volume === 'number' ? c.volume : 1,
    muted: Boolean(c.muted),
    enabled: c.enabled !== false,
    transform: {
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
      cropX: 0.5,
      cropY: 0.5,
      ...(typeof c.transform === 'object' && c.transform ? (c.transform as Record<string, unknown>) : {}),
    },
    effects: Array.isArray(c.effects) ? (c.effects as Clip['effects']) : [],
    keyframes: Array.isArray(c.keyframes) ? (c.keyframes as Clip['keyframes']) : [],
    transitionIn: (c.transitionIn as Clip['transitionIn']) ?? null,
    transitionOut: (c.transitionOut as Clip['transitionOut']) ?? null,
    captionData: (c.captionData as Clip['captionData']) ?? null,
  }));

  return {
    id: seqDoc.sequenceId,
    name: seqDoc.name,
    aspectRatio: seqDoc.aspectRatio,
    resolution: seqDoc.resolution,
    frameRate: seqDoc.frameRate,
    duration: seqDoc.duration,
    tracks,
    clips,
  };
}

async function persistSequenceState(project: IProject, state: SequenceState): Promise<void> {
  await SequenceModel.updateOne(
    { sequenceId: state.id, projectId: project._id },
    {
      $set: {
        name: state.name,
        aspectRatio: state.aspectRatio,
        resolution: state.resolution,
        frameRate: state.frameRate,
        duration: state.duration,
      },
    },
  );

  // Replace tracks & clips for this sequence to keep exact sync with validated engine state
  await Promise.all([
    TrackModel.deleteMany({ sequenceId: state.id, projectId: project._id }),
    ClipModel.deleteMany({ sequenceId: state.id, projectId: project._id }),
  ]);

  if (state.tracks.length > 0) {
    await TrackModel.insertMany(
      state.tracks.map((t, idx) => ({
        trackId: t.id,
        projectId: project._id,
        sequenceId: state.id,
        type: t.type,
        name: t.name,
        order: typeof t.order === 'number' ? t.order : idx,
        muted: t.muted,
        locked: t.locked,
        visible: t.visible,
        volume: t.volume,
      })),
    );
  }

  if (state.clips.length > 0) {
    await ClipModel.insertMany(
      state.clips.map((c) => ({
        clipId: c.id,
        projectId: project._id,
        sequenceId: state.id,
        trackId: c.trackId,
        assetId: c.assetId,
        label: c.label,
        timelineStart: c.timelineStart,
        timelineEnd: c.timelineEnd,
        sourceStart: c.sourceStart,
        sourceEnd: c.sourceEnd,
        playbackSpeed: c.playbackSpeed,
        volume: c.volume,
        muted: c.muted,
        enabled: c.enabled,
        transform: c.transform,
        effects: c.effects,
        keyframes: c.keyframes,
        transitionIn: c.transitionIn,
        transitionOut: c.transitionOut,
        captionData: c.captionData,
      })),
    );
  }

  project.aspectRatio = state.aspectRatio;
  project.resolution = state.resolution;
  project.frameRate = state.frameRate;
  project.duration = state.duration;
  project.revision += 1;
  await project.save();
}

function assertRevisionMatches(project: IProject, baseRevision: number): void {
  if (project.revision !== baseRevision) {
    throw new AppError(
      409,
      'REVISION_CONFLICT',
      `Project revision mismatch (expected ${project.revision}, received ${baseRevision}). Reload timeline and retry.`,
      { currentRevision: project.revision, baseRevision },
    );
  }
}

// GET /api/v1/projects/:id/timeline
timelineRouter.get('/', async (req, res, next) => {
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const sequence = await loadSequenceState(project);
    res.json({
      success: true,
      data: {
        projectId: project._id.toString(),
        revision: project.revision,
        sequence,
      },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/v1/projects/:id/timeline
timelineRouter.put('/', async (req, res, next) => {
  try {
    const input = SaveTimelineRequestSchema.parse(req.body);
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    assertRevisionMatches(project, input.baseRevision);

    const sequenceId = await ensureActiveSequence(project);
    const normalized: SequenceState = {
      ...input.sequence,
      id: sequenceId,
    };

    const previousRevision = project.revision;
    await persistSequenceState(project, normalized);

    await EditOperationLogModel.create({
      projectId: project._id,
      sequenceId,
      actorType: 'user',
      actorId: req.auth!.userId,
      operationType: 'TIMELINE_SAVE',
      payload: { clipCount: normalized.clips.length, trackCount: normalized.tracks.length },
      inversePayload: [],
      previousRevision,
      newRevision: project.revision,
      reversible: false,
    });

    emitProjectEvent(project._id.toString(), SocketEvents.TIMELINE_UPDATED, {
      projectId: project._id.toString(),
      revision: project.revision,
      sequenceId,
      actorId: req.auth!.userId,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        projectId: project._id.toString(),
        revision: project.revision,
        sequence: normalized,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/projects/:id/operations
operationsRouter.post('/', async (req, res, next) => {
  try {
    const input = SingleOperationRequestSchema.parse(req.body);
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    assertRevisionMatches(project, input.baseRevision);

    const currentState = await loadSequenceState(project);
    const result = applyOperation(currentState, input.operation as EditOperation);
    const previousRevision = project.revision;

    await persistSequenceState(project, result.state);

    await EditOperationLogModel.create({
      projectId: project._id,
      sequenceId: result.state.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      operationType: input.operation.type,
      payload: input.operation,
      inversePayload: result.inverse,
      previousRevision,
      newRevision: project.revision,
      reversible: result.inverse.length > 0,
    });

    emitProjectEvent(project._id.toString(), SocketEvents.TIMELINE_UPDATED, {
      projectId: project._id.toString(),
      revision: project.revision,
      sequenceId: result.state.id,
      affectedClipIds: result.affectedClipIds,
      actorId: req.auth!.userId,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        projectId: project._id.toString(),
        revision: project.revision,
        sequence: result.state,
        inverse: result.inverse,
        affectedClipIds: result.affectedClipIds,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/projects/:id/operations/batch
operationsRouter.post('/batch', async (req, res, next) => {
  try {
    const input = BatchOperationsRequestSchema.parse(req.body);
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    assertRevisionMatches(project, input.baseRevision);

    const currentState = await loadSequenceState(project);
    const result = applyBatchOperations(currentState, input.operations as EditOperation[]);
    const previousRevision = project.revision;

    await persistSequenceState(project, result.state);

    await EditOperationLogModel.create({
      projectId: project._id,
      sequenceId: result.state.id,
      actorType: input.aiPlanId ? 'ai' : 'user',
      actorId: req.auth!.userId,
      aiPlanId: input.aiPlanId ?? null,
      operationType: 'BATCH_OPERATIONS',
      payload: { label: input.label, operations: input.operations },
      inversePayload: result.inverse,
      previousRevision,
      newRevision: project.revision,
      reversible: result.inverse.length > 0,
    });

    emitProjectEvent(project._id.toString(), SocketEvents.TIMELINE_UPDATED, {
      projectId: project._id.toString(),
      revision: project.revision,
      sequenceId: result.state.id,
      affectedClipIds: result.affectedClipIds,
      actorId: req.auth!.userId,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        projectId: project._id.toString(),
        revision: project.revision,
        sequence: result.state,
        inverse: result.inverse,
        affectedClipIds: result.affectedClipIds,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/projects/:id/operations
operationsRouter.get('/', async (req, res, next) => {
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const logs = await EditOperationLogModel.find({ projectId: project._id })
      .sort({ newRevision: -1 })
      .limit(limit)
      .lean();
    res.json({
      success: true,
      data: logs.map((l) => ({
        id: l._id.toString(),
        actorType: l.actorType,
        actorId: l.actorId,
        aiPlanId: l.aiPlanId,
        operationType: l.operationType,
        previousRevision: l.previousRevision,
        newRevision: l.newRevision,
        reversible: l.reversible,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});
