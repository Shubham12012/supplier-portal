import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { apiFetch } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { SummaryCards } from '../components/SummaryCards';
import { AuthSession } from '../types';

type SupplierState = 'Candidate' | 'Approved' | 'Active' | 'Blocked';

interface Supplier {
  _id: string;
  name: string;
  country: string;
  state: SupplierState;
  code?: string;
}

interface StateAction {
  label: string;
  toState: SupplierState;
  btnClass: string;
  confirmClass: string;
}

interface PendingAction {
  supplier: Supplier;
  action: StateAction;
}

interface SupplierSummaryCounts {
  total: number;
  Candidate: number;
  Approved: number;
  Active: number;
  Blocked: number;
}

const EMPTY_SUMMARY: SupplierSummaryCounts = {
  total: 0,
  Candidate: 0,
  Approved: 0,
  Active: 0,
  Blocked: 0,
};

const PAGE_LIMIT = 10;

const STATE_BADGE: Record<SupplierState, string> = {
  Candidate: 'badge-ghost',
  Approved: 'badge-info',
  Active: 'badge-success',
  Blocked: 'badge-error',
};

// Approved -> Active is automatic on award approval, never a manual button.
const STATE_ACTIONS: Record<SupplierState, StateAction[]> = {
  Candidate: [
    { label: 'Approve', toState: 'Approved', btnClass: 'btn-primary', confirmClass: 'btn-primary' },
    { label: 'Block', toState: 'Blocked', btnClass: 'btn-error btn-outline', confirmClass: 'btn-error' },
  ],
  Approved: [
    { label: 'Block', toState: 'Blocked', btnClass: 'btn-error btn-outline', confirmClass: 'btn-error' },
  ],
  Active: [
    { label: 'Block', toState: 'Blocked', btnClass: 'btn-error btn-outline', confirmClass: 'btn-error' },
  ],
  Blocked: [
    { label: 'Reinstate', toState: 'Candidate', btnClass: 'btn-outline', confirmClass: 'btn-primary' },
  ],
};

interface SuppliersPageProps {
  session: AuthSession;
}

export function SuppliersPage({ session }: SuppliersPageProps) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [summary, setSummary] = useState<SupplierSummaryCounts>(EMPTY_SUMMARY);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const isManager = session.user.role === 'manager';
  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));
  const startRow = total === 0 ? 0 : (page - 1) * PAGE_LIMIT + 1;
  const endRow = Math.min(page * PAGE_LIMIT, total);

  // Small debounce so we don't call the API on every single keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    async function fetchSuppliers() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_LIMIT),
        });
        if (searchQuery) {
          params.set('search', searchQuery);
        }

        const res = await apiFetch(`/api/suppliers?${params.toString()}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Failed to load suppliers');
          return;
        }
        setSuppliers(data.suppliers);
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

    fetchSuppliers();
  }, [page, searchQuery, session.token]);

  async function confirmStateChange() {
    if (!pendingAction) {
      return;
    }

    const { supplier, action } = pendingAction;
    setPendingAction(null);
    setError('');
    setUpdatingId(supplier._id);

    try {
      const res = await apiFetch(`/api/suppliers/${supplier._id}/state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ toState: action.toState }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to update supplier state');
        return;
      }
      setSuppliers((prev) =>
        prev.map((s) => (s._id === supplier._id ? data.supplier : s)),
      );
      setSummary((prev) => ({
        ...prev,
        [supplier.state]: Math.max(0, prev[supplier.state] - 1),
        [action.toState]: prev[action.toState] + 1,
      }));
    } catch {
      setError('Cannot reach the server');
    } finally {
      setUpdatingId(null);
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
        items={[
          { label: 'Total', value: summary.total },
          { label: 'Candidate', value: summary.Candidate, dotClass: 'bg-slate-400' },
          { label: 'Approved', value: summary.Approved, dotClass: 'bg-info' },
          { label: 'Active', value: summary.Active, dotClass: 'bg-success' },
          { label: 'Blocked', value: summary.Blocked, dotClass: 'bg-error' },
        ]}
      />

      {/* Search bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <label className="input input-bordered input-sm flex items-center gap-2 w-full sm:w-80 bg-base-100">
          <Search className="w-4 h-4 text-base-content/50 shrink-0" />
          <input
            type="text"
            className="grow"
            placeholder="Search by name, country, or code..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>
        <span className="text-xs text-base-content/60">
          {total} {total === 1 ? 'supplier' : 'suppliers'}
        </span>
      </div>

      {/* Suppliers table */}
      <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table">
            <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
              <tr>
                <th>Supplier</th>
                <th>Country</th>
                <th>Code</th>
                <th>State</th>
                {isManager && <th className="text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={isManager ? 5 : 4} className="text-center py-8">
                    <span className="loading loading-spinner loading-sm" />
                  </td>
                </tr>
              )}

              {!loading && suppliers.length === 0 && (
                <tr>
                  <td
                    colSpan={isManager ? 5 : 4}
                    className="text-center py-8 text-base-content/60"
                  >
                    No suppliers found.
                  </td>
                </tr>
              )}

              {!loading &&
                suppliers.map((supplier) => (
                  <tr key={supplier._id} className="hover">
                    <td className="font-medium whitespace-nowrap">{supplier.name}</td>
                    <td className="whitespace-nowrap">{supplier.country}</td>
                    <td className="font-mono text-xs whitespace-nowrap">
                      {supplier.code || '—'}
                    </td>
                    <td>
                      <span className={`badge badge-sm ${STATE_BADGE[supplier.state]}`}>
                        {supplier.state}
                      </span>
                    </td>
                    {isManager && (
                      <td>
                        <div className="flex justify-end gap-2">
                          {STATE_ACTIONS[supplier.state].map((action) => (
                            <button
                              key={action.toState}
                              type="button"
                              className={`btn btn-xs whitespace-nowrap ${action.btnClass}`}
                              disabled={updatingId === supplier._id}
                              onClick={() => setPendingAction({ supplier, action })}
                            >
                              {action.label}
                            </button>
                          ))}
                        </div>
                      </td>
                    )}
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

      <ConfirmModal
        open={Boolean(pendingAction)}
        title={pendingAction ? `${pendingAction.action.label} supplier?` : ''}
        message={
          pendingAction
            ? `Change ${pendingAction.supplier.name} from '${pendingAction.supplier.state}' to '${pendingAction.action.toState}'?`
            : ''
        }
        confirmLabel={pendingAction?.action.label ?? 'Confirm'}
        confirmClass={pendingAction?.action.confirmClass ?? 'btn-primary'}
        onConfirm={confirmStateChange}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
