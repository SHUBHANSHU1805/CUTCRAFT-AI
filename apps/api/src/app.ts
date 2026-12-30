import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { healthRouter } from './routes/health.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { projectsRouter } from './routes/projects.routes.js';
import { assetsRouter } from './routes/assets.routes.js';
import { operationsRouter, timelineRouter } from './routes/timeline.routes.js';
import { projectRenderRouter, renderRouter } from './routes/render.routes.js';
import { aiRouter } from './routes/ai.routes.js';
import { transcriptsRouter } from './routes/transcripts.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

export function createApp(): express.Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 240,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/projects/:id/timeline', timelineRouter);
  app.use('/api/v1/projects/:id/operations', operationsRouter);
  app.use('/api/v1/projects/:id/render', projectRenderRouter);
  app.use('/api/v1/projects/:id/ai', aiRouter);
  app.use('/api/v1/render', renderRouter);
  app.use('/api/v1/projects', projectsRouter);
  app.use('/api/v1/assets/:id/transcript', transcriptsRouter);
  app.use('/api/v1/assets', assetsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
