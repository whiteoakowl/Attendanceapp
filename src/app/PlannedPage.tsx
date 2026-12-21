import { Construction } from 'lucide-react'
import { useLocation } from 'react-router'
import { EmptyState, PageHeader, Panel } from '@/design-system'
import { ALL_NAV_ITEMS } from './nav'

const PHASE_NAMES: Record<number, string> = {
  2: 'Attendance', 3: 'Absence management', 4: 'Design studio', 5: 'Kiosk', 6: 'Reports', 7: 'Billing & SaaS',
}

/** Explicit "not built yet" screen so unfinished features are never disguised as working ones. */
export function PlannedPage() {
  const { pathname } = useLocation()
  const item = ALL_NAV_ITEMS.find((i) => i.to === pathname)
  return (
    <>
      <PageHeader title={item?.label ?? 'Not available yet'} />
      <Panel>
        <EmptyState
          icon={<Construction className="size-5" />}
          title="This feature hasn't been built yet"
          description={item ? `It is scheduled for Phase ${item.phase} (${PHASE_NAMES[item.phase] ?? 'upcoming'}). Nothing on this screen works yet.` : 'This page does not exist.'}
        />
      </Panel>
    </>
  )
}
