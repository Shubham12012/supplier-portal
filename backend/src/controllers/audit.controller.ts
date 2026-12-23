import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';

// GET /api/audit-logs  (manager only)
export async function listAuditLogs(req: Request, res: Response): Promise<void> {
  try {
    const filter: Record<string, unknown> = {};

    if (typeof req.query.entityType === 'string') {
      filter.entityType = req.query.entityType;
    }

    if (typeof req.query.entityId === 'string') {
      if (!Types.ObjectId.isValid(req.query.entityId)) {
        res.status(400).json({ error: 'Invalid entityId' });
        return;
      }
      filter.entityId = req.query.entityId;
    }

    const logs = await AuditLog.find(filter)
      .sort({ timestamp: -1 })
      .limit(100);

    res.json({ logs });
  } catch (err) {
    console.error('listAuditLogs error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
