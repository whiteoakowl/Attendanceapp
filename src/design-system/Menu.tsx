import * as DM from '@radix-ui/react-dropdown-menu'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export const Menu = DM.Root
export const MenuTrigger = DM.Trigger

export function MenuContent({ children, align = 'end', className }: { children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={4}
        className={cn('z-50 min-w-44 rounded-panel border border-line bg-surface p-1 shadow-pop animate-[fade-in_100ms_ease-out]', className)}
      >
        {children}
      </DM.Content>
    </DM.Portal>
  )
}

export function MenuItem({ children, icon, onSelect, danger, disabled }: { children: ReactNode; icon?: ReactNode; onSelect?: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <DM.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex h-8 cursor-pointer items-center gap-2 rounded-[4px] px-2 text-sm outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-subtle',
        danger ? 'text-danger' : 'text-ink-2',
      )}
    >
      {icon && <span className="flex size-4 items-center justify-center text-muted [&>svg]:size-4">{icon}</span>}
      {children}
    </DM.Item>
  )
}

export const MenuSeparator = () => <DM.Separator className="my-1 h-px bg-line" />
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <DM.Label className="px-2 py-1.5 text-xs font-medium text-muted">{children}</DM.Label>
)
