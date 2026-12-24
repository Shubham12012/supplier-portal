import mongoose, { Schema, Types } from 'mongoose';

export type AwardStatus = 'pending' | 'approved' | 'rejected';

export interface IAwardItem {
  quoteId: Types.ObjectId;
  supplierId: Types.ObjectId;
  rowIndex: number;
  partNumber: string | null;
  totalUnitPrice: number | string | null;
  currency: string | null;
  /** Share-of-business percentage set by the manager (winners total 100%). */
  sharePercent: number;
}

export interface IAward {
  rfqId: Types.ObjectId;
  status: AwardStatus;
  items: IAwardItem[];
  buyerNote?: string;
  managerNote?: string;
  submittedBy: Types.ObjectId;
  submittedAt: Date;
  decidedBy?: Types.ObjectId;
  decidedAt?: Date;
}

const awardItemSchema = new Schema<IAwardItem>(
  {
    quoteId: { type: Schema.Types.ObjectId, ref: 'Quote', required: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    rowIndex: { type: Number, required: true, default: 0 },
    partNumber: { type: String, default: null },
    totalUnitPrice: { type: Schema.Types.Mixed, default: null },
    currency: { type: String, default: null },
    sharePercent: { type: Number, default: 0, min: 0, max: 100 },
  },
  { _id: false },
);

const awardSchema = new Schema<IAward>(
  {
    rfqId: { type: Schema.Types.ObjectId, ref: 'Rfq', required: true, unique: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      required: true,
    },
    items: { type: [awardItemSchema], default: [] },
    buyerNote: { type: String, trim: true },
    managerNote: { type: String, trim: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    submittedAt: { type: Date, default: Date.now },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: { type: Date },
  },
  { timestamps: true },
);

export const Award = mongoose.model<IAward>('Award', awardSchema);
