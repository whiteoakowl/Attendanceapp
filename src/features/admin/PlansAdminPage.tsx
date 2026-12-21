import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, CloudUpload, Pencil, Plus, Tags } from 'lucide-react'
import {
  Alert, Badge, Button, Checkbox, EmptyState, Field, IconButton, Input, Modal, PageHeader, Panel, PanelHeader,
  Spinner, Table, TBody, Td, Textarea, Th, THead, Tr, toast,
} from '@/design-system'
import { supabase, type Tables, type TablesInsert } from '@/lib/supabase'
import { callApi } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { formatMoney } from '@/features/billing/types'

type Plan = Tables<'subscription_plans'>
type Variations = Partial<Record<'monthly' | 'annual' | 'promo_monthly' | 'promo_annual', { id: string; price: number }>>

/** Prices that differ from what was last published to Square (mirrors variationsToCreate on the server). */
export function unsyncedPrices(p: Pick<Plan, 'monthly_price_cents' | 'annual_price_cents' | 'promo_monthly_price_cents' | 'promo_annual_price_cents' | 'square_variations'>) {
  const v = (p.square_variations ?? {}) as Variations
  const want = { monthly: p.monthly_price_cents, annual: p.annual_price_cents, promo_monthly: p.promo_monthly_price_cents, promo_annual: p.promo_annual_price_cents }
  return (Object.keys(want) as (keyof typeof want)[]).filter((k) => want[k] !== null && v[k]?.price !== want[k])
}

export function PlansAdminPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<Plan | 'new' | null>(null)
  const plans = useQuery({
    queryKey: ['admin-plans'],
    queryFn: async () => {
      const { data, error } = await supabase.from('subscription_plans').select('*').order('sort').order('created_at')
      if (error) throw error
      return data
    },
  })
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['admin-plans'] }), qc.invalidateQueries({ queryKey: ['public-plans'] })])

  const sync = useMutation({
    mutationFn: (id: string) => callApi<{ created: string[] }>('square-plans', { action: 'sync', plan_id: id }),
    onSuccess: (r) => { toast.success(r.created.length ? `Published ${r.created.length} price${r.created.length === 1 ? '' : 's'} to Square` : 'Already up to date in Square'); return refresh() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const move = useMutation({
    mutationFn: async ({ index, dir }: { index: number; dir: -1 | 1 }) => {
      const list = [...(plans.data ?? [])]
      const [item] = list.splice(index, 1)
      list.splice(index + dir, 0, item!)
      const results = await Promise.all(list.map((p, i) => supabase.from('subscription_plans').update({ sort: i }).eq('id', p.id)))
      const err = results.find((r) => r.error)?.error
      if (err) throw err
    },
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <>
      <PageHeader title="Plans & Pricing" description="Plans shown on the public pricing page and offered at checkout. Prices must be published to Square before they can be sold."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New plan</Button>} />
      <div className="flex flex-col gap-3">
        <Panel>
          {plans.isLoading ? <div className="flex justify-center p-10"><Spinner /></div> : plans.error ? <Alert tone="danger" className="m-3">{errorMessage(plans.error)}</Alert> : !plans.data?.length ? (
            <EmptyState icon={<Tags className="size-5" />} title="No plans yet" description="Create a plan to show pricing on the homepage and let organizations subscribe." action={<Button variant="primary" onClick={() => setEditing('new')}>New plan</Button>} />
          ) : (
            <Table data-testid="plans-table">
              <THead><tr><Th className="w-16">Order</Th><Th>Plan</Th><Th className="text-right">Monthly</Th><Th className="text-right">Annual</Th><Th className="hidden md:table-cell">Members</Th><Th className="hidden lg:table-cell">Promotion</Th><Th>Square</Th><Th /></tr></THead>
              <TBody>
                {plans.data.map((p, i) => {
                  const pending = unsyncedPrices(p)
                  return (
                    <Tr key={p.id}>
                      <Td>
                        <span className="flex">
                          <IconButton size="sm" label="Move up" icon={<ArrowUp className="size-3.5" />} disabled={i === 0 || move.isPending} onClick={() => move.mutate({ index: i, dir: -1 })} />
                          <IconButton size="sm" label="Move down" icon={<ArrowDown className="size-3.5" />} disabled={i === plans.data.length - 1 || move.isPending} onClick={() => move.mutate({ index: i, dir: 1 })} />
                        </span>
                      </Td>
                      <Td>
                        <span className="flex items-center gap-1.5 font-medium text-ink">{p.name}{p.is_featured && <Badge tone="accent">Featured</Badge>}{!p.is_active && <Badge>Hidden</Badge>}</span>
                        {p.description && <span className="block max-w-xs truncate text-xs text-muted">{p.description}</span>}
                      </Td>
                      <Td className="text-right tabular">{formatMoney(p.monthly_price_cents, p.currency)}</Td>
                      <Td className="text-right tabular">{formatMoney(p.annual_price_cents, p.currency)}</Td>
                      <Td className="hidden tabular md:table-cell">{p.member_limit?.toLocaleString() ?? 'Unlimited'}</Td>
                      <Td className="hidden text-sm lg:table-cell">{p.promo_label ? <>{p.promo_label}{p.promo_ends_at && <span className="block text-xs text-muted">until {new Date(p.promo_ends_at).toLocaleDateString()}</span>}</> : <span className="text-faint">—</span>}</Td>
                      <Td>{pending.length ? <Badge tone="warning" dot>{pending.length} unpublished</Badge> : <Badge tone="success" dot>Published</Badge>}</Td>
                      <Td className="text-right">
                        <span className="inline-flex gap-1">
                          <Button size="sm" icon={<CloudUpload className="size-3.5" />} disabled={!pending.length} loading={sync.isPending && sync.variables === p.id} onClick={() => sync.mutate(p.id)}>Publish</Button>
                          <IconButton size="sm" label={`Edit ${p.name}`} icon={<Pencil className="size-3.5" />} onClick={() => setEditing(p)} />
                        </span>
                      </Td>
                    </Tr>
                  )
                })}
              </TBody>
            </Table>
          )}
        </Panel>
        <PlatformSettingsPanel />
      </div>
      {editing && <PlanModal plan={editing === 'new' ? null : editing} nextSort={plans.data?.length ?? 0} onClose={() => setEditing(null)} onSaved={refresh} />}
    </>
  )
}

const dollars = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2).replace(/\.00$/, ''))
const cents = (v: string): number | null | 'invalid' => {
  if (!v.trim()) return null
  const n = Number(v.replace(/[$,\s]/g, ''))
  return Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) : 'invalid'
}
const intOrNull = (v: string): number | null | 'invalid' => {
  if (!v.trim()) return null
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 ? n : 'invalid'
}

function PlanModal({ plan, nextSort, onClose, onSaved }: { plan: Plan | null; nextSort: number; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [f, setF] = useState({
    name: plan?.name ?? '', description: plan?.description ?? '', currency: plan?.currency ?? 'USD',
    monthly: dollars(plan?.monthly_price_cents ?? null), annual: dollars(plan?.annual_price_cents ?? null),
    features: (plan?.features ?? []).join('\n'), member_limit: plan?.member_limit?.toString() ?? '', organization_limit: plan?.organization_limit?.toString() ?? '',
    trial_days: plan?.trial_days?.toString() ?? '', promo_label: plan?.promo_label ?? '', promo_monthly: dollars(plan?.promo_monthly_price_cents ?? null),
    promo_annual: dollars(plan?.promo_annual_price_cents ?? null), promo_ends_at: plan?.promo_ends_at?.slice(0, 10) ?? '',
    is_featured: plan?.is_featured ?? false, is_active: plan?.is_active ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  const currencyLocked = !!plan?.square_plan_id

  const save = useMutation({
    mutationFn: async () => {
      const e: Record<string, string> = {}
      const m = cents(f.monthly), a = cents(f.annual), pm = cents(f.promo_monthly), pa = cents(f.promo_annual)
      const ml = intOrNull(f.member_limit), ol = intOrNull(f.organization_limit), td = intOrNull(f.trial_days)
      if (!f.name.trim()) e.name = 'Enter a name'
      if (m === 'invalid') e.monthly = 'Enter a price'
      if (a === 'invalid') e.annual = 'Enter a price'
      if (m === null && a === null) e.monthly = 'Enter a monthly or annual price'
      if (pm === 'invalid') e.promo_monthly = 'Enter a price'
      if (pa === 'invalid') e.promo_annual = 'Enter a price'
      if (ml === 'invalid' || ml === 0) e.member_limit = 'Whole number above 0, or blank for unlimited'
      if (ol === 'invalid' || ol === 0) e.organization_limit = 'Whole number above 0, or blank'
      if (td === 'invalid' || (typeof td === 'number' && td > 365)) e.trial_days = '0–365 days, or blank for the default'
      if (!/^[A-Z]{3}$/.test(f.currency)) e.currency = 'Three-letter code'
      if (f.promo_label.trim() && pm === null && pa === null) e.promo_monthly = 'Add a promotional price'
      if (!f.promo_label.trim() && (pm !== null || pa !== null)) e.promo_label = 'Name the promotion'
      setErrors(e)
      if (Object.keys(e).length) throw new Error('Fix the highlighted fields.')
      const row: TablesInsert<'subscription_plans'> = {
        name: f.name.trim(), description: f.description.trim(), currency: f.currency,
        monthly_price_cents: m as number | null, annual_price_cents: a as number | null,
        features: f.features.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30),
        member_limit: ml as number | null, organization_limit: ol as number | null, trial_days: td as number | null,
        promo_label: f.promo_label.trim() || null, promo_monthly_price_cents: pm as number | null, promo_annual_price_cents: pa as number | null,
        promo_ends_at: f.promo_ends_at ? new Date(`${f.promo_ends_at}T23:59:59`).toISOString() : null,
        is_featured: f.is_featured, is_active: f.is_active,
      }
      const { error } = plan
        ? await supabase.from('subscription_plans').update(row).eq('id', plan.id)
        : await supabase.from('subscription_plans').insert({ ...row, sort: nextSort })
      if (error) throw error
    },
    onSuccess: async () => { toast.success(plan ? 'Plan saved' : 'Plan created'); await onSaved(); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Modal open onOpenChange={(v) => !v && onClose()} size="lg" title={plan ? `Edit ${plan.name}` : 'New plan'}
      description="Changing a price adds a new price in Square when you publish. Existing subscribers keep the price they signed up for."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>{plan ? 'Save plan' : 'Create plan'}</Button></>}>
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <Field label="Plan name" required error={errors.name}><Input value={f.name} maxLength={60} onChange={(e) => set('name')(e.target.value)} /></Field>
        <Field label="Currency" error={errors.currency} hint={currencyLocked ? 'Fixed once published to Square' : undefined}>
          <Input value={f.currency} maxLength={3} disabled={currencyLocked} onChange={(e) => set('currency')(e.target.value.toUpperCase())} />
        </Field>
        <Field label="Description" className="sm:col-span-2"><Input value={f.description} maxLength={300} onChange={(e) => set('description')(e.target.value)} /></Field>
        <Field label="Monthly price" error={errors.monthly} hint="Blank if not offered monthly"><Input inputMode="decimal" value={f.monthly} onChange={(e) => set('monthly')(e.target.value)} placeholder="29" /></Field>
        <Field label="Annual price" error={errors.annual} hint="Blank if not offered annually"><Input inputMode="decimal" value={f.annual} onChange={(e) => set('annual')(e.target.value)} placeholder="290" /></Field>
        <Field label="Member limit" error={errors.member_limit} hint="Active members allowed; blank for unlimited"><Input inputMode="numeric" value={f.member_limit} onChange={(e) => set('member_limit')(e.target.value)} /></Field>
        <Field label="Organization limit" error={errors.organization_limit} hint="Shown on the pricing page"><Input inputMode="numeric" value={f.organization_limit} onChange={(e) => set('organization_limit')(e.target.value)} /></Field>
        <Field label="Trial days" error={errors.trial_days} hint="Blank uses the platform default. A longer trial extends it when this plan is chosen."><Input inputMode="numeric" value={f.trial_days} onChange={(e) => set('trial_days')(e.target.value)} /></Field>
        <div className="flex flex-col justify-end gap-2 pb-1">
          <Checkbox label="Featured (highlighted on the pricing page)" checked={f.is_featured} onChange={(e) => set('is_featured')(e.target.checked)} />
          <Checkbox label="Active (offered to new subscribers)" checked={f.is_active} onChange={(e) => set('is_active')(e.target.checked)} />
        </div>
        <Field label="Included features" hint="One per line" className="sm:col-span-2"><Textarea rows={4} value={f.features} onChange={(e) => set('features')(e.target.value)} /></Field>
        <fieldset className="grid gap-x-4 gap-y-3 rounded-panel border border-line p-3 sm:col-span-2 sm:grid-cols-2">
          <legend className="px-1 text-xs font-semibold tracking-wider text-faint uppercase">Promotion</legend>
          <Field label="Promotion name" error={errors.promo_label}><Input value={f.promo_label} maxLength={60} placeholder="Launch offer" onChange={(e) => set('promo_label')(e.target.value)} /></Field>
          <Field label="Ends on" hint="Blank to run until removed"><Input type="date" value={f.promo_ends_at} onChange={(e) => set('promo_ends_at')(e.target.value)} /></Field>
          <Field label="Promotional monthly price" error={errors.promo_monthly}><Input inputMode="decimal" value={f.promo_monthly} onChange={(e) => set('promo_monthly')(e.target.value)} /></Field>
          <Field label="Promotional annual price" error={errors.promo_annual}><Input inputMode="decimal" value={f.promo_annual} onChange={(e) => set('promo_annual')(e.target.value)} /></Field>
          <p className="text-xs text-muted sm:col-span-2">Organizations that subscribe during the promotion keep the promotional price while their subscription stays active.</p>
        </fieldset>
      </div>
    </Modal>
  )
}

function PlatformSettingsPanel() {
  const qc = useQueryClient()
  const settings = useQuery({
    queryKey: ['platform-settings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('platform_settings').select('*').single()
      if (error) throw error
      return data
    },
  })
  const [draft, setDraft] = useState<Partial<Tables<'platform_settings'>>>({})
  const v = { ...settings.data, ...draft }
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('platform_settings').update({
        default_trial_days: Number(v.default_trial_days), grace_days: Number(v.grace_days), require_payment: !!v.require_payment,
        support_email: v.support_email?.trim() || null, support_phone: v.support_phone?.trim() || null,
      }).eq('id', true)
      if (error) throw error
    },
    onSuccess: async () => { setDraft({}); toast.success('Settings saved'); await Promise.all([qc.invalidateQueries({ queryKey: ['platform-settings'] }), qc.invalidateQueries({ queryKey: ['public-plans'] })]) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  if (!settings.data) return null
  const dirty = Object.keys(draft).length > 0
  return (
    <Panel>
      <PanelHeader title="Billing settings" description="Apply to every organization."
        actions={<Button size="sm" variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save settings</Button>} />
      <div className="grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Default trial (days)" hint="Starts when an organization is approved"><Input type="number" min={0} max={365} value={v.default_trial_days ?? ''} onChange={(e) => setDraft((d) => ({ ...d, default_trial_days: Number(e.target.value) }))} /></Field>
        <Field label="Grace period (days)" hint="Full access kept after a failed payment"><Input type="number" min={0} max={60} value={v.grace_days ?? ''} onChange={(e) => setDraft((d) => ({ ...d, grace_days: Number(e.target.value) }))} /></Field>
        <Field label="Support email" hint="Shown on the homepage"><Input type="email" value={v.support_email ?? ''} onChange={(e) => setDraft((d) => ({ ...d, support_email: e.target.value }))} /></Field>
        <Field label="Support phone"><Input value={v.support_phone ?? ''} onChange={(e) => setDraft((d) => ({ ...d, support_phone: e.target.value }))} /></Field>
        <div className="sm:col-span-2 lg:col-span-4">
          <Checkbox label="Require a paid subscription after the trial (when off, every approved organization has full access)" checked={!!v.require_payment} onChange={(e) => setDraft((d) => ({ ...d, require_payment: e.target.checked }))} />
        </div>
      </div>
    </Panel>
  )
}
