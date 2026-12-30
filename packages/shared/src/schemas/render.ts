import { z } from 'zod';
import type { AspectRatio } from './core.js';

export const RenderResolutionSchema = z.enum(['720p', '1080p']);
export type RenderResolution = z.infer<typeof RenderResolutionSchema>;

export const RenderStatusSchema = z.enum([
  'queued',
  'processing',
  'completed',
  'failed',
  'cancelled',
]);
export type RenderStatus = z.infer<typeof RenderStatusSchema>;

export const CreateRenderJobSchema = z.object({
  resolution: RenderResolutionSchema.default('1080p'),
  frameRate: z.number().min(15).max(60).default(30),
  format: z.literal('mp4').default('mp4'),
  codec: z.literal('h264').default('h264'),
});
export type CreateRenderJobInput = z.infer<typeof CreateRenderJobSchema>;

export interface RenderJobDTO {
  id: string;
  projectId: string;
  sequenceId: string;
  userId: string;
  status: RenderStatus;
  progress: number;
  settings: {
    format: 'mp4';
    codec: 'h264';
    resolution: RenderResolution;
    frameRate: number;
  };
  downloadUrl: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export const REDIS_RENDER_EVENTS_CHANNEL = 'cutcraft:render-events';
export const REDIS_RENDER_CANCEL_CHANNEL = 'cutcraft:render-cancel';

export interface RenderCancelSignalPayload {
  jobId: string;
  projectId: string;
  ownerId: string;
  timestamp: string;
}

export interface RenderRealtimeEventPayload {
  event: 'render:progress' | 'render:completed' | 'job:failed';
  jobId: string;
  projectId: string;
  ownerId: string;
  status: RenderStatus;
  progress: number;
  error?: string | null;
  timestamp: string;
}

export function resolveRenderDimensions(
  aspectRatio: AspectRatio,
  resolution: RenderResolution,
): { width: number; height: number } {
  const shortSide = resolution === '720p' ? 720 : 1080;
  switch (aspectRatio) {
    case '9:16':
      return { width: shortSide, height: Math.round((shortSide * 16) / 9 / 2) * 2 };
    case '1:1':
      return { width: shortSide, height: shortSide };
    case '4:5':
      return { width: shortSide, height: Math.round((shortSide * 5) / 4 / 2) * 2 };
    case '16:9':
    default:
      return { width: Math.round((shortSide * 16) / 9 / 2) * 2, height: shortSide };
  }
}
