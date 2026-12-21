import { useEffect, useState } from 'react';

interface HealthResponse {
  service: string;
  status: 'ok' | 'degraded';
  dependencies: {
    mongo: 'up' | 'down';
    docService: 'up' | 'down';
  };
  timestamp: string;
}

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then(async (res) => {
        const data = (await res.json()) as HealthResponse;
        setHealth(data);
        if (!res.ok) {
          setError(`Backend reported status: ${data.status}`);
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Unable to reach backend API');
      });
  }, []);

  return (
    <main className="container">
      <h1>Supplier Portal</h1>
      <p className="subtitle">Day 1 skeleton — service connectivity check</p>

      <section className="card">
        <h2>System Status</h2>
        {error && <p className="status down">{error}</p>}
        {health ? (
          <ul>
            <li>
              API: <strong className={health.status === 'ok' ? 'up' : 'down'}>{health.status}</strong>
            </li>
            <li>
              MongoDB:{' '}
              <strong className={health.dependencies.mongo === 'up' ? 'up' : 'down'}>
                {health.dependencies.mongo}
              </strong>
            </li>
            <li>
              Document Service:{' '}
              <strong className={health.dependencies.docService === 'up' ? 'up' : 'down'}>
                {health.dependencies.docService}
              </strong>
            </li>
          </ul>
        ) : (
          !error && <p>Checking services…</p>
        )}
      </section>
    </main>
  );
}
