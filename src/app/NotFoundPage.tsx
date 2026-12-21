import { Link } from 'react-router'
import { FileQuestion } from 'lucide-react'
import { EmptyState, Panel } from '@/design-system'

/** Unknown address inside the app. */
export function NotFoundPage() {
  return (
    <Panel>
      <EmptyState icon={<FileQuestion className="size-5" />} title="Page not found"
        description="This address does not match any page. It may have been mistyped or moved."
        action={<Link to="/app" className="btn-primary">Go to dashboard</Link>} />
    </Panel>
  )
}
