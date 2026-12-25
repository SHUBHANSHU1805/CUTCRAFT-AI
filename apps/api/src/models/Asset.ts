import mongoose, { Schema, type Document } from 'mongoose';
import type { AssetType, ProcessingStatus } from '@cutcraft/shared';

export interface IAsset extends Document {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId | null;
  type: AssetType;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  storageKey: string;
  uploadId: string | null;
  proxyKey: string | null;
  thumbnailKeys: string[];
  waveformKey: string | null;
  metadata: {
    duration: number | null;
    width: number | null;
    height: number | null;
    frameRate: number | null;
    videoCodec: string | null;
    audioCodec: string | null;
    hasAudio: boolean;
    hasVideo: boolean;
  };
  processingStatus: ProcessingStatus;
  processingError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const AssetSchema = new Schema<IAsset>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', default: null, index: true },
    type: { type: String, enum: ['video', 'audio', 'image'], required: true },
    originalFilename: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true },
    fileSizeBytes: { type: Number, required: true, min: 0 },
    storageKey: { type: String, required: true, unique: true },
    uploadId: { type: String, default: null },
    proxyKey: { type: String, default: null },
    thumbnailKeys: { type: [String], default: [] },
    waveformKey: { type: String, default: null },
    metadata: {
      duration: { type: Number, default: null },
      width: { type: Number, default: null },
      height: { type: Number, default: null },
      frameRate: { type: Number, default: null },
      videoCodec: { type: String, default: null },
      audioCodec: { type: String, default: null },
      hasAudio: { type: Boolean, default: false },
      hasVideo: { type: Boolean, default: false },
    },
    processingStatus: {
      type: String,
      enum: ['uploading', 'pending', 'processing', 'ready', 'failed'],
      default: 'uploading',
      index: true,
    },
    processingError: { type: String, default: null },
  },
  { timestamps: true },
);

AssetSchema.index({ ownerId: 1, projectId: 1, createdAt: -1 });

export const AssetModel = mongoose.model<IAsset>('Asset', AssetSchema);
