import { useEffect, useState } from 'react';
import { Award as AwardIcon, CheckCircle2, Trash2, XCircle } from 'lucide-react';
import { apiFetch } from '../api';
import { AuthSession } from '../types';
import { ConfirmModal } from './ConfirmModal';

export interface ShortlistItem {
  quoteId: string;
  supplierId: string;
  supplierName: string;
  rowIndex: number;
  partNumber: string | null;
  totalUnitPrice: number | string | null;
  currency: string | null;
  version: number;
}

interface AwardSupplierInfo {
  _id: string;
  name: string;
  country: string;
  state: string;
  code?: string;
}

interface AwardItemRecord {
  quoteId: string;
  supplierId: AwardSupplierInfo | string;
  rowIndex: number;
  partNumber: string | null;
  totalUnitPrice: number | string | null;
  currency: string | null;
  sharePercent: number;
}

export interface AwardRecord {
  _id: string;
  rfqId: string;
  status: 'pending' | 'approved' | 'rejected';
  items: AwardItemRecord[];
  buyerNote?: string;
  managerNote?: string;
  submittedBy?: { _id: string; name: string } | string;
  submittedAt?: string;
  decidedBy?: { _id: string; name: string } | string;
  decidedAt?: string;
}

const AWARD_BADGE: Record<AwardRecord['status'], string> = {
  pending: 'badge-warning',
  approved: 'badge-success',
  rejected: 'badge-error',
};

function getItemKey(quoteId: string, rowIndex: number): string {
  return `${quoteId}:${rowIndex}`;
}

function getSupplierName(sup: AwardItemRecord['supplierId']): string {
  if (sup && typeof sup === 'object' && 'name' in sup) {
    return sup.name;
  }
  return 'Supplier';
}

function getActorName(actor?: { name: string } | string): string {
  if (actor && typeof actor === 'object' && 'name' in actor) {
    return actor.name;
  }
  return '';
}

interface RfqAwardSectionProps {
  session: AuthSession;
  rfqId: string;
  award: AwardRecord | null;
  shortlist: ShortlistItem[];
  onRemoveShortlist: (quoteId: string, rowIndex: number) => void;
  onClearShortlist: () => void;
  onAwardChanged: () => void;
}

export function RfqAwardSection({
  session,
  rfqId,
  award,
  shortlist,
  onRemoveShortlist,
  onClearShortlist,
  onAwardChanged,
}: RfqAwardSectionProps) {
  const { role } = session.user;
  const isBuyer = role === 'buyer';
  const isManager = role === 'manager';
  const isSupplier = role === 'supplier';

  const [buyerNote, setBuyerNote] = useState('');
  const [managerNote, setManagerNote] = useState('');
  const [shares, setShares] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmDecision, setConfirmDecision] = useState<'approve' | 'reject' | null>(null);

  // Initialize manager's share inputs cleanly when a pending award loads
  useEffect(() => {
    if (!award || award.status !== 'pending') {
      return;
    }
    const nextShares: Record<string, string> = {};
    if (award.items.length === 1) {
      nextShares[getItemKey(award.items[0].quoteId, award.items[0].rowIndex)] = '100';
    } else {
      for (const item of award.items) {
        nextShares[getItemKey(item.quoteId, item.rowIndex)] =
          item.sharePercent > 0 ? String(item.sharePercent) : '';
      }
    }
    setShares(nextShares);
  }, [award]);

  // Supplier view: show ONLY if this supplier actually won an approved award.
  if (isSupplier) {
    if (!award || award.status !== 'approved' || award.items.length === 0) {
      return null;
    }
    return (
      <div className="card bg-emerald-50 border border-emerald-200 shadow-sm">
        <div className="card-body p-4 gap-2">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <h3 className="font-semibold text-sm">Award Confirmed</h3>
          </div>
          <p className="text-xs text-emerald-700">
            Your bid has been selected for this RFQ. Below is your awarded share:
          </p>
          <div className="overflow-x-auto mt-1">
            <table className="table table-sm bg-white rounded-lg border border-emerald-200">
              <thead>
                <tr className="text-xs text-slate-600">
                  <th>Row</th>
                  <th>Part</th>
                  <th>Unit Price</th>
                  <th>Your Share</th>
                </tr>
              </thead>
              <tbody>
                {award.items.map((item) => (
                  <tr key={getItemKey(item.quoteId, item.rowIndex)}>
                    <td className="text-xs">Row {item.rowIndex + 1}</td>
                    <td className="font-mono text-xs">{item.partNumber || '—'}</td>
                    <td className="font-mono text-xs">
                      {item.totalUnitPrice ?? '—'} {item.currency ?? ''}
                    </td>
                    <td>
                      <span className="badge badge-sm badge-success font-semibold">
                        {item.sharePercent}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const totalPercent = (award?.items ?? []).reduce((sum, item) => {
    const val = Number(shares[getItemKey(item.quoteId, item.rowIndex)] || 0);
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);
  const splitValid = Math.abs(totalPercent - 100) <= 0.01;

  async function handleSubmitAward() {
    if (shortlist.length === 0) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch(`/api/rfqs/${rfqId}/award`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          items: shortlist.map((s) => ({
            quoteId: s.quoteId,
            rowIndex: s.rowIndex,
          })),
          buyerNote: buyerNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to submit award recommendation');
        return;
      }
      setBuyerNote('');
      onClearShortlist();
      onAwardChanged();
    } catch {
      setError('Cannot reach the server');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManagerDecision() {
    if (!award || !confirmDecision) return;
    const endpoint = confirmDecision === 'approve' ? 'approve' : 'reject';
    setConfirmDecision(null);
    setSubmitting(true);
    setError('');

    try {
      const payload =
        endpoint === 'approve'
          ? {
              allocations: award.items.map((item) => ({
                quoteId: item.quoteId,
                rowIndex: item.rowIndex,
                sharePercent: Number(
                  shares[getItemKey(item.quoteId, item.rowIndex)] || 0,
                ),
              })),
              managerNote: managerNote.trim(),
            }
          : { managerNote: managerNote.trim() };

      const res = await apiFetch(`/api/rfqs/${rfqId}/award/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Failed to ${endpoint} award`);
        return;
      }
      setManagerNote('');
      onAwardChanged();
    } catch {
      setError('Cannot reach the server');
    } finally {
      setSubmitting(false);
    }
  }

  // Hide card completely when there's nothing shortlisted and no submitted award yet.
  if (!award && shortlist.length === 0) {
    return null;
  }

  return (
    <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-base-200">
        <div className="flex items-center gap-2">
          <AwardIcon className="w-4 h-4 text-primary" />
          <h3 className="font-semibold text-sm">
            {award ? 'Award Decision' : `Award Shortlist (${shortlist.length})`}
          </h3>
          {award && (
            <span className={`badge badge-xs capitalize ${AWARD_BADGE[award.status]}`}>
              {award.status}
            </span>
          )}
        </div>

        {award?.status === 'pending' && isManager && (
          <span
            className={`badge badge-sm font-mono ${
              splitValid ? 'badge-success' : 'badge-warning'
            }`}
          >
            Total: {totalPercent.toFixed(0)}% / 100%
          </span>
        )}
      </div>

      <div className="p-4 flex flex-col gap-3">
        {error && (
          <div role="alert" className="alert alert-error text-sm py-2">
            <span>{error}</span>
          </div>
        )}

        {/* Buyer suggestion box (before submitting, or when editing after a rejection) */}
        {isBuyer && (!award || award.status === 'rejected') && (
          <>
            {award?.status === 'rejected' && (
              <div className="rounded-lg border border-error/30 bg-error/5 px-3 py-2 text-xs text-error flex items-start gap-2">
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium">
                    Previous recommendation rejected
                    {getActorName(award.decidedBy) ? ` by ${getActorName(award.decidedBy)}` : ''}
                  </p>
                  {award.managerNote && <p className="mt-0.5">{award.managerNote}</p>}
                </div>
              </div>
            )}

            {shortlist.length === 0 ? (
              <p className="text-xs text-base-content/60">
                Click <strong>+ Shortlist</strong> on any supplier row in the Quote Comparison grid to add it here.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto border border-base-200 rounded-lg">
                  <table className="table table-sm">
                    <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
                      <tr>
                        <th>Supplier</th>
                        <th>Row / Part</th>
                        <th>Version</th>
                        <th>Total Price</th>
                        <th className="text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shortlist.map((item) => (
                        <tr key={getItemKey(item.quoteId, item.rowIndex)}>
                          <td className="font-medium">{item.supplierName}</td>
                          <td className="text-xs">
                            Row {item.rowIndex + 1}
                            {item.partNumber ? ` · ${item.partNumber}` : ''}
                          </td>
                          <td>
                            <span className="badge badge-xs badge-ghost">v{item.version}</span>
                          </td>
                          <td className="font-mono text-xs">
                            {item.totalUnitPrice ?? '—'} {item.currency ?? ''}
                          </td>
                          <td className="text-right">
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost text-error"
                              onClick={() => onRemoveShortlist(item.quoteId, item.rowIndex)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <textarea
                  className="textarea textarea-bordered textarea-sm w-full"
                  rows={2}
                  placeholder="Optional justification note for the manager..."
                  value={buyerNote}
                  onChange={(e) => setBuyerNote(e.target.value)}
                />

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={onClearShortlist}
                  >
                    Clear Box
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={submitting}
                    onClick={handleSubmitAward}
                  >
                    {submitting ? 'Submitting...' : 'Submit for Award Approval'}
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* Pending / Approved / Manager view of submitted award */}
        {award && !(isBuyer && award.status === 'rejected') && (
          <>
            {award.buyerNote && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs">
                <span className="font-medium text-slate-700">Buyer note: </span>
                <span className="text-slate-600">{award.buyerNote}</span>
              </div>
            )}

            <div className="overflow-x-auto border border-base-200 rounded-lg">
              <table className="table table-sm">
                <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
                  <tr>
                    <th>Supplier</th>
                    <th>Row / Part</th>
                    <th>Unit Price</th>
                    <th>Share of Business (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {award.items.map((item) => {
                    const itemKey = getItemKey(item.quoteId, item.rowIndex);
                    return (
                      <tr key={itemKey}>
                        <td className="font-medium">{getSupplierName(item.supplierId)}</td>
                        <td className="text-xs">
                          Row {item.rowIndex + 1}
                          {item.partNumber ? ` · ${item.partNumber}` : ''}
                        </td>
                        <td className="font-mono text-xs">
                          {item.totalUnitPrice ?? '—'} {item.currency ?? ''}
                        </td>
                        <td>
                          {isManager && award.status === 'pending' ? (
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              className="input input-bordered input-xs w-24 font-mono"
                              placeholder="0"
                              value={shares[itemKey] ?? ''}
                              onChange={(e) =>
                                setShares((prev) => ({
                                  ...prev,
                                  [itemKey]: e.target.value,
                                }))
                              }
                            />
                          ) : (
                            <span
                              className={`badge badge-sm font-mono ${
                                item.sharePercent > 0 ? 'badge-success' : 'badge-ghost'
                              }`}
                            >
                              {item.sharePercent}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {award.status === 'approved' && (
              <p className="text-xs text-emerald-700">
                Approved
                {award.decidedAt ? ` on ${new Date(award.decidedAt).toLocaleString()}` : ''}
                {getActorName(award.decidedBy) ? ` by ${getActorName(award.decidedBy)}` : ''}.
                Winning suppliers are now Active.
                {award.managerNote ? ` Note: ${award.managerNote}` : ''}
              </p>
            )}

            {isManager && award.status === 'pending' && (
              <>
                <textarea
                  className="textarea textarea-bordered textarea-sm w-full"
                  rows={2}
                  placeholder="Optional approval or rejection note..."
                  value={managerNote}
                  onChange={(e) => setManagerNote(e.target.value)}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-base-content/60">
                    Set percentages across winners to total exactly 100% (leave 0% for non-winners).
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-error btn-outline"
                      disabled={submitting}
                      onClick={() => setConfirmDecision('reject')}
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={submitting || !splitValid}
                      onClick={() => setConfirmDecision('approve')}
                    >
                      Approve Award
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmDecision)}
        title={confirmDecision === 'approve' ? 'Approve award?' : 'Reject recommendation?'}
        message={
          confirmDecision === 'approve'
            ? 'Winning Approved suppliers will automatically move to Active, and this RFQ will be closed.'
            : 'The buyer will be able to adjust the shortlist and resubmit.'
        }
        confirmLabel={confirmDecision === 'approve' ? 'Approve Award' : 'Reject'}
        confirmClass={confirmDecision === 'approve' ? 'btn-primary' : 'btn-error'}
        onConfirm={handleManagerDecision}
        onCancel={() => setConfirmDecision(null)}
      />
    </div>
  );
}
