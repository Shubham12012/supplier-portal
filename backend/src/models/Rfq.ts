import mongoose, { Schema, Types } from 'mongoose';

export type RfqStatus = 'draft' | 'approved' | 'sent' | 'closed';

export interface IRfq {
  title: string;
  partId: Types.ObjectId;
  currency: string;
  deadline: Date;
  reminderSent: boolean;
  bidList: Types.ObjectId[];
  status: RfqStatus;
  createdBy: Types.ObjectId;
  approvedBy?: Types.ObjectId;
  sentAt?: Date;
}

const rfqSchema = new Schema<IRfq>(
  {
    title: { type: String, required: true, trim: true },
    partId: { type: Schema.Types.ObjectId, ref: 'Part', required: true },
    currency: { type: String, default: 'USD', uppercase: true, trim: true },
    deadline: { type: Date, required: true },
    reminderSent: { type: Boolean, default: false },
    bidList: [{ type: Schema.Types.ObjectId, ref: 'Supplier' }],
    status: {
      type: String,
      enum: ['draft', 'approved', 'sent', 'closed'],
      default: 'draft',
      required: true,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    sentAt: { type: Date },
  },
  { timestamps: true },
);

export const Rfq = mongoose.model<IRfq>('Rfq', rfqSchema);
