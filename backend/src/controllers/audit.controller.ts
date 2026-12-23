import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';

// GET /api/audit-logs?entityType=&entityId=&page=1&limit=15  (manager only)
export async function listAuditLogs(req: Request, res: Response): Promise<void> {
  try {
    const filter: Record<string, unknown> = {};

    if (typeof req.query.entityType === 'string' && req.query.entityType.trim()) {
      filter.entityType = req.query.entityType.trim();
    }

    if (typeof req.query.entityId === 'string' && req.query.entityId.trim()) {
      if (!Types.ObjectId.isValid(req.query.entityId)) {
        res.status(400).json({ error: 'Invalid entityId' });
        return;
      }
      filter.entityId = req.query.entityId;
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
    const skip = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actorId', 'name email role')
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit),
      AuditLog.countDocuments(filter),
    ]);

    res.json({ logs, total, page, limit });
  } catch (err) {
    console.error('listAuditLogs error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
