import { ChangeEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Edit2,
  Eye,
  Lock,
  MessageSquare,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { connectSocket } from '../socket';
import { AuthSession } from '../types';
import { RfqStatus } from '../pages/RfqsPage';
import { ShortlistItem } from './RfqAwardSection';

interface QuoteField {
  value: number | string | null;
  originalValue: number | string | null;
  correctedValue?: number | string | null;
  sourceHeader?: string | null;
  confidence: number;
  flagged: boolean;
  reason?: string | null;
}

interface QuoteRow {
  rowIndex: number;
  partNumber: string | null;
  fields: Record<string, QuoteField>;
  flagCount: number;
}

interface RevisionItem {
  rowIndex?: number;
  field: string;
  kind: 'flag' | 'buyer_edit';
  originalValue: number | string | null;
  requestedValue?: number | string | null;
  reason?: string | null;
}

interface QuoteSupplier {
  _id: string;
  name: string;
  country: string;
  code?: string;
}

interface QuoteActor {
  _id: string;
  name: string;
}

interface QuoteRecord {
  _id: string;
  rfqId: string;
  supplierId: QuoteSupplier;
  version: number;
  filename: string;
  processingStatus: 'pending' | 'processing' | 'completed' | 'failed';
  processingError?: string;
  rows?: QuoteRow[];
  fields?: Record<string, QuoteField>;
  unmappedColumns?: string[];
  flagCount?: number;
  revisionItems?: RevisionItem[];
  revisionNote?: string;
  revisionRequestedBy?: QuoteActor | string;
  revisionRequestedAt?: string;
  submittedAt: string;
}

const COMPARE_FIELDS: { key: string; label: string }[] = [
  { key: 'material', label: 'Material' },
  { key: 'process', label: 'Process' },
  { key: 'overhead', label: 'Overhead' },
  { key: 'tooling', label: 'Tooling' },
  { key: 'logistics', label: 'Logistics' },
  { key: 'margin', label: 'Margin' },
  { key: 'total_unit_price', label: 'Total Unit Price' },
  { key: 'currency', label: 'Currency' },
];

const FIELD_LABELS: Record<string, string> = {
  part_number: 'Part Number',
  ...Object.fromEntries(COMPARE_FIELDS.map((f) => [f.key, f.label])),
};

const STATUS_BADGE: Record<QuoteRecord['processingStatus'], string> = {
  pending: 'badge-ghost',
  processing: 'badge-info',
  completed: 'badge-success',
  failed: 'badge-error',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getSupplierStatusLabel(status: QuoteRecord['processingStatus']): string {
  if (status === 'completed') return 'Received';
  return status;
}

function getRevisionAuthor(by: QuoteRecord['revisionRequestedBy']): string {
  if (by && typeof by === 'object' && 'name' in by) {
    return by.name;
  }
  return 'Buyer';
}

function formatVal(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return 'empty';
  return String(val);
}

// Always return rows[]; fall back to legacy single-row `fields` for older quotes.
function getQuoteRows(quote: QuoteRecord): QuoteRow[] {
  if (Array.isArray(quote.rows) && quote.rows.length > 0) {
    return quote.rows;
  }
  if (quote.fields && Object.keys(quote.fields).length > 0) {
    const pn = quote.fields.part_number?.value;
    return [
      {
        rowIndex: 0,
        partNumber: pn !== null && pn !== undefined ? String(pn) : null,
        fields: quote.fields,
        flagCount: quote.flagCount ?? 0,
      },
    ];
  }
  return [];
}

function getRevisionKey(item: RevisionItem): string {
  return `${item.rowIndex ?? 0}:${item.field}`;
}

// Build checklist items across ALL rows from every flagged field AND every buyer-edited field.
function buildRevisionCandidates(quote: QuoteRecord): RevisionItem[] {
  const items: RevisionItem[] = [];
  const rows = getQuoteRows(quote);

  for (const row of rows) {
    for (const [key, fieldData] of Object.entries(row.fields ?? {})) {
      const wasEdited = fieldData.correctedValue !== undefined;
      if (wasEdited) {
        items.push({
          rowIndex: row.rowIndex,
          field: key,
          kind: 'buyer_edit',
          originalValue: fieldData.originalValue,
          requestedValue: fieldData.correctedValue,
          reason: `Buyer updated from ${formatVal(fieldData.originalValue)} to ${formatVal(fieldData.correctedValue)}`,
        });
      } else if (fieldData.flagged) {
        items.push({
          rowIndex: row.rowIndex,
          field: key,
          kind: 'flag',
          originalValue: fieldData.originalValue,
          reason: fieldData.reason || 'Needs review',
        });
      }
    }
  }

  return items;
}

interface RfqQuotesSectionProps {
  session: AuthSession;
  rfqId: string;
  rfqStatus: RfqStatus;
  shortlist?: ShortlistItem[];
  canShortlist?: boolean;
  onToggleShortlist?: (item: ShortlistItem) => void;
}

export function RfqQuotesSection({
  session,
  rfqId,
  rfqStatus,
  shortlist = [],
  canShortlist = false,
  onToggleShortlist,
}: RfqQuotesSectionProps) {
  const [quotes, setQuotes] = useState<QuoteRecord[]>([]);
  const [canUpload, setCanUpload] = useState(true);
  const [uploadLockReason, setUploadLockReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  // Inline edit state for buyer cell corrections
  const [editingCell, setEditingCell] = useState<{
    quoteId: string;
    rowIndex: number;
    field: string;
    draftValue: string;
  } | null>(null);
  const [savingCell, setSavingCell] = useState(false);

  // Buyer "Request Revision" checklist modal state
  const [revisionQuote, setRevisionQuote] = useState<QuoteRecord | null>(null);
  const [revisionCandidates, setRevisionCandidates] = useState<RevisionItem[]>([]);
  const [checkedFields, setCheckedFields] = useState<string[]>([]);
  const [revisionNote, setRevisionNote] = useState('');
  const [sendingRevision, setSendingRevision] = useState(false);

  // Supplier / Buyer "View Requested Changes" modal state
  const [viewingRevision, setViewingRevision] = useState<QuoteRecord | null>(null);

  const { role } = session.user;
  const isBuyer = role === 'buyer';
  const isSupplier = role === 'supplier';

  async function fetchQuotes() {
    try {
      const res = await apiFetch(`/api/rfqs/${rfqId}/quotes`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to load quotes');
        return;
      }
      setQuotes(data.quotes);
      if (typeof data.canUpload === 'boolean') {
        setCanUpload(data.canUpload);
      }
      setUploadLockReason(data.uploadLockReason ?? null);
    } catch {
      setError('Cannot reach the server');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchQuotes();
  }, [rfqId, session.token]);

  // Live refresh over WebSocket whenever a quote on this RFQ is uploaded, processed, or revised.
  useEffect(() => {
    const socket = connectSocket(session.token);
    function handleQuoteUpdated(payload: { rfqId?: string }) {
      if (payload?.rfqId === rfqId) {
        fetchQuotes();
      }
    }

    socket.on('quote:updated', handleQuoteUpdated);
    return () => {
      socket.off('quote:updated', handleQuoteUpdated);
    };
  }, [rfqId, session.token]);

  // Safety fallback poll (3s) only while any uploaded workbook is still in flight.
  useEffect(() => {
    const hasInFlight = quotes.some(
      (q) => q.processingStatus === 'pending' || q.processingStatus === 'processing',
    );
    if (!hasInFlight) {
      return;
    }

    const timer = setInterval(() => {
      fetchQuotes();
    }, 3000);
    return () => clearInterval(timer);
  }, [quotes]);

  async function downloadWithAuth(url: string, fallbackName: string) {
    setError('');
    try {
      const res = await apiFetch(url, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Download failed');
        return;
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fallbackName;
      link.click();
      URL.revokeObjectURL(blobUrl);
    } catch {
      setError('Cannot reach the server');
    }
  }

  function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    setError('');
    setSelectedFile(file);
  }

  async function handleConfirmUpload() {
    if (!selectedFile) {
      return;
    }

    setError('');
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', selectedFile);

      const res = await apiFetch(`/api/rfqs/${rfqId}/quotes`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Upload failed');
        return;
      }
      setSelectedFile(null);
      await fetchQuotes();
    } catch {
      setError('Cannot reach the server');
    } finally {
      setUploading(false);
    }
  }

  async function saveCorrection() {
    if (!editingCell) {
      return;
    }
    setSavingCell(true);
    setError('');
    try {
      const res = await apiFetch(`/api/quotes/${editingCell.quoteId}/fields`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          rowIndex: editingCell.rowIndex,
          field: editingCell.field,
          value: editingCell.draftValue,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to save correction');
        return;
      }
      setEditingCell(null);
      await fetchQuotes();
    } catch {
      setError('Cannot reach the server');
    } finally {
      setSavingCell(false);
    }
  }

  function openRevisionModal(quote: QuoteRecord) {
    const candidates = buildRevisionCandidates(quote);
    setRevisionQuote(quote);
    setRevisionCandidates(candidates);
    // Pre-check all flagged + buyer-edited fields so buyer can uncheck anything they don't want sent.
    setCheckedFields(candidates.map((item) => getRevisionKey(item)));
    setRevisionNote(quote.revisionNote || '');
  }

  function toggleRevisionField(key: string) {
    setCheckedFields((prev) =>
      prev.includes(key) ? prev.filter((f) => f !== key) : [...prev, key],
    );
  }

  async function handleSendRevision() {
    if (!revisionQuote) {
      return;
    }
    const selectedItems = revisionCandidates.filter((item) =>
      checkedFields.includes(getRevisionKey(item)),
    );
    if (selectedItems.length === 0 && !revisionNote.trim()) {
      return;
    }

    setSendingRevision(true);
    setError('');
    try {
      const res = await apiFetch(`/api/quotes/${revisionQuote._id}/revision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          items: selectedItems,
          note: revisionNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to send revision request');
        return;
      }
      setRevisionQuote(null);
      setRevisionCandidates([]);
      setCheckedFields([]);
      setRevisionNote('');
      await fetchQuotes();
    } catch {
      setError('Cannot reach the server');
    } finally {
      setSendingRevision(false);
    }
  }

  // Group latest version per supplier, then expand EVERY row as its own comparison column.
  const latestBySupplier: QuoteRecord[] = [];
  const seenSuppliers = new Set<string>();
  for (const quote of quotes) {
    const sid = quote.supplierId?._id;
    if (sid && !seenSuppliers.has(sid)) {
      seenSuppliers.add(sid);
      latestBySupplier.push(quote);
    }
  }

  const comparisonColumns: { quote: QuoteRecord; row: QuoteRow | null; totalRows: number }[] = [];
  for (const quote of latestBySupplier) {
    const rows = getQuoteRows(quote);
    if (rows.length === 0) {
      comparisonColumns.push({ quote, row: null, totalRows: 0 });
    } else {
      for (const row of rows) {
        comparisonColumns.push({ quote, row, totalRows: rows.length });
      }
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div role="alert" className="alert alert-error text-sm py-2">
          <span>{error}</span>
        </div>
      )}

      {/* Supplier upload bar */}
      {isSupplier && (
        <div className="card bg-base-100 border border-base-300 shadow-sm">
          <div className="card-body p-4 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-sm">Submit or Revise Cost Breakdown</h3>
                <p className="text-xs text-base-content/60">
                  Enter numeric unit costs (e.g. 42.50) in the Excel template. Each submission creates a new version.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-outline btn-sm gap-1.5"
                  onClick={() =>
                    downloadWithAuth('/api/quotes/template', 'cost_breakdown_template.xlsx')
                  }
                >
                  <Download className="w-4 h-4" />
                  <span>Download Template</span>
                </button>

                {rfqStatus === 'sent' && canUpload ? (
                  <label className="btn btn-primary btn-sm gap-1.5">
                    <Upload className="w-4 h-4" />
                    <span>Select .xlsx</span>
                    <input
                      type="file"
                      accept=".xlsx"
                      className="hidden"
                      disabled={uploading}
                      onChange={handleFileSelect}
                    />
                  </label>
                ) : (
                  <span className="badge badge-neutral badge-sm gap-1">
                    <Lock className="w-3 h-3" />
                    <span>Uploads locked</span>
                  </span>
                )}
              </div>
            </div>

            {!canUpload && uploadLockReason && (
              <div className="rounded-lg border border-base-300 bg-slate-50 px-3 py-2 text-xs text-slate-600 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                <span>{uploadLockReason}</span>
              </div>
            )}

            {/* Stage selected file for explicit confirmation before creating a new version */}
            {selectedFile && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-mono text-xs truncate">{selectedFile.name}</p>
                  <p className="text-[11px] text-base-content/60">
                    {formatFileSize(selectedFile.size)} · Ready to submit as a new quote version
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    disabled={uploading}
                    onClick={() => setSelectedFile(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    disabled={uploading}
                    onClick={handleConfirmUpload}
                  >
                    {uploading ? 'Submitting...' : 'Submit Quote'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Buyer / Manager side-by-side quote comparison grid */}
      {!isSupplier && (
        <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-base-200">
            <h3 className="font-semibold text-sm">
              Quote Comparison ({latestBySupplier.length} supplier
              {latestBySupplier.length === 1 ? '' : 's'})
            </h3>
            <span className="text-xs text-base-content/60">
              Internal buyer review · Amber cells are flagged by automated checks
            </span>
          </div>

          {loading ? (
            <div className="flex justify-center py-8">
              <span className="loading loading-spinner loading-sm" />
            </div>
          ) : latestBySupplier.length === 0 ? (
            <p className="text-sm text-base-content/60 text-center py-8">
              No quotes submitted yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
                  <tr>
                    <th>Field</th>
                    {comparisonColumns.map(({ quote, row, totalRows }) => {
                      const colKey = `${quote._id}-${row?.rowIndex ?? 'empty'}`;
                      const hasRevision = Boolean(quote.revisionRequestedAt);
                      const isFirstColForQuote = !row || row.rowIndex === 0;
                      const colFlags = row ? row.flagCount : quote.flagCount ?? 0;

                      return (
                        <th key={colKey} className="min-w-60 align-top">
                          <div className="flex flex-col gap-1 normal-case tracking-normal">
                            <span className="font-semibold text-slate-800">
                              {quote.supplierId.name}
                            </span>

                            {totalRows > 1 && row && (
                              <span className="text-[11px] font-medium text-primary">
                                Row {row.rowIndex + 1}
                                {row.partNumber ? ` · ${row.partNumber}` : ''}
                              </span>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="badge badge-xs badge-ghost">v{quote.version}</span>
                              <span
                                className={`badge badge-xs capitalize ${
                                  STATUS_BADGE[quote.processingStatus]
                                }`}
                              >
                                {quote.processingStatus}
                              </span>
                              {colFlags > 0 && (
                                <span className="badge badge-xs badge-warning">
                                  {colFlags} flag{colFlags === 1 ? '' : 's'}
                                </span>
                              )}
                            </div>

                            {isFirstColForQuote && hasRevision && (
                              <button
                                type="button"
                                className="badge badge-xs badge-info badge-outline w-fit gap-1 mt-0.5 font-normal cursor-pointer"
                                onClick={() => setViewingRevision(quote)}
                              >
                                Revision sent ·{' '}
                                {new Date(quote.revisionRequestedAt!).toLocaleDateString()} ·{' '}
                                {getRevisionAuthor(quote.revisionRequestedBy)}
                              </button>
                            )}

                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              {isBuyer &&
                                canShortlist &&
                                quote.processingStatus === 'completed' &&
                                row &&
                                onToggleShortlist && (() => {
                                  const isShortlisted = shortlist.some(
                                    (s) =>
                                      s.quoteId === quote._id && s.rowIndex === row.rowIndex,
                                  );
                                  return (
                                    <button
                                      type="button"
                                      className={`btn btn-xs gap-1 px-1.5 font-normal ${
                                        isShortlisted
                                          ? 'btn-success btn-outline'
                                          : 'btn-primary btn-outline'
                                      }`}
                                      onClick={() =>
                                        onToggleShortlist({
                                          quoteId: quote._id,
                                          supplierId: quote.supplierId._id,
                                          supplierName: quote.supplierId.name,
                                          rowIndex: row.rowIndex,
                                          partNumber: row.partNumber,
                                          totalUnitPrice:
                                            row.fields?.total_unit_price?.value ?? null,
                                          currency:
                                            row.fields?.currency?.value != null
                                              ? String(row.fields.currency.value)
                                              : null,
                                          version: quote.version,
                                        })
                                      }
                                    >
                                      {isShortlisted ? (
                                        <>
                                          <Check className="w-3 h-3" />
                                          <span>Shortlisted</span>
                                        </>
                                      ) : (
                                        <>
                                          <Plus className="w-3 h-3" />
                                          <span>Shortlist</span>
                                        </>
                                      )}
                                    </button>
                                  );
                                })()}

                              {isFirstColForQuote && (
                                <button
                                  type="button"
                                  className="btn btn-xs btn-ghost gap-1 px-1.5 font-normal"
                                  onClick={() =>
                                    downloadWithAuth(
                                      `/api/quotes/${quote._id}/file`,
                                      quote.filename,
                                    )
                                  }
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Download</span>
                                </button>
                              )}

                              {isFirstColForQuote && isBuyer && (
                                <button
                                  type="button"
                                  className="btn btn-xs btn-ghost gap-1 px-1.5 font-normal text-primary"
                                  onClick={() => openRevisionModal(quote)}
                                >
                                  <MessageSquare className="w-3 h-3" />
                                  <span>Request Revision</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {COMPARE_FIELDS.map(({ key, label }) => (
                    <tr key={key} className={key === 'total_unit_price' ? 'font-semibold' : ''}>
                      <td className="text-sm whitespace-nowrap bg-slate-50/50">{label}</td>
                      {comparisonColumns.map(({ quote, row }) => {
                        const rowIndex = row?.rowIndex ?? 0;
                        const colKey = `${quote._id}-${rowIndex}`;
                        const fieldData = row?.fields?.[key];
                        const isEditing =
                          editingCell?.quoteId === quote._id &&
                          editingCell.rowIndex === rowIndex &&
                          editingCell.field === key;

                        if (quote.processingStatus !== 'completed') {
                          return (
                            <td key={colKey} className="text-xs text-base-content/60">
                              {quote.processingStatus === 'failed'
                                ? quote.processingError || 'Extraction failed'
                                : 'Processing...'}
                            </td>
                          );
                        }

                        if (!fieldData) {
                          return (
                            <td key={colKey} className="text-xs text-base-content/40">
                              —
                            </td>
                          );
                        }

                        const wasCorrected = fieldData.correctedValue !== undefined;

                        return (
                          <td
                            key={colKey}
                            className={`align-top text-sm ${
                              fieldData.flagged ? 'bg-amber-50 border-l-2 border-amber-400' : ''
                            }`}
                          >
                            {isEditing ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  className="input input-bordered input-xs w-28 bg-base-100"
                                  value={editingCell.draftValue}
                                  onChange={(e) =>
                                    setEditingCell({
                                      ...editingCell,
                                      draftValue: e.target.value,
                                    })
                                  }
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  className="btn btn-xs btn-primary btn-square"
                                  disabled={savingCell}
                                  onClick={saveCorrection}
                                  title="Save correction"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-ghost btn-square"
                                  onClick={() => setEditingCell(null)}
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono text-sm">
                                    {fieldData.value === null || fieldData.value === undefined
                                      ? 'Missing'
                                      : String(fieldData.value)}
                                  </span>
                                  {isBuyer && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs btn-square opacity-60 hover:opacity-100"
                                      title="Edit value"
                                      onClick={() =>
                                        setEditingCell({
                                          quoteId: quote._id,
                                          rowIndex,
                                          field: key,
                                          draftValue:
                                            fieldData.value !== null && fieldData.value !== undefined
                                              ? String(fieldData.value)
                                              : '',
                                        })
                                      }
                                    >
                                      <Edit2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>

                                {fieldData.flagged && fieldData.reason && (
                                  <p className="text-[11px] font-normal text-amber-800 flex items-start gap-1">
                                    <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                                    <span>{fieldData.reason}</span>
                                  </p>
                                )}

                                {wasCorrected && (
                                  <p className="text-[11px] font-normal text-emerald-700">
                                    Original: {formatVal(fieldData.originalValue)}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Version history table */}
      <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-base-200">
          <h3 className="font-semibold text-sm">
            {isSupplier ? 'My Quote Versions' : 'All Quote Versions'} ({quotes.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead className="bg-slate-100 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-600">
              {isSupplier ? (
                <tr>
                  <th>Version</th>
                  <th>File</th>
                  <th>Status</th>
                  <th>Revision Request</th>
                  <th>Submitted</th>
                </tr>
              ) : (
                <tr>
                  <th>Version</th>
                  <th>Supplier</th>
                  <th>File</th>
                  <th>Status</th>
                  <th>Rows</th>
                  <th>Flags</th>
                  <th>Revision</th>
                  <th>Total</th>
                  <th>Currency</th>
                  <th>Submitted</th>
                </tr>
              )}
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={isSupplier ? 5 : 10} className="text-center py-6">
                    <span className="loading loading-spinner loading-sm" />
                  </td>
                </tr>
              )}
              {!loading && quotes.length === 0 && (
                <tr>
                  <td
                    colSpan={isSupplier ? 5 : 10}
                    className="text-center py-6 text-sm text-base-content/60"
                  >
                    {isSupplier ? 'You have not uploaded a quote yet.' : 'No quote versions yet.'}
                  </td>
                </tr>
              )}
              {!loading &&
                quotes.map((quote) => {
                  const revItems = quote.revisionItems ?? [];
                  const hasRevision =
                    Boolean(quote.revisionRequestedAt) &&
                    (revItems.length > 0 || Boolean(quote.revisionNote));

                  return isSupplier ? (
                    <tr key={quote._id} className="hover">
                      <td>
                        <span className="badge badge-sm badge-ghost">v{quote.version}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link link-hover font-mono text-xs inline-flex items-center gap-1"
                          onClick={() =>
                            downloadWithAuth(`/api/quotes/${quote._id}/file`, quote.filename)
                          }
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          <span>{quote.filename}</span>
                        </button>
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          {(quote.processingStatus === 'pending' ||
                            quote.processingStatus === 'processing') && (
                            <span className="loading loading-spinner loading-xs" />
                          )}
                          <span
                            className={`badge badge-sm capitalize ${
                              STATUS_BADGE[quote.processingStatus]
                            }`}
                          >
                            {getSupplierStatusLabel(quote.processingStatus)}
                          </span>
                        </div>
                        {quote.processingError && (
                          <p className="text-[11px] text-error mt-0.5">{quote.processingError}</p>
                        )}
                      </td>
                      <td>
                        {hasRevision ? (
                          <button
                            type="button"
                            className="btn btn-xs btn-warning btn-outline gap-1"
                            onClick={() => setViewingRevision(quote)}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>
                              View Changes
                              {revItems.length > 0 ? ` (${revItems.length})` : ''}
                            </span>
                          </button>
                        ) : (
                          <span className="text-xs text-base-content/40">—</span>
                        )}
                      </td>
                      <td className="text-xs text-base-content/70 whitespace-nowrap">
                        {new Date(quote.submittedAt).toLocaleString()}
                      </td>
                    </tr>
                  ) : (
                    <tr key={quote._id} className="hover">
                      <td>
                        <span className="badge badge-sm badge-ghost">v{quote.version}</span>
                      </td>
                      <td className="font-medium whitespace-nowrap">
                        {quote.supplierId?.name}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link link-hover font-mono text-xs inline-flex items-center gap-1 whitespace-nowrap"
                          onClick={() =>
                            downloadWithAuth(`/api/quotes/${quote._id}/file`, quote.filename)
                          }
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          <span>{quote.filename}</span>
                        </button>
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          {(quote.processingStatus === 'pending' ||
                            quote.processingStatus === 'processing') && (
                            <span className="loading loading-spinner loading-xs" />
                          )}
                          <span
                            className={`badge badge-sm capitalize ${
                              STATUS_BADGE[quote.processingStatus]
                            }`}
                          >
                            {quote.processingStatus}
                          </span>
                        </div>
                        {quote.processingError && (
                          <p className="text-[11px] text-error mt-0.5">{quote.processingError}</p>
                        )}
                      </td>
                      <td>
                        {quote.processingStatus === 'completed' ? (
                          <span className="badge badge-xs badge-ghost">
                            {getQuoteRows(quote).length}
                          </span>
                        ) : (
                          <span className="text-xs text-base-content/40">—</span>
                        )}
                      </td>
                      <td>
                        {quote.processingStatus === 'completed' ? (
                          (quote.flagCount ?? 0) > 0 ? (
                            <span className="badge badge-sm badge-warning">
                              {quote.flagCount}
                            </span>
                          ) : (
                            <span className="text-xs text-success">Clean</span>
                          )
                        ) : (
                          <span className="text-xs text-base-content/40">—</span>
                        )}
                      </td>
                      <td className="text-xs whitespace-nowrap">
                        {hasRevision ? (
                          <button
                            type="button"
                            className="link link-info text-xs"
                            onClick={() => setViewingRevision(quote)}
                          >
                            Sent ({revItems.length}) ·{' '}
                            {getRevisionAuthor(quote.revisionRequestedBy)}
                          </button>
                        ) : (
                          <span className="text-base-content/40">—</span>
                        )}
                      </td>
                      <td className="font-mono text-xs">
                        {quote.fields?.total_unit_price?.value ?? '—'}
                      </td>
                      <td className="font-mono text-xs">
                        {quote.fields?.currency?.value ?? '—'}
                      </td>
                      <td className="text-xs text-base-content/70 whitespace-nowrap">
                        {new Date(quote.submittedAt).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Buyer Request Revision Checklist Modal */}
      {revisionQuote && (
        <dialog className="modal modal-open">
          <div className="modal-box max-w-lg">
            <h3 className="font-semibold text-lg">Request Revision</h3>
            <p className="text-xs text-base-content/70 mt-1">
              Select the exact items <strong>{revisionQuote.supplierId.name}</strong> should
              update for <strong>v{revisionQuote.version}</strong>. Only checked items and your
              note will be shown to the supplier.
            </p>

            <div className="mt-3">
              {revisionCandidates.length === 0 ? (
                <p className="text-xs text-base-content/60 border border-dashed border-base-300 rounded-lg p-3">
                  No flagged or buyer-edited fields on this version. You can still send a short
                  note below.
                </p>
              ) : (
                <div className="border border-base-300 rounded-lg divide-y divide-base-200 max-h-60 overflow-y-auto">
                  {revisionCandidates.map((item) => {
                    const itemKey = getRevisionKey(item);
                    const checked = checkedFields.includes(itemKey);
                    return (
                      <label
                        key={itemKey}
                        className="flex items-start gap-2.5 px-3 py-2.5 text-sm cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          className="checkbox checkbox-xs checkbox-primary mt-1"
                          checked={checked}
                          onChange={() => toggleRevisionField(itemKey)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {revisionQuote && getQuoteRows(revisionQuote).length > 1 && (
                              <span className="badge badge-xs badge-outline">
                                Row {(item.rowIndex ?? 0) + 1}
                              </span>
                            )}
                            <span className="font-medium">
                              {FIELD_LABELS[item.field] || item.field}
                            </span>
                            <span
                              className={`badge badge-xs ${
                                item.kind === 'buyer_edit' ? 'badge-info' : 'badge-warning'
                              }`}
                            >
                              {item.kind === 'buyer_edit' ? 'Buyer edit' : 'Flag'}
                            </span>
                          </div>
                          <p className="text-xs text-base-content/70 mt-0.5">{item.reason}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <label className="form-control w-full mt-3">
              <div className="label pb-1">
                <span className="label-text text-xs font-medium">
                  Optional note for supplier
                </span>
              </div>
              <textarea
                className="textarea textarea-bordered w-full text-sm"
                rows={3}
                placeholder="Any extra context for the supplier..."
                value={revisionNote}
                onChange={(e) => setRevisionNote(e.target.value)}
              />
            </label>

            <div className="modal-action mt-3">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setRevisionQuote(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={
                  sendingRevision || (checkedFields.length === 0 && !revisionNote.trim())
                }
                onClick={handleSendRevision}
              >
                {sendingRevision
                  ? 'Sending...'
                  : `Send Revision Request (${checkedFields.length})`}
              </button>
            </div>
          </div>
          <div className="modal-backdrop bg-black/30" onClick={() => setRevisionQuote(null)} />
        </dialog>
      )}

      {/* View Requested Changes Modal (used by both Supplier and Buyer/Manager) */}
      {viewingRevision && (
        <dialog className="modal modal-open">
          <div className="modal-box max-w-lg">
            <h3 className="font-semibold text-lg">
              Requested Changes — v{viewingRevision.version}
            </h3>
            {viewingRevision.revisionRequestedAt && (
              <p className="text-xs text-base-content/60 mt-0.5">
                Requested {new Date(viewingRevision.revisionRequestedAt).toLocaleString()}
                {!isSupplier &&
                  ` by ${getRevisionAuthor(viewingRevision.revisionRequestedBy)}`}
              </p>
            )}

            {(viewingRevision.revisionItems?.length ?? 0) > 0 && (
              <div className="mt-3 border border-base-300 rounded-lg divide-y divide-base-200 max-h-64 overflow-y-auto">
                {viewingRevision.revisionItems!.map((item) => (
                  <div key={getRevisionKey(item)} className="px-3 py-2.5 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.rowIndex !== undefined && (
                        <span className="badge badge-xs badge-outline">
                          Row {item.rowIndex + 1}
                        </span>
                      )}
                      <span className="font-medium">
                        {FIELD_LABELS[item.field] || item.field}
                      </span>
                      <span
                        className={`badge badge-xs ${
                          item.kind === 'buyer_edit' ? 'badge-info' : 'badge-warning'
                        }`}
                      >
                        {item.kind === 'buyer_edit' ? 'Requested target' : 'Needs fix'}
                      </span>
                    </div>
                    <p className="text-xs text-base-content/70 mt-0.5">
                      Submitted: <strong className="font-mono">{formatVal(item.originalValue)}</strong>
                      {item.kind === 'buyer_edit' && item.requestedValue !== undefined && (
                        <>
                          {' '}
                          → Requested:{' '}
                          <strong className="font-mono text-primary">
                            {formatVal(item.requestedValue)}
                          </strong>
                        </>
                      )}
                    </p>
                    {item.reason && (
                      <p className="text-xs text-base-content/60 mt-0.5">{item.reason}</p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {viewingRevision.revisionNote && (
              <div className="mt-3 rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs">
                <p className="font-medium text-slate-700 mb-1">Buyer note</p>
                <p className="text-slate-600">{viewingRevision.revisionNote}</p>
              </div>
            )}

            <div className="modal-action mt-3">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setViewingRevision(null)}
              >
                Close
              </button>
            </div>
          </div>
          <div className="modal-backdrop bg-black/30" onClick={() => setViewingRevision(null)} />
        </dialog>
      )}
    </div>
  );
}
