import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { now } from '../_config/clock.js';
import { notifyRole, notifySupplier } from '../_config/socket.js';
import { AuditLog } from '../models/AuditLog.js';
import { Part } from '../models/Part.js';
import { Rfq } from '../models/Rfq.js';
import { Supplier, SupplierState } from '../models/Supplier.js';

// Bid-list rule: only Approved or Active suppliers may be invited to an RFQ.
export const ELIGIBLE_BID_LIST_STATES: SupplierState[] = ['Approved', 'Active'];

export function isEligibleForBidList(state: SupplierState): boolean {
  return ELIGIBLE_BID_LIST_STATES.includes(state);
}

// Validate a list of supplier IDs and return either clean IDs or an error message.
async function validateBidList(supplierIds: string[]): Promise<{
  validIds?: string[];
  error?: string;
}> {
  const uniqueIds = [...new Set(supplierIds)];

  for (const id of uniqueIds) {
    if (!Types.ObjectId.isValid(id)) {
      return { error: `Invalid supplier ID: ${id}` };
    }
  }

  const suppliers = await Supplier.find({ _id: { $in: uniqueIds } });
  if (suppliers.length !== uniqueIds.length) {
    return { error: 'One or more suppliers in the bid list do not exist' };
  }

  for (const supplier of suppliers) {
    if (!isEligibleForBidList(supplier.state)) {
      return {
        error: `Supplier '${supplier.name}' is '${supplier.state}'. Only Approved or Active suppliers can be added to a bid list.`,
      };
    }
  }

  return { validIds: uniqueIds };
}

// Hide competitor suppliers when returning an RFQ to a supplier user.
function sanitizeForSupplier(rfqDoc: Record<string, unknown>, supplierId: string) {
  const bidList = Array.isArray(rfqDoc.bidList) ? rfqDoc.bidList : [];
  const onlySelf = bidList.filter((item) => {
    const id =
      typeof item === 'object' && item !== null && '_id' in item
        ? String((item as { _id: unknown })._id)
        : String(item);
    return id === supplierId;
  });

  return { ...rfqDoc, bidList: onlySelf };
}

// GET /api/rfqs?page=1&limit=10
export async function listRfqs(req: Request, res: Response): Promise<void> {
  try {
    const user = req.user!;
    const filter =
      user.role === 'supplier'
        ? {
            bidList: new Types.ObjectId(user.supplierId),
            status: { $in: ['sent', 'closed'] },
          }
        : {};

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const [rfqs, total, statusCounts] = await Promise.all([
      Rfq.find(filter)
        .populate('partId', 'partNumber name description modelUrl')
        .populate('bidList', 'name country state code')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Rfq.countDocuments(filter),
      Rfq.aggregate<{ _id: 'draft' | 'approved' | 'sent' | 'closed'; count: number }>([
        { $match: filter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const summary = { total: 0, draft: 0, approved: 0, sent: 0, closed: 0 };
    for (const row of statusCounts) {
      summary[row._id] = row.count;
      summary.total += row.count;
    }

    const result =
      user.role === 'supplier'
        ? rfqs.map((rfq) => sanitizeForSupplier(rfq as Record<string, unknown>, user.supplierId!))
        : rfqs;

    res.json({ rfqs: result, total, page, limit, summary });
  } catch (err) {
    console.error('listRfqs error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// GET /api/rfqs/:id
export async function getRfq(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const rfq = await Rfq.findById(id)
      .populate('partId', 'partNumber name description modelUrl')
      .populate('bidList', 'name country state code')
      .lean();

    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    const user = req.user!;
    if (user.role === 'supplier') {
      const invited = rfq.bidList.some(
        (item) => String((item as unknown as { _id: unknown })._id) === user.supplierId,
      );
      if (!invited || (rfq.status !== 'sent' && rfq.status !== 'closed')) {
        res.status(403).json({ error: 'Forbidden: you are not invited to this RFQ' });
        return;
      }

      res.json({
        rfq: sanitizeForSupplier(rfq as Record<string, unknown>, user.supplierId!),
      });
      return;
    }

    res.json({ rfq });
  } catch (err) {
    console.error('getRfq error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/rfqs  (buyer only)
export async function createRfq(req: Request, res: Response): Promise<void> {
  try {
    const { title, partId, currency, deadline, supplierIds } = req.body as {
      title?: string;
      partId?: string;
      currency?: string;
      deadline?: string;
      supplierIds?: string[];
    };

    if (!title || !title.trim()) {
      res.status(400).json({ error: 'Title is required' });
      return;
    }

    if (!partId || !Types.ObjectId.isValid(partId)) {
      res.status(400).json({ error: 'A valid partId is required' });
      return;
    }

    const part = await Part.findById(partId);
    if (!part) {
      res.status(404).json({ error: 'Part not found' });
      return;
    }

    let bidList: string[] = [];
    if (Array.isArray(supplierIds) && supplierIds.length > 0) {
      const check = await validateBidList(supplierIds);
      if (check.error) {
        res.status(400).json({ error: check.error });
        return;
      }
      bidList = check.validIds!;
    }

    // Default deadline: 21 days from now (from assessment brief)
    const defaultDeadline = new Date(now().getTime() + 21 * 24 * 60 * 60 * 1000);
    const parsedDeadline = deadline ? new Date(deadline) : defaultDeadline;
    if (Number.isNaN(parsedDeadline.getTime())) {
      res.status(400).json({ error: 'Invalid deadline date' });
      return;
    }

    // Reject deadlines before today so buyers cannot create an already-expired RFQ.
    const startOfToday = new Date(now());
    startOfToday.setUTCHours(0, 0, 0, 0);
    if (parsedDeadline < startOfToday) {
      res.status(400).json({ error: 'Deadline cannot be in the past' });
      return;
    }

    const rfq = await Rfq.create({
      title: title.trim(),
      partId: part._id,
      currency: currency ? currency.trim().toUpperCase() : 'USD',
      deadline: parsedDeadline,
      bidList,
      status: 'draft',
      createdBy: req.user!.userId,
    });

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'rfq.created',
      entityType: 'rfq',
      entityId: rfq._id,
      after: { title: rfq.title, status: rfq.status, bidList: rfq.bidList },
    });

    res.status(201).json({ rfq });
  } catch (err) {
    console.error('createRfq error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// PUT /api/rfqs/:id/bid-list  (buyer only, draft only)
export async function updateBidList(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    const { supplierIds } = req.body as { supplierIds?: string[] };

    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    if (!Array.isArray(supplierIds)) {
      res.status(400).json({ error: 'supplierIds array is required' });
      return;
    }

    const rfq = await Rfq.findById(id);
    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    if (rfq.status !== 'draft') {
      res.status(409).json({ error: 'Bid list can only be edited while RFQ is in draft' });
      return;
    }

    const check = await validateBidList(supplierIds);
    if (check.error) {
      res.status(400).json({ error: check.error });
      return;
    }

    const oldBidList = rfq.bidList.map(String);
    rfq.bidList = check.validIds!.map((sid) => new Types.ObjectId(sid));
    await rfq.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'rfq.bid_list_updated',
      entityType: 'rfq',
      entityId: rfq._id,
      before: { bidList: oldBidList },
      after: { bidList: rfq.bidList.map(String) },
    });

    res.json({ rfq });
  } catch (err) {
    console.error('updateBidList error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/rfqs/:id/approve  (manager only)
export async function approveRfq(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const rfq = await Rfq.findById(id);
    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    if (rfq.status !== 'draft') {
      res.status(409).json({ error: `Cannot approve RFQ in status '${rfq.status}'` });
      return;
    }

    if (rfq.bidList.length === 0) {
      res.status(400).json({ error: 'Add at least one eligible supplier before approving' });
      return;
    }

    // Re-check in case a supplier was blocked after being added to the draft.
    const check = await validateBidList(rfq.bidList.map(String));
    if (check.error) {
      res.status(400).json({ error: check.error });
      return;
    }

    rfq.status = 'approved';
    rfq.approvedBy = new Types.ObjectId(req.user!.userId);
    await rfq.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'rfq.approved',
      entityType: 'rfq',
      entityId: rfq._id,
      before: { status: 'draft' },
      after: { status: 'approved', bidList: rfq.bidList.map(String) },
    });

    await notifyRole('buyer', {
      title: 'RFQ Approved',
      message: `"${rfq.title}" is approved and ready to send.`,
      link: `/rfqs/${rfq._id.toString()}`,
    });

    res.json({ rfq });
  } catch (err) {
    console.error('approveRfq error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/rfqs/:id/send  (buyer only)
export async function sendRfq(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const rfq = await Rfq.findById(id);
    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    if (rfq.status !== 'approved') {
      res.status(409).json({
        error: `RFQ must be approved by a manager before sending (current status: '${rfq.status}')`,
      });
      return;
    }

    rfq.status = 'sent';
    rfq.sentAt = new Date();
    await rfq.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'rfq.sent',
      entityType: 'rfq',
      entityId: rfq._id,
      before: { status: 'approved' },
      after: { status: 'sent', sentAt: rfq.sentAt },
    });

    for (const sid of rfq.bidList) {
      await notifySupplier(sid, {
        title: 'New RFQ Invitation',
        message: `You are invited to quote on "${rfq.title}".`,
        link: `/rfqs/${rfq._id.toString()}`,
      });
    }

    res.json({ rfq });
  } catch (err) {
    console.error('sendRfq error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
