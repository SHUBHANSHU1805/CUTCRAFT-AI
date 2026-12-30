import mongoose from 'mongoose';
import { Router } from 'express';
import { AssetModel, TranscriptModel } from '../models/index.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';

export const transcriptsRouter = Router({ mergeParams: true });
transcriptsRouter.use(requireAuth);

function paramId(req: { params: Record<string, string | undefined> }, key = 'id'): string {
  return req.params[key] ?? '';
}

// GET /api/v1/assets/:id/transcript
transcriptsRouter.get('/', async (req, res, next) => {
  try {
    const assetId = paramId(req);
    if (!mongoose.isValidObjectId(assetId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid asset identifier');
    }
    const asset = await AssetModel.findOne({ _id: assetId, ownerId: req.auth!.userId }).lean();
    if (!asset) {
      throw new AppError(404, 'ASSET_NOT_FOUND', 'Asset not found');
    }
    const transcript = await TranscriptModel.findOne({ assetId: asset._id }).lean();
    res.json({
      success: true,
      data: transcript
        ? {
            id: transcript._id.toString(),
            assetId: transcript.assetId.toString(),
            language: transcript.language,
            provider: transcript.provider,
            status: transcript.status,
            segments: transcript.segments,
            error: transcript.error,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/assets/:id/transcript/generate
transcriptsRouter.post('/generate', async (req, _res, next) => {
  try {
    const assetId = paramId(req);
    if (!mongoose.isValidObjectId(assetId)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid asset identifier');
    }
    const asset = await AssetModel.findOne({ _id: assetId, ownerId: req.auth!.userId }).lean();
    if (!asset) {
      throw new AppError(404, 'ASSET_NOT_FOUND', 'Asset not found');
    }

    if (!env.TRANSCRIPTION_PROVIDER && !env.OPENAI_API_KEY) {
      throw new AppError(
        503,
        'PROVIDER_NOT_CONFIGURED',
        'No transcription provider is configured. Set TRANSCRIPTION_PROVIDER and OPENAI_API_KEY in .env to enable automatic transcription.',
      );
    }

    throw new AppError(
      501,
      'TRANSCRIPTION_WORKER_PENDING',
      'Transcription provider credentials detected. Background transcription worker execution is queued for the next milestone.',
    );
  } catch (err) {
    next(err);
  }
});
