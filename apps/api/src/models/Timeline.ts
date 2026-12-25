import mongoose, { Schema, type Document } from 'mongoose';
import type { AspectRatio, Clip, Track, TrackType } from '@cutcraft/shared';

export interface ISequence extends Document {
  sequenceId: string;
  projectId: mongoose.Types.ObjectId;
  name: string;
  aspectRatio: AspectRatio;
  resolution: { width: number; height: number };
  frameRate: number;
  duration: number;
  isPrimary: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SequenceSchema = new Schema<ISequence>(
  {
    sequenceId: { type: String, required: true, unique: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    aspectRatio: { type: String, enum: ['16:9', '9:16', '1:1', '4:5'], default: '16:9' },
    resolution: {
      width: { type: Number, required: true, default: 1920 },
      height: { type: Number, required: true, default: 1080 },
    },
    frameRate: { type: Number, required: true, default: 30 },
    duration: { type: Number, required: true, default: 0 },
    isPrimary: { type: Boolean, default: false },
  },
  { timestamps: true },
);

SequenceSchema.index({ projectId: 1, isPrimary: -1 });

export interface ITrack extends Document, Omit<Track, 'id'> {
  trackId: string;
  projectId: mongoose.Types.ObjectId;
  sequenceId: string;
  type: TrackType;
}

const TrackSchema = new Schema<ITrack>(
  {
    trackId: { type: String, required: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    sequenceId: { type: String, required: true, index: true },
    type: { type: String, enum: ['video', 'audio', 'caption', 'image', 'overlay'], required: true },
    name: { type: String, required: true, maxlength: 80 },
    order: { type: Number, required: true, default: 0 },
    muted: { type: Boolean, default: false },
    locked: { type: Boolean, default: false },
    visible: { type: Boolean, default: true },
    volume: { type: Number, default: 1 },
  },
  { timestamps: true },
);

TrackSchema.index({ sequenceId: 1, trackId: 1 }, { unique: true });

export interface IClip extends Document, Omit<Clip, 'id'> {
  clipId: string;
  projectId: mongoose.Types.ObjectId;
  sequenceId: string;
}

const ClipSchema = new Schema<IClip>(
  {
    clipId: { type: String, required: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    sequenceId: { type: String, required: true, index: true },
    trackId: { type: String, required: true, index: true },
    assetId: { type: String, default: null },
    label: { type: String, default: 'Clip' },
    timelineStart: { type: Number, required: true, min: 0 },
    timelineEnd: { type: Number, required: true, min: 0 },
    sourceStart: { type: Number, required: true, min: 0 },
    sourceEnd: { type: Number, required: true, min: 0 },
    playbackSpeed: { type: Number, default: 1, min: 0.1, max: 16 },
    volume: { type: Number, default: 1, min: 0, max: 4 },
    muted: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    transform: { type: Schema.Types.Mixed, default: {} },
    effects: { type: Schema.Types.Mixed, default: [] },
    keyframes: { type: Schema.Types.Mixed, default: [] },
    transitionIn: { type: Schema.Types.Mixed, default: null },
    transitionOut: { type: Schema.Types.Mixed, default: null },
    captionData: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

ClipSchema.index({ sequenceId: 1, clipId: 1 }, { unique: true });
ClipSchema.index({ sequenceId: 1, trackId: 1, timelineStart: 1 });

export const SequenceModel = mongoose.model<ISequence>('Sequence', SequenceSchema);
export const TrackModel = mongoose.model<ITrack>('Track', TrackSchema);
export const ClipModel = mongoose.model<IClip>('Clip', ClipSchema);
