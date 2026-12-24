import { Request, Response } from 'express';
import { advanceClock, getClockInfo, resetClock } from '../_config/clock.js';
import { processRfqDeadlines } from '../deadlineJob.js';

// GET /api/clock
export function getClock(_req: Request, res: Response): void {
  res.json(getClockInfo());
}

// POST /api/clock/advance  (buyer or manager only)
export async function advanceClockHandler(req: Request, res: Response): Promise<void> {
  try {
    const hours = Number(req.body?.hours);
    if (!Number.isFinite(hours) || hours <= 0) {
      res.status(400).json({ error: 'hours must be a positive number' });
      return;
    }

    advanceClock(hours);
    const result = await processRfqDeadlines();

    res.json({
      ...getClockInfo(),
      ...result,
    });
  } catch (err) {
    console.error('advanceClockHandler error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// POST /api/clock/reset  (buyer or manager only)
export function resetClockHandler(_req: Request, res: Response): void {
  resetClock();
  res.json(getClockInfo());
}
