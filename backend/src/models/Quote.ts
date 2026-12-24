import mongoose, { Schema, Types } from 'mongoose';

export type QuoteProcessingStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface IQuoteField {
  value: number | string | null;
  originalValue: number | string | null;
  correctedValue?: number | string | null;
  correctedBy?: Types.ObjectId;
  correctedAt?: Date;
  sourceHeader?: string | null;
  confidence: number;
  flagged: boolean;
  reason?: string | null;
}

export interface IQuoteRow {
  rowIndex: number;
  partNumber: string | null;
  fields: Record<string, IQuoteField>;
  flagCount: number;
}

export interface IRevisionItem {
  rowIndex?: number;
  field: string;
  kind: 'flag' | 'buyer_edit';
  originalValue: number | string | null;
  requestedValue?: number | string | null;
  reason?: string | null;
}

export interface IQuote {
  rfqId: Types.ObjectId;
  supplierId: Types.ObjectId;
  version: number;
  filename: string;
  /** Stored filename on disk inside UPLOAD_DIR so buyer/owner can download it. */
  storedFilename?: string;
  jobId?: string;
  processingStatus: QuoteProcessingStatus;
  processingError?: string;
  /** All extracted rows from the workbook (multi-part or multiple options). */
  rows: IQuoteRow[];
  /** Mirror of rows[0].fields kept for backwards compatibility with older quotes. */
  fields: Record<string, IQuoteField>;
  unmappedColumns: string[];
  flagCount: number;
  /** Buyer-selected items and optional note sent back to the supplier for revision. */
  revisionItems: IRevisionItem[];
  revisionNote?: string;
  revisionRequestedBy?: Types.ObjectId;
  revisionRequestedAt?: Date;
  submittedBy: Types.ObjectId;
  submittedAt: Date;
}

const quoteRowSchema = new Schema<IQuoteRow>(
  {
    rowIndex: { type: Number, required: true },
    partNumber: { type: String, default: null },
    fields: { type: Schema.Types.Mixed, default: {} },
    flagCount: { type: Number, default: 0 },
  },
  { _id: false },
);

const revisionItemSchema = new Schema<IRevisionItem>(
  {
    rowIndex: { type: Number },
    field: { type: String, required: true },
    kind: { type: String, enum: ['flag', 'buyer_edit'], required: true },
    originalValue: { type: Schema.Types.Mixed, default: null },
    requestedValue: { type: Schema.Types.Mixed },
    reason: { type: String, default: null },
  },
  { _id: false },
);

const quoteSchema = new Schema<IQuote>(
  {
    rfqId: { type: Schema.Types.ObjectId, ref: 'Rfq', required: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    version: { type: Number, required: true, min: 1 },
    filename: { type: String, required: true },
    storedFilename: { type: String },
    jobId: { type: String },
    processingStatus: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
      required: true,
    },
    processingError: { type: String },
    rows: { type: [quoteRowSchema], default: [] },
    fields: { type: Schema.Types.Mixed, default: {} },
    unmappedColumns: { type: [String], default: [] },
    flagCount: { type: Number, default: 0 },
    revisionItems: { type: [revisionItemSchema], default: [] },
    revisionNote: { type: String, trim: true },
    revisionRequestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    revisionRequestedAt: { type: Date },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    submittedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

// Fast lookup for latest quote version per supplier & RFQ.
quoteSchema.index({ rfqId: 1, supplierId: 1, version: -1 });

export const Quote = mongoose.model<IQuote>('Quote', quoteSchema);
