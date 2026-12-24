import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '../api';
import { BidListPicker, PickableSupplier } from '../components/BidListPicker';
import { ConfirmModal } from '../components/ConfirmModal';
import { LazyPartViewer } from '../components/LazyPartViewer';
import {
  AwardRecord,
  RfqAwardSection,
  ShortlistItem,
} from '../components/RfqAwardSection';
import { RfqQuotesSection } from '../components/RfqQuotesSection';
import { AuthSession } from '../types';
import { RfqStatus } from './RfqsPage';

interface PartDetail {
  _id: string;
  partNumber: string;
  name: string;
  description: string;
  modelUrl: string;
}

interface SupplierSummary {
  _id: string;
  name: string;
  country: string;
  state: 'Candidate' | 'Approved' | 'Active' | 'Blocked';
  code?: string;
}

interface RfqDetail {
  _id: string;
  title: string;
  partId: PartDetail;
  currency: string;
  deadline: string;
  bidList: SupplierSummary[];
  status: RfqStatus;
  sentAt?: string;
  createdAt: string;
}

const STATUS_BADGE: Record<RfqStatus, string> = {
  draft: 'badge-ghost',
  approved: 'badge-info',
  sent: 'badge-primary',
  closed: 'badge-neutral',
};

const STATE_BADGE: Record<SupplierSummary['state'], string> = {
  Candidate: 'badge-ghost',
  Approved: 'badge-info',
  Active: 'badge-success',
  Blocked: 'badge-error',
};

interface RfqDetailPageProps {
  session: AuthSession;
}

export function RfqDetailPage({ session }: RfqDetailPageProps) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [rfq, setRfq] = useState<RfqDetail | null>(null);
  const [allSuppliers, setAllSuppliers] = useState<PickableSupplier[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmAction, setConfirmAction] = useState<'approve' | 'send' | null>(null);
  const [award, setAward] = useState<AwardRecord | null>(null);
  const [shortlist, setShortlist] = useState<ShortlistItem[]>([]);

  const { role } = session.user;
  const isBuyer = role === 'buyer';
  const isManager = role === 'manager';
  const isSupplier = role === 'supplier';

  async function fetchRfq() {
    if (!id) {
      return;
    }
    setError('');
    try {
      const res = await apiFetch(`/api/rfqs/${id}`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to load RFQ');
        return;
      }
      setRfq(data.rfq);
      setSelectedIds(data.rfq.bidList.map((s: SupplierSummary) => s._id));
    } catch {
      setError('Cannot reach the server');
    } finally {
      setLoading(false);
    }
  }

  async function fetchAward() {
    if (!id) return;
    try {
      const res = await apiFetch(`/api/rfqs/${id}/award`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setAward(data.award ?? null);
      }
    } catch {
      // Non-blocking
    }
  }

  useEffect(() => {
    fetchRfq();
    fetchAward();
  }, [id, session.token]);

  function handleToggleShortlist(item: ShortlistItem) {
    setShortlist((prev) => {
      const exists = prev.some(
        (s) => s.quoteId === item.quoteId && s.rowIndex === item.rowIndex,
      );
      if (exists) {
        return prev.filter(
          (s) => !(s.quoteId === item.quoteId && s.rowIndex === item.rowIndex),
        );
      }
      return [...prev, item];
    });
  }

  // Load suppliers so the buyer can edit the bid list while in draft
  useEffect(() => {
    if (!isBuyer || rfq?.status !== 'draft') {
      return;
    }
    apiFetch('/api/suppliers?states=Approved,Active&limit=100', {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.suppliers)) {
          setAllSuppliers(data.suppliers);
        }
      })
      .catch(() => {
        // Non-blocking; existing bid list is still shown
      });
  }, [isBuyer, rfq?.status, session.token]);

  async function handleSaveBidList() {
    if (!id) {
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch(`/api/rfqs/${id}/bid-list`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ supplierIds: selectedIds }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to update bid list');
        return;
      }
      await fetchRfq();
    } catch {
      setError('Cannot reach the server');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmAction() {
    if (!id || !confirmAction) {
      return;
    }
    const endpoint = confirmAction === 'approve' ? 'approve' : 'send';
    setConfirmAction(null);
    setSaving(true);
    setError('');

    try {
      const res = await apiFetch(`/api/rfqs/${id}/${endpoint}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Failed to ${endpoint} RFQ`);
        return;
      }
      await fetchRfq();
    } catch {
      setError('Cannot reach the server');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <span className="loading loading-spinner loading-md" />
      </div>
    );
  }

  if (!rfq) {
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          className="btn btn-sm btn-ghost w-fit gap-1.5"
          onClick={() => navigate('/rfqs')}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to RFQs</span>
        </button>
        <div role="alert" className="alert alert-error text-sm py-2">
          <span>{error || 'RFQ not found'}</span>
        </div>
      </div>
    );
  }

  const canEditBidList = isBuyer && rfq.status === 'draft';
  const canApprove = isManager && rfq.status === 'draft';
  const canSend = isBuyer && rfq.status === 'approved';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          className="btn btn-sm btn-ghost gap-1.5"
          onClick={() => navigate('/rfqs')}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to RFQs</span>
        </button>

        <div className="flex items-center gap-2">
          {canApprove && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={saving || rfq.bidList.length === 0}
              onClick={() => setConfirmAction('approve')}
            >
              Approve RFQ
            </button>
          )}
          {canSend && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={saving}
              onClick={() => setConfirmAction('send')}
            >
              Send RFQ
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="alert alert-error text-sm py-2">
          <span>{error}</span>
        </div>
      )}

      {/* Summary card */}
      <div className="card bg-base-100 border border-base-300 shadow-sm">
        <div className="card-body gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="card-title text-xl">{rfq.title}</h2>
              <p className="text-sm text-base-content/70 mt-0.5">
                <span className="font-mono text-xs mr-2">{rfq.partId.partNumber}</span>
                {rfq.partId.name}
              </p>
            </div>
            <span className={`badge badge-sm capitalize ${STATUS_BADGE[rfq.status]}`}>
              {rfq.status}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-base-200 text-sm">
            <div>
              <p className="text-xs text-base-content/60">Currency</p>
              <p className="font-medium font-mono">{rfq.currency}</p>
            </div>
            <div>
              <p className="text-xs text-base-content/60">Deadline</p>
              <p className="font-medium">{new Date(rfq.deadline).toLocaleDateString()}</p>
            </div>
            <div>
              <p className="text-xs text-base-content/60">Sent</p>
              <p className="font-medium">
                {rfq.sentAt ? new Date(rfq.sentAt).toLocaleString() : 'Not sent yet'}
              </p>
            </div>
            <div>
              <p className="text-xs text-base-content/60">3D Model</p>
              <p className="font-medium text-xs font-mono">GearboxAssy.glb</p>
            </div>
          </div>
        </div>
      </div>

      {/* 3D Part Viewer (lazy-loaded on click) with isolated surface-pinned comment threads */}
      <LazyPartViewer
        modelUrl={rfq.partId.modelUrl}
        partLabel={`${rfq.partId.partNumber} — ${rfq.partId.name}`}
        session={session}
        rfqId={rfq._id}
        suppliers={rfq.bidList.map((s) => ({ _id: s._id, name: s.name }))}
        buttonLabel="Open 3D Viewer & Pins"
      />

      {/* Bid list card (hidden competitors for suppliers) */}
      {!isSupplier && (
        <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-base-200">
            <h3 className="font-semibold text-sm">
              Bid List ({rfq.bidList.length} invited)
            </h3>
            {canEditBidList && (
              <button
                type="button"
                className="btn btn-xs btn-outline btn-primary"
                disabled={saving}
                onClick={handleSaveBidList}
              >
                {saving ? 'Saving...' : 'Save Bid List'}
              </button>
            )}
          </div>

          {canEditBidList && allSuppliers.length > 0 ? (
            <div className="p-4">
              <BidListPicker
                suppliers={allSuppliers}
                selectedIds={selectedIds}
                onChange={setSelectedIds}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
                  <tr>
                    <th>Supplier</th>
                    <th>Country</th>
                    <th>Code</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {rfq.bidList.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-center py-6 text-base-content/60 text-sm">
                        No suppliers invited yet.
                      </td>
                    </tr>
                  ) : (
                    rfq.bidList.map((supplier) => (
                      <tr key={supplier._id}>
                        <td className="font-medium whitespace-nowrap">{supplier.name}</td>
                        <td className="whitespace-nowrap">{supplier.country}</td>
                        <td className="font-mono text-xs">{supplier.code || '—'}</td>
                        <td>
                          <span className={`badge badge-sm ${STATE_BADGE[supplier.state]}`}>
                            {supplier.state}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Quotes section (supplier upload + versions; buyer side-by-side comparison grid) */}
      {(rfq.status === 'sent' || rfq.status === 'closed') && (
        <>
          <RfqAwardSection
            session={session}
            rfqId={rfq._id}
            award={award}
            shortlist={shortlist}
            onRemoveShortlist={(quoteId, rowIndex) =>
              setShortlist((prev) =>
                prev.filter((s) => !(s.quoteId === quoteId && s.rowIndex === rowIndex)),
              )
            }
            onClearShortlist={() => setShortlist([])}
            onAwardChanged={() => {
              fetchAward();
              fetchRfq();
            }}
          />

          <RfqQuotesSection
            session={session}
            rfqId={rfq._id}
            rfqStatus={rfq.status}
            shortlist={shortlist}
            canShortlist={!award || award.status === 'rejected'}
            onToggleShortlist={handleToggleShortlist}
          />
        </>
      )}

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={confirmAction === 'approve' ? 'Approve RFQ?' : 'Send RFQ to suppliers?'}
        message={
          confirmAction === 'approve'
            ? `Approve "${rfq.title}" with ${rfq.bidList.length} invited supplier(s)?`
            : `Send "${rfq.title}" to the ${rfq.bidList.length} approved supplier(s)? They will be able to submit quotes.`
        }
        confirmLabel={confirmAction === 'approve' ? 'Approve' : 'Send RFQ'}
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
