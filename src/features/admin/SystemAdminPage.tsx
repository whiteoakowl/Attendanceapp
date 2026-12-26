import { Fragment, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Ban, Bug, ChevronDown, ChevronRight, Plus, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import {
  Alert, Badge, Button, Checkbox, EmptyState, Field, IconButton, Input, PageHeader, Panel, PanelHeader, SegmentedTabs,
  Spinner, StatTile, Table, TBody, Td, Th, THead, Tr, toast,
} from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'

type Tab = 'errors' | 'signups'

export function SystemAdminPage() {
  const [tab, setTab] = useState<Tab>('errors')
  return (
    <>
      <PageHeader title="System health" description="Errors from the app and its server functions, and protection against spam signups."
        actions={<SegmentedTabs value={tab} onChange={setTab} items={[{ value: 'errors', label: 'Errors' }, { value: 'signups', label: 'Signups & security' }]} />} />
      {tab === 'errors' ? <ErrorsTab /> : <SignupsTab />}
    </>
  )
}

// ---------------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------------
interface ErrorGroup {
  fingerprint: string; source: 'client' | 'function' | 'webhook'; message: string; detail: string | null; url: string | null
  release: string | null; count: number; users: number; first_seen: string; last_seen: string
}
interface ErrorSummary { groups: ErrorGroup[]; last_24h: number; webhook_failures_24h: number; sms_failures_7d: number }

function ErrorsTab() {
  const qc = useQueryClient()
  const [days, setDays] = useState<'1' | '7' | '30'>('7')
  const [open, setOpen] = useState<string | null>(null)
  const summary = useQuery({
    queryKey: ['admin-errors', days],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_error_summary', { days: Number(days) })
      if (error) throw error
      return data as unknown as ErrorSummary
    },
  })
  const resolve = useMutation({
    mutationFn: async (fp: string) => {
      const { error } = await supabase.from('error_events').delete().eq('fingerprint', fp)
      if (error) throw error
    },
    onSuccess: () => { toast.success('Marked as resolved'); return qc.invalidateQueries({ queryKey: ['admin-errors'] }) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const s = summary.data
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="Errors, last 24 hours" value={s?.last_24h ?? '—'} tone={s?.last_24h ? 'absent' : 'present'} icon={<Bug className="size-4" />} />
        <StatTile label="Square webhook failures, 24 hours" value={s?.webhook_failures_24h ?? '—'} tone={s?.webhook_failures_24h ? 'absent' : 'present'} />
        <StatTile label="Text message failures, 7 days" value={s?.sms_failures_7d ?? '—'} tone={s?.sms_failures_7d ? 'late' : 'present'} />
      </div>
      <Panel>
        <PanelHeader title="Recent errors" description="Grouped by cause. Resolving a group clears it; it comes back if the error happens again."
          actions={<SegmentedTabs value={days} onChange={setDays} items={[{ value: '1', label: '24 h' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />} />
        {summary.isLoading ? <div className="flex justify-center p-8"><Spinner /></div> : summary.error ? <Alert tone="danger" className="m-4">{errorMessage(summary.error)}</Alert>
          : !s?.groups.length ? <EmptyState icon={<Activity className="size-5" />} title="No errors" description="Nothing has gone wrong in this period." /> : (
          <Table data-testid="error-groups">
            <THead><Tr><Th className="w-8" /><Th>Error</Th><Th>Where</Th><Th className="text-right">Count</Th><Th className="text-right">Users</Th><Th>Last seen</Th><Th className="w-10" /></Tr></THead>
            <TBody>
              {s.groups.map((g) => (
                <Fragment key={g.fingerprint}>
                  <Tr>
                    <Td><IconButton label={open === g.fingerprint ? 'Hide details' : 'Show details'} size="sm" onClick={() => setOpen(open === g.fingerprint ? null : g.fingerprint)}>
                      {open === g.fingerprint ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</IconButton></Td>
                    <Td className="max-w-[420px]"><span className="line-clamp-2 font-mono text-xs text-ink">{g.message}</span></Td>
                    <Td><Badge tone={g.source === 'client' ? 'neutral' : 'danger'}>{g.source === 'client' ? 'Browser' : g.source === 'function' ? 'Server' : 'Webhook'}</Badge>
                      {g.url && <span className="ml-1.5 text-xs text-muted">{g.url}</span>}</Td>
                    <Td className="text-right tabular">{g.count}</Td>
                    <Td className="text-right tabular">{g.users}</Td>
                    <Td className="text-xs whitespace-nowrap text-muted">{formatDateTime(g.last_seen)}</Td>
                    <Td><Button size="sm" variant="ghost" loading={resolve.isPending && resolve.variables === g.fingerprint} onClick={() => resolve.mutate(g.fingerprint)}>Resolve</Button></Td>
                  </Tr>
                  {open === g.fingerprint && (
                    <Tr>
                      <Td />
                      <Td colSpan={6}>
                        <p className="mb-1 text-xs text-muted">First seen {formatDateTime(g.first_seen)}{g.release && <> · release {g.release}</>}</p>
                        <pre className="max-h-64 overflow-auto rounded-control bg-subtle p-2 font-mono text-[11px] whitespace-pre-wrap text-ink-2">{g.detail || 'No stack trace.'}</pre>
                      </Td>
                    </Tr>
                  )}
                </Fragment>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted">Uptime: point an external monitor at <code className="font-mono">/api/health</code>. It returns 200 while the site can reach its database.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------
// Signups & security
// ---------------------------------------------------------------------------------------------------
interface SecurityOverview {
  settings: { signups_enabled: boolean; signup_ip_daily_limit: number; signup_domain_daily_limit: number; require_admin_mfa: boolean }
  last_24h: { allowed: number; blocked: number }
  blocked_by_reason: Record<string, number>
  pending_organizations: number
}

const REASONS: Record<string, string> = {
  blocked_domain: 'Disposable or blocked email domain', honeypot: 'Filled the hidden bot field', too_fast: 'Submitted too fast for a person',
  link_in_name: 'Link in a name field', no_registration: 'Skipped the registration form', ip_limit: 'Too many from one address',
  domain_limit: 'Too many from one email domain', signups_paused: 'Signups paused', no_email: 'No email address',
  registration: 'Registration', invite: 'Invitation',
}

function SignupsTab() {
  const qc = useQueryClient()
  const overview = useQuery({
    queryKey: ['admin-security'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_security_overview')
      if (error) throw error
      return data as unknown as SecurityOverview
    },
  })
  const attempts = useQuery({
    queryKey: ['admin-signup-attempts'],
    queryFn: async () => {
      const { data, error } = await supabase.from('signup_attempts').select('*').order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return data
    },
  })
  const o = overview.data
  const blocked = Object.entries(o?.blocked_by_reason ?? {}).sort((a, b) => b[1] - a[1])

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="Accounts created, 24 hours" value={o?.last_24h.allowed ?? '—'} icon={<UserPlus className="size-4" />} />
        <StatTile label="Signups blocked, 24 hours" value={o?.last_24h.blocked ?? '—'} tone={o?.last_24h.blocked ? 'late' : undefined} icon={<Ban className="size-4" />} />
        <StatTile label="Registrations awaiting review" value={o?.pending_organizations ?? '—'} tone="accent" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {o ? <SecuritySettings key={JSON.stringify(o.settings)} settings={o.settings} onSaved={() => qc.invalidateQueries({ queryKey: ['admin-security'] })} /> : <Panel><div className="flex justify-center p-8"><Spinner /></div></Panel>}
        <Panel>
          <PanelHeader title="Blocked in the last 7 days" description="Every signup passes these checks inside Supabase Auth, including bots that skip this website." />
          {!blocked.length ? <p className="p-4 text-sm text-muted">Nothing blocked.</p> : (
            <ul className="divide-y divide-line">
              {blocked.map(([r, n]) => <li key={r} className="flex justify-between px-4 py-2 text-sm"><span className="text-ink-2">{REASONS[r] ?? r}</span><span className="tabular font-medium">{n}</span></li>)}
            </ul>
          )}
        </Panel>
      </div>
      <BlockedDomains />
      <Panel>
        <PanelHeader title="Recent signup attempts" description="The last 100 accounts created or refused." />
        {attempts.isLoading ? <div className="flex justify-center p-8"><Spinner /></div> : attempts.error ? <Alert tone="danger" className="m-4">{errorMessage(attempts.error)}</Alert> : (
          <Table data-testid="signup-attempts">
            <THead><Tr><Th>When</Th><Th>Email</Th><Th>Address</Th><Th>Result</Th></Tr></THead>
            <TBody>
              {attempts.data!.map((a) => (
                <Tr key={a.id}>
                  <Td className="text-xs whitespace-nowrap text-muted">{formatDateTime(a.created_at)}</Td>
                  <Td className="max-w-[260px] truncate">{a.email}</Td>
                  <Td className="font-mono text-xs">{a.ip_address ?? '—'}</Td>
                  <Td>{a.outcome === 'allowed' ? <Badge tone="success">{REASONS[a.reason] ?? 'Allowed'}</Badge> : <Badge tone="danger">{REASONS[a.reason] ?? a.reason}</Badge>}</Td>
                </Tr>
              ))}
              {!attempts.data!.length && <Tr><Td colSpan={4} className="py-6 text-center text-muted">No signups yet.</Td></Tr>}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  )
}

function SecuritySettings({ settings, onSaved }: { settings: SecurityOverview['settings']; onSaved: () => void }) {
  const [v, setV] = useState(settings)
  const dirty = JSON.stringify(v) !== JSON.stringify(settings)
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('admin_update_security', v)
      if (error) throw error
    },
    onSuccess: () => { toast.success('Security settings saved'); onSaved() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Panel>
      <PanelHeader title="Signup protection" />
      <div className="flex flex-col gap-3 p-4">
        <Checkbox label={<>Accept new registrations <span className="block text-xs text-muted">Turn off during a spam wave. Invited staff can still join.</span></>}
          checked={v.signups_enabled} onChange={(e) => setV({ ...v, signups_enabled: e.target.checked })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Signups per network address per day"><Input type="number" min={1} max={1000} value={v.signup_ip_daily_limit} onChange={(e) => setV({ ...v, signup_ip_daily_limit: Number(e.target.value) })} /></Field>
          <Field label="Signups per email domain per day"><Input type="number" min={1} max={10000} value={v.signup_domain_daily_limit} onChange={(e) => setV({ ...v, signup_domain_daily_limit: Number(e.target.value) })} /></Field>
        </div>
        <Checkbox label={<span className="inline-flex flex-col"><span className="inline-flex items-center gap-1"><ShieldCheck className="size-4 text-accent" /> Require two-step verification for platform administrators</span>
          <span className="text-xs text-muted">Recommended. Turning it off needs a verified session.</span></span>}
          checked={v.require_admin_mfa} onChange={(e) => setV({ ...v, require_admin_mfa: e.target.checked })} />
        <Button variant="primary" className="self-end" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </div>
    </Panel>
  )
}

function BlockedDomains() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState('')
  const list = useQuery({
    queryKey: ['admin-blocked-domains'],
    queryFn: async () => {
      const { data, error } = await supabase.from('blocked_email_domains').select('*').order('reason').order('domain')
      if (error) throw error
      return data
    },
  })
  const add = useMutation({
    mutationFn: async () => {
      const domain = adding.trim().toLowerCase().replace(/^@/, '')
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new Error('Enter a domain such as spam-example.com')
      const { error } = await supabase.from('blocked_email_domains').insert({ domain, reason: 'manual' })
      if (error) throw error
    },
    onSuccess: () => { setAdding(''); return qc.invalidateQueries({ queryKey: ['admin-blocked-domains'] }) },
    onError: (e) => toast.error(/duplicate/i.test(errorMessage(e)) ? 'That domain is already blocked' : errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: async (domain: string) => {
      const { error } = await supabase.from('blocked_email_domains').delete().eq('domain', domain)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-blocked-domains'] }),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const shown = (list.data ?? []).filter((d) => d.domain.includes(q.trim().toLowerCase()))
  return (
    <Panel>
      <PanelHeader title={`Blocked email domains (${list.data?.length ?? 0})`} description="New accounts from these domains, and their subdomains, are refused."
        actions={<Input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} className="h-8 w-40" aria-label="Search blocked domains" />} />
      <form className="flex gap-2 border-b border-line px-4 py-3" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
        <Input placeholder="spam-example.com" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Domain to block" className="max-w-xs" />
        <Button type="submit" icon={<Plus className="size-4" />} loading={add.isPending} disabled={!adding.trim()}>Block domain</Button>
      </form>
      {list.isLoading ? <div className="flex justify-center p-6"><Spinner /></div> : (
        <ul data-testid="blocked-domains" className="grid max-h-72 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((d) => (
            <li key={d.domain} className="flex items-center justify-between gap-2 border-b border-line px-4 py-1.5 text-sm">
              <span className="truncate">{d.domain} {d.reason !== 'disposable' && <Badge tone={d.reason === 'spam' ? 'danger' : 'neutral'}>{d.reason}</Badge>}</span>
              <IconButton label={`Unblock ${d.domain}`} size="sm" onClick={() => remove.mutate(d.domain)}><Trash2 className="size-3.5" /></IconButton>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
