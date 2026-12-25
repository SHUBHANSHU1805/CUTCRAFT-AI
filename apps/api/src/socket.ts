import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { SocketEvents } from '@cutcraft/shared';
import { env } from './config/env.js';
import { verifyToken } from './middleware/auth.js';
import { ProjectModel } from './models/index.js';
import { logger } from './lib/logger.js';

export function attachSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    },
  });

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
    logger.debug('Socket connected', { socketId: socket.id, userId: socket.data.user?.userId });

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

  return io;
}
