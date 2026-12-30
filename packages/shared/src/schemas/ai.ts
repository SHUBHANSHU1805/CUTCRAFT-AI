import { z } from 'zod';
import { EditOperationSchema, type EditOperation } from './timeline.js';

export const AIPlanRequestSchema = z.object({
  prompt: z.string().trim().min(3, 'Please enter an editing instruction').max(1500),
});
export type AIPlanRequest = z.infer<typeof AIPlanRequestSchema>;

export const AIExecuteRequestSchema = z.object({
  sessionId: z.string().min(1),
  baseRevision: z.number().int().min(0),
  operationIndices: z.array(z.number().int().min(0)).optional(),
});
export type AIExecuteRequest = z.infer<typeof AIExecuteRequestSchema>;

export const DESTRUCTIVE_OPERATION_TYPES = new Set<EditOperation['type']>([
  'DELETE_CLIP',
  'REMOVE_SILENCE',
]);

export interface AIPlannedOperationDTO {
  index: number;
  type: EditOperation['type'];
  description: string;
  destructive: boolean;
  affectedClipIds: string[];
  operation: EditOperation;
}

export const AIPlanLLMResponseSchema = z.object({
  summary: z.string().min(1).max(600),
  operations: z.array(EditOperationSchema).min(1).max(50),
});
export type AIPlanLLMResponse = z.infer<typeof AIPlanLLMResponseSchema>;

export interface AISessionDTO {
  id: string;
  projectId: string;
  prompt: string;
  status: 'planned' | 'approved' | 'executed' | 'rejected' | 'failed';
  baseRevision: number;
  summary: string;
  provider: string;
  operations: AIPlannedOperationDTO[];
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptWordDTO {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptSegmentDTO {
  id: string;
  speakerId: string | null;
  start: number;
  end: number;
  text: string;
  words: TranscriptWordDTO[];
}

export interface TranscriptDTO {
  id: string;
  assetId: string;
  language: string;
  provider: string;
  status: 'pending' | 'processing' | 'ready' | 'failed';
  segments: TranscriptSegmentDTO[];
  error: string | null;
}

export function describeEditOperation(op: EditOperation): {
  description: string;
  destructive: boolean;
  affectedClipIds: string[];
} {
  const destructive = DESTRUCTIVE_OPERATION_TYPES.has(op.type);
  switch (op.type) {
    case 'ADD_CLIP':
      return {
        description: `Add clip "${op.clip.label}" (${op.clip.timelineStart.toFixed(1)}s–${op.clip.timelineEnd.toFixed(1)}s)`,
        destructive,
        affectedClipIds: [op.clip.id],
      };
    case 'DELETE_CLIP':
      return {
        description: `Delete clip ${op.clipId}`,
        destructive,
        affectedClipIds: [op.clipId],
      };
    case 'TRIM_CLIP':
      return {
        description: `Trim clip ${op.clipId} to ${op.newTimelineStart.toFixed(1)}s–${op.newTimelineEnd.toFixed(1)}s`,
        destructive,
        affectedClipIds: [op.clipId],
      };
    case 'SPLIT_CLIP':
      return {
        description: `Split clip ${op.clipId} at ${op.splitTime.toFixed(1)}s`,
        destructive,
        affectedClipIds: [op.clipId, op.newClipId],
      };
    case 'MOVE_CLIP':
      return {
        description: `Move clip ${op.clipId} to ${op.newTimelineStart.toFixed(1)}s`,
        destructive,
        affectedClipIds: [op.clipId],
      };
    case 'DUPLICATE_CLIP':
      return {
        description: `Duplicate clip ${op.clipId}`,
        destructive,
        affectedClipIds: [op.clipId, op.newClipId],
      };
    case 'CHANGE_SPEED':
      return {
        description: `Set playback speed of ${op.clipId} to ${op.playbackSpeed.toFixed(2)}×`,
        destructive,
        affectedClipIds: [op.clipId],
      };
    case 'CHANGE_VOLUME':
      return {
        description:
          op.muted !== undefined
            ? `${op.muted ? 'Mute' : 'Unmute'} clip ${op.clipId}`
            : `Set volume of ${op.clipId} to ${Math.round((op.volume ?? 1) * 100)}%`,
        destructive,
        affectedClipIds: [op.clipId],
      };
    case 'CHANGE_ASPECT_RATIO':
      return {
        description: `Change sequence aspect ratio to ${op.aspectRatio}`,
        destructive,
        affectedClipIds: [],
      };
    case 'REMOVE_SILENCE':
      return {
        description: `Remove ${op.ranges.length} silent range(s) and ripple-close gaps`,
        destructive,
        affectedClipIds: [],
      };
    default:
      return {
        description: `${op.type.replace(/_/g, ' ')}`,
        destructive,
        affectedClipIds: 'clipId' in op && typeof op.clipId === 'string' ? [op.clipId] : [],
      };
  }
}
