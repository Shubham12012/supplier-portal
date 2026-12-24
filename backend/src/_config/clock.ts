// Simple in-memory simulated clock (Part C testing/demo helper).
// Starts at real time (offsetMs = 0) and can be moved forward without waiting.
let offsetMs = 0;

export function now(): Date {
  return new Date(Date.now() + offsetMs);
}

export function advanceClock(hours: number): Date {
  offsetMs += hours * 60 * 60 * 1000;
  return now();
}

export function resetClock(): Date {
  offsetMs = 0;
  return now();
}

export function getClockInfo() {
  return {
    now: now().toISOString(),
    offsetHours: offsetMs / (60 * 60 * 1000),
  };
}
