import { useDeferredValue, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Building2, CheckCircle2, MessageSquareText, PauseCircle, PlayCircle, Search, XCircle } from 'lucide-react'
import {
  Alert, Badge, Button, Checkbox, DescriptionList, Drawer, EmptyState, Field, Input, Modal, PageHeader, Panel, SegmentedTabs,
  Spinner, Table, TBody, Td, Textarea, Th, THead, Tr, approvalTone, toast,
} from '@/design-system'
import { supabase, type Enums, type Tables } from '@/lib/supabase'
import { callApi } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { formatDate, formatDateTime, orgTypeLabel, ROLE_LABELS } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { useAuth } from '@/app/auth'
import { OrgBillingSection } from './OrgBillingSection'

type Status = Enums<'approval_status'>
type Filter = Status | 'all'
const STATUSES: Status[] = ['pending', 'approved', 'denied', 'suspended']
const PAGE = 50

export function OrganizationsAdminPage() {
  const [filter, setFilter] = useState<Filter>('pending')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const q = useDeferredValue(search.trim())
  const [selected, setSelected] = useState<string | null>(null)

  const counts = useQuery({
    queryKey: ['admin-org-counts'],
    queryFn: async () => {
      const res = await Promise.all(STATUSES.map((s) =>
        supabase.from('organizations').select('id', { count: 'exact', head: true }).eq('approval_status', s).is('deleted_at', null)))
      const err = res.find((r) => r.error)?.error
      if (err) throw err
      return Object.fromEntries(STATUSES.map((s, i) => [s, res[i]!.count ?? 0])) as Record<Status, number>
    },
  })

  const list = useQuery({
    queryKey: ['admin-orgs', filter, q, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = supabase.from('organizations')
        .select('id, name, slug, org_type, contact_name, contact_email, contact_phone, approval_status, created_at, city, region', { count: 'exact' })
        .is('deleted_at', null).order('created_at', { ascending: filter === 'pending' })
        .range(page * PAGE, page * PAGE + PAGE - 1)
      if (filter !== 'all') query = query.eq('approval_status', filter)
      if (q) {
        const safe = q.replace(/[%,()]/g, ' ')
        query = query.or(`name.ilike.%${safe}%,contact_email.ilike.%${safe}%,contact_name.ilike.%${safe}%`)
      }
      const { data, error, count } = await query
      if (error) throw error
      return { rows: data, count: count ?? 0 }
    },
  })

  const total = counts.data ? Object.values(counts.data).reduce((a, b) => a + b, 0) : undefined
  return (
    <>
      <PageHeader title="Organizations" description="Review registrations and manage organization access." />
      <Panel>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <SegmentedTabs<Filter> value={filter} onChange={(f) => { setFilter(f); setPage(0) }} items={[
            { value: 'pending', label: 'Pending', count: counts.data?.pending },
            { value: 'approved', label: 'Approved', count: counts.data?.approved },
            { value: 'suspended', label: 'Suspended', count: counts.data?.suspended },
            { value: 'denied', label: 'Denied', count: counts.data?.denied },
            { value: 'all', label: 'All', count: total },
          ]} />
          <div className="ml-auto w-full sm:w-64">
            <Input inputSize="md" leading={<Search className="size-4" />} placeholder="Search name or contact" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} aria-label="Search organizations" />
          </div>
        </div>
        {list.isLoading ? <div className="flex justify-center p-10"><Spinner /></div> : list.error ? <Alert tone="danger" className="m-3">{errorMessage(list.error)}</Alert> : !list.data?.rows.length ? (
          <EmptyState icon={<Building2 className="size-5" />} title={filter === 'pending' && !q ? 'No registrations waiting' : 'No organizations found'} description={filter === 'pending' && !q ? 'New registrations appear here after the registrant verifies their email.' : undefined} />
        ) : (
          <>
            <Table>
              <THead><tr><Th>Organization</Th><Th className="hidden md:table-cell">Contact</Th><Th className="hidden lg:table-cell">Location</Th><Th>Registered</Th><Th>Status</Th></tr></THead>
              <TBody>
                {list.data.rows.map((o) => (
                  <Tr key={o.id} onClick={() => setSelected(o.id)}>
                    <Td><div className="flex flex-col"><span className="font-medium text-ink">{o.name}</span><span className="text-xs text-muted">{orgTypeLabel(o.org_type)}</span></div></Td>
                    <Td className="hidden md:table-cell"><div className="flex flex-col"><span>{o.contact_name || '—'}</span><span className="text-xs text-muted">{o.contact_email}</span></div></Td>
                    <Td className="hidden text-muted lg:table-cell">{[o.city, o.region].filter(Boolean).join(', ') || '—'}</Td>
                    <Td className="text-muted tabular">{formatDate(o.created_at)}</Td>
                    <Td><Badge tone={approvalTone(o.approval_status)} dot className="capitalize">{o.approval_status}</Badge></Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
            {list.data.count > PAGE && (
              <div className="flex items-center justify-between border-t border-line px-3 py-2 text-sm text-muted">
                <span className="tabular">{page * PAGE + 1}–{Math.min((page + 1) * PAGE, list.data.count)} of {list.data.count}</span>
                <div className="flex gap-2">
                  <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                  <Button size="sm" disabled={(page + 1) * PAGE >= list.data.count} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </div>
              </div>
            )}
          </>
        )}
      </Panel>
      <OrganizationDrawer id={selected} onClose={() => setSelected(null)} />
    </>
  )
}

type Action = Status | 'spam'
const ACTIONS: Record<Status, { to: Action; label: string; variant: 'primary' | 'danger' | 'secondary'; icon: typeof CheckCircle2 }[]> = {
  pending: [
    { to: 'spam', label: 'Mark as spam', variant: 'secondary', icon: Ban },
    { to: 'denied', label: 'Deny', variant: 'danger', icon: XCircle },
    { to: 'approved', label: 'Approve', variant: 'primary', icon: CheckCircle2 },
  ],
  approved: [{ to: 'suspended', label: 'Suspend', variant: 'danger', icon: PauseCircle }],
  suspended: [{ to: 'approved', label: 'Reactivate', variant: 'primary', icon: PlayCircle }],
  denied: [{ to: 'approved', label: 'Approve anyway', variant: 'secondary', icon: CheckCircle2 }],
}

function OrganizationDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const qc = useQueryClient()
  const { session } = useAuth()
  const [pending, setPending] = useState<{ to: Action; label: string } | null>(null)
  const [reason, setReason] = useState('')
  const [blockDomain, setBlockDomain] = useState(false)
  const [note, setNote] = useState('')

  const detail = useQuery({
    queryKey: ['admin-org', id],
    enabled: !!id,
    queryFn: async () => {
      const [org, req, members, notes, notifs, audit] = await Promise.all([
        supabase.from('organizations').select('*').eq('id', id!).single(),
        supabase.from('membership_requests').select('*').eq('organization_id', id!).maybeSingle(),
        supabase.from('organization_members').select('id, user_id, role, status').eq('organization_id', id!),
        supabase.from('organization_admin_notes').select('*').eq('organization_id', id!).order('created_at', { ascending: false }),
        supabase.from('notification_log').select('*').eq('organization_id', id!).order('created_at', { ascending: false }).limit(10),
        supabase.from('audit_logs').select('*').eq('organization_id', id!).order('created_at', { ascending: false }).limit(15),
      ])
      for (const r of [org, req, members, notes, notifs, audit]) if (r.error) throw r.error
      // Spam signal: where the registration came from and how many accounts that address created recently.
      const attempt = await supabase.from('signup_attempts').select('ip_address, created_at').ilike('email', org.data!.contact_email.replace(/[%_\\]/g, '\\$&'))
        .eq('outcome', 'allowed').order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (attempt.error) throw attempt.error
      const ip = attempt.data?.ip_address ?? null
      const sameIp = ip ? await supabase.from('signup_attempts').select('id', { count: 'exact', head: true }).eq('ip_address', ip)
        .gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString()) : null
      if (sameIp?.error) throw sameIp.error
      const userIds = [...new Set([...(members.data ?? []).map((m) => m.user_id), ...(notes.data ?? []).map((n) => n.author_id).filter(Boolean) as string[]])]
      const profiles = userIds.length ? await supabase.from('user_profiles').select('id, full_name, email').in('id', userIds) : { data: [], error: null }
      if (profiles.error) throw profiles.error
      return { org: org.data!, request: req.data, members: members.data!, notes: notes.data!, notifications: notifs.data!, audit: audit.data!, signup: ip ? { ip, recent: sameIp?.count ?? 0 } : null, profiles: new Map(profiles.data!.map((p) => [p.id, p])) }
    },
  })

  const change = useMutation({
    mutationFn: (v: { to: Action; reason: string }) =>
      callApi<{ status: Status; notification: { status: string; detail?: string } }>('org-status', { organization_id: id, status: v.to, reason: v.reason || null, block_domain: v.to === 'spam' ? blockDomain : undefined }),
    onSuccess: async (r) => {
      setPending(null); setReason(''); setBlockDomain(false)
      const n = r.notification
      toast.success(`Organization ${r.status}`, {
        description: n.status === 'sent' ? 'Text notification sent.' : n.status === 'failed' ? `Text notification failed: ${n.detail}` : `No text sent: ${n.detail}`,
      })
      await Promise.all(['admin-orgs', 'admin-org-counts', 'admin-org'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const addNote = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('organization_admin_notes').insert({ organization_id: id!, author_id: session!.user.id, body: note.trim() })
      if (error) throw error
    },
    onSuccess: () => { setNote(''); return qc.invalidateQueries({ queryKey: ['admin-org', id] }) },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const d = detail.data
  const reg = (d?.request?.details ?? {}) as Record<string, unknown>
  return (
    <>
      <Drawer open={!!id} onOpenChange={(o) => !o && onClose()} title={d?.org.name ?? 'Organization'}
        description={d ? <span className="flex items-center gap-2"><Badge tone={approvalTone(d.org.approval_status)} dot className="capitalize">{d.org.approval_status}</Badge> Registered {formatDateTime(d.org.created_at)}</span> : undefined}
        footer={d && ACTIONS[d.org.approval_status].map((a) => (
          <Button key={a.to} variant={a.variant} icon={<a.icon className="size-4" />} onClick={() => setPending({ to: a.to, label: a.label })}>{a.label}</Button>
        ))}
      >
        {detail.isLoading ? <div className="flex justify-center p-10"><Spinner /></div> : detail.error ? <Alert tone="danger">{errorMessage(detail.error)}</Alert> : d && (
          <div className="flex flex-col gap-6">
            <Section title="Registration">
              <DescriptionList items={[
                { label: 'Type', value: orgTypeLabel(d.org.org_type) },
                { label: 'Administrator', value: d.org.contact_name },
                { label: 'Email', value: d.org.contact_email },
                { label: 'Mobile', value: d.org.contact_phone ? <>{formatPhone(d.org.contact_phone)} {d.org.sms_opt_in ? <Badge tone="success">SMS opt-in</Badge> : <Badge>No SMS</Badge>}</> : '—' },
                { label: 'Website', value: d.org.website ? <a href={d.org.website} target="_blank" rel="noreferrer noopener" className="text-accent hover:underline">{d.org.website}</a> : '—' },
                { label: 'Address', value: [d.org.address_line1, d.org.address_line2, [d.org.city, d.org.region, d.org.postal_code].filter(Boolean).join(' '), d.org.country].filter(Boolean).join(', ') || '—' },
                { label: 'Time zone', value: d.org.timezone },
                { label: 'Terms version', value: String(reg.terms_version ?? '—') },
                { label: 'Signed up from', value: d.signup ? <>{d.signup.ip} {d.signup.recent > 1 && <Badge tone="warning">{d.signup.recent} signups from this address in 7 days</Badge>}</> : '—' },
                ...(d.request?.decided_at ? [{ label: 'Last decision', value: <>{d.request.status} · {formatDateTime(d.request.decided_at)}{d.request.decision_reason && <span className="block text-muted">“{d.request.decision_reason}”</span>}</> }] : []),
              ]} />
            </Section>
            <Section title="Subscription">
              <OrgBillingSection key={d.org.id + d.org.updated_at} org={d.org} />
            </Section>
            <Section title={`Members (${d.members.length})`}>
              <ul className="divide-y divide-line rounded-panel border border-line">
                {d.members.map((m) => {
                  const p = d.profiles.get(m.user_id)
                  return (
                    <li key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                      <span className="min-w-0"><span className="block truncate font-medium text-ink">{p?.full_name || '—'}</span><span className="block truncate text-xs text-muted">{p?.email}</span></span>
                      <span className="flex items-center gap-1.5">{m.status === 'disabled' && <Badge>Disabled</Badge>}<Badge tone="accent">{ROLE_LABELS[m.role]}</Badge></span>
                    </li>
                  )
                })}
              </ul>
            </Section>
            <Section title="Internal notes" hint="Only platform administrators can see these.">
              <div className="flex flex-col gap-2">
                <Textarea rows={2} placeholder="Add a note…" value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} />
                <Button size="sm" className="self-end" icon={<MessageSquareText className="size-3.5" />} disabled={!note.trim()} loading={addNote.isPending} onClick={() => addNote.mutate()}>Add note</Button>
                {d.notes.map((n) => (
                  <div key={n.id} className="rounded-panel bg-subtle px-3 py-2 text-sm">
                    <p className="whitespace-pre-wrap text-ink-2">{n.body}</p>
                    <p className="mt-1 text-xs text-muted">{d.profiles.get(n.author_id ?? '')?.full_name || 'Admin'} · {formatDateTime(n.created_at)}</p>
                  </div>
                ))}
              </div>
            </Section>
            <Section title="Notifications">
              {!d.notifications.length ? <p className="text-sm text-muted">No notifications sent.</p> : (
                <ul className="flex flex-col gap-1 text-sm">
                  {d.notifications.map((n) => (
                    <li key={n.id} className="flex items-center justify-between gap-2">
                      <span className="text-ink-2">{n.template.replace(/_/g, ' ')} · <span className="text-muted">{n.channel.toUpperCase()}</span></span>
                      <span className="flex items-center gap-2 text-xs text-muted">{formatDateTime(n.created_at)}<Badge tone={n.status === 'sent' ? 'success' : n.status === 'failed' ? 'danger' : 'neutral'}>{n.status}</Badge></span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="Activity">
              <ul className="flex flex-col gap-1 text-sm">
                {d.audit.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2"><span className="text-ink-2">{a.action}</span><span className="text-xs text-muted tabular">{formatDateTime(a.created_at)}</span></li>
                ))}
              </ul>
            </Section>
          </div>
        )}
      </Drawer>

      <Modal open={!!pending} onOpenChange={(o) => { if (!o) { setPending(null); setReason(''); setBlockDomain(false) } }} size="sm"
        title={pending?.to === 'spam' ? 'Mark this registration as spam?' : `${pending?.label} organization?`}
        description={!d ? undefined : pending?.to === 'spam'
          ? `${d.org.name} will be denied without a text message, and ${d.org.contact_email} will be blocked from signing in or registering again.`
          : `${d.org.name}${d.org.sms_opt_in && d.org.contact_phone ? ' — the administrator will receive a text message.' : ' — the administrator has not opted in to text messages.'}`}
        footer={<>
          <Button onClick={() => { setPending(null); setReason(''); setBlockDomain(false) }}>Cancel</Button>
          <Button variant={pending?.to === 'approved' ? 'primary' : 'danger'} loading={change.isPending} onClick={() => pending && change.mutate({ to: pending.to, reason })}>{pending?.label}</Button>
        </>}
      >
        {pending?.to === 'spam' ? (
          <Checkbox checked={blockDomain} onChange={(e) => setBlockDomain(e.target.checked)}
            label={<>Also block every new signup from <strong className="font-medium text-ink">@{d?.org.contact_email.split('@')[1] ?? ''}</strong>
              <span className="block text-xs text-muted">Only for domains that exist to send spam. Don't block shared providers such as gmail.com.</span></>} />
        ) : (
          <Field label="Reason (optional)" hint="Stored with the decision and included in the text message for denials and suspensions.">
            <Textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </Modal>
    </>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">{title}</h3>
      {hint && <p className="-mt-1 mb-2 text-xs text-muted">{hint}</p>}
      {children}
    </section>
  )
}

export type OrgRow = Tables<'organizations'>
