import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

/** Compact data table primitives: 36px rows, sticky header, subtle zebra-free dividers. */
export function Table({ className, ...rest }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto">
      <table className={cn('w-full border-collapse text-sm', className)} {...rest} />
    </div>
  )
}
export const THead = (p: HTMLAttributes<HTMLTableSectionElement>) => <thead {...p} className={cn('sticky top-0 z-10 bg-subtle/80 backdrop-blur', p.className)} />
export const TBody = (p: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...p} className={cn('divide-y divide-line', p.className)} />
export const Tr = ({ className, ...p }: HTMLAttributes<HTMLTableRowElement> & { interactive?: boolean }) => (
  <tr className={cn('transition-colors', p.onClick && 'cursor-pointer hover:bg-subtle/70', className)} {...p} />
)
export const Th = ({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn('h-8 border-b border-line px-3 text-left text-xs font-medium tracking-wide whitespace-nowrap text-muted uppercase', className)} {...p} />
)
export const Td = ({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) => (
  <td className={cn('h-9 px-3 align-middle text-ink-2', className)} {...p} />
)
