import mongoose, { Schema, type Document } from 'mongoose';

// Transcript
export interface ITranscript extends Document {
  projectId: mongoose.Types.ObjectId;
  assetId: mongoose.Types.ObjectId;
  language: string;
  provider: string;
  status: 'pending' | 'processing' | 'ready' | 'failed';
  segments: Array<{
    id: string;
    speakerId: string | null;
    start: number;
    end: number;
    text: string;
    words: Array<{ word: string; start: number; end: number }>;
  }>;
  error: string | null;
}

const TranscriptSchema = new Schema<ITranscript>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'Asset', required: true, unique: true, index: true },
    language: { type: String, default: 'en' },
    provider: { type: String, default: 'unconfigured' },
    status: { type: String, enum: ['pending', 'processing', 'ready', 'failed'], default: 'pending' },
    segments: { type: Schema.Types.Mixed, default: [] },
    error: { type: String, default: null },
  },
  { timestamps: true },
);

// Scene
export interface IScene extends Document {
  projectId: mongoose.Types.ObjectId;
  assetId: mongoose.Types.ObjectId;
  start: number;
  end: number;
  thumbnailKey: string | null;
  description: string;
  tags: string[];
  transcriptText: string;
}

const SceneSchema = new Schema<IScene>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'Asset', required: true, index: true },
    start: { type: Number, required: true, min: 0 },
    end: { type: Number, required: true, min: 0 },
    thumbnailKey: { type: String, default: null },
    description: { type: String, default: '' },
    tags: { type: [String], default: [] },
    transcriptText: { type: String, default: '' },
  },
  { timestamps: true },
);

SceneSchema.index({ projectId: 1, assetId: 1, start: 1 });

// Speaker
export interface ISpeaker extends Document {
  projectId: mongoose.Types.ObjectId;
  assetId: mongoose.Types.ObjectId;
  label: string;
  name: string;
  color: string;
}

const SpeakerSchema = new Schema<ISpeaker>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'Asset', required: true, index: true },
    label: { type: String, required: true },
    name: { type: String, required: true },
    color: { type: String, default: '#6366f1' },
  },
  { timestamps: true },
);

// EditOperation Audit Log
export interface IEditOperationLog extends Document {
  projectId: mongoose.Types.ObjectId;
  sequenceId: string;
  actorType: 'user' | 'ai';
  actorId: string;
  aiPlanId: string | null;
  operationType: string;
  payload: unknown;
  inversePayload: unknown;
  previousRevision: number;
  newRevision: number;
  reversible: boolean;
  createdAt: Date;
}

const EditOperationLogSchema = new Schema<IEditOperationLog>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    sequenceId: { type: String, required: true, index: true },
    actorType: { type: String, enum: ['user', 'ai'], required: true },
    actorId: { type: String, required: true },
    aiPlanId: { type: String, default: null, index: true },
    operationType: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    inversePayload: { type: Schema.Types.Mixed, default: [] },
    previousRevision: { type: Number, required: true },
    newRevision: { type: Number, required: true },
    reversible: { type: Boolean, default: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

EditOperationLogSchema.index({ projectId: 1, newRevision: -1 });

// ProjectVersion Snapshot
export interface IProjectVersion extends Document {
  projectId: mongoose.Types.ObjectId;
  revision: number;
  label: string;
  description: string;
  createdBy: mongoose.Types.ObjectId;
  snapshot: unknown;
  createdAt: Date;
}

const ProjectVersionSchema = new Schema<IProjectVersion>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    revision: { type: Number, required: true },
    label: { type: String, required: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 500 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    snapshot: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ProjectVersionSchema.index({ projectId: 1, revision: -1 });

// AISession
export interface IAISession extends Document {
  projectId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  prompt: string;
  status: 'planned' | 'approved' | 'executed' | 'rejected' | 'failed';
  baseRevision: number;
  planOperations: unknown[];
  summary: string;
  provider: string;
  error: string | null;
}

const AISessionSchema = new Schema<IAISession>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    prompt: { type: String, required: true },
    status: {
      type: String,
      enum: ['planned', 'approved', 'executed', 'rejected', 'failed'],
      default: 'planned',
    },
    baseRevision: { type: Number, required: true },
    planOperations: { type: [Schema.Types.Mixed], default: [] },
    summary: { type: String, default: '' },
    provider: { type: String, default: 'unconfigured' },
    error: { type: String, default: null },
  },
  { timestamps: true },
);

// RenderJob
export interface IRenderJob extends Document {
  projectId: mongoose.Types.ObjectId;
  sequenceId: string;
  userId: mongoose.Types.ObjectId;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  settings: {
    format: 'mp4';
    codec: 'h264';
    resolution: '720p' | '1080p';
    frameRate: number;
  };
  timelineRevision: number;
  timelineSnapshot: unknown | null;
  referencedAssetIds: string[];
  outputKey: string | null;
  error: string | null;
  bullJobId: string | null;
}

const RenderJobSchema = new Schema<IRenderJob>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    sequenceId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      enum: ['queued', 'processing', 'completed', 'failed', 'cancelled'],
      default: 'queued',
      index: true,
    },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    settings: {
      format: { type: String, enum: ['mp4'], default: 'mp4' },
      codec: { type: String, enum: ['h264'], default: 'h264' },
      resolution: { type: String, enum: ['720p', '1080p'], default: '1080p' },
      frameRate: { type: Number, default: 30 },
    },
    timelineRevision: { type: Number, default: 0 },
    timelineSnapshot: { type: Schema.Types.Mixed, default: null },
    referencedAssetIds: { type: [String], default: [], index: true },
    outputKey: { type: String, default: null },
    error: { type: String, default: null },
    bullJobId: { type: String, default: null },
  },
  { timestamps: true },
);

export const TranscriptModel = mongoose.model<ITranscript>('Transcript', TranscriptSchema);
export const SceneModel = mongoose.model<IScene>('Scene', SceneSchema);
export const SpeakerModel = mongoose.model<ISpeaker>('Speaker', SpeakerSchema);
export const EditOperationLogModel = mongoose.model<IEditOperationLog>('EditOperation', EditOperationLogSchema);
export const ProjectVersionModel = mongoose.model<IProjectVersion>('ProjectVersion', ProjectVersionSchema);
export const AISessionModel = mongoose.model<IAISession>('AISession', AISessionSchema);
export const RenderJobModel = mongoose.model<IRenderJob>('RenderJob', RenderJobSchema);
