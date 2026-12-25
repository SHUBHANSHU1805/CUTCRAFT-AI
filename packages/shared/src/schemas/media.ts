import { z } from 'zod';
import { AssetTypeSchema, ALLOWED_MIME_TYPES, type AssetType } from './core.js';

// ==========================================
// Phase 2: Explicit Media Processing States
// ==========================================

export const AssetStateSchema = z.enum([
  'UPLOADING',
  'UPLOADED',
  'VALIDATING',
  'PROCESSING',
  'PROXY_GENERATING',
  'READY',
  'FAILED',
  'DELETING',
]);
export type AssetState = z.infer<typeof AssetStateSchema>;

export const StageStatusSchema = z.enum(['pending', 'running', 'completed', 'failed', 'skipped']);
export type StageStatus = z.infer<typeof StageStatusSchema>;

export const AssetStagesSchema = z.object({
  upload: StageStatusSchema.default('pending'),
  validation: StageStatusSchema.default('pending'),
  metadata: StageStatusSchema.default('pending'),
  thumbnail: StageStatusSchema.default('pending'),
  waveform: StageStatusSchema.default('pending'),
  proxy: StageStatusSchema.default('pending'),
});
export type AssetStages = z.infer<typeof AssetStagesSchema>;

// ==========================================
// Upload Constants & Validation Helpers
// ==========================================

export const ALLOWED_EXTENSIONS: Record<AssetType, string[]> = {
  video: ['.mp4', '.mov', '.webm'],
  audio: ['.mp3', '.wav'],
  image: ['.jpg', '.jpeg', '.png'],
};

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB default ceiling
export const DEFAULT_PART_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per multipart chunk
export const MIN_PART_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB (S3 minimum except last part)
export const MAX_UPLOAD_PARTS = 10000;
export const UPLOAD_SESSION_TTL_HOURS = 24;

export function inferAssetTypeFromMime(mimeType: string): AssetType | null {
  const normalized = mimeType.trim().toLowerCase();
  for (const [type, mimes] of Object.entries(ALLOWED_MIME_TYPES) as Array<[AssetType, string[]]>) {
    if (mimes.includes(normalized)) return type;
  }
  return null;
}

export function getSafeExtension(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '');
}

export function isAllowedMediaFile(filename: string, mimeType: string): {
  valid: boolean;
  assetType?: AssetType;
  extension?: string;
  reason?: string;
} {
  const normalizedMime = mimeType.trim().toLowerCase();
  const assetType = inferAssetTypeFromMime(normalizedMime);
  if (!assetType) {
    return {
      valid: false,
      reason: `Unsupported MIME type "${mimeType}". Allowed: MP4, MOV, WebM, MP3, WAV, JPEG, PNG.`,
    };
  }

  const ext = getSafeExtension(filename);
  const allowedExts = ALLOWED_EXTENSIONS[assetType];
  if (!ext || !allowedExts.includes(ext)) {
    return {
      valid: false,
      reason: `File extension "${ext || '(none)'}" does not match media type "${assetType}". Expected one of: ${allowedExts.join(', ')}.`,
    };
  }

  return { valid: true, assetType, extension: ext };
}

export function sanitizeDisplayFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? 'media';
  const cleaned = base.replace(/[^\w.\- ()]/g, '_').trim();
  return (cleaned || 'media').slice(0, 180);
}

// ==========================================
// Upload & Asset API Schemas
// ==========================================

export const InitiateUploadSchema = z.object({
  filename: z.string().trim().min(1, 'Filename is required').max(255),
  mimeType: z.string().trim().min(1, 'MIME type is required').max(120),
  fileSizeBytes: z
    .number()
    .int()
    .positive('File size must be greater than 0')
    .max(MAX_FILE_SIZE_BYTES, `File exceeds maximum size of ${MAX_FILE_SIZE_BYTES} bytes`),
  projectId: z.string().trim().optional().nullable(),
});
export type InitiateUploadInput = z.infer<typeof InitiateUploadSchema>;

export const PartUrlSchema = z.object({
  partNumber: z.number().int().min(1).max(MAX_UPLOAD_PARTS),
});
export type PartUrlInput = z.infer<typeof PartUrlSchema>;

export const CompleteUploadSchema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(MAX_UPLOAD_PARTS),
        etag: z.string().trim().min(1),
      }),
    )
    .min(1, 'At least one uploaded part is required'),
});
export type CompleteUploadInput = z.infer<typeof CompleteUploadSchema>;

export const AssetQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  type: AssetTypeSchema.optional(),
  status: AssetStateSchema.optional(),
  projectId: z.string().trim().optional(),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(['createdAt', 'originalFilename', 'fileSizeBytes', 'duration']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type AssetQueryInput = z.infer<typeof AssetQuerySchema>;

// ==========================================
// DTOs
// ==========================================

export interface AssetStreamInfo {
  index: number;
  codecType: 'video' | 'audio' | 'subtitle' | 'data' | 'other';
  codecName: string | null;
  width?: number | null;
  height?: number | null;
  frameRate?: number | null;
  sampleRate?: number | null;
  channels?: number | null;
  bitRate?: number | null;
}

export interface AssetMetadataDTO {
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
}

export interface AssetDTO {
  id: string;
  ownerId: string;
  projectId: string | null;
  type: AssetType;
  originalFilename: string;
  displayFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  processingState: AssetState;
  processingProgress: number;
  stages: AssetStages;
  metadata: AssetMetadataDTO;
  thumbnailUrl: string | null;
  contactSheetUrl: string | null;
  waveformUrl: string | null;
  hasProxy: boolean;
  processingError: string | null;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AssetStatusDTO {
  id: string;
  processingState: AssetState;
  processingProgress: number;
  stages: AssetStages;
  processingError: string | null;
  retryCount: number;
  updatedAt: string;
}

export interface InitiateUploadResponseDTO {
  uploadId: string;
  assetId: string;
  partSizeBytes: number;
  totalParts: number;
  expiresAt: string;
}

export interface PreviewUrlResponseDTO {
  url: string;
  kind: 'proxy' | 'original' | 'image';
  expiresInSeconds: number;
  mimeType: string;
  waveformUrl: string | null;
  thumbnailUrl: string | null;
  contactSheetUrl: string | null;
}

export const REDIS_ASSET_EVENTS_CHANNEL = 'cutcraft:asset-events';

export interface AssetRealtimeEventPayload {
  event:
    | 'asset:uploaded'
    | 'asset:processing'
    | 'asset:metadata-ready'
    | 'asset:proxy-progress'
    | 'asset:ready'
    | 'asset:failed'
    | 'asset:deleted';
  ownerId: string;
  projectId: string | null;
  assetId: string;
  processingState: AssetState;
  progress?: number;
  stages?: AssetStages;
  metadata?: AssetMetadataDTO;
  error?: string | null;
  timestamp: string;
}
