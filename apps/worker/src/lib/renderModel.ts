import mongoose, { Schema, type Document } from 'mongoose';
import type { AspectRatio, RenderResolution, RenderStatus, TrackType } from '@cutcraft/shared';

export interface IWorkerRenderJob extends Document {
  _id: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  sequenceId: string;
  userId: mongoose.Types.ObjectId;
  status: RenderStatus;
  progress: number;
  settings: {
    format: 'mp4';
    codec: 'h264';
    resolution: RenderResolution;
    frameRate: number;
  };
  timelineRevision: number;
  timelineSnapshot: unknown | null;
  referencedAssetIds: string[];
  outputKey: string | null;
  error: string | null;
  bullJobId: string | null;
}

const WorkerRenderJobSchema = new Schema<IWorkerRenderJob>(
  {
    projectId: { type: Schema.Types.ObjectId, required: true },
    sequenceId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, default: 'queued' },
    progress: { type: Number, default: 0 },
    settings: {
      format: { type: String, default: 'mp4' },
      codec: { type: String, default: 'h264' },
      resolution: { type: String, default: '1080p' },
      frameRate: { type: Number, default: 30 },
    },
    timelineRevision: { type: Number, default: 0 },
    timelineSnapshot: { type: Schema.Types.Mixed, default: null },
    referencedAssetIds: { type: [String], default: [] },
    outputKey: { type: String, default: null },
    error: { type: String, default: null },
    bullJobId: { type: String, default: null },
  },
  { collection: 'renderjobs', timestamps: true },
);

export interface IWorkerSequence extends Document {
  sequenceId: string;
  projectId: mongoose.Types.ObjectId;
  aspectRatio: AspectRatio;
  frameRate: number;
  duration: number;
}

const WorkerSequenceSchema = new Schema<IWorkerSequence>(
  {
    sequenceId: { type: String, required: true },
    projectId: { type: Schema.Types.ObjectId, required: true },
    aspectRatio: { type: String, default: '16:9' },
    frameRate: { type: Number, default: 30 },
    duration: { type: Number, default: 0 },
  },
  { collection: 'sequences' },
);

export interface IWorkerTrack extends Document {
  trackId: string;
  sequenceId: string;
  type: TrackType;
  order: number;
  muted: boolean;
  visible: boolean;
  volume: number;
}

const WorkerTrackSchema = new Schema<IWorkerTrack>(
  {
    trackId: { type: String, required: true },
    sequenceId: { type: String, required: true },
    type: { type: String, required: true },
    order: { type: Number, default: 0 },
    muted: { type: Boolean, default: false },
    visible: { type: Boolean, default: true },
    volume: { type: Number, default: 1 },
  },
  { collection: 'tracks' },
);

export interface IWorkerClip extends Document {
  clipId: string;
  sequenceId: string;
  trackId: string;
  assetId: string | null;
  timelineStart: number;
  timelineEnd: number;
  sourceStart: number;
  sourceEnd: number;
  playbackSpeed: number;
  volume: number;
  muted: boolean;
  enabled: boolean;
}

const WorkerClipSchema = new Schema<IWorkerClip>(
  {
    clipId: { type: String, required: true },
    sequenceId: { type: String, required: true },
    trackId: { type: String, required: true },
    assetId: { type: String, default: null },
    timelineStart: { type: Number, required: true },
    timelineEnd: { type: Number, required: true },
    sourceStart: { type: Number, required: true },
    sourceEnd: { type: Number, required: true },
    playbackSpeed: { type: Number, default: 1 },
    volume: { type: Number, default: 1 },
    muted: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
  },
  { collection: 'clips' },
);

export const WorkerRenderJobModel =
  mongoose.models.WorkerRenderJob ||
  mongoose.model<IWorkerRenderJob>('WorkerRenderJob', WorkerRenderJobSchema);
export const WorkerSequenceModel =
  mongoose.models.WorkerSequence ||
  mongoose.model<IWorkerSequence>('WorkerSequence', WorkerSequenceSchema);
export const WorkerTrackModel =
  mongoose.models.WorkerTrack ||
  mongoose.model<IWorkerTrack>('WorkerTrack', WorkerTrackSchema);
export const WorkerClipModel =
  mongoose.models.WorkerClip ||
  mongoose.model<IWorkerClip>('WorkerClip', WorkerClipSchema);
