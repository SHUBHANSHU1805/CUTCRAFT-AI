import { Router } from 'express';
import { isDatabaseConnected } from '../lib/db.js';
import { env } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    success: true,
    data: {
      service: 'cutcraft-api',
      status: 'ok',
      timestamp: new Date().toISOString(),
      dependencies: {
        mongodb: isDatabaseConnected() ? 'connected' : 'disconnected',
        storageDriver: env.STORAGE_DRIVER,
        llmProvider: env.LLM_PROVIDER || 'not_configured',
        transcriptionProvider: env.TRANSCRIPTION_PROVIDER || 'not_configured',
        stockMediaProvider: env.STOCK_MEDIA_PROVIDER || 'not_configured',
      },
    },
  });
});
