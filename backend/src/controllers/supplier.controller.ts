import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { canAccessSupplier } from '../_middlewares/auth.middleware.js';
import { AuditLog } from '../models/AuditLog.js';
import { Supplier, SupplierState } from '../models/Supplier.js';

// Allowed supplier state transitions (single rulebook):
// - Manager can Block a supplier from any non-Blocked state.
// - Reinstating a Blocked supplier sends it back to Candidate for re-assessment.
export const ALLOWED_TRANSITIONS: Record<SupplierState, SupplierState[]> = {
  Candidate: ['Approved', 'Blocked'],
  Approved: ['Active', 'Blocked'],
  Active: ['Blocked'],
  Blocked: ['Candidate'],
};

export function isValidTransition(from: SupplierState, to: SupplierState): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

// GET /api/suppliers?search=&page=1&limit=10
// buyer/manager see all; a supplier sees only its own record.
export async function listSuppliers(req: Request, res: Response): Promise<void> {
  try {
    const user = req.user!;
    const baseFilter: Record<string, unknown> =
      user.role === 'supplier' ? { _id: new Types.ObjectId(user.supplierId) } : {};
    const filter: Record<string, unknown> = { ...baseFilter };

    if (typeof req.query.states === 'string' && req.query.states.trim()) {
      const requested = req.query.states
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is SupplierState => s in ALLOWED_TRANSITIONS);
      if (requested.length > 0) {
        filter.state = { $in: requested };
      }
    }

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ name: regex }, { country: regex }, { code: regex }];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const [suppliers, total, stateCounts] = await Promise.all([
      Supplier.find(filter).sort({ name: 1 }).skip(skip).limit(limit),
      Supplier.countDocuments(filter),
      Supplier.aggregate<{ _id: SupplierState; count: number }>([
        { $match: baseFilter },
        { $group: { _id: '$state', count: { $sum: 1 } } },
      ]),
    ]);

    const summary = { total: 0, Candidate: 0, Approved: 0, Active: 0, Blocked: 0 };
    for (const row of stateCounts) {
      summary[row._id] = row.count;
      summary.total += row.count;
    }

    res.json({ suppliers, total, page, limit, summary });
  } catch (err) {
    console.error('listSuppliers error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// GET /api/suppliers/:id
export async function getSupplier(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid supplier ID' });
      return;
    }

    if (!canAccessSupplier(req.user!, id)) {
      res.status(403).json({ error: 'Forbidden: cannot access another supplier' });
      return;
    }

    const supplier = await Supplier.findById(id);
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }

    res.json({ supplier });
  } catch (err) {
    console.error('getSupplier error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/suppliers/:id/state  (manager only)
export async function changeSupplierState(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    const { toState } = req.body as { toState?: SupplierState };

    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid supplier ID' });
      return;
    }

    if (!toState || !(toState in ALLOWED_TRANSITIONS)) {
      res.status(400).json({
        error: 'toState must be one of: Candidate, Approved, Active, Blocked',
      });
      return;
    }

    // Suppliers only become Active automatically when an award is approved.
    if (toState === 'Active') {
      res.status(400).json({
        error: 'Suppliers cannot be set to Active manually; they become Active when winning an award.',
      });
      return;
    }

    const supplier = await Supplier.findById(id);
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }

    if (supplier.state === toState) {
      res.status(400).json({ error: `Supplier is already '${toState}'` });
      return;
    }

    if (!isValidTransition(supplier.state, toState)) {
      const allowed = ALLOWED_TRANSITIONS[supplier.state].join(', ');
      res.status(409).json({
        error: `Cannot move supplier from '${supplier.state}' to '${toState}'. Allowed: ${allowed}`,
      });
      return;
    }

    const oldState = supplier.state;
    const oldCode = supplier.code;
    supplier.state = toState;

    // Assign a unique supplier code (country prefix + last 6 chars of MongoDB _id) on approval.
    if (toState === 'Approved' && !supplier.code) {
      const prefix = supplier.country.slice(0, 2).toUpperCase();
      const suffix = supplier._id.toString().slice(-6).toUpperCase();
      supplier.code = `SUP-${prefix}-${suffix}`;
    }

    await supplier.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'supplier.state_changed',
      entityType: 'supplier',
      entityId: supplier._id,
      before: { state: oldState, code: oldCode },
      after: { state: supplier.state, code: supplier.code },
    });

    res.json({ supplier });
  } catch (err) {
    console.error('changeSupplierState error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
