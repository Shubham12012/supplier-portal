import { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { apiFetch } from '../api';
import { BidListPicker, PickableSupplier } from '../components/BidListPicker';
import { SummaryCards } from '../components/SummaryCards';
import { AuthSession } from '../types';

export type RfqStatus = 'draft' | 'approved' | 'sent' | 'closed';

interface PartSummary {
  _id: string;
  partNumber: string;
  name: string;
}

interface SupplierSummary {
  _id: string;
  name: string;
  country: string;
  state: 'Candidate' | 'Approved' | 'Active' | 'Blocked';
  code?: string;
}

interface RfqSummary {
  _id: string;
  title: string;
  partId: PartSummary;
  currency: string;
  deadline: string;
  bidList: SupplierSummary[];
  status: RfqStatus;
  createdAt: string;
}

interface RfqSummaryCounts {
  total: number;
  draft: number;
  approved: number;
  sent: number;
  closed: number;
}

const EMPTY_SUMMARY: RfqSummaryCounts = {
  total: 0,
  draft: 0,
  approved: 0,
  sent: 0,
  closed: 0,
};

const PAGE_LIMIT = 10;

const STATUS_BADGE: Record<RfqStatus, string> = {
  draft: 'badge-ghost',
  approved: 'badge-info',
  sent: 'badge-primary',
  closed: 'badge-neutral',
};

function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultDeadlineDate(): string {
  const date = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

interface RfqsPageProps {
  session: AuthSession;
}

export function RfqsPage({ session }: RfqsPageProps) {
  const navigate = useNavigate();
  const [rfqs, setRfqs] = useState<RfqSummary[]>([]);
  const [summary, setSummary] = useState<RfqSummaryCounts>(EMPTY_SUMMARY);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // New RFQ modal state (buyer only)
  const [modalOpen, setModalOpen] = useState(false);
  const [parts, setParts] = useState<PartSummary[]>([]);
  const [suppliers, setSuppliers] = useState<PickableSupplier[]>([]);
  const [title, setTitle] = useState('');
  const [partId, setPartId] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [deadline, setDeadline] = useState(defaultDeadlineDate);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  const isBuyer = session.user.role === 'buyer';
  const isSupplier = session.user.role === 'supplier';
  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));
  const startRow = total === 0 ? 0 : (page - 1) * PAGE_LIMIT + 1;
  const endRow = Math.min(page * PAGE_LIMIT, total);

  useEffect(() => {
    async function fetchRfqs() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_LIMIT),
        });
        const res = await apiFetch(`/api/rfqs?${params.toString()}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Failed to load RFQs');
          return;
        }
        setRfqs(data.rfqs);
        setTotal(data.total);
        if (data.summary) {
          setSummary(data.summary);
        }
      } catch {
        setError('Cannot reach the server');
      } finally {
        setLoading(false);
      }
    }

    fetchRfqs();
  }, [page, session.token]);

  async function openNewRfqModal() {
    setFormError('');
    setTitle('');
    setCurrency('USD');
    setDeadline(defaultDeadlineDate());
    setSelectedIds([]);
    setModalOpen(true);

    try {
      const headers = { Authorization: `Bearer ${session.token}` };
      const [partsRes, suppliersRes] = await Promise.all([
        apiFetch('/api/parts', { headers }),
        apiFetch('/api/suppliers?states=Approved,Active&limit=100', { headers }),
      ]);
      const partsData = await partsRes.json();
      const suppliersData = await suppliersRes.json();

      if (partsRes.ok) {
        setParts(partsData.parts);
        if (partsData.parts.length > 0) {
          setPartId(partsData.parts[0]._id);
        }
      }
      if (suppliersRes.ok) {
        setSuppliers(suppliersData.suppliers);
      }
    } catch {
      setFormError('Failed to load parts or suppliers');
    }
  }

  async function handleCreateRfq(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setCreating(true);

    try {
      const res = await apiFetch('/api/rfqs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          partId,
          currency,
          deadline,
          supplierIds: selectedIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Failed to create RFQ');
        return;
      }

      setModalOpen(false);
      navigate(`/rfqs/${data.rfq._id}`);
    } catch {
      setFormError('Cannot reach the server');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div role="alert" className="alert alert-error text-sm py-2">
          <span>{error}</span>
        </div>
      )}

      <SummaryCards
        items={
          isSupplier
            ? [
                { label: 'Invited', value: summary.total },
                { label: 'Open (Sent)', value: summary.sent, dotClass: 'bg-primary' },
                { label: 'Closed', value: summary.closed, dotClass: 'bg-slate-400' },
              ]
            : [
                { label: 'Total', value: summary.total },
                { label: 'Draft', value: summary.draft, dotClass: 'bg-slate-400' },
                { label: 'Approved', value: summary.approved, dotClass: 'bg-info' },
                { label: 'Sent', value: summary.sent, dotClass: 'bg-primary' },
                { label: 'Closed', value: summary.closed, dotClass: 'bg-neutral' },
              ]
        }
      />

      {/* RFQs card */}
      <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
        {/* Card header: count + primary action */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-base-200">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-sm">
              {isSupplier ? 'RFQ Invitations' : 'RFQ Records'}
            </h2>
            <span className="badge badge-sm badge-ghost">{total}</span>
          </div>

          {isBuyer && (
            <button
              type="button"
              className="btn btn-primary btn-sm gap-1.5"
              onClick={openNewRfqModal}
            >
              <Plus className="w-4 h-4" />
              <span>New RFQ</span>
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="table">
            <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
              <tr>
                <th>Title</th>
                <th>Part</th>
                <th>Currency</th>
                <th>Deadline</th>
                {!isSupplier && <th>Invited</th>}
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={isSupplier ? 5 : 6} className="text-center py-8">
                    <span className="loading loading-spinner loading-sm" />
                  </td>
                </tr>
              )}

              {!loading && rfqs.length === 0 && (
                <tr>
                  <td
                    colSpan={isSupplier ? 5 : 6}
                    className="text-center py-8 text-base-content/60"
                  >
                    {isSupplier
                      ? 'No RFQ invitations yet.'
                      : 'No RFQs yet. Click "New RFQ" to create one.'}
                  </td>
                </tr>
              )}

              {!loading &&
                rfqs.map((rfq) => (
                  <tr
                    key={rfq._id}
                    className="hover cursor-pointer"
                    onClick={() => navigate(`/rfqs/${rfq._id}`)}
                  >
                    <td className="font-medium whitespace-nowrap">{rfq.title}</td>
                    <td className="text-sm whitespace-nowrap">
                      <span className="font-mono text-xs text-base-content/60 mr-2">
                        {rfq.partId?.partNumber}
                      </span>
                      {rfq.partId?.name}
                    </td>
                    <td className="font-mono text-xs">{rfq.currency}</td>
                    <td className="text-xs whitespace-nowrap">
                      {new Date(rfq.deadline).toLocaleDateString()}
                    </td>
                    {!isSupplier && (
                      <td className="text-xs whitespace-nowrap">
                        {rfq.bidList.length} supplier{rfq.bidList.length === 1 ? '' : 's'}
                      </td>
                    )}
                    <td>
                      <span className={`badge badge-sm capitalize ${STATUS_BADGE[rfq.status]}`}>
                        {rfq.status}
                      </span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-base-200 bg-base-100 text-xs text-base-content/70">
          <span>
            Showing {startRow}–{endRow} of {total}
          </span>
          <div className="join">
            <button
              type="button"
              className="btn btn-xs btn-outline join-item"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <span className="btn btn-xs btn-ghost join-item pointer-events-none">
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-xs btn-outline join-item"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* New RFQ Modal */}
      {modalOpen && (
        <dialog className="modal modal-open">
          <div className="modal-box max-w-lg">
            <h3 className="font-semibold text-lg mb-3">Create New RFQ</h3>

            {formError && (
              <div role="alert" className="alert alert-error text-sm py-2 mb-3">
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreateRfq} className="flex flex-col gap-3">
              <label className="form-control w-full">
                <div className="label pb-1">
                  <span className="label-text text-sm font-medium">Title</span>
                </div>
                <input
                  type="text"
                  className="input input-bordered input-sm w-full"
                  placeholder="e.g. Q1 Brake Caliper Sourcing"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </label>

              <label className="form-control w-full">
                <div className="label pb-1">
                  <span className="label-text text-sm font-medium">Part</span>
                </div>
                <select
                  className="select select-bordered select-sm w-full"
                  value={partId}
                  onChange={(e) => setPartId(e.target.value)}
                  required
                >
                  {parts.map((part) => (
                    <option key={part._id} value={part._id}>
                      {part.partNumber} — {part.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="form-control w-full">
                  <div className="label pb-1">
                    <span className="label-text text-sm font-medium">Currency</span>
                  </div>
                  <select
                    className="select select-bordered select-sm w-full"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                  >
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="INR">INR</option>
                    <option value="JPY">JPY</option>
                  </select>
                </label>

                <label className="form-control w-full">
                  <div className="label pb-1">
                    <span className="label-text text-sm font-medium">Deadline</span>
                  </div>
                  <input
                    type="date"
                    className="input input-bordered input-sm w-full"
                    min={todayDate()}
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    required
                  />
                </label>
              </div>

              <div>
                <p className="text-sm font-medium mb-1.5">Bid List</p>
                <BidListPicker
                  suppliers={suppliers}
                  selectedIds={selectedIds}
                  onChange={setSelectedIds}
                />
              </div>

              <div className="modal-action mt-2">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-sm btn-primary"
                  disabled={creating}
                >
                  {creating ? 'Creating...' : 'Create RFQ'}
                </button>
              </div>
            </form>
          </div>
          <div className="modal-backdrop bg-black/30" onClick={() => setModalOpen(false)} />
        </dialog>
      )}
    </div>
  );
}
