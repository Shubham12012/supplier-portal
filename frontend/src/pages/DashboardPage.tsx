import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Box, Building2, ClipboardList, FileText } from 'lucide-react';
import { apiFetch } from '../api';
import { SummaryCards } from '../components/SummaryCards';
import { AuthSession } from '../types';

interface RfqSummaryRow {
  _id: string;
  title: string;
  status: 'draft' | 'approved' | 'sent' | 'closed';
  deadline: string;
  partId?: { partNumber: string; name: string };
}

interface RfqSummaryCounts {
  total: number;
  draft: number;
  approved: number;
  sent: number;
  closed: number;
}

interface SupplierSummaryCounts {
  total: number;
  Candidate: number;
  Approved: number;
  Active: number;
  Blocked: number;
}

const STATUS_BADGE: Record<RfqSummaryRow['status'], string> = {
  draft: 'badge-ghost',
  approved: 'badge-info',
  sent: 'badge-primary',
  closed: 'badge-neutral',
};

interface DashboardPageProps {
  session: AuthSession;
}

export function DashboardPage({ session }: DashboardPageProps) {
  const navigate = useNavigate();
  const { user, token } = session;
  const { role } = user;
  const isSupplier = role === 'supplier';
  const isManager = role === 'manager';

  const [rfqs, setRfqs] = useState<RfqSummaryRow[]>([]);
  const [rfqSummary, setRfqSummary] = useState<RfqSummaryCounts>({
    total: 0,
    draft: 0,
    approved: 0,
    sent: 0,
    closed: 0,
  });
  const [supplierSummary, setSupplierSummary] = useState<SupplierSummaryCounts>({
    total: 0,
    Candidate: 0,
    Approved: 0,
    Active: 0,
    Blocked: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const headers = { Authorization: `Bearer ${token}` };
        const rfqRes = await apiFetch('/api/rfqs?page=1&limit=5', { headers });
        if (rfqRes.ok) {
          const rfqData = await rfqRes.json();
          setRfqs(rfqData.rfqs ?? []);
          if (rfqData.summary) {
            setRfqSummary(rfqData.summary);
          }
        }

        if (!isSupplier) {
          const supRes = await apiFetch('/api/suppliers?page=1&limit=1', { headers });
          if (supRes.ok) {
            const supData = await supRes.json();
            if (supData.summary) {
              setSupplierSummary(supData.summary);
            }
          }
        }
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [token, isSupplier]);

  const draftRfqs = rfqs.filter((r) => r.status === 'draft');

  return (
    <div className="flex flex-col gap-5">
      {/* Greeting header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Welcome, {user.name}</h2>
          <p className="text-xs text-base-content/60 capitalize">
            {role} workspace · {user.email}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-sm btn-primary gap-1.5"
            onClick={() => navigate('/rfqs')}
          >
            <FileText className="w-4 h-4" />
            <span>{isSupplier ? 'My Invitations' : 'RFQs'}</span>
          </button>

          {!isSupplier && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-outline gap-1.5"
                onClick={() => navigate('/suppliers')}
              >
                <Building2 className="w-4 h-4" />
                <span>Suppliers</span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline gap-1.5"
                onClick={() => navigate('/parts')}
              >
                <Box className="w-4 h-4" />
                <span>Parts</span>
              </button>
            </>
          )}

          {isManager && (
            <button
              type="button"
              className="btn btn-sm btn-outline gap-1.5"
              onClick={() => navigate('/audit-logs')}
            >
              <ClipboardList className="w-4 h-4" />
              <span>Audit Logs</span>
            </button>
          )}
        </div>
      </div>

      {/* Role-aware RFQ summary cards */}
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {isSupplier ? 'My Invitations' : 'RFQ Overview'}
        </h3>
        <SummaryCards
          items={
            isSupplier
              ? [
                  { label: 'Invited', value: rfqSummary.total },
                  { label: 'Open (Sent)', value: rfqSummary.sent, dotClass: 'bg-primary' },
                  { label: 'Closed', value: rfqSummary.closed, dotClass: 'bg-slate-400' },
                ]
              : [
                  { label: 'Total RFQs', value: rfqSummary.total },
                  { label: 'Draft', value: rfqSummary.draft, dotClass: 'bg-slate-400' },
                  { label: 'Approved', value: rfqSummary.approved, dotClass: 'bg-info' },
                  { label: 'Sent', value: rfqSummary.sent, dotClass: 'bg-primary' },
                  { label: 'Closed', value: rfqSummary.closed, dotClass: 'bg-neutral' },
                ]
          }
        />
      </div>

      {/* Internal staff also see Supplier summary */}
      {!isSupplier && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Supplier Overview
          </h3>
          <SummaryCards
            items={[
              { label: 'Total Suppliers', value: supplierSummary.total },
              { label: 'Candidate', value: supplierSummary.Candidate, dotClass: 'bg-slate-400' },
              { label: 'Approved', value: supplierSummary.Approved, dotClass: 'bg-info' },
              { label: 'Active', value: supplierSummary.Active, dotClass: 'bg-success' },
              { label: 'Blocked', value: supplierSummary.Blocked, dotClass: 'bg-error' },
            ]}
          />
        </div>
      )}

      {/* Manager callout for RFQs awaiting approval */}
      {isManager && !loading && draftRfqs.length > 0 && (
        <div className="card bg-amber-50 border border-amber-200 shadow-sm">
          <div className="card-body p-4 gap-2">
            <h3 className="font-semibold text-sm text-amber-900">
              Pending Approval ({draftRfqs.length})
            </h3>
            <div className="flex flex-col divide-y divide-amber-200/70">
              {draftRfqs.map((rfq) => (
                <button
                  key={rfq._id}
                  type="button"
                  onClick={() => navigate(`/rfqs/${rfq._id}`)}
                  className="py-2 flex items-center justify-between gap-2 text-left text-sm hover:opacity-80"
                >
                  <span className="font-medium text-amber-950 truncate">{rfq.title}</span>
                  <span className="text-xs text-amber-800 inline-flex items-center gap-1 shrink-0">
                    Review <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Recent RFQs table */}
      <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-base-200">
          <h3 className="font-semibold text-sm">
            {isSupplier ? 'Recent Invitations' : 'Recent RFQs'}
          </h3>
          <button
            type="button"
            className="btn btn-xs btn-ghost gap-1 text-primary"
            onClick={() => navigate('/rfqs')}
          >
            <span>View all</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="table">
            <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
              <tr>
                <th>Title</th>
                <th>Part</th>
                <th>Deadline</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={4} className="text-center py-6">
                    <span className="loading loading-spinner loading-sm" />
                  </td>
                </tr>
              )}
              {!loading && rfqs.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center py-6 text-sm text-base-content/60">
                    {isSupplier ? 'No RFQ invitations yet.' : 'No RFQs created yet.'}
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
                    <td className="text-xs whitespace-nowrap">
                      <span className="font-mono text-base-content/60 mr-1.5">
                        {rfq.partId?.partNumber}
                      </span>
                      {rfq.partId?.name}
                    </td>
                    <td className="text-xs whitespace-nowrap">
                      {new Date(rfq.deadline).toLocaleDateString()}
                    </td>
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
      </div>
    </div>
  );
}
