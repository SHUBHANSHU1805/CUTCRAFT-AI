import crypto from 'node:crypto';
import type { Clip, EditOperation, SequenceState, Track } from '@cutcraft/shared';
import {
  ClipModel,
  EditOperationLogModel,
  ProjectModel,
  ProjectVersionModel,
  SequenceModel,
  TrackModel,
  type IProject,
} from '../models/index.js';
import { AppError } from './errors.js';

export async function ensureActiveSequence(project: IProject): Promise<string> {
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

/**
 * Loads the committed SequenceState.
 * Reads the immutable ProjectVersion snapshot referenced by `activeVersionRevision`
 * first (guaranteeing zero partial reads even on standalone MongoDB), falling back
 * to the materialized Track/Clip projections for legacy Phase 1-5 projects.
 */
export async function loadCommittedSequenceState(project: IProject): Promise<SequenceState> {
  const sequenceId = await ensureActiveSequence(project);

  if (typeof project.activeVersionRevision === 'number') {
    const version = await ProjectVersionModel.findOne({
      projectId: project._id,
      revision: project.activeVersionRevision,
    }).lean();
    if (version?.snapshot && typeof version.snapshot === 'object') {
      return version.snapshot as SequenceState;
    }
  }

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

/**
 * Atomic standalone-MongoDB-safe timeline commit:
 * 1. Writes an immutable ProjectVersion snapshot keyed by `nextRevision = baseRevision + 1`.
 * 2. Performs atomic Compare-And-Swap on Project (`{ _id, ownerId, revision: baseRevision }`).
 *    - If CAS fails, deletes the orphaned snapshot and throws `409 REVISION_CONFLICT`.
 * 3. Synchronizes materialized Track/Clip projections for queryability (e.g. render count).
 * 4. Writes audit record to EditOperationLog.
 */
export async function commitTimelineStateAtomic(params: {
  project: IProject;
  ownerId: string;
  baseRevision: number;
  state: SequenceState;
  actorType: 'user' | 'ai';
  operationType: string;
  label: string;
  payload: unknown;
  inversePayload: EditOperation[];
  reversible: boolean;
  aiPlanId?: string | null;
}): Promise<{ revision: number; project: IProject }> {
  const {
    project,
    ownerId,
    baseRevision,
    state,
    actorType,
    operationType,
    label,
    payload,
    inversePayload,
    reversible,
    aiPlanId = null,
  } = params;

  const nextRevision = baseRevision + 1;

  // Step 1: Write immutable snapshot BEFORE flipping commit pointer
  const snapshotDoc = await ProjectVersionModel.create({
    projectId: project._id,
    revision: nextRevision,
    label: label.slice(0, 120),
    description: `${actorType === 'ai' ? 'AI' : 'User'} operation: ${operationType}`.slice(0, 500),
    createdBy: ownerId,
    snapshot: state,
  });

  // Step 2: Single atomic Compare-And-Swap commit point on Project
  const updatedProject = await ProjectModel.findOneAndUpdate(
    { _id: project._id, ownerId, revision: baseRevision },
    {
      $set: {
        aspectRatio: state.aspectRatio,
        resolution: state.resolution,
        frameRate: state.frameRate,
        duration: state.duration,
        activeVersionRevision: nextRevision,
      },
      $inc: { revision: 1 },
    },
    { new: true },
  );

  if (!updatedProject) {
    // Conflict! Clean up orphaned draft snapshot and reject without mutating timeline.
    await ProjectVersionModel.deleteOne({ _id: snapshotDoc._id }).catch(() => undefined);
    const current = await ProjectModel.findOne({ _id: project._id, ownerId }).select('revision').lean();
    throw new AppError(
      409,
      'REVISION_CONFLICT',
      `Project revision mismatch (expected ${current?.revision ?? 'newer'}, received ${baseRevision}). Reload timeline and retry.`,
      { currentRevision: current?.revision, baseRevision },
    );
  }

  // Step 3: Best-effort projection sync (source of truth is always ProjectVersion@activeVersionRevision)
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

  // Step 4: Append immutable audit log entry
  await EditOperationLogModel.create({
    projectId: project._id,
    sequenceId: state.id,
    actorType,
    actorId: ownerId,
    aiPlanId,
    operationType,
    payload,
    inversePayload,
    previousRevision: baseRevision,
    newRevision: nextRevision,
    reversible,
  });

  return { revision: nextRevision, project: updatedProject };
}
