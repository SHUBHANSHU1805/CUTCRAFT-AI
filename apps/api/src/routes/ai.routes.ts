import mongoose from 'mongoose';
import { Router } from 'express';
import {
  AIExecuteRequestSchema,
  AIPlanRequestSchema,
  SocketEvents,
  describeEditOperation,
  type AISessionDTO,
  type Clip,
  type EditOperation,
  type SequenceState,
  type Track,
} from '@cutcraft/shared';
import { applyBatchOperations } from '@cutcraft/timeline-engine';
import {
  AISessionModel,
  ClipModel,
  EditOperationLogModel,
  ProjectModel,
  SequenceModel,
  TrackModel,
  type IAISession,
  type IProject,
} from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { resolveLLMProvider } from '../lib/ai/provider.js';
import { generateEditPlan } from '../lib/ai/planner.js';
import { emitProjectEvent } from '../socket.js';

export const aiRouter = Router({ mergeParams: true });
aiRouter.use(requireAuth);

function paramId(req: { params: Record<string, string | undefined> }, key = 'id'): string {
  return req.params[key] ?? '';
}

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

async function loadSequenceState(project: IProject): Promise<SequenceState> {
  if (!project.activeSequenceId) {
    throw new AppError(400, 'NO_SEQUENCE', 'Project has no active sequence');
  }
  const [seqDoc, trackDocs, clipDocs] = await Promise.all([
    SequenceModel.findOne({ sequenceId: project.activeSequenceId, projectId: project._id }).lean(),
    TrackModel.find({ sequenceId: project.activeSequenceId, projectId: project._id }).sort({ order: 1 }).lean(),
    ClipModel.find({ sequenceId: project.activeSequenceId, projectId: project._id }).sort({ timelineStart: 1 }).lean(),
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

function toSessionDTO(session: IAISession): AISessionDTO {
  const rawOps = (session.planOperations ?? []) as EditOperation[];
  return {
    id: session._id.toString(),
    projectId: session.projectId.toString(),
    prompt: session.prompt,
    status: session.status,
    baseRevision: session.baseRevision,
    summary: session.summary,
    provider: session.provider,
    operations: rawOps.map((op, index) => {
      const info = describeEditOperation(op);
      return {
        index,
        type: op.type,
        description: info.description,
        destructive: info.destructive,
        affectedClipIds: info.affectedClipIds,
        operation: op,
      };
    }),
    error: session.error,
    createdAt: (session as unknown as { createdAt: Date }).createdAt?.toISOString?.() ?? new Date().toISOString(),
    updatedAt: (session as unknown as { updatedAt: Date }).updatedAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

// POST /api/v1/projects/:id/ai/plan
aiRouter.post('/plan', async (req, res, next) => {
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const { prompt } = AIPlanRequestSchema.parse(req.body);

    const provider = resolveLLMProvider();
    if (!provider) {
      throw new AppError(
        503,
        'PROVIDER_NOT_CONFIGURED',
        'No LLM provider API key is configured. Set GEMINI_API_KEY or OPENAI_API_KEY in your .env file to enable AI edit planning.',
      );
    }

    const sequence = await loadSequenceState(project);
    const plan = await generateEditPlan(provider, prompt, sequence);

    const session = await AISessionModel.create({
      projectId: project._id,
      userId: req.auth!.userId,
      prompt,
      status: 'planned',
      baseRevision: project.revision,
      planOperations: plan.operations.map((o) => o.operation),
      summary: plan.summary,
      provider: plan.provider,
      error: null,
    });

    res.status(201).json({
      success: true,
      data: toSessionDTO(session),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/projects/:id/ai/execute
aiRouter.post('/execute', async (req, res, next) => {
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const input = AIExecuteRequestSchema.parse(req.body);

    if (project.revision !== input.baseRevision) {
      throw new AppError(
        409,
        'REVISION_CONFLICT',
        `Timeline has changed since this plan was generated (current rev ${project.revision}, plan rev ${input.baseRevision}). Regenerate the plan before applying.`,
      );
    }

    if (!mongoose.isValidObjectId(input.sessionId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid AI session identifier');
    }

    const session = await AISessionModel.findOne({
      _id: input.sessionId,
      projectId: project._id,
      userId: req.auth!.userId,
    });
    if (!session) {
      throw new AppError(404, 'AI_SESSION_NOT_FOUND', 'AI session not found');
    }
    if (session.status !== 'planned') {
      throw new AppError(409, 'INVALID_SESSION_STATE', `AI plan is already "${session.status}"`);
    }

    const allOps = session.planOperations as EditOperation[];
    const selectedOps = input.operationIndices
      ? input.operationIndices
          .filter((i) => i >= 0 && i < allOps.length)
          .map((i) => allOps[i])
      : allOps;

    if (selectedOps.length === 0) {
      throw new AppError(400, 'NO_OPERATIONS_SELECTED', 'Select at least one operation to apply');
    }

    const currentState = await loadSequenceState(project);
    const result = applyBatchOperations(currentState, selectedOps);
    const previousRevision = project.revision;

    // Persist atomically
    await SequenceModel.updateOne(
      { sequenceId: result.state.id, projectId: project._id },
      {
        $set: {
          aspectRatio: result.state.aspectRatio,
          resolution: result.state.resolution,
          frameRate: result.state.frameRate,
          duration: result.state.duration,
        },
      },
    );
    await Promise.all([
      TrackModel.deleteMany({ sequenceId: result.state.id, projectId: project._id }),
      ClipModel.deleteMany({ sequenceId: result.state.id, projectId: project._id }),
    ]);
    if (result.state.tracks.length > 0) {
      await TrackModel.insertMany(
        result.state.tracks.map((t, idx) => ({
          trackId: t.id,
          projectId: project._id,
          sequenceId: result.state.id,
          type: t.type,
          name: t.name,
          order: idx,
          muted: t.muted,
          locked: t.locked,
          visible: t.visible,
          volume: t.volume,
        })),
      );
    }
    if (result.state.clips.length > 0) {
      await ClipModel.insertMany(
        result.state.clips.map((c) => ({
          clipId: c.id,
          projectId: project._id,
          sequenceId: result.state.id,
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

    project.aspectRatio = result.state.aspectRatio;
    project.resolution = result.state.resolution;
    project.duration = result.state.duration;
    project.revision += 1;
    await project.save();

    session.status = 'executed';
    await session.save();

    await EditOperationLogModel.create({
      projectId: project._id,
      sequenceId: result.state.id,
      actorType: 'ai',
      actorId: req.auth!.userId,
      aiPlanId: session._id.toString(),
      operationType: 'AI_PLAN_EXECUTE',
      payload: { prompt: session.prompt, summary: session.summary, operations: selectedOps },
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
      actorType: 'ai',
      aiPlanId: session._id.toString(),
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        session: toSessionDTO(session),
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

// POST /api/v1/projects/:id/ai/:sessionId/reject
aiRouter.post('/:sessionId/reject', async (req, res, next) => {
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const sessionId = paramId(req, 'sessionId');
    if (!mongoose.isValidObjectId(sessionId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid AI session identifier');
    }
    const session = await AISessionModel.findOne({
      _id: sessionId,
      projectId: project._id,
      userId: req.auth!.userId,
    });
    if (!session) {
      throw new AppError(404, 'AI_SESSION_NOT_FOUND', 'AI session not found');
    }
    session.status = 'rejected';
    await session.save();
    res.json({ success: true, data: toSessionDTO(session) });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/projects/:id/ai/history
aiRouter.get('/history', async (req, res, next) => {
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const sessions = await AISessionModel.find({
      projectId: project._id,
      userId: req.auth!.userId,
    })
      .sort({ createdAt: -1 })
      .limit(30);
    res.json({
      success: true,
      data: sessions.map(toSessionDTO),
    });
  } catch (err) {
    next(err);
  }
});
