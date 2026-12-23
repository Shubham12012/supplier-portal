import mongoose, { Schema } from 'mongoose';

export type SupplierState = 'Candidate' | 'Approved' | 'Active' | 'Blocked';

export interface ISupplier {
  name: string;
  country: string;
  state: SupplierState;
  code?: string;
}

const supplierSchema = new Schema<ISupplier>(
  {
    name: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true },
    state: {
      type: String,
      enum: ['Candidate', 'Approved', 'Active', 'Blocked'],
      default: 'Candidate',
      required: true,
    },
    code: { type: String, trim: true, unique: true, sparse: true },
  },
  { timestamps: true },
);

export const Supplier = mongoose.model<ISupplier>('Supplier', supplierSchema);
