import { Request, Response } from 'express';
import { Notification } from '../models/Notification.js';

function getScopeFilter(req: Request): Record<string, unknown> {
  const user = req.user!;
  if (user.role === 'buyer' || user.role === 'manager') {
    return { recipientRole: user.role };
  }
  return { recipientSupplierId: user.supplierId };
}

// GET /api/notifications
export async function listNotifications(req: Request, res: Response): Promise<void> {
  try {
    const filter = getScopeFilter(req);
    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(20),
      Notification.countDocuments({ ...filter, read: false }),
    ]);

    res.json({ notifications, unreadCount });
  } catch (err) {
    console.error('listNotifications error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/notifications/read-all
export async function markAllRead(req: Request, res: Response): Promise<void> {
  try {
    const filter = getScopeFilter(req);
    await Notification.updateMany({ ...filter, read: false }, { $set: { read: true } });
    res.json({ ok: true });
  } catch (err) {
    console.error('markAllRead error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
