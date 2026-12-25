import http from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './lib/db.js';
import { logger } from './lib/logger.js';
import { attachSocketServer, closeSocketBridge } from './socket.js';
import { ensurePrivateBucket } from './lib/storage.js';
import { closeQueues } from './lib/queues.js';

async function bootstrap(): Promise<void> {
  const app = createApp();
  const server = http.createServer(app);
  attachSocketServer(server);

  try {
    await connectDatabase();
  } catch (err) {
    logger.warn('Starting API without active MongoDB connection (run `npm run infra:up` for local DB)', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    await ensurePrivateBucket();
  } catch (err) {
    logger.warn('Starting API without active MinIO/S3 connection (run `npm run infra:up` for local storage)', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  server.listen(env.API_PORT, env.API_HOST, () => {
    logger.info('CUTCRAFT AI API listening', {
      url: `http://${env.API_HOST}:${env.API_PORT}/api/v1`,
      env: env.NODE_ENV,
    });
  });

  const shutdown = async () => {
    logger.info('Shutting down API server');
    server.close();
    await Promise.all([closeSocketBridge(), closeQueues(), disconnectDatabase()]);
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  logger.error('Failed to bootstrap API', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
