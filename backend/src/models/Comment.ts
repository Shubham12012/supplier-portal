import mongoose, { Schema, Types } from 'mongoose';
import { UserRole } from './User.js';

export interface IComment {
  rfqId: Types.ObjectId;
  /** Every comment belongs to exactly one supplier thread (strict isolation). */
  supplierId: Types.ObjectId;
  /** Set when replying to an existing pinned comment (avoids stacking duplicate pins). */
  parentCommentId?: Types.ObjectId;
  authorId: Types.ObjectId;
  authorRole: UserRole;
  body: string;
  position: {
    x: number;
    y: number;
    z: number;
  };
  createdAt: Date;
}

const commentSchema = new Schema<IComment>(
  {
    rfqId: { type: Schema.Types.ObjectId, ref: 'Rfq', required: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    parentCommentId: { type: Schema.Types.ObjectId, ref: 'Comment' },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorRole: { type: String, enum: ['buyer', 'manager', 'supplier'], required: true },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    position: {
      x: { type: Number, required: true },
      y: { type: Number, required: true },
      z: { type: Number, required: true },
    },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: false },
);

commentSchema.index({ rfqId: 1, supplierId: 1, createdAt: 1 });

export const Comment = mongoose.model<IComment>('Comment', commentSchema);
