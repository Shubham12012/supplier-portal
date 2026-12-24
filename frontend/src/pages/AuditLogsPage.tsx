import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { AuthSession } from '../types';

interface AuditActor {
  _id: string;
  name: string;
  email: string;
  role: string;
}

interface AuditLogEntry {
  _id: string;
  actorId: AuditActor | string | null;
  actorRole: string;
  action: string;
  entityType: 'supplier' | 'rfq' | 'quote' | 'award';
  entityId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  timestamp: string;
}

const PAGE_LIMIT = 15;

const ENTITY_BADGE: Record<string, string> = {
  supplier: 'badge-info',
  rfq: 'badge-primary',
  quote: 'badge-warning',
  award: 'badge-success',
};

function formatSummary(data?: Record<string, unknown>): string {
  if (!data || Object.keys(data).length === 0) {
    return '—';
  }
  return Object.entries(data)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => {
      if (Array.isArray(value)) {
        return `${key}: ${value.length} item(s)`;
      }
      return `${key}: ${String(value)}`;
    })
    .join(', ');
}

function getActorLabel(actor: AuditLogEntry['actorId']): string {
  if (actor && typeof actor === 'object' && 'name' in actor) {
    return actor.name;
  }
  return 'System';
}

interface AuditLogsPageProps {
  session: AuthSession;
}

export function AuditLogsPage({ session }: AuditLogsPageProps) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));
  const startRow = total === 0 ? 0 : (page - 1) * PAGE_LIMIT + 1;
  const endRow = Math.min(page * PAGE_LIMIT, total);

  useEffect(() => {
    async function fetchLogs() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_LIMIT),
        });
        if (entityType) {
          params.set('entityType', entityType);
        }

        const res = await apiFetch(`/api/audit-logs?${params.toString()}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Failed to load audit logs');
          return;
        }
        setLogs(data.logs);
        setTotal(data.total);
      } catch {
        setError('Cannot reach the server');
      } finally {
        setLoading(false);
      }
    }

    fetchLogs();
  }, [page, entityType, session.token]);

  function handleFilterChange(value: string) {
    setEntityType(value);
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div role="alert" className="alert alert-error text-sm py-2">
          <span>{error}</span>
        </div>
      )}

      {/* Filter toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <select
          className="select select-bordered select-sm w-full sm:w-52 bg-base-100"
          value={entityType}
          onChange={(e) => handleFilterChange(e.target.value)}
        >
          <option value="">All entity types</option>
          <option value="supplier">Supplier</option>
          <option value="rfq">RFQ</option>
          <option value="quote">Quote</option>
          <option value="award">Award</option>
        </select>

        <span className="text-xs text-base-content/60">
          {total} {total === 1 ? 'entry' : 'entries'} (append-only)
        </span>
      </div>

      {/* Audit logs table */}
      <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table">
            <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Role</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Before</th>
                <th>After</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="text-center py-8">
                    <span className="loading loading-spinner loading-sm" />
                  </td>
                </tr>
              )}

              {!loading && logs.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-base-content/60">
                    No audit entries yet.
                  </td>
                </tr>
              )}

              {!loading &&
                logs.map((entry) => (
                  <tr key={entry._id} className="hover">
                    <td className="text-xs whitespace-nowrap text-base-content/70">
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td className="font-medium whitespace-nowrap">
                      {getActorLabel(entry.actorId)}
                    </td>
                    <td className="capitalize text-xs whitespace-nowrap">
                      {entry.actorRole}
                    </td>
                    <td className="font-mono text-xs whitespace-nowrap">{entry.action}</td>
                    <td>
                      <span
                        className={`badge badge-sm badge-outline capitalize ${
                          ENTITY_BADGE[entry.entityType] || 'badge-ghost'
                        }`}
                      >
                        {entry.entityType}
                      </span>
                    </td>
                    <td className="text-xs text-base-content/70 max-w-52 truncate">
                      {formatSummary(entry.before)}
                    </td>
                    <td className="text-xs max-w-52 truncate">
                      {formatSummary(entry.after)}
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
    </div>
  );
}
