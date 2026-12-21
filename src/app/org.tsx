import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { Membership } from './auth'

interface OrgState {
  current: Membership | null
  memberships: Membership[]
  switchOrg: (id: string) => void
}
const OrgCtx = createContext<OrgState | null>(null)
const KEY = 'rc.currentOrg'

export function OrgProvider({ memberships, children }: { memberships: Membership[]; children: ReactNode }) {
  const [selected, setSelected] = useState<string | null>(() => localStorage.getItem(KEY))
  const value = useMemo<OrgState>(() => {
    const current = memberships.find((m) => m.organization.id === selected) ?? memberships[0] ?? null
    return {
      current,
      memberships,
      switchOrg: (id) => {
        localStorage.setItem(KEY, id)
        setSelected(id)
      },
    }
  }, [memberships, selected])
  return <OrgCtx.Provider value={value}>{children}</OrgCtx.Provider>
}

export function useOrg() {
  const ctx = useContext(OrgCtx)
  if (!ctx) throw new Error('useOrg outside OrgProvider')
  return ctx
}

/** The current organization; throws if used where no org is selected. */
export function useCurrentOrg() {
  const { current } = useOrg()
  if (!current) throw new Error('No organization selected')
  return current
}

const rank = { viewer: 1, staff: 2, admin: 3, owner: 4 } as const
export const hasRole = (m: Membership | null, min: keyof typeof rank) => !!m && rank[m.role] >= rank[min]
