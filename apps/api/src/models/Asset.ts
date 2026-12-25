import mongoose, { Schema, type Document } from 'mongoose';
import type {
  AssetStages,
  AssetState,
  AssetStreamInfo,
  AssetType,
  ProcessingStatus,
} from '@cutcraft/shared';

export interface IAsset extends Document {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId | null;
  type: AssetType;
  originalFilename: string;
  displayFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  storageKey: string;
  uploadId: string | null;
  proxyKey: string | null;
  thumbnailKeys: string[];
  contactSheetKey: string | null;
  waveformKey: string | null;
  metadata: {
    duration: number | null;
    width: number | null;
    height: number | null;
    frameRate: number | null;
    videoCodec: string | null;
    audioCodec: string | null;
    bitRate: number | null;
    containerFormat: string | null;
    hasAudio: boolean;
    hasVideo: boolean;
    streams: AssetStreamInfo[];
  };
  processingStatus: ProcessingStatus;
  processingState: AssetState;
  processingProgress: number;
  stages: AssetStages;
  processingError: string | null;
  retryCount: number;
  lastJobId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const AssetSchema = new Schema<IAsset>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', default: null, index: true },
    type: { type: String, enum: ['video', 'audio', 'image'], required: true, index: true },
    originalFilename: { type: String, required: true, trim: true },
    displayFilename: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true },
    fileSizeBytes: { type: Number, required: true, min: 0 },
    storageKey: { type: String, required: true, unique: true },
    uploadId: { type: String, default: null },
    proxyKey: { type: String, default: null },
    thumbnailKeys: { type: [String], default: [] },
    contactSheetKey: { type: String, default: null },
    waveformKey: { type: String, default: null },
    metadata: {
      duration: { type: Number, default: null },
      width: { type: Number, default: null },
      height: { type: Number, default: null },
      frameRate: { type: Number, default: null },
      videoCodec: { type: String, default: null },
      audioCodec: { type: String, default: null },
      bitRate: { type: Number, default: null },
      containerFormat: { type: String, default: null },
      hasAudio: { type: Boolean, default: false },
      hasVideo: { type: Boolean, default: false },
      streams: { type: Schema.Types.Mixed, default: [] },
    },
    processingStatus: {
      type: String,
      enum: ['uploading', 'pending', 'processing', 'ready', 'failed'],
      default: 'uploading',
      index: true,
    },
    processingState: {
      type: String,
      enum: [
        'UPLOADING',
        'UPLOADED',
        'VALIDATING',
        'PROCESSING',
        'PROXY_GENERATING',
        'READY',
        'FAILED',
        'DELETING',
      ],
      default: 'UPLOADING',
      index: true,
    },
    processingProgress: { type: Number, default: 0, min: 0, max: 100 },
    stages: {
      upload: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'skipped'], default: 'running' },
      validation: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'skipped'], default: 'pending' },
      metadata: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'skipped'], default: 'pending' },
      thumbnail: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'skipped'], default: 'pending' },
      waveform: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'skipped'], default: 'pending' },
      proxy: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'skipped'], default: 'pending' },
    },
    processingError: { type: String, default: null },
    retryCount: { type: Number, default: 0, min: 0 },
    lastJobId: { type: String, default: null },
  },
  { timestamps: true },
);

AssetSchema.index({ ownerId: 1, projectId: 1, createdAt: -1 });
AssetSchema.index({ ownerId: 1, originalFilename: 'text', displayFilename: 'text' });

export const AssetModel = mongoose.model<IAsset>('Asset', AssetSchema);
