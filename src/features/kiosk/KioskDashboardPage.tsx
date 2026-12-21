import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, KeyRound, MonitorPlay, MoreHorizontal, Palette, Plus, Power, QrCode, Trash2 } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/cn'
import {
  Alert, Badge, Button, ConfirmModal, EmptyState, Field, FullPageSpinner, IconButton, Input, Menu, MenuContent, MenuItem, MenuSeparator,
  MenuTrigger, Modal, PageHeader, Panel, PanelHeader, Select, StatTile, Table, TBody, Td, Th, THead, Tr, toast,
} from '@/design-system'
import { useClasses } from '@/features/members/api'
import { createKiosk, kioskUrl, useKioskActivity, useKioskDevices, useKioskOverview, type KioskOverview } from './api'
import { deviceToken } from './device'
import { KIOSK_TEMPLATES } from './types'
import { ago, MODE_LABEL } from './util'

export function KioskDashboardPage() {
  const org = useCurrentOrg().organization
  const qc = useQueryClient()
  const navigate = useNavigate()
  const overview = useKioskOverview(org.id)
  const devices = useKioskDevices(org.id)
  const activity = useKioskActivity(org.id)
  const [creating, setCreating] = useState(false)
  const [pairing, setPairing] = useState<KioskOverview | null>(null)
  const [deleting, setDeleting] = useState<KioskOverview | null>(null)
  const [launching, setLaunching] = useState<KioskOverview | null>(null)
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['kiosk-overview', org.id] }), qc.invalidateQueries({ queryKey: ['kiosk-devices', org.id] }), qc.invalidateQueries({ queryKey: ['kiosks', org.id] })])

  const toggle = async (k: KioskOverview) => {
    const { error } = await supabase.from('kiosks').update({ is_active: !k.is_active }).eq('id', k.id)
    if (error) return toast.error(errorMessage(error))
    toast.success(k.is_active ? `${k.name} turned off` : `${k.name} turned on`)
    void refresh()
  }
  const remove = async () => {
    if (!deleting) return
    const { error } = await supabase.from('kiosks').delete().eq('id', deleting.id)
    if (error) return toast.error(errorMessage(error))
    toast.success('Kiosk deleted. Its devices are unpaired.')
    setDeleting(null); void refresh()
  }
  const revoke = async (id: string) => {
    const { error } = await supabase.rpc('revoke_kiosk_device', { device: id })
    if (error) return toast.error(errorMessage(error))
    toast.success('Device unpaired'); void refresh()
  }

  if (overview.isLoading) return <FullPageSpinner />
  const kiosks = overview.data ?? []
  const totals = kiosks.reduce((a, k) => ({ in: a.in + k.checked_in_today, out: a.out + k.checked_out_today, problems: a.problems + k.problems_today, devices: a.devices + k.devices_active }), { in: 0, out: 0, problems: 0, devices: 0 })
  const kioskName = new Map(kiosks.map((k) => [k.id, k.name]))
  const activeDevices = (devices.data ?? []).filter((d) => !d.revoked_at)

  return (
    <>
      <PageHeader title="Kiosks" description="Self check-in stations on tablets or computers. Each paired device checks people in without a staff login."
        actions={<>
          <Link to="/app/kiosk/settings" className="text-sm font-medium text-accent hover:underline">Setup guide</Link>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New kiosk</Button>
        </>} />
      {overview.error && <Alert tone="danger" className="mb-3">{errorMessage(overview.error)}</Alert>}

      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <StatTile label="Kiosk check-ins today" value={totals.in} tone="present" />
        <StatTile label="Kiosk check-outs today" value={totals.out} tone="accent" />
        <StatTile label="Not recognized today" value={totals.problems} tone={totals.problems ? 'absent' : 'pending'} hint="Unknown, inactive or not enrolled IDs" />
        <StatTile label="Paired devices" value={totals.devices} tone="pending" />
      </div>

      {kiosks.length === 0 ? (
        <Panel><EmptyState icon={<MonitorPlay className="size-6" />} title="No kiosks yet" description="Create a kiosk, design its screen, then pair a tablet or launch it on this computer."
          action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New kiosk</Button>} /></Panel>
      ) : (
        <Panel className="overflow-x-auto">
          <Table>
            <THead><Tr><Th>Kiosk</Th><Th>Records</Th><Th>Status</Th><Th>Devices</Th><Th className="text-right">In</Th><Th className="text-right">Out</Th><Th className="text-right">Problems</Th><Th className="w-0" /></Tr></THead>
            <TBody>
              {kiosks.map((k) => (
                <Tr key={k.id}>
                  <Td>
                    <Link to={`/app/kiosk/designer/${k.id}`} className="font-medium text-ink hover:text-accent">{k.name}</Link>
                    <div className="text-xs text-muted">{MODE_LABEL[k.mode]}{k.has_exit_pin ? ' · Exit PIN set' : ' · No exit PIN'}</div>
                  </Td>
                  <Td className="text-sm">{k.class_name ?? 'Overall group'}</Td>
                  <Td><Badge tone={k.is_active ? 'success' : 'neutral'} dot>{k.is_active ? 'On' : 'Off'}</Badge></Td>
                  <Td className="text-sm">{k.devices_active}{k.last_seen_at && <span className="text-muted"> · seen {ago(k.last_seen_at)}</span>}</Td>
                  <Td className="text-right tabular">{k.checked_in_today}</Td>
                  <Td className="text-right tabular">{k.checked_out_today}</Td>
                  <Td className={cn('text-right tabular', k.problems_today > 0 && 'text-danger')}>{k.problems_today}</Td>
                  <Td>
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" icon={<MonitorPlay className="size-3.5" />} onClick={() => setLaunching(k)}>Launch here</Button>
                      <Button size="sm" icon={<QrCode className="size-3.5" />} onClick={() => setPairing(k)}>Pair a device</Button>
                      <Menu>
                        <MenuTrigger asChild><IconButton size="sm" label={`More actions for ${k.name}`} icon={<MoreHorizontal className="size-4" />} /></MenuTrigger>
                        <MenuContent>
                          <MenuItem icon={<Palette className="size-4" />} onSelect={() => navigate(`/app/kiosk/designer/${k.id}`)}>Design & settings</MenuItem>
                          <MenuItem icon={<Power className="size-4" />} onSelect={() => void toggle(k)}>{k.is_active ? 'Turn off' : 'Turn on'}</MenuItem>
                          <MenuSeparator />
                          <MenuItem danger icon={<Trash2 className="size-4" />} onSelect={() => setDeleting(k)}>Delete</MenuItem>
                        </MenuContent>
                      </Menu>
                    </div>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Paired devices" description="Unpair a lost or replaced device to stop it immediately." />
          {activeDevices.length === 0 ? <p className="px-4 pb-4 text-sm text-muted">No devices are paired.</p> : (
            <Table>
              <THead><Tr><Th>Device</Th><Th>Kiosk</Th><Th>Last seen</Th><Th className="w-0" /></Tr></THead>
              <TBody>
                {activeDevices.map((d) => (
                  <Tr key={d.id}>
                    <Td><div className="font-medium">{d.name}</div><div className="max-w-56 truncate text-xs text-muted" title={d.user_agent ?? ''}>{browserLabel(d.user_agent)}</div></Td>
                    <Td className="text-sm">{kioskName.get(d.kiosk_id) ?? '—'}</Td>
                    <Td className="text-sm text-muted">{d.last_seen_at ? ago(d.last_seen_at) : 'Never'}</Td>
                    <Td><Button size="sm" variant="danger-ghost" onClick={() => void revoke(d.id)}>Unpair</Button></Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Panel>
        <Panel>
          <PanelHeader title="Recent kiosk activity" description="Updates every 15 seconds." />
          {(activity.data ?? []).length === 0 ? <p className="px-4 pb-4 text-sm text-muted">No kiosk scans yet.</p> : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto" data-testid="kiosk-activity">
              {activity.data!.map((a, i) => (
                <li key={i} className="flex items-center gap-2 px-4 py-1.5 text-sm">
                  <Badge tone={a.result === 'checked_in' || a.result === 'checked_out' ? 'success' : a.result.startsWith('already') || a.result === 'not_checked_in' ? 'warning' : 'danger'}>
                    {a.result === 'checked_in' ? 'In' : a.result === 'checked_out' ? 'Out' : a.result.replaceAll('_', ' ')}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate">{a.first_name ? `${a.preferred_name || a.first_name} ${a.last_name}` : <span className="text-muted">{a.message}</span>}</span>
                  <span className="shrink-0 text-xs text-muted">{a.kiosk_name} · {new Date(a.occurred_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <NewKioskModal open={creating} onOpenChange={setCreating} orgId={org.id} onCreated={(id) => { void refresh(); navigate(`/app/kiosk/designer/${id}`) }} />
      {pairing && <PairModal kiosk={pairing} onClose={() => { setPairing(null); void refresh() }} />}
      {launching && <LaunchModal kiosk={launching} onClose={() => setLaunching(null)} />}
      <ConfirmModal open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete ${deleting?.name ?? 'kiosk'}?`} danger confirmLabel="Delete kiosk"
        description="Devices paired with this kiosk stop working. Attendance already recorded is kept." onConfirm={() => void remove()} />
    </>
  )
}

function browserLabel(ua: string | null) {
  if (!ua) return 'Unknown browser'
  const os = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'ChromeOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${br} on ${os}`
}

function NewKioskModal({ open, onOpenChange, orgId, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; orgId: string; onCreated: (id: string) => void }) {
  const classes = useClasses(orgId)
  const [name, setName] = useState('Front desk')
  const [template, setTemplate] = useState(KIOSK_TEMPLATES[0]!.key)
  const [classId, setClassId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const create = async () => {
    setBusy(true); setError(null)
    try {
      const id = await createKiosk(orgId, name.trim(), KIOSK_TEMPLATES.find((t) => t.key === template)!, classId || null)
      onOpenChange(false); onCreated(id)
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="New kiosk" size="lg"
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void create()}>Create and design</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
        <Field label="Records attendance for" hint="Overall group attendance is separate from class attendance.">
          <Select aria-label="Records attendance for" value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">Overall group</option>
            {(classes.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      </div>
      <p className="mt-3 mb-1.5 text-sm font-medium">Start from</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Kiosk template">
        {KIOSK_TEMPLATES.map((t) => (
          <button key={t.key} type="button" role="radio" aria-checked={template === t.key} onClick={() => setTemplate(t.key)}
            className={cn('flex gap-3 rounded-panel border p-2.5 text-left transition-colors', template === t.key ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong')}>
            <span className="mt-0.5 h-10 w-14 shrink-0 rounded-[4px] border border-black/5" style={{ background: t.settings.layout === 'split' ? `linear-gradient(90deg, ${t.settings.theme.primary} 40%, ${t.settings.theme.background} 40%)` : t.settings.theme.background }}>
              <span className="mx-auto mt-3.5 block h-1.5 w-6 rounded-full" style={{ background: t.settings.theme.primary }} />
            </span>
            <span><span className="block text-sm font-medium">{t.name}</span><span className="block text-xs text-muted">{t.description}</span></span>
          </button>
        ))}
      </div>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
    </Modal>
  )
}

function PairModal({ kiosk, onClose }: { kiosk: KioskOverview; onClose: () => void }) {
  const [deviceName, setDeviceName] = useState('')
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!code) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id) }, [code])
  const create = async () => {
    setBusy(true); setError(null)
    const { data, error } = await supabase.rpc('create_kiosk_pairing', { kiosk: kiosk.id, device_name: deviceName.trim() })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    setCode(data as { code: string; expires_at: string })
  }
  const left = code ? Math.max(0, Math.round((new Date(code.expires_at).getTime() - now) / 1000)) : 0
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Pair a device with ${kiosk.name}`}
      description="Use this for a tablet or computer where nobody is signed in."
      footer={<Button onClick={onClose}>{code ? 'Done' : 'Cancel'}</Button>}>
      {!code ? (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void create() }}>
          <Field label="Device name" hint="So you can recognize it later, e.g. “Lobby iPad”." required>
            <Input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} maxLength={80} autoFocus />
          </Field>
          {error && <Alert tone="danger">{error}</Alert>}
          <Button type="submit" variant="primary" loading={busy} disabled={!deviceName.trim()} icon={<KeyRound className="size-4" />}>Create pairing code</Button>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>On the kiosk device, open <span className="font-mono">{kioskUrl()}</span></li>
            <li>Enter this code and tap <b>Pair device</b>.</li>
          </ol>
          <div className="flex items-center justify-center gap-2 rounded-panel bg-subtle py-4">
            <span data-testid="pairing-code" className="font-mono text-3xl font-semibold tracking-[0.3em]">{code.code}</span>
            <IconButton label="Copy code" icon={<Copy className="size-4" />} onClick={() => { void navigator.clipboard?.writeText(code.code); toast.success('Code copied') }} />
          </div>
          <p className={cn('text-center text-sm', left ? 'text-muted' : 'text-danger')}>
            {left ? `Works once · expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'This code expired. Create a new one.'}
          </p>
          {!left && <Button onClick={() => setCode(null)}>Create a new code</Button>}
        </div>
      )}
    </Modal>
  )
}

function LaunchModal({ kiosk, onClose }: { kiosk: KioskOverview; onClose: () => void }) {
  const [name, setName] = useState(() => `This ${/iPad|Android|Tablet/.test(navigator.userAgent) ? 'tablet' : 'computer'}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const already = !!deviceToken.get()
  const launch = async () => {
    setBusy(true); setError(null)
    const { data, error } = await supabase.rpc('pair_kiosk_device', { kiosk: kiosk.id, device_name: name.trim(), user_agent: navigator.userAgent.slice(0, 300) })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    deviceToken.clear()
    deviceToken.set(data as string)
    // Full page load: the kiosk runs without the app shell.
    window.location.assign('/kiosk')
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Launch ${kiosk.name} on this device`} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void launch()}>Pair and launch</Button></>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">This browser is paired as a kiosk device and opens the kiosk screen. Your sign-in stays on this device, so for unattended kiosks consider signing out afterwards or using a pairing code instead.</p>
        <Field label="Device name" required><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
        {already && <Alert tone="warning">This browser is already paired as a kiosk. Launching replaces that pairing on this browser.</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  )
}
