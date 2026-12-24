import mongoose, { Schema, Types } from 'mongoose';
import { UserRole } from './User.js';

export type AuditEntityType = 'supplier' | 'rfq' | 'quote' | 'award';

export type AuditActorRole = UserRole | 'system';

export interface IAuditLog {
  actorId?: Types.ObjectId;
  actorRole: AuditActorRole;
  action: string;
  entityType: AuditEntityType;
  entityId: Types.ObjectId;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  timestamp: Date;
}

// Append-only: code only ever calls AuditLog.create() — never update or delete.
const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: {
      type: String,
      enum: ['buyer', 'manager', 'supplier', 'system'],
      required: true,
    },
    action: { type: String, required: true },
    entityType: {
      type: String,
      enum: ['supplier', 'rfq', 'quote', 'award'],
      required: true,
    },
    entityId: { type: Schema.Types.ObjectId, required: true },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    timestamp: { type: Date, default: Date.now, immutable: true },
  },
  { timestamps: false, versionKey: false },
);

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
