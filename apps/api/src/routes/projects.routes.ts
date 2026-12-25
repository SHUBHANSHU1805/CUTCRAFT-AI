import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router } from 'express';
import {
  ASPECT_RATIO_DIMENSIONS,
  CreateProjectSchema,
  UpdateProjectSchema,
  type ProjectDTO,
} from '@cutcraft/shared';
import { ProjectModel, SequenceModel, TrackModel, ClipModel, type IProject } from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

function toProjectDTO(project: IProject): ProjectDTO {
  return {
    id: project._id.toString(),
    ownerId: project.ownerId.toString(),
    name: project.name,
    description: project.description,
    resolution: project.resolution,
    frameRate: project.frameRate,
    aspectRatio: project.aspectRatio,
    activeSequenceId: project.activeSequenceId,
    revision: project.revision,
    duration: project.duration,
    processingStatus: project.processingStatus,
    thumbnailUrl: project.thumbnailKey ? `/api/v1/assets/media/${project.thumbnailKey}` : null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

function assertValidObjectId(id: string): void {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'Invalid project identifier');
  }
}

async function getOwnedProject(projectId: string, ownerId: string): Promise<IProject> {
  assertValidObjectId(projectId);
  const project = await ProjectModel.findOne({ _id: projectId, ownerId });
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  return project;
}

projectsRouter.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 24));
    const filter = { ownerId: req.auth!.userId };
    const [projects, total] = await Promise.all([
      ProjectModel.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      ProjectModel.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: projects.map(toProjectDTO),
      meta: { page, limit, total },
    });
  } catch (err) {
    next(err);
  }
});

projectsRouter.post('/', async (req, res, next) => {
  try {
    const input = CreateProjectSchema.parse(req.body);
    const dimensions = ASPECT_RATIO_DIMENSIONS[input.aspectRatio];
    const sequenceId = `seq_${crypto.randomBytes(8).toString('hex')}`;

    const project = await ProjectModel.create({
      ownerId: req.auth!.userId,
      name: input.name,
      description: input.description,
      aspectRatio: input.aspectRatio,
      resolution: dimensions,
      frameRate: input.frameRate,
      activeSequenceId: sequenceId,
      revision: 0,
      duration: 0,
      processingStatus: 'ready',
    });

    await SequenceModel.create({
      sequenceId,
      projectId: project._id,
      name: 'Main Sequence',
      aspectRatio: input.aspectRatio,
      resolution: dimensions,
      frameRate: input.frameRate,
      duration: 0,
      isPrimary: true,
    });

    // Provision default multi-track NLE layout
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

    res.status(201).json({
      success: true,
      data: toProjectDTO(project),
    });
  } catch (err) {
    next(err);
  }
});

projectsRouter.get('/:id', async (req, res, next) => {
  try {
    const project = await getOwnedProject(req.params.id, req.auth!.userId);
    res.json({ success: true, data: toProjectDTO(project) });
  } catch (err) {
    next(err);
  }
});

projectsRouter.patch('/:id', async (req, res, next) => {
  try {
    const input = UpdateProjectSchema.parse(req.body);
    const project = await getOwnedProject(req.params.id, req.auth!.userId);
    if (input.name !== undefined) project.name = input.name;
    if (input.description !== undefined) project.description = input.description;
    if (input.frameRate !== undefined) project.frameRate = input.frameRate;
    if (input.aspectRatio !== undefined) {
      project.aspectRatio = input.aspectRatio;
      project.resolution = input.resolution ?? ASPECT_RATIO_DIMENSIONS[input.aspectRatio];
    } else if (input.resolution !== undefined) {
      project.resolution = input.resolution;
    }
    await project.save();
    res.json({ success: true, data: toProjectDTO(project) });
  } catch (err) {
    next(err);
  }
});

projectsRouter.delete('/:id', async (req, res, next) => {
  try {
    const project = await getOwnedProject(req.params.id, req.auth!.userId);
    await Promise.all([
      ClipModel.deleteMany({ projectId: project._id }),
      TrackModel.deleteMany({ projectId: project._id }),
      SequenceModel.deleteMany({ projectId: project._id }),
      project.deleteOne(),
    ]);
    res.json({ success: true, data: { deleted: true, id: req.params.id } });
  } catch (err) {
    next(err);
  }
});

projectsRouter.post('/:id/duplicate', async (req, res, next) => {
  try {
    const source = await getOwnedProject(req.params.id, req.auth!.userId);
    const newSeqId = `seq_${crypto.randomBytes(8).toString('hex')}`;

    const copy = await ProjectModel.create({
      ownerId: source.ownerId,
      name: `${source.name} (Copy)`,
      description: source.description,
      resolution: source.resolution,
      frameRate: source.frameRate,
      aspectRatio: source.aspectRatio,
      activeSequenceId: newSeqId,
      revision: 0,
      duration: source.duration,
      processingStatus: source.processingStatus,
      thumbnailKey: source.thumbnailKey,
    });

    if (source.activeSequenceId) {
      const srcSeq = await SequenceModel.findOne({ sequenceId: source.activeSequenceId }).lean();
      if (srcSeq) {
        await SequenceModel.create({
          sequenceId: newSeqId,
          projectId: copy._id,
          name: srcSeq.name,
          aspectRatio: srcSeq.aspectRatio,
          resolution: srcSeq.resolution,
          frameRate: srcSeq.frameRate,
          duration: srcSeq.duration,
          isPrimary: true,
        });

        const srcTracks = await TrackModel.find({ sequenceId: source.activeSequenceId }).lean();
        const trackMap = new Map<string, string>();
        if (srcTracks.length > 0) {
          await TrackModel.insertMany(
            srcTracks.map((t) => {
              const nextId = `trk_${crypto.randomBytes(6).toString('hex')}`;
              trackMap.set(t.trackId, nextId);
              return {
                trackId: nextId,
                projectId: copy._id,
                sequenceId: newSeqId,
                type: t.type,
                name: t.name,
                order: t.order,
                muted: t.muted,
                locked: t.locked,
                visible: t.visible,
                volume: t.volume,
              };
            }),
          );
        }

        const srcClips = await ClipModel.find({ sequenceId: source.activeSequenceId }).lean();
        if (srcClips.length > 0) {
          await ClipModel.insertMany(
            srcClips.map((c) => ({
              clipId: `clp_${crypto.randomBytes(6).toString('hex')}`,
              projectId: copy._id,
              sequenceId: newSeqId,
              trackId: trackMap.get(c.trackId) ?? c.trackId,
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
      }
    }

    res.status(201).json({ success: true, data: toProjectDTO(copy) });
  } catch (err) {
    next(err);
  }
});
