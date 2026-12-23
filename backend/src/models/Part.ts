import mongoose, { Schema } from 'mongoose';

export interface IPart {
  partNumber: string;
  name: string;
  description: string;
  modelUrl: string;
}

const partSchema = new Schema<IPart>(
  {
    partNumber: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    modelUrl: { type: String, required: true },
  },
  { timestamps: true },
);

export const Part = mongoose.model<IPart>('Part', partSchema);
