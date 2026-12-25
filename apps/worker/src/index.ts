import dotenv from 'dotenv';
import { QueueName, type QueueNameType } from '@cutcraft/shared';

dotenv.config({ path: '../../.env' });
dotenv.config();

const REGISTERED_QUEUES: QueueNameType[] = [
  QueueName.MEDIA_INGESTION,
  QueueName.PROXY_GENERATION,
  QueueName.TRANSCRIPTION,
  QueueName.SCENE_ANALYSIS,
  QueueName.AI_ANALYSIS,
  QueueName.VIDEO_RENDERING,
];

console.log(
  JSON.stringify({
    ts: new Date().toISOString(),
    level: 'info',
    service: 'cutcraft-worker',
    msg: 'Worker scaffold initialized. Phase 2+ will attach BullMQ processors.',
    queues: REGISTERED_QUEUES,
    redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  }),
);
