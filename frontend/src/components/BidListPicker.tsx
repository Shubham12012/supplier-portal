import { useState } from 'react';
import { Search } from 'lucide-react';

export interface PickableSupplier {
  _id: string;
  name: string;
  country: string;
  state: 'Candidate' | 'Approved' | 'Active' | 'Blocked';
  code?: string;
}

const STATE_BADGE: Record<PickableSupplier['state'], string> = {
  Candidate: 'badge-ghost',
  Approved: 'badge-info',
  Active: 'badge-success',
  Blocked: 'badge-error',
};

interface BidListPickerProps {
  suppliers: PickableSupplier[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
}

export function BidListPicker({ suppliers, selectedIds, onChange }: BidListPickerProps) {
  const [query, setQuery] = useState('');

  // Only Approved and Active suppliers can be invited (also enforced by the backend).
  const eligible = suppliers.filter(
    (s) => s.state === 'Approved' || s.state === 'Active',
  );

  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? eligible.filter(
        (s) =>
          s.name.toLowerCase().includes(normalized) ||
          s.country.toLowerCase().includes(normalized) ||
          (s.code ?? '').toLowerCase().includes(normalized),
      )
    : eligible;

  function toggleOne(id: string) {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  }

  function selectAllVisible() {
    const merged = new Set([...selectedIds, ...filtered.map((s) => s._id)]);
    onChange([...merged]);
  }

  function clearAll() {
    onChange([]);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="input input-bordered input-sm flex items-center gap-2 flex-1 min-w-44 bg-base-100">
          <Search className="w-4 h-4 text-base-content/50 shrink-0" />
          <input
            type="text"
            className="grow"
            placeholder="Filter by name, country, or code..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            className="link link-primary no-underline hover:underline"
            disabled={filtered.length === 0}
            onClick={selectAllVisible}
          >
            Select all
          </button>
          <span className="text-base-content/30">|</span>
          <button
            type="button"
            className="link no-underline text-base-content/70 hover:underline"
            disabled={selectedIds.length === 0}
            onClick={clearAll}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="border border-base-300 rounded-lg divide-y divide-base-200 max-h-56 overflow-y-auto bg-base-100">
        {filtered.length === 0 ? (
          <p className="text-xs text-base-content/60 text-center py-4">
            No matching Approved or Active suppliers.
          </p>
        ) : (
          filtered.map((supplier) => (
            <label
              key={supplier._id}
              className="flex items-center justify-between px-3 py-2 text-sm cursor-pointer hover:bg-slate-50"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <input
                  type="checkbox"
                  className="checkbox checkbox-xs checkbox-primary"
                  checked={selectedIds.includes(supplier._id)}
                  onChange={() => toggleOne(supplier._id)}
                />
                <span className="font-medium truncate">{supplier.name}</span>
                <span className="text-xs text-base-content/60 hidden sm:inline truncate">
                  {supplier.country}
                </span>
              </div>
              <span className={`badge badge-xs shrink-0 ml-2 ${STATE_BADGE[supplier.state]}`}>
                {supplier.state}
              </span>
            </label>
          ))
        )}
      </div>

      <p className="text-xs text-base-content/60">
        {selectedIds.length} selected · Only Approved and Active suppliers are listed.
      </p>
    </div>
  );
}
