import fs from 'node:fs';
import path from 'node:path';
import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { now } from '../_config/clock.js';
import { emitQuoteUpdated, notifyRole, notifySupplier } from '../_config/socket.js';
import { canAccessSupplier } from '../_middlewares/auth.middleware.js';
import { AuditLog } from '../models/AuditLog.js';
import { Award } from '../models/Award.js';
import { IQuoteField, IQuoteRow, IRevisionItem, Quote } from '../models/Quote.js';
import { Rfq } from '../models/Rfq.js';

const NUMERIC_FIELDS = [
  'material',
  'process',
  'overhead',
  'tooling',
  'logistics',
  'margin',
  'total_unit_price',
];

function getDocServiceUrl(): string {
  return process.env.DOC_SERVICE_URL || 'http://127.0.0.1:8000';
}

function getUploadDir(): string {
  const dir = process.env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Suppliers only see submission status and buyer-approved revision requests — never raw AI/system flags.
function sanitizeQuoteForSupplier(quote: {
  _id: unknown;
  rfqId: unknown;
  supplierId: unknown;
  version: number;
  filename: string;
  processingStatus: string;
  processingError?: string;
  revisionItems?: IRevisionItem[];
  revisionNote?: string;
  revisionRequestedAt?: Date;
  submittedAt: Date;
}) {
  return {
    _id: quote._id,
    rfqId: quote.rfqId,
    supplierId: quote.supplierId,
    version: quote.version,
    filename: quote.filename,
    processingStatus: quote.processingStatus,
    processingError: quote.processingError,
    revisionItems: quote.revisionItems ?? [],
    revisionNote: quote.revisionNote,
    revisionRequestedAt: quote.revisionRequestedAt,
    submittedAt: quote.submittedAt,
  };
}

// Convert Python snake_case extraction output into our Quote field shape,
// preserving `originalValue` next to any future buyer correction.
function mapExtractedFields(
  rawFields: Record<string, Record<string, unknown>>,
): Record<string, IQuoteField> {
  const mapped: Record<string, IQuoteField> = {};
  for (const [key, item] of Object.entries(rawFields)) {
    mapped[key] = {
      value: (item.value as number | string | null) ?? null,
      originalValue: (item.original_value as number | string | null) ?? null,
      sourceHeader: (item.source_header as string | null) ?? null,
      confidence: Number(item.confidence ?? 0),
      flagged: Boolean(item.flagged),
      reason: (item.reason as string | null) ?? null,
    };
  }
  return mapped;
}

// Poll Python doc-service in the background until extraction completes or fails.
async function pollExtractionJob(
  quoteId: string,
  jobId: string,
  rfqId: string,
  supplierId: string,
): Promise<void> {
  const docServiceUrl = getDocServiceUrl();

  for (let attempt = 0; attempt < 40; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 400));

    try {
      const response = await fetch(`${docServiceUrl}/jobs/${jobId}`);
      if (!response.ok) {
        continue;
      }

      const job = (await response.json()) as {
        status: 'pending' | 'processing' | 'completed' | 'failed';
        error?: string;
        result?: {
          rows: Array<{ fields: Record<string, Record<string, unknown>> }>;
          unmapped_columns: string[];
          flag_count: number;
        };
      };

      if (job.status === 'processing') {
        await Quote.findByIdAndUpdate(quoteId, { processingStatus: 'processing' });
        emitQuoteUpdated(rfqId, supplierId);
        continue;
      }

      if (job.status === 'failed') {
        await Quote.findByIdAndUpdate(quoteId, {
          processingStatus: 'failed',
          processingError: job.error || 'Document extraction failed',
        });
        emitQuoteUpdated(rfqId, supplierId);
        return;
      }

      if (job.status === 'completed' && job.result) {
        const rows: IQuoteRow[] = (job.result.rows ?? []).map((row, index) => {
          const fields = mapExtractedFields(row.fields);
          const partNumberRaw = fields.part_number?.value;
          const rowFlags = Object.values(fields).filter((f) => f.flagged).length;
          return {
            rowIndex: index,
            partNumber:
              partNumberRaw !== null && partNumberRaw !== undefined
                ? String(partNumberRaw)
                : null,
            fields,
            flagCount: rowFlags,
          };
        });

        const totalFlags = rows.reduce((sum, r) => sum + r.flagCount, 0);

        await Quote.findByIdAndUpdate(quoteId, {
          processingStatus: 'completed',
          rows,
          fields: rows[0]?.fields ?? {},
          unmappedColumns: job.result.unmapped_columns ?? [],
          flagCount: totalFlags,
        });
        emitQuoteUpdated(rfqId, supplierId);
        return;
      }
    } catch {
      // Transient error while polling — keep trying until attempts run out
    }
  }

  await Quote.findByIdAndUpdate(quoteId, {
    processingStatus: 'failed',
    processingError: 'Timed out waiting for document service',
  });
  emitQuoteUpdated(rfqId, supplierId);
}

// GET /api/quotes/template  (any signed-in user)
export function downloadTemplate(_req: Request, res: Response): void {
  const templatePath =
    process.env.TEMPLATE_PATH ||
    path.resolve(process.cwd(), '../samples/cost_breakdown_template.xlsx');

  if (!fs.existsSync(templatePath)) {
    res.status(404).json({ error: 'Cost breakdown template file not found' });
    return;
  }

  res.download(templatePath, 'cost_breakdown_template.xlsx');
}

// POST /api/rfqs/:rfqId/quotes  (supplier only, multipart/form-data with `file`)
export async function uploadQuote(req: Request, res: Response): Promise<void> {
  try {
    const rfqId = req.params.rfqId;
    const supplierId = req.user!.supplierId;

    if (!Types.ObjectId.isValid(rfqId)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    if (!supplierId) {
      res.status(403).json({ error: 'Supplier account is missing supplierId' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Please upload an .xlsx cost breakdown file' });
      return;
    }

    if (!req.file.originalname.toLowerCase().endsWith('.xlsx')) {
      res.status(400).json({ error: 'Only .xlsx files are supported' });
      return;
    }

    // An .xlsx file is a ZIP archive, so valid workbooks always start with "PK" (0x50 0x4B).
    if (
      req.file.buffer.length < 2 ||
      req.file.buffer[0] !== 0x50 ||
      req.file.buffer[1] !== 0x4b
    ) {
      res.status(400).json({ error: 'File is not a valid .xlsx workbook' });
      return;
    }

    const rfq = await Rfq.findById(rfqId);
    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    const invited = rfq.bidList.some((id) => id.toString() === supplierId);
    if (!invited) {
      res.status(403).json({ error: 'Forbidden: you are not invited to this RFQ' });
      return;
    }

    if (rfq.status === 'closed' || rfq.deadline <= now()) {
      res.status(409).json({ error: 'This RFQ is closed for submissions' });
      return;
    }

    if (rfq.status !== 'sent') {
      res.status(409).json({ error: 'This RFQ is not open for quotes yet' });
      return;
    }

    // Keep every revision, but lock re-uploads while under review or during award.
    const existingAward = await Award.findOne({ rfqId: rfq._id }).select('status').lean();
    if (existingAward && (existingAward.status === 'pending' || existingAward.status === 'approved')) {
      res.status(409).json({
        error: `Submissions are locked because the award is ${existingAward.status}.`,
      });
      return;
    }

    const latest = await Quote.findOne({ rfqId, supplierId }).sort({ version: -1 });
    if (latest && !latest.revisionRequestedAt) {
      res.status(409).json({
        error: `Quote v${latest.version} is already submitted and awaiting buyer review. You can upload a new version once the buyer requests a revision.`,
      });
      return;
    }

    const nextVersion = latest ? latest.version + 1 : 1;

    // Submit file to Python doc-service for background extraction
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(req.file.buffer)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      req.file.originalname,
    );
    form.append('expected_currency', rfq.currency);

    let jobId: string | undefined;
    let processingStatus: 'pending' | 'failed' = 'pending';
    let processingError: string | undefined;

    try {
      const docResp = await fetch(`${getDocServiceUrl()}/extract`, {
        method: 'POST',
        body: form,
      });
      if (!docResp.ok) {
        const errBody = await docResp.text();
        processingStatus = 'failed';
        processingError = `Document service error: ${errBody}`;
      } else {
        const docData = (await docResp.json()) as { job_id: string };
        jobId = docData.job_id;
      }
    } catch {
      processingStatus = 'failed';
      processingError = 'Document service is temporarily unavailable';
    }

    const quote = await Quote.create({
      rfqId: rfq._id,
      supplierId: new Types.ObjectId(supplierId),
      version: nextVersion,
      filename: req.file.originalname,
      jobId,
      processingStatus,
      processingError,
      submittedBy: new Types.ObjectId(req.user!.userId),
      submittedAt: now(),
    });

    // Persist the original uploaded .xlsx so buyers (and the owning supplier) can download it.
    const storedFilename = `${quote._id.toString()}.xlsx`;
    fs.writeFileSync(path.join(getUploadDir(), storedFilename), req.file.buffer);
    quote.storedFilename = storedFilename;
    await quote.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: nextVersion === 1 ? 'quote.submitted' : 'quote.revised',
      entityType: 'quote',
      entityId: quote._id,
      after: { rfqId: rfq._id.toString(), version: nextVersion, filename: quote.filename },
    });

    if (jobId) {
      void pollExtractionJob(quote._id.toString(), jobId, rfq._id.toString(), supplierId);
    }

    emitQuoteUpdated(rfq._id.toString(), supplierId);
    await notifyRole('buyer', {
      title: nextVersion === 1 ? 'New Quote Submitted' : `Quote Revised (v${nextVersion})`,
      message: `A supplier uploaded ${quote.filename} for "${rfq.title}".`,
      link: `/rfqs/${rfq._id.toString()}`,
    });

    res.status(201).json({ quote: sanitizeQuoteForSupplier(quote) });
  } catch (err) {
    console.error('uploadQuote error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// GET /api/rfqs/:rfqId/quotes
// buyer/manager see all versions for all suppliers; supplier sees ONLY its own versions.
export async function listQuotesForRfq(req: Request, res: Response): Promise<void> {
  try {
    const rfqId = req.params.rfqId;
    if (!Types.ObjectId.isValid(rfqId)) {
      res.status(400).json({ error: 'Invalid RFQ ID' });
      return;
    }

    const rfq = await Rfq.findById(rfqId);
    if (!rfq) {
      res.status(404).json({ error: 'RFQ not found' });
      return;
    }

    const user = req.user!;
    const filter: Record<string, unknown> = { rfqId };

    if (user.role === 'supplier') {
      const invited = rfq.bidList.some((id) => id.toString() === user.supplierId);
      if (!invited) {
        res.status(403).json({ error: 'Forbidden: you are not invited to this RFQ' });
        return;
      }
      filter.supplierId = user.supplierId;
    }

    const quotes = await Quote.find(filter)
      .populate('supplierId', 'name country code state')
      .populate('revisionRequestedBy', 'name')
      .sort({ version: -1, submittedAt: -1 });

    const result =
      user.role === 'supplier' ? quotes.map((q) => sanitizeQuoteForSupplier(q)) : quotes;

    // Tell the supplier UI cleanly whether uploading is currently unlocked.
    let canUpload = false;
    let uploadLockReason: string | null = null;
    if (user.role === 'supplier') {
      const existingAward = await Award.findOne({ rfqId: rfq._id }).select('status').lean();
      if (rfq.status === 'closed' || rfq.deadline <= now()) {
        uploadLockReason = 'This RFQ is closed for submissions.';
      } else if (rfq.status !== 'sent') {
        uploadLockReason = 'This RFQ is not open for quotes yet.';
      } else if (
        existingAward &&
        (existingAward.status === 'pending' || existingAward.status === 'approved')
      ) {
        uploadLockReason = `Submissions are locked because the award is ${existingAward.status}.`;
      } else if (quotes.length === 0) {
        canUpload = true;
      } else if (quotes[0].revisionRequestedAt) {
        canUpload = true;
      } else {
        uploadLockReason = `Quote v${quotes[0].version} submitted — locked until the buyer requests a revision.`;
      }
    }

    res.json({ quotes: result, canUpload, uploadLockReason });
  } catch (err) {
    console.error('listQuotesForRfq error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// GET /api/quotes/:id
export async function getQuote(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid quote ID' });
      return;
    }

    const quote = await Quote.findById(id).populate('supplierId', 'name country code state');
    if (!quote) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }

    const quoteSupplierId =
      typeof quote.supplierId === 'object' && '_id' in quote.supplierId
        ? String((quote.supplierId as { _id: unknown })._id)
        : String(quote.supplierId);

    if (!canAccessSupplier(req.user!, quoteSupplierId)) {
      res.status(403).json({ error: 'Forbidden: cannot access another supplier’s quote' });
      return;
    }

    res.json({
      quote: req.user!.role === 'supplier' ? sanitizeQuoteForSupplier(quote) : quote,
    });
  } catch (err) {
    console.error('getQuote error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// PATCH /api/quotes/:id/fields  (buyer only)
// Stores buyer's correction next to the original extracted value (never overwrites originalValue).
export async function correctQuoteField(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    const { field, value, rowIndex } = req.body as {
      field?: string;
      value?: unknown;
      rowIndex?: number;
    };

    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid quote ID' });
      return;
    }

    if (!field || typeof field !== 'string') {
      res.status(400).json({ error: 'field is required' });
      return;
    }

    const quote = await Quote.findById(id);
    if (!quote) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }

    const targetRowIdx = Number.isInteger(Number(rowIndex)) ? Number(rowIndex) : 0;
    const hasRows = Array.isArray(quote.rows) && quote.rows.length > 0;
    const targetRow = hasRows ? quote.rows[targetRowIdx] : undefined;

    if (hasRows && !targetRow) {
      res.status(404).json({ error: `Row ${targetRowIdx + 1} not found on quote` });
      return;
    }

    const targetFields = targetRow ? targetRow.fields : quote.fields;
    const existing = targetFields[field];
    if (!existing) {
      res.status(404).json({ error: `Field '${field}' not found on quote` });
      return;
    }

    let nextValue: number | string | null;
    if (NUMERIC_FIELDS.includes(field)) {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0) {
        res.status(400).json({ error: `'${field}' must be a non-negative number` });
        return;
      }
      nextValue = Math.round(parsed * 10000) / 10000;
    } else if (field === 'currency') {
      const text = String(value ?? '').trim().toUpperCase();
      if (!text) {
        res.status(400).json({ error: 'currency cannot be empty' });
        return;
      }
      nextValue = text;
    } else {
      nextValue = String(value ?? '').trim();
    }

    const previousValue = existing.value;
    const updatedField: IQuoteField = {
      ...existing,
      value: nextValue,
      correctedValue: nextValue,
      correctedBy: new Types.ObjectId(req.user!.userId),
      correctedAt: now(),
      flagged: false,
      reason: `Corrected by buyer (original: ${String(existing.originalValue ?? 'empty')})`,
    };

    if (targetRow) {
      targetRow.fields[field] = updatedField;
      targetRow.flagCount = Object.values(targetRow.fields).filter((f) => f.flagged).length;
      quote.markModified('rows');
      quote.flagCount = quote.rows.reduce((sum, r) => sum + r.flagCount, 0);
      if (targetRowIdx === 0) {
        quote.fields = targetRow.fields;
        quote.markModified('fields');
      }
    } else {
      quote.fields[field] = updatedField;
      quote.markModified('fields');
      quote.flagCount = Object.values(quote.fields).filter((f) => f.flagged).length;
    }

    await quote.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'quote.field_corrected',
      entityType: 'quote',
      entityId: quote._id,
      before: { rowIndex: targetRowIdx, field, value: previousValue },
      after: {
        rowIndex: targetRowIdx,
        field,
        value: nextValue,
        originalValue: existing.originalValue,
      },
    });

    emitQuoteUpdated(quote.rfqId.toString(), quote.supplierId.toString());
    res.json({ quote });
  } catch (err) {
    console.error('correctQuoteField error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// GET /api/quotes/:id/file  (buyer, manager, or owning supplier)
export async function downloadQuoteFile(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid quote ID' });
      return;
    }

    const quote = await Quote.findById(id);
    if (!quote) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }

    if (!canAccessSupplier(req.user!, quote.supplierId.toString())) {
      res.status(403).json({ error: 'Forbidden: cannot download another supplier’s file' });
      return;
    }

    if (!quote.storedFilename) {
      res.status(404).json({ error: 'Original file was not stored for this quote version' });
      return;
    }

    const filePath = path.join(getUploadDir(), quote.storedFilename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Stored file not found on server' });
      return;
    }

    res.download(filePath, quote.filename);
  } catch (err) {
    console.error('downloadQuoteFile error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/quotes/:id/revision  (buyer only)
// Sends buyer-selected items (flags and/or buyer edits) and an optional note back to the supplier.
export async function requestRevision(req: Request, res: Response): Promise<void> {
  try {
    const id = req.params.id;
    const rawItems = Array.isArray(req.body?.items) ? (req.body.items as IRevisionItem[]) : [];
    const note = String(req.body?.note ?? '').trim();

    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid quote ID' });
      return;
    }

    const cleanItems: IRevisionItem[] = rawItems
      .filter((item) => item && typeof item.field === 'string')
      .map((item) => ({
        rowIndex: Number.isInteger(Number(item.rowIndex)) ? Number(item.rowIndex) : undefined,
        field: item.field,
        kind: item.kind === 'buyer_edit' ? 'buyer_edit' : 'flag',
        originalValue: item.originalValue ?? null,
        requestedValue: item.requestedValue,
        reason: item.reason ?? null,
      }));

    if (cleanItems.length === 0 && !note) {
      res.status(400).json({
        error: 'Select at least one item or enter a note for the supplier',
      });
      return;
    }

    const quote = await Quote.findById(id);
    if (!quote) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }

    quote.revisionItems = cleanItems;
    quote.revisionNote = note || undefined;
    quote.revisionRequestedBy = new Types.ObjectId(req.user!.userId);
    quote.revisionRequestedAt = now();
    await quote.save();

    await AuditLog.create({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'quote.revision_requested',
      entityType: 'quote',
      entityId: quote._id,
      after: {
        version: quote.version,
        itemCount: cleanItems.length,
        fields: cleanItems.map((i) => i.field),
        revisionNote: note || undefined,
      },
    });

    emitQuoteUpdated(quote.rfqId.toString(), quote.supplierId.toString());
    await notifySupplier(quote.supplierId, {
      title: 'Revision Requested',
      message: `The buyer requested updates on quote v${quote.version}.`,
      link: `/rfqs/${quote.rfqId.toString()}`,
    });

    res.json({ quote });
  } catch (err) {
    console.error('requestRevision error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
