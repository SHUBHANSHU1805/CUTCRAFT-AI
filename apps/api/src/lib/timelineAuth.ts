import mongoose from 'mongoose';
import type { AssetType, SequenceState, TrackType } from '@cutcraft/shared';
import { AssetModel } from '../models/index.js';
import { AppError } from './errors.js';

const TRACK_ASSET_COMPATIBILITY: Record<TrackType, AssetType[]> = {
  video: ['video', 'image'],
  overlay: ['video', 'image'],
  image: ['image'],
  audio: ['audio', 'video'],
  caption: [],
};

const SOURCE_DURATION_TOLERANCE_SEC = 0.25;

export interface AuthorizedAssetSummary {
  id: string;
  ownerId: string;
  type: AssetType;
  storageKey: string;
  duration: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
}

/**
 * Pure compatibility & duration validator (independently unit-testable).
 */
export function validateClipAssetCompatibility(params: {
  clipId: string;
  trackType: TrackType;
  assetType: AssetType;
  sourceStart: number;
  sourceEnd: number;
  assetDuration: number | null;
}): void {
  const { clipId, trackType, assetType, sourceStart, sourceEnd, assetDuration } = params;
  const allowed = TRACK_ASSET_COMPATIBILITY[trackType] ?? [];
  if (allowed.length > 0 && !allowed.includes(assetType)) {
    throw new AppError(
      400,
      'INCOMPATIBLE_MEDIA_TYPE',
      `Clip "${clipId}" references a "${assetType}" asset on a "${trackType}" track (allowed: ${allowed.join(', ')}).`,
    );
  }
  if (assetType !== 'image' && assetDuration !== null && Number.isFinite(assetDuration)) {
    if (sourceStart > assetDuration + SOURCE_DURATION_TOLERANCE_SEC) {
      throw new AppError(
        400,
        'SOURCE_RANGE_OUT_OF_BOUNDS',
        `Clip "${clipId}" sourceStart (${sourceStart}s) exceeds asset duration (${assetDuration}s).`,
      );
    }
    if (sourceEnd > assetDuration + SOURCE_DURATION_TOLERANCE_SEC) {
      throw new AppError(
        400,
        'SOURCE_RANGE_OUT_OF_BOUNDS',
        `Clip "${clipId}" sourceEnd (${sourceEnd}s) exceeds asset duration (${assetDuration}s).`,
      );
    }
  }
}

/**
 * Centralized timeline asset authorization service.
 * Ensures every clip's assetId exists, belongs to ownerId, is usable, matches
 * its track type, and keeps source timestamps within the asset's actual duration.
 */
export async function authorizeTimelineAssets(
  sequence: SequenceState,
  ownerId: string,
): Promise<Map<string, AuthorizedAssetSummary>> {
  const trackMap = new Map(sequence.tracks.map((t) => [t.id, t]));
  const assetIds = Array.from(
    new Set(sequence.clips.map((c) => c.assetId).filter((id): id is string => Boolean(id))),
  );

  const authorized = new Map<string, AuthorizedAssetSummary>();
  if (assetIds.length === 0) return authorized;

  for (const id of assetIds) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ASSET_REFERENCE', `Invalid asset ID "${id}" in timeline.`);
    }
  }

  const assets = await AssetModel.find({
    _id: { $in: assetIds },
    ownerId,
    processingState: { $ne: 'DELETING' },
  }).lean();

  const foundMap = new Map(assets.map((a) => [a._id.toString(), a]));

  for (const id of assetIds) {
    const asset = foundMap.get(id);
    if (!asset) {
      throw new AppError(
        403,
        'ASSET_NOT_AUTHORIZED',
        `Asset "${id}" does not exist or does not belong to the authenticated user.`,
      );
    }
    if (asset.processingState === 'FAILED' || asset.processingState === 'UPLOADING') {
      throw new AppError(
        409,
        'ASSET_NOT_READY',
        `Asset "${id}" is in state "${asset.processingState}" and cannot be used in a timeline.`,
      );
    }
    authorized.set(id, {
      id,
      ownerId: asset.ownerId.toString(),
      type: asset.type,
      storageKey: asset.storageKey,
      duration: asset.metadata?.duration ?? null,
      hasVideo: Boolean(asset.metadata?.hasVideo) || asset.type === 'image',
      hasAudio: Boolean(asset.metadata?.hasAudio) || asset.type === 'audio',
    });
  }

  for (const clip of sequence.clips) {
    if (!clip.assetId) continue;
    const track = trackMap.get(clip.trackId);
    if (!track) {
      throw new AppError(400, 'TRACK_NOT_FOUND', `Clip "${clip.id}" references missing track "${clip.trackId}".`);
    }
    const asset = authorized.get(clip.assetId)!;
    validateClipAssetCompatibility({
      clipId: clip.id,
      trackType: track.type,
      assetType: asset.type,
      sourceStart: clip.sourceStart,
      sourceEnd: clip.sourceEnd,
      assetDuration: asset.duration,
    });
  }

  return authorized;
}
