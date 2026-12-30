import mongoose from 'mongoose';
import { Router } from 'express';
import {
  AIExecuteRequestSchema,
  AIPlanRequestSchema,
  SocketEvents,
  describeEditOperation,
  type AISessionDTO,
  type EditOperation,
} from '@cutcraft/shared';
import { applyBatchOperations } from '@cutcraft/timeline-engine';
import {
  AISessionModel,
  ProjectModel,
  type IAISession,
  type IProject,
} from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { resolveLLMProvider } from '../lib/ai/provider.js';
import { generateEditPlan } from '../lib/ai/planner.js';
import { emitProjectEvent } from '../socket.js';
import { authorizeTimelineAssets } from '../lib/timelineAuth.js';
import {
  commitTimelineStateAtomic,
  loadCommittedSequenceState,
} from '../lib/timelinePersistence.js';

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

    const sequence = await loadCommittedSequenceState(project);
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
  let claimedSessionId: string | null = null;
  try {
    const project = await getOwnedProject(paramId(req), req.auth!.userId);
    const input = AIExecuteRequestSchema.parse(req.body);

    if (!mongoose.isValidObjectId(input.sessionId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid AI session identifier');
    }

    // Atomically claim the AI session to prevent concurrent double-execution
    const session = await AISessionModel.findOneAndUpdate(
      {
        _id: input.sessionId,
        projectId: project._id,
        userId: req.auth!.userId,
        status: 'planned',
      },
      { $set: { status: 'approved' } },
      { new: true },
    );

    if (!session) {
      const existing = await AISessionModel.findOne({
        _id: input.sessionId,
        projectId: project._id,
        userId: req.auth!.userId,
      }).lean();
      if (!existing) {
        throw new AppError(404, 'AI_SESSION_NOT_FOUND', 'AI session not found');
      }
      throw new AppError(
        409,
        'DUPLICATE_AI_EXECUTION',
        `AI plan cannot be executed because its status is "${existing.status}".`,
      );
    }
    claimedSessionId = session._id.toString();

    // Verify BOTH caller baseRevision AND stored session.baseRevision match current project.revision
    if (session.baseRevision !== project.revision || input.baseRevision !== project.revision) {
      throw new AppError(
        409,
        'REVISION_CONFLICT',
        `Timeline has changed since this plan was generated (current rev ${project.revision}, plan rev ${session.baseRevision}). Regenerate the plan before applying.`,
      );
    }

    const allOps = session.planOperations as EditOperation[];
    let selectedOps: EditOperation[];
    if (input.operationIndices) {
      const uniqueIndices = Array.from(new Set(input.operationIndices)).sort((a, b) => a - b);
      for (const idx of uniqueIndices) {
        if (idx < 0 || idx >= allOps.length) {
          throw new AppError(400, 'INVALID_OPERATION_INDEX', `Operation index ${idx} is out of range.`);
        }
      }
      selectedOps = uniqueIndices.map((idx) => allOps[idx]);
    } else {
      selectedOps = allOps;
    }

    if (selectedOps.length === 0) {
      throw new AppError(400, 'NO_OPERATIONS_SELECTED', 'Select at least one operation to apply');
    }

    const currentState = await loadCommittedSequenceState(project);
    const result = applyBatchOperations(currentState, selectedOps);

    // Authorize all referenced assets in the resulting timeline
    await authorizeTimelineAssets(result.state, req.auth!.userId);

    // Commit atomically via CAS snapshot
    const committed = await commitTimelineStateAtomic({
      project,
      ownerId: req.auth!.userId,
      baseRevision: session.baseRevision,
      state: result.state,
      actorType: 'ai',
      operationType: 'AI_PLAN_EXECUTE',
      label: `AI: ${session.summary}`,
      payload: { prompt: session.prompt, summary: session.summary, operations: selectedOps },
      inversePayload: result.inverse,
      reversible: result.inverse.length > 0 && !result.requiresSnapshot,
      aiPlanId: session._id.toString(),
    });

    session.status = 'executed';
    await session.save();
    claimedSessionId = null;

    emitProjectEvent(project._id.toString(), SocketEvents.TIMELINE_UPDATED, {
      projectId: project._id.toString(),
      revision: committed.revision,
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
        revision: committed.revision,
        sequence: result.state,
        inverse: result.inverse,
        requiresSnapshot: result.requiresSnapshot,
        affectedClipIds: result.affectedClipIds,
      },
    });
  } catch (err) {
    if (claimedSessionId) {
      await AISessionModel.updateOne(
        { _id: claimedSessionId, status: 'approved' },
        { $set: { status: 'planned' } },
      ).catch(() => undefined);
    }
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
    const session = await AISessionModel.findOneAndUpdate(
      {
        _id: sessionId,
        projectId: project._id,
        userId: req.auth!.userId,
        status: 'planned',
      },
      { $set: { status: 'rejected' } },
      { new: true },
    );
    if (!session) {
      throw new AppError(404, 'AI_SESSION_NOT_FOUND', 'Planned AI session not found');
    }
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
