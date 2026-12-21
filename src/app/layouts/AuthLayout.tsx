import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Check } from 'lucide-react'
import { cn } from '@/lib/cn'

export function Brand({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn('inline-flex items-center gap-2', className)}>
      <span className="flex size-7 items-center justify-center rounded-control bg-accent text-white"><Check className="size-4" strokeWidth={3} /></span>
      <span className="text-[0.9375rem] font-semibold tracking-tight text-ink">Rollcall</span>
    </Link>
  )
}

export function AuthLayout({ title, description, children, footer, wide }: { title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-14 items-center px-4 sm:px-6"><Brand /></header>
      <main className="flex flex-1 items-start justify-center px-4 pt-4 pb-12 sm:pt-10">
        <div className={cn('w-full', wide ? 'max-w-2xl' : 'max-w-sm')}>
          <div className="rounded-modal border border-line bg-surface p-5 shadow-sm sm:p-6">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            {description && <p className="mt-1 text-sm text-muted">{description}</p>}
            <div className="mt-5">{children}</div>
          </div>
          {footer && <div className="mt-4 text-center text-sm text-muted">{footer}</div>}
        </div>
      </main>
    </div>
  )
}
