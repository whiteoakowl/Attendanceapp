import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, LayoutTemplate, MoreHorizontal, Palette, Plus, Printer, Star, Trash2 } from 'lucide-react'
import { hasRole, useCurrentOrg } from '@/app/org'
import { publicLogoUrl, supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { Alert, Badge, Button, ConfirmModal, EmptyState, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Modal, PageHeader, Panel, SegmentedTabs, Select, Spinner, toast } from '@/design-system'
import { createTemplate, useTemplates, type TemplateRow } from './api'
import { TagThumb } from './Editor'
import { backDoc } from './render'
import { SAMPLE_STUDENT, TAG_SIZES, type MergeContext } from './model'
import { blankStarter, STARTER_CATEGORIES, STARTERS, type Starter } from './starters'

const sizeLabel = (w: number, h: number) => `${+w.toFixed(3)} × ${+h.toFixed(3)} in`

function useSampleCtx(): MergeContext {
  const org = useCurrentOrg().organization
  return useMemo(() => ({ student: SAMPLE_STUDENT, orgName: org.name, logoUrl: publicLogoUrl(org.logo_path) }), [org])
}

export function DesignsPage() {
  const me = useCurrentOrg()
  const org = me.organization
  const canEdit = hasRole(me, 'staff'), isAdmin = hasRole(me, 'admin')
  const list = useTemplates(org.id)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const ctx = useSampleCtx()
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<TemplateRow | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['templates', org.id] })

  const duplicate = async (t: TemplateRow) => {
    try {
      const id = await createTemplate(org.id, { ...t, name: `${t.name} (copy)`.slice(0, 120) })
      await refresh(); toast.success('Design duplicated'); navigate(`/app/design/name-tags/${id}`)
    } catch (e) { toast.error(errorMessage(e)) }
  }
  const makeDefault = async (t: TemplateRow) => {
    await supabase.from('name_tag_templates').update({ is_default: false }).eq('organization_id', org.id).eq('is_default', true)
    const { error } = await supabase.from('name_tag_templates').update({ is_default: true }).eq('id', t.id)
    if (error) return toast.error(errorMessage(error))
    toast.success(`“${t.name}” is now the default for printing`); void refresh()
  }

  return (
    <>
      <PageHeader title="Name tag designs" description="Your organization’s name tags and ID badges. Open one to edit, or start from a template."
        actions={canEdit && <>
          <Link to="/app/design/templates"><Button icon={<LayoutTemplate className="size-4" />}>Templates</Button></Link>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New design</Button>
        </>} />
      {list.error && <Alert tone="danger">{errorMessage(list.error)}</Alert>}
      {list.isLoading ? <div className="flex justify-center p-10"><Spinner className="size-5" /></div> : !list.data?.length ? (
        <Panel><EmptyState icon={<Palette className="size-6" />} title="No designs yet" description="Start from a ready-made template or a blank canvas in any badge size."
          action={canEdit && <div className="flex gap-2"><Link to="/app/design/templates"><Button variant="primary">Browse templates</Button></Link><Button onClick={() => setCreating(true)}>Blank design</Button></div>} /></Panel>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {list.data.map((t) => {
            const back = backDoc(t.back_mode, t.back, t.width_in, t.height_in)
            return (
              <Panel key={t.id} className="group flex flex-col overflow-hidden">
                <Link to={`/app/design/name-tags/${t.id}`} className="flex h-44 items-center justify-center gap-2 bg-subtle p-3" aria-label={`Open ${t.name}`}>
                  <div className="shadow-sm"><TagThumb doc={t.front} widthIn={t.width_in} heightIn={t.height_in} ctx={ctx} maxW={back ? 130 : 200} maxH={140} /></div>
                  {back && <div className="opacity-80 shadow-sm"><TagThumb doc={back} widthIn={t.width_in} heightIn={t.height_in} ctx={ctx} maxW={90} maxH={100} /></div>}
                </Link>
                <div className="flex items-start gap-2 border-t border-line px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5"><span className="truncate text-sm font-medium">{t.name}</span>{t.is_default && <Badge tone="accent">Default</Badge>}</div>
                    <div className="text-xs text-muted">{sizeLabel(t.width_in, t.height_in)} · {t.back_mode === 'none' ? 'One-sided' : t.back_mode === 'schedule' ? 'Schedule on back' : 'Two-sided'}</div>
                  </div>
                  <Menu>
                    <MenuTrigger asChild><IconButton size="sm" label={`Actions for ${t.name}`} icon={<MoreHorizontal className="size-4" />} /></MenuTrigger>
                    <MenuContent>
                      <MenuItem icon={<Palette />} onSelect={() => navigate(`/app/design/name-tags/${t.id}`)}>{canEdit ? 'Edit' : 'View'}</MenuItem>
                      <MenuItem icon={<Printer />} onSelect={() => navigate(`/app/design/print?template=${t.id}`)}>Print</MenuItem>
                      {canEdit && <MenuItem icon={<Copy />} onSelect={() => void duplicate(t)}>Duplicate</MenuItem>}
                      {isAdmin && !t.is_default && <MenuItem icon={<Star />} onSelect={() => void makeDefault(t)}>Make default</MenuItem>}
                      {isAdmin && <><MenuSeparator /><MenuItem danger icon={<Trash2 />} onSelect={() => setDeleting(t)}>Delete</MenuItem></>}
                    </MenuContent>
                  </Menu>
                </div>
              </Panel>
            )
          })}
        </div>
      )}
      {creating && <NewDesignModal orgId={org.id} onClose={() => setCreating(false)} />}
      <ConfirmModal open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} danger title={`Delete “${deleting?.name}”?`} confirmLabel="Delete design"
        description="The design is removed permanently. Printed tags are not affected."
        onConfirm={async () => {
          const { error } = await supabase.from('name_tag_templates').delete().eq('id', deleting!.id)
          if (error) return toast.error(errorMessage(error))
          setDeleting(null); toast.success('Design deleted'); void refresh()
        }} />
    </>
  )
}

function NewDesignModal({ orgId, onClose, starter }: { orgId: string; onClose: () => void; starter?: Starter }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [name, setName] = useState(starter?.name ?? 'Untitled design')
  const [size, setSize] = useState(starter ? 'starter' : TAG_SIZES[0]!.id)
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    try {
      const s = TAG_SIZES.find((x) => x.id === size)
      const base = starter ?? blankStarter(s!.w, s!.h)
      const id = await createTemplate(orgId, { ...base, name: name.trim() || 'Untitled design' })
      await qc.invalidateQueries({ queryKey: ['templates', orgId] })
      navigate(`/app/design/name-tags/${id}`)
    } catch (e) { toast.error(errorMessage(e)); setBusy(false) }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={starter ? `Use “${starter.name}”` : 'New design'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void create()}>Create and open</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="Name"><Input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} /></Field>
        {!starter && <Field label="Size"><Select value={size} onChange={(e) => setSize(e.target.value)}>{TAG_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>}
        {starter && <p className="text-sm text-muted">{sizeLabel(starter.width_in, starter.height_in)}. You can change the size, colors and everything else in the editor.</p>}
      </div>
    </Modal>
  )
}

export function TemplatesPage() {
  const me = useCurrentOrg()
  const canEdit = hasRole(me, 'staff')
  const ctx = useSampleCtx()
  const [cat, setCat] = useState('All')
  const [using, setUsing] = useState<Starter | null>(null)
  const shown = STARTERS.filter((s) => cat === 'All' || s.category === cat)
  return (
    <>
      <PageHeader title="Name tag templates" description="Ready-made layouts with merge fields. Using one makes an editable copy for your organization." />
      <div className="mb-3"><SegmentedTabs value={cat} onChange={setCat} items={STARTER_CATEGORIES.map((c) => ({ value: c, label: c }))} /></div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {shown.map((s) => {
          const back = backDoc(s.back_mode, s.back, s.width_in, s.height_in)
          return (
            <Panel key={s.id} className="flex flex-col overflow-hidden">
              <div className="flex h-48 items-center justify-center gap-2 bg-subtle p-3">
                <div className="shadow-sm"><TagThumb doc={s.front} widthIn={s.width_in} heightIn={s.height_in} ctx={ctx} maxW={back ? 140 : 220} maxH={160} /></div>
                {back && <div className="shadow-sm"><TagThumb doc={back} widthIn={s.width_in} heightIn={s.height_in} ctx={ctx} maxW={90} maxH={110} /></div>}
              </div>
              <div className="flex flex-1 flex-col gap-2 border-t border-line p-3">
                <div className="flex items-center gap-2"><span className="text-sm font-semibold">{s.name}</span><Badge>{s.category}</Badge></div>
                <p className="flex-1 text-xs text-muted">{s.description} {sizeLabel(s.width_in, s.height_in)}.</p>
                {canEdit && <Button size="sm" variant="primary" onClick={() => setUsing(s)}>Use template</Button>}
              </div>
            </Panel>
          )
        })}
      </div>
      {using && <NewDesignModal orgId={me.organization.id} starter={using} onClose={() => setUsing(null)} />}
    </>
  )
}
