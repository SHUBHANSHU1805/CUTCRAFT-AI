import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { Redis } from 'ioredis';
import { Queue, Worker } from 'bullmq';
import { QueueName, REDIS_RENDER_CANCEL_CHANNEL, type RenderCancelSignalPayload } from '@cutcraft/shared';
import { createMediaIngestionProcessor } from './processors/mediaIngestion.js';
import { processProxyGeneration } from './processors/proxyGeneration.js';
import { cancelActiveRender, processVideoRendering } from './processors/videoRendering.js';
import { closeEventPublisher } from './lib/events.js';

dotenv.config({ path: '../../.env' });
dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/cutcraft_ai';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const INGEST_CONCURRENCY = Number(process.env.INGEST_CONCURRENCY || 2);
const PROXY_CONCURRENCY = Number(process.env.PROXY_CONCURRENCY || 1);
const RENDER_CONCURRENCY = Number(process.env.RENDER_CONCURRENCY || 1);

function log(level: 'info' | 'warn' | 'error', msg: string, meta?: Record<string, unknown>) {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      level,
      service: 'cutcraft-worker',
      msg,
      ...(meta ?? {}),
    }),
  );
}

async function bootstrap() {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  log('info', 'Worker connected to MongoDB');

  const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
  connection.on('error', (err) => log('warn', 'Redis error', { error: err.message }));

  const cancelSubscriber = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
  cancelSubscriber.on('error', (err) => log('warn', 'Redis cancel subscriber error', { error: err.message }));
  await cancelSubscriber.subscribe(REDIS_RENDER_CANCEL_CHANNEL);
  cancelSubscriber.on('message', (_channel, message) => {
    try {
      const payload = JSON.parse(message) as RenderCancelSignalPayload;
      const killed = cancelActiveRender(payload.jobId);
      log('info', 'Received render cancel signal', { jobId: payload.jobId, killed });
    } catch {
      // Ignore malformed signal
    }
  });

  const proxyQueue = new Queue(QueueName.PROXY_GENERATION, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    },
  });

  const ingestionWorker = new Worker(
    QueueName.MEDIA_INGESTION,
    createMediaIngestionProcessor(proxyQueue),
    { connection, concurrency: INGEST_CONCURRENCY },
  );

  const proxyWorker = new Worker(
    QueueName.PROXY_GENERATION,
    processProxyGeneration,
    { connection, concurrency: PROXY_CONCURRENCY },
  );

  const renderWorker = new Worker(
    QueueName.VIDEO_RENDERING,
    processVideoRendering,
    { connection, concurrency: RENDER_CONCURRENCY },
  );

  ingestionWorker.on('completed', (job) => log('info', 'MEDIA_INGESTION completed', { jobId: job.id }));
  ingestionWorker.on('failed', (job, err) =>
    log('error', 'MEDIA_INGESTION failed', { jobId: job?.id, error: err.message }),
  );

  proxyWorker.on('completed', (job) => log('info', 'PROXY_GENERATION completed', { jobId: job.id }));
  proxyWorker.on('failed', (job, err) =>
    log('error', 'PROXY_GENERATION failed', { jobId: job?.id, error: err.message }),
  );

  renderWorker.on('completed', (job) => log('info', 'VIDEO_RENDERING completed', { jobId: job.id }));
  renderWorker.on('failed', (job, err) =>
    log('error', 'VIDEO_RENDERING failed', { jobId: job?.id, error: err.message }),
  );

  log('info', 'BullMQ workers started', {
    queues: [QueueName.MEDIA_INGESTION, QueueName.PROXY_GENERATION, QueueName.VIDEO_RENDERING],
    ingestConcurrency: INGEST_CONCURRENCY,
    proxyConcurrency: PROXY_CONCURRENCY,
    renderConcurrency: RENDER_CONCURRENCY,
  });

  const shutdown = async () => {
    log('info', 'Shutting down workers');
    await Promise.all([
      ingestionWorker.close(),
      proxyWorker.close(),
      renderWorker.close(),
      proxyQueue.close(),
      closeEventPublisher(),
      cancelSubscriber.quit().catch(() => undefined),
      connection.quit().catch(() => undefined),
      mongoose.disconnect(),
    ]);
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  log('error', 'Worker bootstrap failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
