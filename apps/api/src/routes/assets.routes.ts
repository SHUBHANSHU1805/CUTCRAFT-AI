import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  AssetQuerySchema,
  CompleteUploadSchema,
  DEFAULT_PART_SIZE_BYTES,
  InitiateUploadSchema,
  PartUrlSchema,
  UPLOAD_SESSION_TTL_HOURS,
  isAllowedMediaFile,
  sanitizeDisplayFilename,
  type AssetDTO,
  type AssetStatusDTO,
  type PreviewUrlResponseDTO,
} from '@cutcraft/shared';
import { AssetModel, ProjectModel, RenderJobModel, UploadSessionModel, type IAsset } from '../models/index.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import {
  abortMultipartUpload,
  assertKeyOwnership,
  buildOriginalStorageKey,
  completeMultipartUpload,
  deleteObjects,
  initiateMultipartUpload,
  listUploadedParts,
  signDownloadUrl,
  signMultipartPartUrl,
  verifyObjectExists,
} from '../lib/storage.js';
import { enqueueMediaIngestion } from '../lib/queues.js';
import { emitAssetEvent } from '../socket.js';
import { logger } from '../lib/logger.js';

export const assetsRouter = Router();
assetsRouter.use(requireAuth);

const uploadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

function assertValidObjectId(id: string, label = 'identifier'): void {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label}`);
  }
}

async function getOwnedAsset(assetId: string, ownerId: string): Promise<IAsset> {
  assertValidObjectId(assetId, 'assetId');
  const asset = await AssetModel.findOne({ _id: assetId, ownerId });
  if (!asset) {
    throw new AppError(404, 'ASSET_NOT_FOUND', 'Asset not found');
  }
  return asset;
}

async function toAssetDTO(asset: IAsset): Promise<AssetDTO> {
  const thumbKey = asset.thumbnailKeys?.[0] ?? null;
  const [thumbnailUrl, contactSheetUrl, waveformUrl] = await Promise.all([
    thumbKey ? signDownloadUrl(thumbKey).catch(() => null) : Promise.resolve(null),
    asset.contactSheetKey ? signDownloadUrl(asset.contactSheetKey).catch(() => null) : Promise.resolve(null),
    asset.waveformKey ? signDownloadUrl(asset.waveformKey).catch(() => null) : Promise.resolve(null),
  ]);

  return {
    id: asset._id.toString(),
    ownerId: asset.ownerId.toString(),
    projectId: asset.projectId ? asset.projectId.toString() : null,
    type: asset.type,
    originalFilename: asset.originalFilename,
    displayFilename: asset.displayFilename,
    mimeType: asset.mimeType,
    fileSizeBytes: asset.fileSizeBytes,
    processingState: asset.processingState,
    processingProgress: asset.processingProgress,
    stages: asset.stages,
    metadata: asset.metadata,
    thumbnailUrl,
    contactSheetUrl,
    waveformUrl,
    hasProxy: Boolean(asset.proxyKey),
    processingError: asset.processingError,
    retryCount: asset.retryCount,
    createdAt: asset.createdAt.toISOString(),
    updatedAt: asset.updatedAt.toISOString(),
  };
}

function toAssetStatusDTO(asset: IAsset): AssetStatusDTO {
  return {
    id: asset._id.toString(),
    processingState: asset.processingState,
    processingProgress: asset.processingProgress,
    stages: asset.stages,
    processingError: asset.processingError,
    retryCount: asset.retryCount,
    updatedAt: asset.updatedAt.toISOString(),
  };
}

// ==========================================
// 1. Initiate Multipart Upload
// ==========================================
assetsRouter.post('/upload/initiate', uploadRateLimiter, async (req, res, next) => {
  try {
    const input = InitiateUploadSchema.parse(req.body);
    if (input.fileSizeBytes > env.MAX_UPLOAD_SIZE_BYTES) {
      throw new AppError(413, 'FILE_TOO_LARGE', `File exceeds max upload size of ${env.MAX_UPLOAD_SIZE_BYTES} bytes`);
    }

    const validation = isAllowedMediaFile(input.filename, input.mimeType);
    if (!validation.valid || !validation.assetType || !validation.extension) {
      throw new AppError(400, 'UNSUPPORTED_MEDIA_TYPE', validation.reason || 'Unsupported media file');
    }

    let projectObjectId: mongoose.Types.ObjectId | null = null;
    if (input.projectId) {
      assertValidObjectId(input.projectId, 'projectId');
      const ownsProject = await ProjectModel.exists({ _id: input.projectId, ownerId: req.auth!.userId });
      if (!ownsProject) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Target project not found');
      }
      projectObjectId = new mongoose.Types.ObjectId(input.projectId);
    }

    const ownerId = req.auth!.userId;
    const assetObjectId = new mongoose.Types.ObjectId();
    const assetId = assetObjectId.toString();
    const displayFilename = sanitizeDisplayFilename(input.filename);
    const storageKey = buildOriginalStorageKey(ownerId, assetId, validation.extension);

    const partSizeBytes = Math.max(env.UPLOAD_PART_SIZE_BYTES, DEFAULT_PART_SIZE_BYTES);
    const totalParts = Math.max(1, Math.ceil(input.fileSizeBytes / partSizeBytes));
    const uploadId = `upl_${crypto.randomBytes(12).toString('hex')}`;
    const expiresAt = new Date(Date.now() + UPLOAD_SESSION_TTL_HOURS * 60 * 60 * 1000);

    const s3UploadId = await initiateMultipartUpload(storageKey, input.mimeType);

    await AssetModel.create({
      _id: assetObjectId,
      ownerId,
      projectId: projectObjectId,
      type: validation.assetType,
      originalFilename: displayFilename,
      displayFilename,
      mimeType: input.mimeType.toLowerCase(),
      fileSizeBytes: input.fileSizeBytes,
      storageKey,
      uploadId,
      processingStatus: 'uploading',
      processingState: 'UPLOADING',
      processingProgress: 0,
      stages: {
        upload: 'running',
        validation: 'pending',
        metadata: 'pending',
        thumbnail: 'pending',
        waveform: 'pending',
        proxy: 'pending',
      },
    });

    await UploadSessionModel.create({
      uploadId,
      s3UploadId,
      ownerId,
      projectId: projectObjectId,
      assetId: assetObjectId,
      storageKey,
      originalFilename: displayFilename,
      mimeType: input.mimeType.toLowerCase(),
      assetType: validation.assetType,
      fileSizeBytes: input.fileSizeBytes,
      partSizeBytes,
      totalParts,
      status: 'active',
      expiresAt,
    });

    res.status(201).json({
      success: true,
      data: {
        uploadId,
        assetId,
        partSizeBytes,
        totalParts,
        expiresAt: expiresAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 2. Sign Multipart Upload Part URL
// ==========================================
assetsRouter.post('/upload/:uploadId/part-url', uploadRateLimiter, async (req, res, next) => {
  try {
    const { partNumber } = PartUrlSchema.parse(req.body);
    const session = await UploadSessionModel.findOne({
      uploadId: req.params.uploadId,
      ownerId: req.auth!.userId,
    });
    if (!session) {
      throw new AppError(404, 'UPLOAD_SESSION_NOT_FOUND', 'Upload session not found');
    }
    if (session.status !== 'active' || session.expiresAt.getTime() < Date.now()) {
      throw new AppError(409, 'UPLOAD_SESSION_EXPIRED', 'Upload session is no longer active');
    }
    if (partNumber > session.totalParts) {
      throw new AppError(400, 'INVALID_PART_NUMBER', `Part number exceeds totalParts (${session.totalParts})`);
    }

    assertKeyOwnership(session.storageKey, req.auth!.userId);
    const url = await signMultipartPartUrl(session.storageKey, session.s3UploadId, partNumber);

    res.json({
      success: true,
      data: {
        uploadId: session.uploadId,
        partNumber,
        url,
        expiresInSeconds: env.S3_PRESIGN_EXPIRES_SECONDS,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 2b. List Already-Uploaded Parts (Resumable Recovery)
// ==========================================
assetsRouter.get('/upload/:uploadId/parts', async (req, res, next) => {
  try {
    const session = await UploadSessionModel.findOne({
      uploadId: req.params.uploadId,
      ownerId: req.auth!.userId,
    });
    if (!session) {
      throw new AppError(404, 'UPLOAD_SESSION_NOT_FOUND', 'Upload session not found');
    }
    if (session.status !== 'active' || session.expiresAt.getTime() < Date.now()) {
      throw new AppError(409, 'UPLOAD_SESSION_EXPIRED', 'Upload session is expired or no longer active');
    }

    assertKeyOwnership(session.storageKey, req.auth!.userId);
    const parts = await listUploadedParts(session.storageKey, session.s3UploadId);

    res.json({
      success: true,
      data: {
        uploadId: session.uploadId,
        assetId: session.assetId.toString(),
        partSizeBytes: session.partSizeBytes,
        totalParts: session.totalParts,
        expiresAt: session.expiresAt.toISOString(),
        parts,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 3. Complete Multipart Upload & Enqueue Ingestion
// ==========================================
assetsRouter.post('/upload/:uploadId/complete', async (req, res, next) => {
  try {
    const { parts } = CompleteUploadSchema.parse(req.body);
    const session = await UploadSessionModel.findOne({
      uploadId: req.params.uploadId,
      ownerId: req.auth!.userId,
    });
    if (!session) {
      throw new AppError(404, 'UPLOAD_SESSION_NOT_FOUND', 'Upload session not found');
    }
    if (session.status === 'completed') {
      const existing = await getOwnedAsset(session.assetId.toString(), req.auth!.userId);
      res.json({ success: true, data: await toAssetDTO(existing) });
      return;
    }
    if (session.status !== 'active') {
      throw new AppError(409, 'UPLOAD_SESSION_INVALID', `Cannot complete session in status "${session.status}"`);
    }

    assertKeyOwnership(session.storageKey, req.auth!.userId);
    await completeMultipartUpload(session.storageKey, session.s3UploadId, parts);

    const head = await verifyObjectExists(session.storageKey);
    if (!head.exists) {
      throw new AppError(500, 'OBJECT_VERIFICATION_FAILED', 'Uploaded object could not be verified in storage');
    }

    session.status = 'completed';
    await session.save();

    const asset = await getOwnedAsset(session.assetId.toString(), req.auth!.userId);
    if (typeof head.contentLength === 'number' && head.contentLength > 0) {
      asset.fileSizeBytes = head.contentLength;
    }
    asset.processingStatus = 'pending';
    asset.processingState = 'UPLOADED';
    asset.processingProgress = 10;
    asset.stages.upload = 'completed';
    await asset.save();

    emitAssetEvent({
      event: 'asset:uploaded',
      ownerId: asset.ownerId.toString(),
      projectId: asset.projectId ? asset.projectId.toString() : null,
      assetId: asset._id.toString(),
      processingState: asset.processingState,
      progress: asset.processingProgress,
      stages: asset.stages,
      timestamp: new Date().toISOString(),
    });

    try {
      const jobId = await enqueueMediaIngestion({
        assetId: asset._id.toString(),
        ownerId: asset.ownerId.toString(),
        projectId: asset.projectId ? asset.projectId.toString() : null,
        storageKey: asset.storageKey,
        mimeType: asset.mimeType,
        type: asset.type,
      });
      asset.lastJobId = jobId;
      await asset.save();
    } catch (err) {
      logger.error('Failed to enqueue media ingestion job', {
        assetId: asset._id.toString(),
        error: err instanceof Error ? err.message : String(err),
      });
      asset.processingStatus = 'failed';
      asset.processingState = 'FAILED';
      asset.processingError = 'Queue unavailable: failed to schedule background processing. You can retry later.';
      await asset.save();
      emitAssetEvent({
        event: 'asset:failed',
        ownerId: asset.ownerId.toString(),
        projectId: asset.projectId ? asset.projectId.toString() : null,
        assetId: asset._id.toString(),
        processingState: 'FAILED',
        error: asset.processingError,
        timestamp: new Date().toISOString(),
      });
    }

    res.json({ success: true, data: await toAssetDTO(asset) });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 4. Abort Multipart Upload
// ==========================================
assetsRouter.post('/upload/:uploadId/abort', async (req, res, next) => {
  try {
    const session = await UploadSessionModel.findOne({
      uploadId: req.params.uploadId,
      ownerId: req.auth!.userId,
    });
    if (!session) {
      throw new AppError(404, 'UPLOAD_SESSION_NOT_FOUND', 'Upload session not found');
    }
    if (session.status === 'active') {
      await abortMultipartUpload(session.storageKey, session.s3UploadId).catch((err) => {
        logger.warn('Failed to abort S3 multipart upload', {
          uploadId: session.uploadId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
      session.status = 'aborted';
      await session.save();
    }

    await AssetModel.findOneAndDelete({
      _id: session.assetId,
      ownerId: req.auth!.userId,
      processingState: 'UPLOADING',
    });

    res.json({ success: true, data: { aborted: true, uploadId: session.uploadId } });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 5. List Assets (Paginated, Filtered, Sorted)
// ==========================================
assetsRouter.get('/', async (req, res, next) => {
  try {
    const query = AssetQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = {
      ownerId: req.auth!.userId,
      processingState: { $ne: 'DELETING' },
    };

    if (query.type) filter.type = query.type;
    if (query.status) filter.processingState = query.status;
    if (query.projectId) {
      assertValidObjectId(query.projectId, 'projectId');
      filter.projectId = query.projectId;
    }
    if (query.search) {
      const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { originalFilename: { $regex: escaped, $options: 'i' } },
        { displayFilename: { $regex: escaped, $options: 'i' } },
      ];
    }

    const sortFieldMap: Record<string, string> = {
      createdAt: 'createdAt',
      originalFilename: 'originalFilename',
      fileSizeBytes: 'fileSizeBytes',
      duration: 'metadata.duration',
    };
    const sortDir = query.sortOrder === 'asc' ? 1 : -1;
    const sort: Record<string, 1 | -1> = { [sortFieldMap[query.sortBy]]: sortDir };

    const [assets, total] = await Promise.all([
      AssetModel.find(filter)
        .sort(sort)
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      AssetModel.countDocuments(filter),
    ]);

    const dtos = await Promise.all(assets.map(toAssetDTO));
    res.json({
      success: true,
      data: dtos,
      meta: { page: query.page, limit: query.limit, total },
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 6. Get Asset Details
// ==========================================
assetsRouter.get('/:assetId', async (req, res, next) => {
  try {
    const asset = await getOwnedAsset(req.params.assetId, req.auth!.userId);
    res.json({ success: true, data: await toAssetDTO(asset) });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 7. Get Asset Processing Status
// ==========================================
assetsRouter.get('/:assetId/status', async (req, res, next) => {
  try {
    const asset = await getOwnedAsset(req.params.assetId, req.auth!.userId);
    res.json({ success: true, data: toAssetStatusDTO(asset) });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 8. Get Short-Lived Presigned Preview URL
// ==========================================
assetsRouter.get('/:assetId/preview-url', async (req, res, next) => {
  try {
    const asset = await getOwnedAsset(req.params.assetId, req.auth!.userId);
    const preferOriginal = req.query.quality === 'original';
    const key =
      asset.type === 'image'
        ? asset.storageKey
        : !preferOriginal && asset.proxyKey
          ? asset.proxyKey
          : asset.storageKey;

    assertKeyOwnership(key, req.auth!.userId);
    const [url, waveformUrl, thumbnailUrl, contactSheetUrl] = await Promise.all([
      signDownloadUrl(key),
      asset.waveformKey ? signDownloadUrl(asset.waveformKey).catch(() => null) : Promise.resolve(null),
      asset.thumbnailKeys?.[0] ? signDownloadUrl(asset.thumbnailKeys[0]).catch(() => null) : Promise.resolve(null),
      asset.contactSheetKey ? signDownloadUrl(asset.contactSheetKey).catch(() => null) : Promise.resolve(null),
    ]);

    const payload: PreviewUrlResponseDTO = {
      url,
      kind: asset.type === 'image' ? 'image' : key === asset.proxyKey ? 'proxy' : 'original',
      expiresInSeconds: env.S3_PRESIGN_EXPIRES_SECONDS,
      mimeType: key === asset.proxyKey ? 'video/mp4' : asset.mimeType,
      waveformUrl,
      thumbnailUrl,
      contactSheetUrl,
    };

    res.json({ success: true, data: payload });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 9. Retry Failed Processing Job Safely
// ==========================================
assetsRouter.post('/:assetId/retry', async (req, res, next) => {
  try {
    const asset = await getOwnedAsset(req.params.assetId, req.auth!.userId);
    if (asset.processingState !== 'FAILED' && asset.processingState !== 'UPLOADED') {
      throw new AppError(409, 'RETRY_NOT_ALLOWED', `Cannot retry asset in state "${asset.processingState}"`);
    }

    const exists = await verifyObjectExists(asset.storageKey);
    if (!exists.exists) {
      throw new AppError(404, 'OBJECT_MISSING', 'Original media object is missing from storage');
    }

    asset.processingState = 'UPLOADED';
    asset.processingStatus = 'pending';
    asset.processingError = null;
    asset.retryCount += 1;
    asset.processingProgress = 10;
    asset.stages.validation = 'pending';
    asset.stages.metadata = 'pending';
    asset.stages.thumbnail = 'pending';
    asset.stages.waveform = 'pending';
    asset.stages.proxy = 'pending';
    await asset.save();

    const jobId = await enqueueMediaIngestion(
      {
        assetId: asset._id.toString(),
        ownerId: asset.ownerId.toString(),
        projectId: asset.projectId ? asset.projectId.toString() : null,
        storageKey: asset.storageKey,
        mimeType: asset.mimeType,
        type: asset.type,
      },
      `retry_${asset.retryCount}`,
    );
    asset.lastJobId = jobId;
    await asset.save();

    emitAssetEvent({
      event: 'asset:processing',
      ownerId: asset.ownerId.toString(),
      projectId: asset.projectId ? asset.projectId.toString() : null,
      assetId: asset._id.toString(),
      processingState: 'UPLOADED',
      progress: 10,
      stages: asset.stages,
      timestamp: new Date().toISOString(),
    });

    res.json({ success: true, data: await toAssetDTO(asset) });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 10. Delete Asset & Associated Objects
// ==========================================
assetsRouter.delete('/:assetId', async (req, res, next) => {
  try {
    const asset = await getOwnedAsset(req.params.assetId, req.auth!.userId);

    const activeRender = await RenderJobModel.exists({
      userId: req.auth!.userId,
      status: { $in: ['queued', 'processing'] },
      referencedAssetIds: asset._id.toString(),
    });
    if (activeRender) {
      throw new AppError(
        409,
        'ASSET_IN_USE_BY_RENDER',
        'This asset is currently used by an active render job. Cancel or wait for the render to finish before deleting.',
      );
    }

    asset.processingState = 'DELETING';
    await asset.save();

    const keysToDelete = [
      asset.storageKey,
      asset.proxyKey ?? '',
      asset.contactSheetKey ?? '',
      asset.waveformKey ?? '',
      ...(asset.thumbnailKeys ?? []),
    ].filter(Boolean);

    for (const key of keysToDelete) {
      assertKeyOwnership(key, req.auth!.userId);
    }

    await deleteObjects(keysToDelete);
    await UploadSessionModel.deleteMany({ assetId: asset._id });
    await asset.deleteOne();

    emitAssetEvent({
      event: 'asset:deleted',
      ownerId: asset.ownerId.toString(),
      projectId: asset.projectId ? asset.projectId.toString() : null,
      assetId: req.params.assetId,
      processingState: 'DELETING',
      timestamp: new Date().toISOString(),
    });

    res.json({ success: true, data: { deleted: true, id: req.params.assetId } });
  } catch (err) {
    next(err);
  }
});
