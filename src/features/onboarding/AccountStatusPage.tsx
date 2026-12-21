import { Clock, ShieldAlert, XCircle } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { signOut } from '@/app/auth'
import { useOrg } from '@/app/org'
import { Button, DescriptionList } from '@/design-system'

const COPY = {
  pending: {
    icon: Clock, tone: 'bg-late text-late-ink', title: 'Your organization is awaiting approval',
    body: 'Thanks for registering. Our team reviews every new organization before activating it. You will receive a text message (if you opted in) as soon as a decision is made.',
  },
  denied: {
    icon: XCircle, tone: 'bg-absent text-absent-ink', title: 'Registration not approved',
    body: 'Your organization registration was not approved. If you believe this is a mistake, contact support.',
  },
  suspended: {
    icon: ShieldAlert, tone: 'bg-absent text-absent-ink', title: 'This organization is suspended',
    body: 'Access has been temporarily suspended. Your data is retained. Contact support to restore access.',
  },
} as const

export function AccountStatusPage() {
  const { current, memberships, switchOrg } = useOrg()
  const qc = useQueryClient()
  if (!current) return null
  const status = current.organization.approval_status as keyof typeof COPY
  const c = COPY[status] ?? COPY.pending
  const others = memberships.filter((m) => m.organization.id !== current.organization.id && m.organization.approval_status === 'approved')
  return (
    <AuthLayout title={c.title} footer={<button onClick={() => void signOut()} className="font-medium text-accent hover:underline">Sign out</button>}>
      <div className="flex flex-col gap-4">
        <div className="flex gap-3">
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${c.tone}`}><c.icon className="size-4" /></span>
          <p className="text-sm text-ink-2">{c.body}</p>
        </div>
        <DescriptionList className="rounded-panel bg-subtle p-3" items={[
          { label: 'Organization', value: current.organization.name },
          { label: 'Your role', value: current.role },
          { label: 'Status', value: status },
        ]} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => qc.invalidateQueries({ queryKey: ['me'] })}>Check again</Button>
          {others.map((m) => (
            <Button key={m.organization.id} variant="ghost" onClick={() => switchOrg(m.organization.id)}>Switch to {m.organization.name}</Button>
          ))}
        </div>
      </div>
    </AuthLayout>
  )
}
