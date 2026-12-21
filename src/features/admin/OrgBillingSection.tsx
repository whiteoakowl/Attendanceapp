import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Checkbox, DescriptionList, Field, Input, Spinner, toast } from '@/design-system'
import { supabase, type Tables } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { formatDay, formatMoney, STATE_LABEL, STATE_TONE, type BillingSummary } from '@/features/billing/types'

/** Platform admin view of one organization's subscription, with comp and trial controls. */
export function OrgBillingSection({ org }: { org: Tables<'organizations'> }) {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['admin-org-billing', org.id],
    queryFn: async () => {
      const [sub, list] = await Promise.all([
        supabase.from('subscriptions').select('*, subscription_plans(name)').eq('organization_id', org.id).maybeSingle(),
        supabase.rpc('admin_billing_list'),
      ])
      if (sub.error) throw sub.error
      if (list.error) throw list.error
      const row = (list.data as unknown as { organization_id: string; summary: BillingSummary }[]).find((r) => r.organization_id === org.id)
      return { sub: sub.data, summary: row?.summary ?? null }
    },
  })
  const [exempt, setExempt] = useState(org.billing_exempt)
  const [trial, setTrial] = useState(org.trial_ends_at?.slice(0, 10) ?? '')
  const dirty = exempt !== org.billing_exempt || trial !== (org.trial_ends_at?.slice(0, 10) ?? '')
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('admin_set_billing', { org: org.id, exempt, trial_ends: trial ? new Date(`${trial}T23:59:59`).toISOString() : (null as unknown as string) })
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Billing updated')
      await Promise.all(['admin-org', 'admin-org-billing', 'me'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (q.isLoading) return <Spinner />
  const s = q.data?.sub
  const summary = q.data?.summary
  return (
    <div className="flex flex-col gap-3">
      <DescriptionList items={[
        { label: 'Status', value: summary ? <Badge tone={STATE_TONE[summary.state]} dot>{STATE_LABEL[summary.state]}{summary.access === 'read_only' && ' · read-only'}</Badge> : org.approval_status === 'approved' ? '—' : 'Not approved' },
        { label: 'Plan', value: s && s.status !== 'none' ? `${s.subscription_plans?.name ?? 'Unknown plan'} · ${s.billing_interval === 'annual' ? 'Annual' : 'Monthly'} · ${formatMoney(s.price_cents, s.currency ?? 'USD')}` : 'No subscription' },
        ...(s?.square_subscription_id ? [
          { label: 'Square status', value: s.status },
          { label: 'Period ends', value: formatDay(s.current_period_end) },
          { label: 'Card', value: s.card_last4 ? `${s.card_brand ?? 'Card'} •••• ${s.card_last4}` : '—' },
          { label: 'Square ids', value: <span className="font-mono text-xs break-all">{s.square_customer_id} / {s.square_subscription_id}</span> },
        ] : []),
      ]} />
      <div className="grid gap-2 rounded-panel border border-line p-3 sm:grid-cols-2">
        <Checkbox label="Complimentary (full access without paying)" checked={exempt} onChange={(e) => setExempt(e.target.checked)} />
        <Field label="Trial ends"><Input type="date" value={trial} onChange={(e) => setTrial(e.target.value)} /></Field>
        <Button size="sm" className="justify-self-start" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save billing</Button>
      </div>
    </div>
  )
}
