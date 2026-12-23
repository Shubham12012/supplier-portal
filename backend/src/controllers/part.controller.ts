import { Request, Response } from 'express';
import { Part } from '../models/Part.js';

// GET /api/parts  (buyer and manager only)
export async function listParts(_req: Request, res: Response): Promise<void> {
  try {
    const parts = await Part.find({}).sort({ partNumber: 1 });
    res.json({ parts });
  } catch (err) {
    console.error('listParts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}
