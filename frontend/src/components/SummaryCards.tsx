export interface SummaryCardItem {
  label: string;
  value: number;
  dotClass?: string;
}

interface SummaryCardsProps {
  items: SummaryCardItem[];
}

export function SummaryCards({ items }: SummaryCardsProps) {
  const colsClass =
    items.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-5';

  return (
    <div className={`grid gap-3 ${colsClass}`}>
      {items.map((item) => (
        <div
          key={item.label}
          className="card bg-base-100 border border-base-300 shadow-sm"
        >
          <div className="card-body px-4 py-3 gap-1">
            <div className="flex items-center gap-2 text-xs text-base-content/60">
              {item.dotClass && (
                <span className={`w-2 h-2 rounded-full shrink-0 ${item.dotClass}`} />
              )}
              <span className="truncate">{item.label}</span>
            </div>
            <p className="text-2xl font-semibold tracking-tight">{item.value}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
