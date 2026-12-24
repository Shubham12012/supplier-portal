import { lazy, Suspense, useState } from 'react';
import { Box, EyeOff } from 'lucide-react';
import { AuthSession } from '../types';
import type { ViewerSupplierOption } from './PartViewer3D';

// Code-split Three.js + React Three Fiber into a separate chunk loaded only on demand.
const PartViewer3D = lazy(() =>
  import('./PartViewer3D').then((m) => ({ default: m.PartViewer3D })),
);

interface LazyPartViewerProps {
  modelUrl: string;
  partLabel?: string;
  session?: AuthSession;
  rfqId?: string;
  suppliers?: ViewerSupplierOption[];
  compact?: boolean;
  /** Optional button label for the collapsed card. */
  buttonLabel?: string;
}

export function LazyPartViewer({
  buttonLabel = 'Open 3D Viewer',
  ...viewerProps
}: LazyPartViewerProps) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <div className="card bg-base-100 border border-base-300 shadow-sm">
        <div className="card-body p-4 flex-row flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Box className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-sm truncate">
                {viewerProps.partLabel ? `3D View — ${viewerProps.partLabel}` : '3D Part Viewer'}
              </h3>
              <p className="text-xs text-base-content/60">
                Loaded on demand (GearboxAssy.glb · 4.8 MB) to keep pages fast.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-sm gap-1.5"
            onClick={() => setOpen(true)}
          >
            <Box className="w-4 h-4" />
            <span>{buttonLabel}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Suspense
        fallback={
          <div className="card bg-base-100 border border-base-300 shadow-sm">
            <div className="card-body py-12 items-center gap-2 text-xs text-base-content/70">
              <span className="loading loading-spinner loading-md text-primary" />
              <span>Loading 3D viewer module…</span>
            </div>
          </div>
        }
      >
        <PartViewer3D {...viewerProps} />
      </Suspense>

      <div className="flex justify-end">
        <button
          type="button"
          className="btn btn-xs btn-ghost gap-1 text-base-content/70"
          onClick={() => setOpen(false)}
        >
          <EyeOff className="w-3.5 h-3.5" />
          <span>Close 3D Viewer</span>
        </button>
      </div>
    </div>
  );
}
