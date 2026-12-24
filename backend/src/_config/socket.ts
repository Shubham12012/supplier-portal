import type { Server as HttpServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { Types } from 'mongoose';
import { AuthUser } from '../_middlewares/auth.middleware.js';
import { Notification } from '../models/Notification.js';

let io: Server | null = null;

/**
 * Attach Socket.IO to the existing Express HTTP server.
 * Each socket verifies the JWT on handshake and joins ONLY its own room:
 * - buyer    -> 'role:buyer'
 * - manager  -> 'role:manager'
 * - supplier -> 'supplier:<supplierId>'
 */
export function initSocket(server: HttpServer): Server {
  io = new Server(server, {
    cors: { origin: true, credentials: true },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication required'));
    }

    try {
      const jwtSecret = process.env.JWT_SECRET || 'dev-local-secret-change-me';
      const decoded = jwt.verify(token, jwtSecret) as AuthUser;
      socket.data.user = decoded;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as AuthUser;
    if (user.role === 'buyer' || user.role === 'manager') {
      socket.join(`role:${user.role}`);
    } else if (user.role === 'supplier' && user.supplierId) {
      socket.join(`supplier:${user.supplierId}`);
    }
  });

  return io;
}

interface NotificationPayload {
  title: string;
  message: string;
  link?: string;
}

/** Save & push a live notification to an internal role ('buyer' or 'manager'). */
export async function notifyRole(
  role: 'buyer' | 'manager',
  payload: NotificationPayload,
): Promise<void> {
  try {
    const doc = await Notification.create({
      recipientRole: role,
      title: payload.title,
      message: payload.message,
      link: payload.link,
    });
    io?.to(`role:${role}`).emit('notification:new', doc);
  } catch (err) {
    console.error('notifyRole error:', err);
  }
}

/** Save & push a live notification strictly to ONE supplier company. */
export async function notifySupplier(
  supplierId: string | Types.ObjectId,
  payload: NotificationPayload,
): Promise<void> {
  try {
    const sid = supplierId.toString();
    const doc = await Notification.create({
      recipientSupplierId: new Types.ObjectId(sid),
      title: payload.title,
      message: payload.message,
      link: payload.link,
    });
    io?.to(`supplier:${sid}`).emit('notification:new', doc);
  } catch (err) {
    console.error('notifySupplier error:', err);
  }
}

/** Tell the buyer/manager and the owning supplier to refresh quote UI live (no reload). */
export function emitQuoteUpdated(rfqId: string, supplierId: string): void {
  const payload = { rfqId };
  io?.to('role:buyer').to('role:manager').emit('quote:updated', payload);
  io?.to(`supplier:${supplierId}`).emit('quote:updated', payload);
}
