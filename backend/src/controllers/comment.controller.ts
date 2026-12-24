import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { Comment } from '../models/Comment.js';
import { Rfq } from '../models/Rfq.js';

// GET /api/rfqs/:rfqId/comments
// - supplier: strictly returns ONLY its own thread (ignores ?supplierId= in URL!)
// - buyer/manager: sees all threads (optionally filtered by ?supplierId=)
export async function listComments(req: Request, res: Response): Promise<void> {
  try {
    const rfqId = req.params.rfqId;
    if (!Types.ObjectId.isValid(rfqId)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const rfq = await Rfq.findById(rfqId);
    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    const user = req.user!;
    const filter: Record<string, unknown> = { rfqId };

    if (user.role === 'supplier') {
      const invited = rfq.bidList.some((id) => id.toString() === user.supplierId);
      if (!invited) {
        res.status(403).json({ error: 'Forbidden: you are not invited to this RFQ' });
        return;
      }
      // Server-side isolation: never trust supplierId from query string.
      filter.supplierId = user.supplierId;
    } else if (typeof req.query.supplierId === 'string' && req.query.supplierId.trim()) {
      if (!Types.ObjectId.isValid(req.query.supplierId)) {
        res.status(400).json({ error: 'Invalid supplierId' });
        return;
      }
      filter.supplierId = req.query.supplierId;
    }

    const comments = await Comment.find(filter)
      .populate('authorId', 'name role')
      .populate('supplierId', 'name')
      .sort({ createdAt: 1 });

    res.json({ comments });
  } catch (err) {
    console.error('listComments error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/rfqs/:rfqId/comments
// - supplier: always writes into its own thread (ignores any supplierId in body!)
// - buyer/manager: must specify an invited supplierId so each thread stays private.
export async function createComment(req: Request, res: Response): Promise<void> {
  try {
    const rfqId = req.params.rfqId;
    if (!Types.ObjectId.isValid(rfqId)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const rfq = await Rfq.findById(rfqId);
    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    const {
      body,
      position,
      supplierId: bodySupplierId,
      parentCommentId,
    } = req.body as {
      body?: string;
      position?: { x?: number; y?: number; z?: number };
      supplierId?: string;
      parentCommentId?: string;
    };

    const text = String(body ?? '').trim();
    if (!text) {
      res.status(400).json({ error: 'Comment text is required' });
      return;
    }

    const user = req.user!;
    let targetSupplierId: string;

    if (user.role === 'supplier') {
      if (!user.supplierId) {
        res.status(403).json({ error: 'Supplier account missing supplierId' });
        return;
      }
      const invited = rfq.bidList.some((id) => id.toString() === user.supplierId);
      if (!invited) {
        res.status(403).json({ error: 'Forbidden: you are not invited to this RFQ' });
        return;
      }
      // Server-side isolation: force supplier's own thread.
      targetSupplierId = user.supplierId;
    } else {
      if (!bodySupplierId || !Types.ObjectId.isValid(bodySupplierId)) {
        res.status(400).json({ error: 'Select a supplier thread to comment in' });
        return;
      }
      const invited = rfq.bidList.some((id) => id.toString() === bodySupplierId);
      if (!invited) {
        res.status(400).json({ error: 'Supplier is not in this RFQ bid list' });
        return;
      }
      targetSupplierId = bodySupplierId;
    }

    let resolvedPosition: { x: number; y: number; z: number };
    let validParentId: Types.ObjectId | undefined;

    if (parentCommentId) {
      if (!Types.ObjectId.isValid(parentCommentId)) {
        res.status(400).json({ error: 'Invalid parentCommentId' });
        return;
      }
      // Enforce same RFQ AND same supplier thread so a reply can never cross threads.
      const parent = await Comment.findOne({
        _id: parentCommentId,
        rfqId: rfq._id,
        supplierId: targetSupplierId,
      });
      if (!parent) {
        res.status(404).json({ error: 'Parent comment not found in this thread' });
        return;
      }
      validParentId = parent._id;
      resolvedPosition = {
        x: parent.position.x,
        y: parent.position.y,
        z: parent.position.z,
      };
    } else {
      if (
        !position ||
        !Number.isFinite(Number(position.x)) ||
        !Number.isFinite(Number(position.y)) ||
        !Number.isFinite(Number(position.z))
      ) {
        res.status(400).json({ error: 'Valid 3D pin position { x, y, z } is required' });
        return;
      }
      resolvedPosition = {
        x: Number(position.x),
        y: Number(position.y),
        z: Number(position.z),
      };
    }

    const comment = await Comment.create({
      rfqId: rfq._id,
      supplierId: new Types.ObjectId(targetSupplierId),
      parentCommentId: validParentId,
      authorId: new Types.ObjectId(user.userId),
      authorRole: user.role,
      body: text,
      position: resolvedPosition,
    });

    const populated = await Comment.findById(comment._id)
      .populate('authorId', 'name role')
      .populate('supplierId', 'name');

    res.status(201).json({ comment: populated });
  } catch (err) {
    console.error('createComment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
