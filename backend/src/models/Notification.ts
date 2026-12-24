import mongoose, { Schema, Types } from 'mongoose';

export interface INotification {
  /** Set for internal role notifications ('buyer' or 'manager'). */
  recipientRole?: 'buyer' | 'manager';
  /** Set for supplier-scoped notifications (strict isolation). */
  recipientSupplierId?: Types.ObjectId;
  title: string;
  message: string;
  /** Optional in-app route to open when clicked (e.g. /rfqs/123). */
  link?: string;
  read: boolean;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    recipientRole: { type: String, enum: ['buyer', 'manager'] },
    recipientSupplierId: { type: Schema.Types.ObjectId, ref: 'Supplier' },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    link: { type: String },
    read: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: false },
);

notificationSchema.index({ recipientRole: 1, createdAt: -1 });
notificationSchema.index({ recipientSupplierId: 1, createdAt: -1 });

export const Notification = mongoose.model<INotification>('Notification', notificationSchema);
