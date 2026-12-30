import mongoose from 'mongoose';
import { Router } from 'express';
import {
  BatchOperationsRequestSchema,
  EditOperationSchema,
  SequenceStateSchema,
  SocketEvents,
  type EditOperation,
  type SequenceState,
} from '@cutcraft/shared';
import { applyBatchOperations, applyOperation } from '@cutcraft/timeline-engine';
import { z } from 'zod';
import {
  EditOperationLogModel,
  ProjectModel,
  type IProject,
} from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { emitProjectEvent } from '../socket.js';
import { authorizeTimelineAssets } from '../lib/timelineAuth.js';
import {
  commitTimelineStateAtomic,
  ensureActiveSequence,
  loadCommittedSequenceState,
} from '../lib/timelinePersistence.js';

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

// GET /api/v1/projects/:id/timeline
timelineRouter.get('/', async (req, res, next) => {
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const sequence = await loadCommittedSequenceState(project);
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
    const sequenceId = await ensureActiveSequence(project);
    const normalized: SequenceState = {
      ...input.sequence,
      id: sequenceId,
    };

    // Centralized ownership, state, track-compatibility & duration authorization
    await authorizeTimelineAssets(normalized, req.auth!.userId);

    const committed = await commitTimelineStateAtomic({
      project,
      ownerId: req.auth!.userId,
      baseRevision: input.baseRevision,
      state: normalized,
      actorType: 'user',
      operationType: 'TIMELINE_SAVE',
      label: 'Timeline save',
      payload: { clipCount: normalized.clips.length, trackCount: normalized.tracks.length },
      inversePayload: [],
      reversible: false,
    });

    emitProjectEvent(project._id.toString(), SocketEvents.TIMELINE_UPDATED, {
      projectId: project._id.toString(),
      revision: committed.revision,
      sequenceId,
      actorId: req.auth!.userId,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        projectId: project._id.toString(),
        revision: committed.revision,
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
    const currentState = await loadCommittedSequenceState(project);
    const result = applyOperation(currentState, input.operation as EditOperation);

    await authorizeTimelineAssets(result.state, req.auth!.userId);

    const committed = await commitTimelineStateAtomic({
      project,
      ownerId: req.auth!.userId,
      baseRevision: input.baseRevision,
      state: result.state,
      actorType: 'user',
      operationType: input.operation.type,
      label: input.label ?? input.operation.type,
      payload: input.operation,
      inversePayload: result.inverse,
      reversible: result.inverse.length > 0 && !result.requiresSnapshot,
    });

    emitProjectEvent(project._id.toString(), SocketEvents.TIMELINE_UPDATED, {
      projectId: project._id.toString(),
      revision: committed.revision,
      sequenceId: result.state.id,
      affectedClipIds: result.affectedClipIds,
      actorId: req.auth!.userId,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        projectId: project._id.toString(),
        revision: committed.revision,
        sequence: result.state,
        inverse: result.inverse,
        requiresSnapshot: result.requiresSnapshot,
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
    const currentState = await loadCommittedSequenceState(project);
    const result = applyBatchOperations(currentState, input.operations as EditOperation[]);

    await authorizeTimelineAssets(result.state, req.auth!.userId);

    const committed = await commitTimelineStateAtomic({
      project,
      ownerId: req.auth!.userId,
      baseRevision: input.baseRevision,
      state: result.state,
      actorType: input.aiPlanId ? 'ai' : 'user',
      operationType: 'BATCH_OPERATIONS',
      label: input.label ?? 'Batch edit',
      payload: { label: input.label, operations: input.operations },
      inversePayload: result.inverse,
      reversible: result.inverse.length > 0 && !result.requiresSnapshot,
      aiPlanId: input.aiPlanId ?? null,
    });

    emitProjectEvent(project._id.toString(), SocketEvents.TIMELINE_UPDATED, {
      projectId: project._id.toString(),
      revision: committed.revision,
      sequenceId: result.state.id,
      affectedClipIds: result.affectedClipIds,
      actorId: req.auth!.userId,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        projectId: project._id.toString(),
        revision: committed.revision,
        sequence: result.state,
        inverse: result.inverse,
        requiresSnapshot: result.requiresSnapshot,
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
