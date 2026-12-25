import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award as AwardIcon,
  Box,
  Check,
  FileSpreadsheet,
  Info,
} from 'lucide-react';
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

type DetailTab = 'overview' | 'quotes' | 'viewer' | 'award';

const LIFECYCLE_STEPS: { key: RfqStatus; label: string }[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'approved', label: 'Approved' },
  { key: 'sent', label: 'Sent' },
  { key: 'closed', label: 'Closed' },
];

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
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [tabInitialized, setTabInitialized] = useState(false);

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

      // Smart initial tab: jump straight into Quotes once an RFQ is sent or closed.
      if (!tabInitialized) {
        if (data.rfq.status === 'sent' || data.rfq.status === 'closed') {
          setActiveTab('quotes');
        } else {
          setActiveTab('overview');
        }
        setTabInitialized(true);
      }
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
    setTabInitialized(false);
    fetchRfq();
    fetchAward();
  }, [id, session.token]);

  // Load eligible suppliers so the buyer can edit the bid list while in draft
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
        <span className="loading loading-spinner loading-md text-primary" />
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
  const isOpenOrClosed = rfq.status === 'sent' || rfq.status === 'closed';
  const currentStepIdx = LIFECYCLE_STEPS.findIndex((s) => s.key === rfq.status);

  // Suppliers only see the Award tab when they actually have an approved win.
  const showAwardTab = isSupplier
    ? Boolean(award && award.status === 'approved' && award.items.length > 0)
    : isOpenOrClosed;

  const awardTabBadge =
    award?.status === 'pending'
      ? { label: 'Pending', cls: 'badge-warning' }
      : award?.status === 'approved'
        ? { label: isSupplier ? 'Won' : 'Approved', cls: 'badge-success' }
        : award?.status === 'rejected'
          ? { label: 'Rejected', cls: 'badge-error' }
          : shortlist.length > 0
            ? { label: String(shortlist.length), cls: 'badge-primary' }
            : null;

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div role="alert" className="alert alert-error text-sm py-2">
          <span>{error}</span>
        </div>
      )}

      {/* Top Header + Lifecycle Stepper + Key Stats */}
      <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
        <div className="p-4 lg:p-5 flex flex-col gap-4">
          {/* Title row */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-square shrink-0 -ml-1"
                onClick={() => navigate('/rfqs')}
                title="Back to RFQs"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold leading-tight">{rfq.title}</h2>
                  <span className={`badge badge-sm capitalize ${STATUS_BADGE[rfq.status]}`}>
                    {rfq.status}
                  </span>
                </div>
                <p className="text-xs text-base-content/60 mt-1">
                  <span className="font-mono mr-2">{rfq.partId.partNumber}</span>
                  {rfq.partId.name}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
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

          {/* Compact 4-step lifecycle stepper */}
          <div className="flex items-center gap-1 sm:gap-2 pt-3 border-t border-base-200 overflow-x-auto">
            {LIFECYCLE_STEPS.map((step, idx) => {
              const done = idx < currentStepIdx;
              const current = idx === currentStepIdx;
              return (
                <div key={step.key} className="flex items-center gap-1 sm:gap-2 shrink-0">
                  <div
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                      current
                        ? 'bg-primary text-primary-content'
                        : done
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {done && <Check className="w-3 h-3" />}
                    <span>{step.label}</span>
                  </div>
                  {idx < LIFECYCLE_STEPS.length - 1 && (
                    <div
                      className={`w-5 sm:w-8 h-0.5 ${
                        done ? 'bg-emerald-300' : 'bg-slate-200'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Slim metadata strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-base-200 text-xs">
            <div>
              <span className="text-base-content/50 block">Currency</span>
              <span className="font-mono font-semibold text-sm">{rfq.currency}</span>
            </div>
            <div>
              <span className="text-base-content/50 block">Deadline</span>
              <span className="font-semibold text-sm">
                {new Date(rfq.deadline).toLocaleDateString()}
              </span>
            </div>
            <div>
              <span className="text-base-content/50 block">Sent</span>
              <span className="font-medium text-sm">
                {rfq.sentAt ? new Date(rfq.sentAt).toLocaleDateString() : 'Not sent'}
              </span>
            </div>
            {!isSupplier ? (
              <div>
                <span className="text-base-content/50 block">Invited Suppliers</span>
                <span className="font-semibold text-sm">{rfq.bidList.length}</span>
              </div>
            ) : (
              <div>
                <span className="text-base-content/50 block">3D Model</span>
                <span className="font-mono text-xs text-base-content/70">GearboxAssy.glb</span>
              </div>
            )}
          </div>
        </div>

        {/* Clean tab bar */}
        <div className="flex items-center gap-1 px-4 border-t border-base-200 bg-slate-50/70 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'overview'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Info className="w-4 h-4" />
            <span>Overview</span>
          </button>

          {isOpenOrClosed && (
            <button
              type="button"
              onClick={() => setActiveTab('quotes')}
              className={`px-3 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'quotes'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{isSupplier ? 'My Quote' : 'Quotes & Compare'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('viewer')}
            className={`px-3 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'viewer'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Box className="w-4 h-4" />
            <span>3D &amp; Pins</span>
          </button>

          {showAwardTab && (
            <button
              type="button"
              onClick={() => setActiveTab('award')}
              className={`px-3 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'award'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <AwardIcon className="w-4 h-4" />
              <span>Award</span>
              {awardTabBadge && (
                <span className={`badge badge-xs ${awardTabBadge.cls}`}>
                  {awardTabBadge.label}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Active tab content — ONE clean focus area at a time */}
      {activeTab === 'overview' && (
        <div className="flex flex-col gap-4">
          {rfq.partId.description && (
            <div className="card bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body p-4 gap-1">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Part Specification
                </h3>
                <p className="text-sm text-base-content/80">{rfq.partId.description}</p>
              </div>
            </div>
          )}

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
                          <td
                            colSpan={4}
                            className="text-center py-6 text-base-content/60 text-sm"
                          >
                            No suppliers invited yet.
                          </td>
                        </tr>
                      ) : (
                        rfq.bidList.map((supplier) => (
                          <tr key={supplier._id} className="hover">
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
        </div>
      )}

      {activeTab === 'quotes' && isOpenOrClosed && (
        <div className="flex flex-col gap-3">
          {isBuyer && shortlist.length > 0 && (!award || award.status === 'rejected') && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm">
              <span>
                <strong>{shortlist.length}</strong> bid
                {shortlist.length === 1 ? '' : 's'} shortlisted for award.
              </span>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={() => setActiveTab('award')}
              >
                Review Award →
              </button>
            </div>
          )}

          <RfqQuotesSection
            session={session}
            rfqId={rfq._id}
            rfqStatus={rfq.status}
            shortlist={shortlist}
            canShortlist={!award || award.status === 'rejected'}
            onToggleShortlist={handleToggleShortlist}
          />
        </div>
      )}

      {activeTab === 'viewer' && (
        <LazyPartViewer
          modelUrl={rfq.partId.modelUrl}
          partLabel={`${rfq.partId.partNumber} — ${rfq.partId.name}`}
          session={session}
          rfqId={rfq._id}
          suppliers={rfq.bidList.map((s) => ({ _id: s._id, name: s.name }))}
          buttonLabel="Open 3D Viewer & Pins"
        />
      )}

      {activeTab === 'award' && showAwardTab && (
        <>
          {!award && shortlist.length === 0 ? (
            <div className="card bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body py-10 items-center text-center gap-2">
                <AwardIcon className="w-6 h-6 text-slate-400" />
                <p className="text-sm font-medium text-slate-700">No award recommendation yet</p>
                <p className="text-xs text-base-content/60">
                  {isBuyer
                    ? 'Open the "Quotes & Compare" tab and click + Shortlist on the winning bid(s).'
                    : 'Waiting for the buyer to submit a shortlisted recommendation.'}
                </p>
              </div>
            </div>
          ) : (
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
          )}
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
