import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
const tones: Record<Tone, string> = {
  neutral: 'bg-pending text-pending-ink',
  accent: 'bg-accent-soft text-accent-ink',
  success: 'bg-present text-present-ink',
  warning: 'bg-late text-late-ink',
  danger: 'bg-absent text-absent-ink',
}

export function Badge({ tone = 'neutral', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap', tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current opacity-70" />}
      {children}
    </span>
  )
}

export const approvalTone = (s: string): Tone =>
  ({ approved: 'success', pending: 'warning', denied: 'danger', suspended: 'danger' } as Record<string, Tone>)[s] ?? 'neutral'
