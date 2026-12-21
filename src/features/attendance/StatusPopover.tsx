import { useState, type ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { Button, Field, Input } from '@/design-system'
import { cn } from '@/lib/cn'
import { STATUS_META, STATUSES, formatTime, type AttendanceStatus } from './status'
import type { GridRecord } from './useGrid'

/** Click-to-edit status cell: choose a status, optionally add a note and correction reason. */
export function StatusPopover({ record, tz, disabled, onSave, children, title }: {
  record: GridRecord | undefined; tz: string; disabled?: boolean; title: string
  onSave: (v: { status: AttendanceStatus; note: string; reason: string; noteChanged: boolean }) => void; children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<AttendanceStatus>(record?.status ?? 'not_checked_in')
  const [note, setNote] = useState(record?.note ?? '')
  const [reason, setReason] = useState('')
  const onOpenChange = (o: boolean) => {
    if (o) { setStatus(record?.status ?? 'not_checked_in'); setNote(record?.note ?? ''); setReason('') }
    setOpen(o)
  }
  if (disabled) return <>{children}</>
  const save = () => { onSave({ status, note, reason, noteChanged: note !== (record?.note ?? '') }); setOpen(false) }
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={4} align="center" collisionPadding={8}
          className="z-50 w-72 rounded-panel border border-line bg-surface p-3 shadow-pop animate-[fade-in_100ms_ease-out]"
          onKeyDown={(e) => { if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); save() } }}>
          <p className="mb-2 truncate text-sm font-semibold text-ink">{title}</p>
          {record?.check_in_at && <p className="-mt-1 mb-2 text-xs text-muted">In {formatTime(record.check_in_at, tz)}{record.check_out_at && ` · Out ${formatTime(record.check_out_at, tz)}`}</p>}
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Status">
            {STATUSES.map((s) => (
              <button key={s} role="radio" aria-checked={status === s} onClick={() => setStatus(s)}
                className={cn('flex h-8 items-center gap-1.5 rounded-control border px-2 text-sm font-medium', status === s ? `${STATUS_META[s].cell} border-current` : 'border-line text-ink-2 hover:bg-subtle')}>
                <span className={cn('size-2 rounded-full', STATUS_META[s].dot)} />{STATUS_META[s].label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-2">
            <Field label="Note"><Input inputSize="sm" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Visible on the spreadsheet" /></Field>
            {record && record.status !== 'not_checked_in' && status !== record.status && (
              <Field label="Reason for correction"><Input inputSize="sm" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Recorded in attendance history" /></Field>
            )}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" variant="primary" onClick={save}>Save</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
