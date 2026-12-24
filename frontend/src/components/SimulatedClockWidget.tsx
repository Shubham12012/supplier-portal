import { useEffect, useState } from 'react';
import { Clock, RotateCcw } from 'lucide-react';
import { apiFetch } from '../api';

interface ClockInfo {
  now: string;
  offsetHours: number;
}

interface SimulatedClockWidgetProps {
  token: string;
}

export function SimulatedClockWidget({ token }: SimulatedClockWidgetProps) {
  const [clock, setClock] = useState<ClockInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    apiFetch('/api/clock', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.now) {
          setClock({ now: data.now, offsetHours: data.offsetHours ?? 0 });
        }
      })
      .catch(() => {
        // Non-blocking widget
      });
  }, [token]);

  async function advance(hours: number) {
    setBusy(true);
    setNotice('');
    try {
      const res = await apiFetch('/api/clock/advance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ hours }),
      });
      const data = await res.json();
      if (res.ok) {
        setClock({ now: data.now, offsetHours: data.offsetHours });
        const parts: string[] = [];
        if (data.remindersSent > 0) parts.push(`${data.remindersSent} reminder(s)`);
        if (data.closedCount > 0) parts.push(`${data.closedCount} closed`);
        setNotice(parts.length > 0 ? parts.join(' · ') : 'Clock moved');
      }
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    setNotice('');
    try {
      const res = await apiFetch('/api/clock/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setClock({ now: data.now, offsetHours: data.offsetHours });
        setNotice('Reset to real time');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!clock) {
    return null;
  }

  const isSimulated = clock.offsetHours > 0;
  const formatted = new Date(clock.now).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="mx-3 mb-2 rounded-lg border border-base-300 bg-slate-50 p-2.5 text-xs">
      <div className="flex items-center justify-between gap-1 text-slate-600 mb-0.5">
        <span className="font-medium flex items-center gap-1">
          <Clock className="w-3.5 h-3.5" />
          Test Clock
        </span>
        {isSimulated && (
          <span className="badge badge-xs badge-warning">
            +{Math.round(clock.offsetHours / 24)}d
          </span>
        )}
      </div>
      <p className="text-[10px] text-slate-500 mb-1.5 leading-tight">
        Demo only — simulates 24h reminder & auto-close
      </p>

      <p className="font-mono text-[11px] text-slate-700 mb-2">{formatted}</p>

      <div className="flex items-center gap-1">
        <button
          type="button"
          className="btn btn-xs btn-outline flex-1 px-1"
          disabled={busy}
          onClick={() => advance(24)}
          title="Advance 24 hours"
        >
          +24h
        </button>
        <button
          type="button"
          className="btn btn-xs btn-outline flex-1 px-1"
          disabled={busy}
          onClick={() => advance(24 * 7)}
          title="Advance 7 days"
        >
          +7d
        </button>
        <button
          type="button"
          className="btn btn-xs btn-ghost btn-square"
          disabled={busy || !isSimulated}
          onClick={reset}
          title="Reset clock"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {notice && (
        <p className="text-[10px] text-primary mt-1.5 truncate" title={notice}>
          {notice}
        </p>
      )}
    </div>
  );
}
