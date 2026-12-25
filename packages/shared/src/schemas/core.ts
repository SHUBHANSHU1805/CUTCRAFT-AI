import { z } from 'zod';

// ==========================================
// Common Enums & Constants
// ==========================================

export const AspectRatioSchema = z.enum(['16:9', '9:16', '1:1', '4:5']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const ASPECT_RATIO_DIMENSIONS: Record<AspectRatio, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
};

export const TrackTypeSchema = z.enum(['video', 'audio', 'caption', 'image', 'overlay']);
export type TrackType = z.infer<typeof TrackTypeSchema>;

export const AssetTypeSchema = z.enum(['video', 'audio', 'image']);
export type AssetType = z.infer<typeof AssetTypeSchema>;

export const ProcessingStatusSchema = z.enum([
  'uploading',
  'pending',
  'processing',
  'ready',
  'failed',
]);
export type ProcessingStatus = z.infer<typeof ProcessingStatusSchema>;

export const QueueName = {
  MEDIA_INGESTION: 'MEDIA_INGESTION',
  PROXY_GENERATION: 'PROXY_GENERATION',
  TRANSCRIPTION: 'TRANSCRIPTION',
  SCENE_ANALYSIS: 'SCENE_ANALYSIS',
  AI_ANALYSIS: 'AI_ANALYSIS',
  VIDEO_RENDERING: 'VIDEO_RENDERING',
} as const;

export type QueueNameType = (typeof QueueName)[keyof typeof QueueName];

export const ALLOWED_MIME_TYPES: Record<AssetType, string[]> = {
  video: ['video/mp4', 'video/quicktime', 'video/webm'],
  audio: ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav'],
  image: ['image/jpeg', 'image/png'],
};

// ==========================================
// Auth Schemas
// ==========================================

export const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  createdAt: string;
}

// ==========================================
// Project Schemas
// ==========================================

export const ResolutionSchema = z.object({
  width: z.number().int().min(128).max(7680),
  height: z.number().int().min(128).max(7680),
});
export type Resolution = z.infer<typeof ResolutionSchema>;

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(120),
  description: z.string().trim().max(500).optional().default(''),
  aspectRatio: AspectRatioSchema.optional().default('16:9'),
  frameRate: z.number().min(15).max(120).optional().default(30),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  aspectRatio: AspectRatioSchema.optional(),
  resolution: ResolutionSchema.optional(),
  frameRate: z.number().min(15).max(120).optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

export interface ProjectDTO {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  resolution: Resolution;
  frameRate: number;
  aspectRatio: AspectRatio;
  activeSequenceId: string | null;
  revision: number;
  duration: number;
  processingStatus: ProcessingStatus;
  thumbnailUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// API Response Envelope
// ==========================================

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
  };
}

export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;
