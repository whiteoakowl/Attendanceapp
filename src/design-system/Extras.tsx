import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Button } from './Button'
import { Modal } from './Modal'

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  if (total <= pageSize) return null
  return (
    <div className="flex items-center justify-between border-t border-line px-3 py-2 text-sm text-muted">
      <span className="tabular">{page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} of {total.toLocaleString()}</span>
      <div className="flex gap-2">
        <Button size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button size="sm" disabled={(page + 1) * pageSize >= total} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  )
}

export function ConfirmModal({ open, onOpenChange, title, description, confirmLabel = 'Confirm', danger, loading, onConfirm, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; confirmLabel?: string
  danger?: boolean; loading?: boolean; onConfirm: () => void; children?: ReactNode
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="sm" title={title} description={description}
      footer={<>
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
      </>}>
      {children ?? null}
    </Modal>
  )
}

/** Checkbox that supports the indeterminate state (for "select all" headers). */
export function TriCheckbox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate }, [indeterminate])
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} onClick={(e) => e.stopPropagation()} className="size-4 rounded border-line-strong accent-accent" />
}

export function StatTile({ label, value, tone, hint, icon }: { label: string; value: ReactNode; tone?: 'present' | 'late' | 'absent' | 'pending' | 'accent'; hint?: ReactNode; icon?: ReactNode }) {
  const dot = { present: 'bg-present-ink', late: 'bg-late-ink', absent: 'bg-absent-ink', pending: 'bg-faint', accent: 'bg-accent' }
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-1 rounded-panel border border-line bg-surface px-3 py-2.5">
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {tone && <span className={cn('size-2 rounded-full', dot[tone])} />}
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <span className="text-xl font-semibold tracking-tight text-ink tabular">{value}</span>
      {hint && <span className="truncate text-xs text-muted">{hint}</span>}
    </div>
  )
}

/** Debounced value for search inputs. */
export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-2 border-b border-line px-3 py-2', className)}>{children}</div>
}
