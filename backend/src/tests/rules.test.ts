import { NextFunction, Request, Response } from 'express';
import { canAccessSupplier, requireRole } from '../_middlewares/auth.middleware.js';
import { isEligibleForBidList } from '../controllers/rfq.controller.js';
import { isValidTransition } from '../controllers/supplier.controller.js';

describe('Supplier state machine', () => {
  it('allows valid transitions', () => {
    expect(isValidTransition('Candidate', 'Approved')).toBe(true);
    expect(isValidTransition('Approved', 'Active')).toBe(true);
  });

  it('allows blocking from any non-blocked state', () => {
    expect(isValidTransition('Candidate', 'Blocked')).toBe(true);
    expect(isValidTransition('Approved', 'Blocked')).toBe(true);
    expect(isValidTransition('Active', 'Blocked')).toBe(true);
  });

  it('sends Blocked suppliers back to Candidate for re-assessment', () => {
    expect(isValidTransition('Blocked', 'Candidate')).toBe(true);
    expect(isValidTransition('Blocked', 'Approved')).toBe(false);
    expect(isValidTransition('Blocked', 'Active')).toBe(false);
  });

  it('rejects skipping states or reversing normal flow', () => {
    expect(isValidTransition('Candidate', 'Active')).toBe(false);
    expect(isValidTransition('Approved', 'Candidate')).toBe(false);
    expect(isValidTransition('Active', 'Approved')).toBe(false);
    expect(isValidTransition('Active', 'Candidate')).toBe(false);
  });
});

describe('RFQ bid-list rule', () => {
  it('allows only Approved or Active suppliers', () => {
    expect(isEligibleForBidList('Approved')).toBe(true);
    expect(isEligibleForBidList('Active')).toBe(true);
  });

  it('rejects Candidate and Blocked suppliers', () => {
    expect(isEligibleForBidList('Candidate')).toBe(false);
    expect(isEligibleForBidList('Blocked')).toBe(false);
  });
});

describe('Supplier isolation & role access', () => {
  const buyer = { userId: 'u-buyer', role: 'buyer' as const };
  const manager = { userId: 'u-mgr', role: 'manager' as const };
  const supplierA = { userId: 'u-a', role: 'supplier' as const, supplierId: 'sup-a' };

  it('allows buyer and manager to access any supplier', () => {
    expect(canAccessSupplier(buyer, 'sup-a')).toBe(true);
    expect(canAccessSupplier(buyer, 'sup-b')).toBe(true);
    expect(canAccessSupplier(manager, 'sup-b')).toBe(true);
  });

  it('restricts a supplier strictly to its own supplierId', () => {
    expect(canAccessSupplier(supplierA, 'sup-a')).toBe(true);
    expect(canAccessSupplier(supplierA, 'sup-b')).toBe(false);
    expect(canAccessSupplier({ userId: 'u-broken', role: 'supplier' }, 'sup-a')).toBe(false);
  });

  it('blocks unauthorized roles with 403 via requireRole', () => {
    const req = { user: supplierA } as Request;
    const status = jest.fn().mockReturnThis();
    const json = jest.fn();
    const res = { status, json } as unknown as Response;
    const next = jest.fn() as NextFunction;

    requireRole('manager')(req, res, next);

    expect(status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('allows authorized roles through requireRole', () => {
    const req = { user: manager } as Request;
    const res = {} as Response;
    const next = jest.fn() as NextFunction;

    requireRole('manager')(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
