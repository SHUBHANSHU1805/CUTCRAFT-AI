import mongoose, { Schema, type Document } from 'mongoose';
import type { AspectRatio, ProcessingStatus } from '@cutcraft/shared';

export interface IProject extends Document {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  name: string;
  description: string;
  resolution: { width: number; height: number };
  frameRate: number;
  aspectRatio: AspectRatio;
  activeSequenceId: string | null;
  revision: number;
  activeVersionRevision: number | null;
  duration: number;
  processingStatus: ProcessingStatus;
  thumbnailKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectSchema = new Schema<IProject>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    resolution: {
      width: { type: Number, required: true, default: 1920 },
      height: { type: Number, required: true, default: 1080 },
    },
    frameRate: { type: Number, required: true, default: 30 },
    aspectRatio: { type: String, enum: ['16:9', '9:16', '1:1', '4:5'], default: '16:9' },
    activeSequenceId: { type: String, default: null },
    revision: { type: Number, required: true, default: 0 },
    activeVersionRevision: { type: Number, default: null },
    duration: { type: Number, required: true, default: 0 },
    processingStatus: {
      type: String,
      enum: ['uploading', 'pending', 'processing', 'ready', 'failed'],
      default: 'ready',
    },
    thumbnailKey: { type: String, default: null },
  },
  { timestamps: true },
);

ProjectSchema.index({ ownerId: 1, updatedAt: -1 });

export const ProjectModel = mongoose.model<IProject>('Project', ProjectSchema);
