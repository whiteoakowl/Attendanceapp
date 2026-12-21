import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

const styles = {
  info: ['bg-accent-soft text-accent-ink border-accent/20', Info],
  success: ['bg-present text-present-ink border-present-ink/15', CheckCircle2],
  warning: ['bg-late text-late-ink border-late-ink/15', AlertTriangle],
  danger: ['bg-absent text-absent-ink border-absent-ink/15', XCircle],
} as const

export function Alert({ tone = 'info', title, children, className }: { tone?: keyof typeof styles; title?: ReactNode; children?: ReactNode; className?: string }) {
  const [cls, Icon] = styles[tone]
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex gap-2.5 rounded-panel border px-3 py-2.5 text-sm', cls, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'opacity-90')}>{children}</div>}
      </div>
    </div>
  )
}
