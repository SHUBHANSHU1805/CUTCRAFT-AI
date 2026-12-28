import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { QueueName } from '@cutcraft/shared';
import { env } from '../config/env.js';
import { logger } from './logger.js';

let connection: Redis | null = null;
let mediaIngestionQueue: Queue | null = null;
let proxyGenerationQueue: Queue | null = null;
let videoRenderingQueue: Queue | null = null;

function getRedisConnection(): Redis {
  if (!connection) {
    connection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: false,
    });
    connection.on('error', (err) => {
      logger.warn('Redis queue connection error', { error: err.message });
    });
  }
  return connection;
}

export function getMediaIngestionQueue(): Queue {
  if (!mediaIngestionQueue) {
    mediaIngestionQueue = new Queue(QueueName.MEDIA_INGESTION, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
  }
  return mediaIngestionQueue;
}

export function getProxyGenerationQueue(): Queue {
  if (!proxyGenerationQueue) {
    proxyGenerationQueue = new Queue(QueueName.PROXY_GENERATION, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
  }
  return proxyGenerationQueue;
}

export interface MediaJobPayload {
  assetId: string;
  ownerId: string;
  projectId: string | null;
  storageKey: string;
  mimeType: string;
  type: 'video' | 'audio' | 'image';
}

export async function enqueueMediaIngestion(payload: MediaJobPayload, jobSuffix?: string): Promise<string> {
  const queue = getMediaIngestionQueue();
  const jobId = jobSuffix ? `ingest:${payload.assetId}:${jobSuffix}` : `ingest:${payload.assetId}`;
  const job = await queue.add('ingest-media', payload, { jobId });
  return job.id ?? jobId;
}

export function getVideoRenderingQueue(): Queue {
  if (!videoRenderingQueue) {
    videoRenderingQueue = new Queue(QueueName.VIDEO_RENDERING, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
  }
  return videoRenderingQueue;
}

export interface VideoRenderJobPayload {
  jobId: string;
  projectId: string;
  sequenceId: string;
  ownerId: string;
  settings: {
    format: 'mp4';
    codec: 'h264';
    resolution: '720p' | '1080p';
    frameRate: number;
  };
}

export async function enqueueVideoRender(payload: VideoRenderJobPayload): Promise<string> {
  const queue = getVideoRenderingQueue();
  const bullId = `render:${payload.jobId}`;
  const job = await queue.add('render-video', payload, { jobId: bullId });
  return job.id ?? bullId;
}

export async function closeQueues(): Promise<void> {
  await Promise.all([
    mediaIngestionQueue?.close(),
    proxyGenerationQueue?.close(),
    videoRenderingQueue?.close(),
    connection?.quit().catch(() => undefined),
  ]);
  mediaIngestionQueue = null;
  proxyGenerationQueue = null;
  videoRenderingQueue = null;
  connection = null;
}
