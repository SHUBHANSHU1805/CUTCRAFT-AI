import { Redis } from 'ioredis';
import {
  REDIS_ASSET_EVENTS_CHANNEL,
  REDIS_RENDER_EVENTS_CHANNEL,
  type AssetRealtimeEventPayload,
  type RenderRealtimeEventPayload,
} from '@cutcraft/shared';

let publisher: Redis | null = null;

function getPublisher(): Redis {
  if (!publisher) {
    publisher = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: null,
    });
  }
  return publisher;
}

export async function publishAssetEvent(event: AssetRealtimeEventPayload): Promise<void> {
  try {
    await getPublisher().publish(REDIS_ASSET_EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'warn',
        service: 'cutcraft-worker',
        msg: 'Failed to publish asset event to Redis',
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

export async function publishRenderEvent(event: RenderRealtimeEventPayload): Promise<void> {
  try {
    await getPublisher().publish(REDIS_RENDER_EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'warn',
        service: 'cutcraft-worker',
        msg: 'Failed to publish render event to Redis',
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

export async function closeEventPublisher(): Promise<void> {
  await publisher?.quit().catch(() => undefined);
  publisher = null;
}
