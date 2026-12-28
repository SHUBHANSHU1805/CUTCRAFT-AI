import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { Redis } from 'ioredis';
import {
  REDIS_ASSET_EVENTS_CHANNEL,
  REDIS_RENDER_EVENTS_CHANNEL,
  SocketEvents,
  type AssetRealtimeEventPayload,
  type RenderRealtimeEventPayload,
} from '@cutcraft/shared';
import { env } from './config/env.js';
import { verifyToken } from './middleware/auth.js';
import { ProjectModel } from './models/index.js';
import { logger } from './lib/logger.js';

let ioInstance: SocketIOServer | null = null;
let subscriberClient: Redis | null = null;

export function emitAssetEvent(payload: AssetRealtimeEventPayload): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${payload.ownerId}`).emit(payload.event, payload);
  if (payload.projectId) {
    ioInstance.to(`project:${payload.projectId}`).emit(payload.event, payload);
  }
}

export function emitProjectEvent(projectId: string, event: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`project:${projectId}`).emit(event, payload);
}

export function emitRenderEvent(payload: RenderRealtimeEventPayload): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${payload.ownerId}`).emit(payload.event, payload);
  ioInstance.to(`project:${payload.projectId}`).emit(payload.event, payload);
}

export function attachSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    },
  });
  ioInstance = io;

  io.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    try {
      const payload = verifyToken(token);
      socket.data.user = payload;
      next();
    } catch {
      next(new Error('INVALID_TOKEN'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.user?.userId as string | undefined;
    if (userId) {
      void socket.join(`user:${userId}`);
    }
    logger.debug('Socket connected', { socketId: socket.id, userId });

    socket.on(SocketEvents.JOIN_PROJECT, async (projectId: string, ack?: (ok: boolean) => void) => {
      try {
        const owned = await ProjectModel.exists({
          _id: projectId,
          ownerId: socket.data.user.userId,
        });
        if (!owned) {
          ack?.(false);
          return;
        }
        await socket.join(`project:${projectId}`);
        ack?.(true);
      } catch {
        ack?.(false);
      }
    });

    socket.on(SocketEvents.LEAVE_PROJECT, async (projectId: string) => {
      await socket.leave(`project:${projectId}`);
    });
  });

  // Subscribe to worker-emitted asset events over Redis Pub/Sub
  try {
    subscriberClient = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    subscriberClient.on('error', (err) => {
      logger.warn('Redis socket subscriber error', { error: err.message });
    });
    subscriberClient.subscribe(REDIS_ASSET_EVENTS_CHANNEL, REDIS_RENDER_EVENTS_CHANNEL, (err) => {
      if (err) {
        logger.warn('Failed to subscribe to Redis event channels', { error: err.message });
      }
    });
    subscriberClient.on('message', (channel, message) => {
      try {
        if (channel === REDIS_RENDER_EVENTS_CHANNEL) {
          const event = JSON.parse(message) as RenderRealtimeEventPayload;
          emitRenderEvent(event);
        } else {
          const event = JSON.parse(message) as AssetRealtimeEventPayload;
          emitAssetEvent(event);
        }
      } catch (err) {
        logger.warn('Invalid event payload from Redis', {
          channel,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  } catch (err) {
    logger.warn('Redis pub/sub bridge unavailable', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return io;
}

export async function closeSocketBridge(): Promise<void> {
  await subscriberClient?.quit().catch(() => undefined);
  subscriberClient = null;
}
