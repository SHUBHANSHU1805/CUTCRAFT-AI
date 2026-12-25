import mongoose, { Schema, type Document } from 'mongoose';
import type { AssetType } from '@cutcraft/shared';

export interface IUploadSession extends Document {
  _id: mongoose.Types.ObjectId;
  uploadId: string;
  s3UploadId: string;
  ownerId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId | null;
  assetId: mongoose.Types.ObjectId;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  assetType: AssetType;
  fileSizeBytes: number;
  partSizeBytes: number;
  totalParts: number;
  status: 'active' | 'completed' | 'aborted' | 'expired';
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UploadSessionSchema = new Schema<IUploadSession>(
  {
    uploadId: { type: String, required: true, unique: true, index: true },
    s3UploadId: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', default: null },
    assetId: { type: Schema.Types.ObjectId, ref: 'Asset', required: true, index: true },
    storageKey: { type: String, required: true },
    originalFilename: { type: String, required: true },
    mimeType: { type: String, required: true },
    assetType: { type: String, enum: ['video', 'audio', 'image'], required: true },
    fileSizeBytes: { type: Number, required: true, min: 1 },
    partSizeBytes: { type: Number, required: true, min: 1 },
    totalParts: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['active', 'completed', 'aborted', 'expired'],
      default: 'active',
      index: true,
    },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true },
);

export const UploadSessionModel = mongoose.model<IUploadSession>('UploadSession', UploadSessionSchema);
