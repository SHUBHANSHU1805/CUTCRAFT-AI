import mongoose, { Schema, type Document } from 'mongoose';
import type { AssetStages, AssetState, AssetStreamInfo, AssetType } from '@cutcraft/shared';

export interface IWorkerAsset extends Document {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId | null;
  type: AssetType;
  mimeType: string;
  storageKey: string;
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
  processingStatus: 'uploading' | 'pending' | 'processing' | 'ready' | 'failed';
  processingState: AssetState;
  processingProgress: number;
  stages: AssetStages;
  processingError: string | null;
  retryCount: number;
}

const WorkerAssetSchema = new Schema<IWorkerAsset>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true },
    projectId: { type: Schema.Types.ObjectId, default: null },
    type: { type: String, enum: ['video', 'audio', 'image'], required: true },
    mimeType: { type: String, required: true },
    storageKey: { type: String, required: true },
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
    processingStatus: { type: String, default: 'pending' },
    processingState: { type: String, default: 'UPLOADED' },
    processingProgress: { type: Number, default: 0 },
    stages: {
      upload: { type: String, default: 'completed' },
      validation: { type: String, default: 'pending' },
      metadata: { type: String, default: 'pending' },
      thumbnail: { type: String, default: 'pending' },
      waveform: { type: String, default: 'pending' },
      proxy: { type: String, default: 'pending' },
    },
    processingError: { type: String, default: null },
    retryCount: { type: Number, default: 0 },
  },
  { collection: 'assets', timestamps: true },
);

export const WorkerAssetModel =
  mongoose.models.WorkerAsset || mongoose.model<IWorkerAsset>('WorkerAsset', WorkerAssetSchema);
