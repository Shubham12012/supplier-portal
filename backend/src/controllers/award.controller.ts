import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { now } from '../_config/clock.js';
import { notifyRole, notifySupplier } from '../_config/socket.js';
import { AuditLog } from '../models/AuditLog.js';
import { Award, IAwardItem } from '../models/Award.js';
import { Quote } from '../models/Quote.js';
import { Rfq } from '../models/Rfq.js';
import { Supplier } from '../models/Supplier.js';

// GET /api/rfqs/:rfqId/award
// - buyer/manager: see full shortlist, splits, and notes.
// - supplier: ONLY sees its own winning allocation once approved (never competitors!).
export async function getAward(req: Request, res: Response): Promise<void> {
  try {
    const rfqId = req.params.rfqId;
    if (!Types.ObjectId.isValid(rfqId)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const award = await Award.findOne({ rfqId })
      .populate('items.supplierId', 'name country code state')
      .populate('submittedBy', 'name')
      .populate('decidedBy', 'name')
      .lean();

    if (!award) {
      res.json({ award: null });
      return;
    }

    const user = req.user!;
    if (user.role === 'supplier') {
      if (award.status !== 'approved') {
        res.json({ award: null });
        return;
      }

      const ownWinningItems = award.items.filter((item) => {
        const sid =
          typeof item.supplierId === 'object' && item.supplierId !== null && '_id' in item.supplierId
            ? String((item.supplierId as { _id: unknown })._id)
            : String(item.supplierId);
        return sid === user.supplierId && item.sharePercent > 0;
      });

      if (ownWinningItems.length === 0) {
        res.json({ award: null });
        return;
      }

      res.json({
        award: {
          _id: award._id,
          rfqId: award.rfqId,
          status: award.status,
          items: ownWinningItems,
          decidedAt: award.decidedAt,
        },
      });
      return;
    }

    res.json({ award });
  } catch (err) {
    console.error('getAward error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/rfqs/:rfqId/award  (buyer only)
// Submits the shortlisted bids ("suggestion box") for manager approval.
export async function submitAward(req: Request, res: Response): Promise<void> {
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

    if (rfq.status !== 'sent' && rfq.status !== 'closed') {
      res.status(409).json({ error: 'Award can only be submitted for sent or closed RFQs' });
      return;
    }

    const existing = await Award.findOne({ rfqId });
    if (existing && existing.status === 'approved') {
      res.status(409).json({ error: 'This RFQ already has an approved award' });
      return;
    }

    const rawItems = Array.isArray(req.body?.items)
      ? (req.body.items as Array<{ quoteId?: string; rowIndex?: number }>)
      : [];
    const buyerNote = String(req.body?.buyerNote ?? '').trim();

    if (rawItems.length === 0) {
      res.status(400).json({ error: 'Add at least one bid to the suggestion box before submitting' });
      return;
    }

    const seenKeys = new Set<string>();
    const awardItems: IAwardItem[] = [];

    for (const raw of rawItems) {
      if (!raw.quoteId || !Types.ObjectId.isValid(raw.quoteId)) {
        res.status(400).json({ error: 'Invalid quoteId in shortlist' });
        return;
      }
      const rowIndex = Number.isInteger(Number(raw.rowIndex)) ? Number(raw.rowIndex) : 0;
      const key = `${raw.quoteId}:${rowIndex}`;
      if (seenKeys.has(key)) {
        continue;
      }
      seenKeys.add(key);

      const quote = await Quote.findOne({ _id: raw.quoteId, rfqId: rfq._id });
      if (!quote) {
        res.status(404).json({ error: 'One of the shortlisted quotes does not belong to this RFQ' });
        return;
      }
      if (quote.processingStatus !== 'completed') {
        res.status(400).json({ error: 'Only processed quotes can be shortlisted for award' });
        return;
      }

      const supplier = await Supplier.findById(quote.supplierId);
      if (!supplier || supplier.state === 'Blocked') {
        res.status(400).json({
          error: `Supplier '${supplier?.name ?? 'Unknown'}' is Blocked and cannot be awarded`,
        });
        return;
      }

      const row =
        Array.isArray(quote.rows) && quote.rows.length > 0
          ? quote.rows[rowIndex]
          : undefined;
      const fields = row ? row.fields : quote.fields;

      awardItems.push({
        quoteId: quote._id,
        supplierId: quote.supplierId,
        rowIndex,
        partNumber:
          row?.partNumber ??
          (fields?.part_number?.value != null ? String(fields.part_number.value) : null),
        totalUnitPrice: fields?.total_unit_price?.value ?? null,
        currency: fields?.currency?.value != null ? String(fields.currency.value) : null,
        sharePercent: 0,
      });
    }

    const award = await Award.findOneAndUpdate(
      { rfqId: rfq._id },
      {
        $set: {
          status: 'pending',
          items: awardItems,
          buyerNote: buyerNote || undefined,
          managerNote: undefined,
          submittedBy: new Types.ObjectId(req.user!.userId),
          submittedAt: now(),
          decidedBy: undefined,
          decidedAt: undefined,
        },
      },
      { upsert: true, new: true },
    );

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'award.submitted',
      entityType: 'award',
      entityId: award._id,
      after: {
        rfqId: rfq._id.toString(),
        itemCount: awardItems.length,
        buyerNote: buyerNote || undefined,
      },
    });

    const populated = await Award.findById(award._id)
      .populate('items.supplierId', 'name country code state')
      .populate('submittedBy', 'name')
      .populate('decidedBy', 'name');

    await notifyRole('manager', {
      title: 'Award Approval Needed',
      message: `Buyer submitted ${awardItems.length} shortlisted bid(s) for "${rfq.title}".`,
      link: `/rfqs/${rfq._id.toString()}`,
    });

    res.status(201).json({ award: populated });
  } catch (err) {
    console.error('submitAward error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/rfqs/:rfqId/award/approve  (manager only)
// Manager assigns share-of-business percentages summing to 100% and approves.
// Winning Approved suppliers automatically transition to Active; already-Active stay Active.
export async function approveAward(req: Request, res: Response): Promise<void> {
  try {
    const rfqId = req.params.rfqId;
    if (!Types.ObjectId.isValid(rfqId)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const award = await Award.findOne({ rfqId });
    if (!award) {
      res.status(404).json({ error: 'No award recommendation found for this RFQ' });
      return;
    }

    if (award.status !== 'pending') {
      res.status(409).json({ error: `Cannot approve award in status '${award.status}'` });
      return;
    }

    const allocations = Array.isArray(req.body?.allocations)
      ? (req.body.allocations as Array<{
          quoteId?: string;
          rowIndex?: number;
          sharePercent?: number;
        }>)
      : [];
    const managerNote = String(req.body?.managerNote ?? '').trim();

    const allocationMap = new Map<string, number>();
    for (const alloc of allocations) {
      const pct = Number(alloc.sharePercent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        res.status(400).json({ error: 'Each share percentage must be between 0 and 100' });
        return;
      }
      allocationMap.set(`${alloc.quoteId}:${alloc.rowIndex ?? 0}`, Math.round(pct * 100) / 100);
    }

    let totalPct = 0;
    const updatedItems: IAwardItem[] = award.items.map((item) => {
      const key = `${item.quoteId.toString()}:${item.rowIndex}`;
      const pct = allocationMap.get(key) ?? 0;
      totalPct += pct;
      return {
        quoteId: item.quoteId,
        supplierId: item.supplierId,
        rowIndex: item.rowIndex,
        partNumber: item.partNumber,
        totalUnitPrice: item.totalUnitPrice,
        currency: item.currency,
        sharePercent: pct,
      };
    });

    if (Math.abs(totalPct - 100) > 0.01) {
      res.status(400).json({
        error: `Share percentages must total exactly 100% (currently ${totalPct.toFixed(2)}%)`,
      });
      return;
    }

    const winningSupplierIds = [
      ...new Set(
        updatedItems.filter((i) => i.sharePercent > 0).map((i) => i.supplierId.toString()),
      ),
    ];

    // Check none of the winning suppliers became Blocked in the meantime.
    const winners = await Supplier.find({ _id: { $in: winningSupplierIds } });
    for (const supplier of winners) {
      if (supplier.state === 'Blocked') {
        res.status(409).json({
          error: `Supplier '${supplier.name}' is Blocked and cannot receive an award`,
        });
        return;
      }
    }

    // Move Approved winners -> Active automatically; already-Active stay Active.
    const promoted: string[] = [];
    for (const supplier of winners) {
      if (supplier.state === 'Approved') {
        supplier.state = 'Active';
        await supplier.save();
        promoted.push(supplier.name);

        await AuditLog.create({
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: 'supplier.state_changed',
          entityType: 'supplier',
          entityId: supplier._id,
          before: { state: 'Approved' },
          after: { state: 'Active', reason: 'Award approved', rfqId },
        });
      }
    }

    award.items = updatedItems;
    award.status = 'approved';
    award.managerNote = managerNote || undefined;
    award.decidedBy = new Types.ObjectId(req.user!.userId);
    award.decidedAt = now();
    await award.save();

    // Close the RFQ now that the award is finalized.
    const rfq = await Rfq.findById(rfqId);
    if (rfq && rfq.status !== 'closed') {
      rfq.status = 'closed';
      await rfq.save();
    }

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'award.approved',
      entityType: 'award',
      entityId: award._id,
      after: {
        rfqId,
        splits: updatedItems
          .filter((i) => i.sharePercent > 0)
          .map((i) => ({ supplierId: i.supplierId.toString(), sharePercent: i.sharePercent })),
        promotedToActive: promoted,
      },
    });

    const populated = await Award.findById(award._id)
      .populate('items.supplierId', 'name country code state')
      .populate('submittedBy', 'name')
      .populate('decidedBy', 'name');

    await notifyRole('buyer', {
      title: 'Award Approved',
      message: `Manager approved the award for "${rfq?.title ?? 'RFQ'}".`,
      link: `/rfqs/${rfqId}`,
    });
    for (const sid of winningSupplierIds) {
      await notifySupplier(sid, {
        title: 'Award Won',
        message: `Congratulations — your bid was awarded on "${rfq?.title ?? 'RFQ'}".`,
        link: `/rfqs/${rfqId}`,
      });
    }

    res.json({ award: populated });
  } catch (err) {
    console.error('approveAward error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/rfqs/:rfqId/award/reject  (manager only)
export async function rejectAward(req: Request, res: Response): Promise<void> {
  try {
    const rfqId = req.params.rfqId;
    if (!Types.ObjectId.isValid(rfqId)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const award = await Award.findOne({ rfqId });
    if (!award) {
      res.status(404).json({ error: 'No award recommendation found for this RFQ' });
      return;
    }

    if (award.status !== 'pending') {
      res.status(409).json({ error: `Cannot reject award in status '${award.status}'` });
      return;
    }

    const managerNote = String(req.body?.managerNote ?? '').trim();
    award.status = 'rejected';
    award.managerNote = managerNote || undefined;
    award.decidedBy = new Types.ObjectId(req.user!.userId);
    award.decidedAt = now();
    await award.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'award.rejected',
      entityType: 'award',
      entityId: award._id,
      after: { rfqId, managerNote: managerNote || undefined },
    });

    const populated = await Award.findById(award._id)
      .populate('items.supplierId', 'name country code state')
      .populate('submittedBy', 'name')
      .populate('decidedBy', 'name');

    await notifyRole('buyer', {
      title: 'Award Rejected',
      message: 'Manager rejected the award recommendation. Adjust shortlist and resubmit.',
      link: `/rfqs/${rfqId}`,
    });

    res.json({ award: populated });
  } catch (err) {
    console.error('rejectAward error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
