import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { LazyPartViewer } from '../components/LazyPartViewer';
import { AuthSession } from '../types';

interface PartRecord {
  _id: string;
  partNumber: string;
  name: string;
  description: string;
  modelUrl: string;
}

interface PartsPageProps {
  session: AuthSession;
}

export function PartsPage({ session }: PartsPageProps) {
  const [parts, setParts] = useState<PartRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function fetchParts() {
      setError('');
      try {
        const res = await apiFetch('/api/parts', {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Failed to load parts');
          return;
        }
        setParts(data.parts);
      } catch {
        setError('Cannot reach the server');
      } finally {
        setLoading(false);
      }
    }

    fetchParts();
  }, [session.token]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-base-content/60">
          Read-only catalog. Suppliers only see parts inside RFQs they are invited to.
        </p>
        <span className="badge badge-sm badge-ghost">
          {parts.length} {parts.length === 1 ? 'part' : 'parts'}
        </span>
      </div>

      {error && (
        <div role="alert" className="alert alert-error text-sm py-2">
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div className="flex justify-center py-12">
          <span className="loading loading-spinner loading-md" />
        </div>
      )}

      {!loading &&
        parts.map((part) => (
          <div key={part._id} className="flex flex-col gap-3">
            <div className="card bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body p-4 gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs badge badge-outline">
                    {part.partNumber}
                  </span>
                  <h2 className="font-semibold text-base">{part.name}</h2>
                </div>
                {part.description && (
                  <p className="text-sm text-base-content/70">{part.description}</p>
                )}
                <p className="text-xs text-base-content/50 font-mono">
                  Model: {part.modelUrl} (Khronos GearboxAssy.glb)
                </p>
              </div>
            </div>

            <LazyPartViewer
              modelUrl={part.modelUrl}
              partLabel={`${part.partNumber} — ${part.name}`}
              compact
              buttonLabel="Preview 3D Model"
            />
          </div>
        ))}
    </div>
  );
}
