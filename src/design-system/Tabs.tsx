import { cn } from '@/lib/cn'

/** Segmented filter tabs (controlled). Counts render as small trailing numbers. */
export function SegmentedTabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; count?: number }[] }) {
  return (
    <div role="tablist" className="inline-flex h-8 items-center gap-0.5 rounded-control bg-subtle p-0.5">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-sm font-medium transition-colors',
            value === it.value ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink-2',
          )}
        >
          {it.label}
          {it.count !== undefined && <span className="tabular text-xs text-faint">{it.count}</span>}
        </button>
      ))}
    </div>
  )
}
