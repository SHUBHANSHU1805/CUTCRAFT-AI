import { z } from 'zod';
import { AspectRatioSchema, TrackTypeSchema } from './core.js';

// ==========================================
// Clip Properties
// ==========================================

export const TransformSchema = z.object({
  x: z.number().default(0),
  y: z.number().default(0),
  scale: z.number().min(0.05).max(10).default(1),
  rotation: z.number().min(-360).max(360).default(0),
  opacity: z.number().min(0).max(1).default(1),
  cropX: z.number().min(0).max(1).default(0.5),
  cropY: z.number().min(0).max(1).default(0.5),
});
export type Transform = z.infer<typeof TransformSchema>;

export const EffectSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  enabled: z.boolean().default(true),
  params: z.record(z.union([z.number(), z.string(), z.boolean()])).default({}),
});
export type Effect = z.infer<typeof EffectSchema>;

export const KeyframeSchema = z.object({
  id: z.string().min(1),
  time: z.number().min(0),
  property: z.enum(['x', 'y', 'scale', 'rotation', 'opacity', 'volume']),
  value: z.number(),
  easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out']).default('linear'),
});
export type Keyframe = z.infer<typeof KeyframeSchema>;

export const TransitionSchema = z.object({
  type: z.enum(['fade', 'dissolve', 'wipe-left', 'wipe-right', 'zoom-in']),
  duration: z.number().min(0.05).max(5),
});
export type Transition = z.infer<typeof TransitionSchema>;

export const CaptionStyleSchema = z.object({
  fontFamily: z.string().default('Inter'),
  fontSize: z.number().min(12).max(120).default(48),
  color: z.string().default('#FFFFFF'),
  backgroundColor: z.string().default('rgba(0,0,0,0.65)'),
  position: z.enum(['bottom', 'center', 'top']).default('bottom'),
  preset: z.enum(['clean', 'bold-pop', 'karaoke', 'minimal']).default('clean'),
});
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;

export const CaptionDataSchema = z.object({
  text: z.string(),
  speakerId: z.string().nullable().default(null),
  words: z
    .array(
      z.object({
        word: z.string(),
        start: z.number().min(0),
        end: z.number().min(0),
      }),
    )
    .default([]),
  style: CaptionStyleSchema.default({}),
});
export type CaptionData = z.infer<typeof CaptionDataSchema>;

// ==========================================
// Timeline Entities
// ==========================================

export const ClipSchema = z.object({
  id: z.string().min(1),
  assetId: z.string().nullable(),
  trackId: z.string().min(1),
  label: z.string().default('Clip'),
  timelineStart: z.number().min(0),
  timelineEnd: z.number().min(0),
  sourceStart: z.number().min(0),
  sourceEnd: z.number().min(0),
  playbackSpeed: z.number().min(0.1).max(16).default(1),
  volume: z.number().min(0).max(4).default(1),
  muted: z.boolean().default(false),
  enabled: z.boolean().default(true),
  transform: TransformSchema.default({}),
  effects: z.array(EffectSchema).default([]),
  keyframes: z.array(KeyframeSchema).default([]),
  transitionIn: TransitionSchema.nullable().default(null),
  transitionOut: TransitionSchema.nullable().default(null),
  captionData: CaptionDataSchema.nullable().default(null),
});
export type Clip = z.infer<typeof ClipSchema>;

export const TrackSchema = z.object({
  id: z.string().min(1),
  type: TrackTypeSchema,
  name: z.string().min(1).max(80),
  order: z.number().int().min(0),
  muted: z.boolean().default(false),
  locked: z.boolean().default(false),
  visible: z.boolean().default(true),
  volume: z.number().min(0).max(4).default(1),
});
export type Track = z.infer<typeof TrackSchema>;

export const SequenceStateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  aspectRatio: AspectRatioSchema,
  resolution: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  frameRate: z.number().min(15).max(120),
  duration: z.number().min(0),
  tracks: z.array(TrackSchema),
  clips: z.array(ClipSchema),
});
export type SequenceState = z.infer<typeof SequenceStateSchema>;

// ==========================================
// Structured Edit Operations (User + AI Agent)
// ==========================================

export const AddClipOpSchema = z.object({
  type: z.literal('ADD_CLIP'),
  clip: ClipSchema,
});

export const DeleteClipOpSchema = z.object({
  type: z.literal('DELETE_CLIP'),
  clipId: z.string().min(1),
});

export const TrimClipOpSchema = z.object({
  type: z.literal('TRIM_CLIP'),
  clipId: z.string().min(1),
  newTimelineStart: z.number().min(0),
  newTimelineEnd: z.number().min(0),
  newSourceStart: z.number().min(0),
  newSourceEnd: z.number().min(0),
});

export const SplitClipOpSchema = z.object({
  type: z.literal('SPLIT_CLIP'),
  clipId: z.string().min(1),
  splitTime: z.number().min(0),
  newClipId: z.string().min(1),
});

export const MoveClipOpSchema = z.object({
  type: z.literal('MOVE_CLIP'),
  clipId: z.string().min(1),
  targetTrackId: z.string().min(1),
  newTimelineStart: z.number().min(0),
});

export const DuplicateClipOpSchema = z.object({
  type: z.literal('DUPLICATE_CLIP'),
  clipId: z.string().min(1),
  newClipId: z.string().min(1),
  offsetSeconds: z.number().min(0).default(0),
});

export const ChangeSpeedOpSchema = z.object({
  type: z.literal('CHANGE_SPEED'),
  clipId: z.string().min(1),
  playbackSpeed: z.number().min(0.1).max(16),
});

export const ChangeVolumeOpSchema = z.object({
  type: z.literal('CHANGE_VOLUME'),
  clipId: z.string().min(1),
  volume: z.number().min(0).max(4).optional(),
  muted: z.boolean().optional(),
});

export const AddTransitionOpSchema = z.object({
  type: z.literal('ADD_TRANSITION'),
  clipId: z.string().min(1),
  edge: z.enum(['in', 'out']),
  transition: TransitionSchema.nullable(),
});

export const ApplyEffectOpSchema = z.object({
  type: z.literal('APPLY_EFFECT'),
  clipId: z.string().min(1),
  effect: EffectSchema,
});

export const AddTrackOpSchema = z.object({
  type: z.literal('ADD_TRACK'),
  track: TrackSchema,
});

export const ChangeAspectRatioOpSchema = z.object({
  type: z.literal('CHANGE_ASPECT_RATIO'),
  aspectRatio: AspectRatioSchema,
});

export const AddCaptionsOpSchema = z.object({
  type: z.literal('ADD_CAPTIONS'),
  trackId: z.string().min(1),
  clips: z.array(ClipSchema).min(1),
});

export const AddBrollOpSchema = z.object({
  type: z.literal('ADD_BROLL'),
  clip: ClipSchema,
  reason: z.string().max(500).optional(),
});

export const AddImageOpSchema = z.object({
  type: z.literal('ADD_IMAGE'),
  clip: ClipSchema,
});

export const AddAudioOpSchema = z.object({
  type: z.literal('ADD_AUDIO'),
  clip: ClipSchema,
});

export const RemoveSilenceOpSchema = z.object({
  type: z.literal('REMOVE_SILENCE'),
  ranges: z
    .array(
      z.object({
        start: z.number().min(0),
        end: z.number().min(0),
      }),
    )
    .min(1),
});

export const EditOperationSchema = z.discriminatedUnion('type', [
  AddClipOpSchema,
  DeleteClipOpSchema,
  TrimClipOpSchema,
  SplitClipOpSchema,
  MoveClipOpSchema,
  DuplicateClipOpSchema,
  ChangeSpeedOpSchema,
  ChangeVolumeOpSchema,
  AddTransitionOpSchema,
  ApplyEffectOpSchema,
  AddTrackOpSchema,
  ChangeAspectRatioOpSchema,
  AddCaptionsOpSchema,
  AddBrollOpSchema,
  AddImageOpSchema,
  AddAudioOpSchema,
  RemoveSilenceOpSchema,
]);

export type EditOperation = z.infer<typeof EditOperationSchema>;

export const BatchOperationsRequestSchema = z.object({
  baseRevision: z.number().int().min(0),
  operations: z.array(EditOperationSchema).min(1).max(200),
  aiPlanId: z.string().optional(),
  label: z.string().max(120).optional(),
});
export type BatchOperationsRequest = z.infer<typeof BatchOperationsRequestSchema>;

// ==========================================
// Real-time Socket Events
// ==========================================

export const SocketEvents = {
  JOIN_PROJECT: 'project:join',
  LEAVE_PROJECT: 'project:leave',
  JOIN_USER: 'user:join',
  UPLOAD_PROGRESS: 'upload:progress',
  ASSET_STATUS: 'asset:status',
  ASSET_UPLOADED: 'asset:uploaded',
  ASSET_PROCESSING: 'asset:processing',
  ASSET_METADATA_READY: 'asset:metadata-ready',
  ASSET_PROXY_PROGRESS: 'asset:proxy-progress',
  ASSET_READY: 'asset:ready',
  ASSET_FAILED: 'asset:failed',
  ASSET_DELETED: 'asset:deleted',
  TRANSCRIPTION_PROGRESS: 'transcription:progress',
  AI_STATUS: 'ai:status',
  TIMELINE_UPDATED: 'timeline:updated',
  RENDER_PROGRESS: 'render:progress',
  RENDER_COMPLETED: 'render:completed',
  JOB_FAILED: 'job:failed',
} as const;
