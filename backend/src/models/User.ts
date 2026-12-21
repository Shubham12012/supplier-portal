import mongoose, { Schema, Types } from 'mongoose';

export type UserRole = 'buyer' | 'manager' | 'supplier';

export interface IUser {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  supplierId?: Types.ObjectId;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['buyer', 'manager', 'supplier'],
      required: true,
    },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier' },
  },
  { timestamps: true },
);

export const User = mongoose.model<IUser>('User', userSchema);
