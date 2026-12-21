import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImageUp, Trash2 } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { Button, Checkbox, Field, FullPageSpinner, Input, PageHeader, Panel, PanelHeader, Select, toast, Alert } from '@/design-system'
import { publicLogoUrl, supabase, type Tables } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { ORG_TYPES } from '@/lib/format'
import { formatPhone, normalizePhone } from '@/lib/phone'
import { TIMEZONES } from '@/lib/timezones'

const schema = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(120),
  org_type: z.string().min(1),
  contact_name: z.string().trim().max(120),
  contact_email: z.union([z.literal(''), z.email('Enter a valid email')]),
  contact_phone: z.string().trim().refine((v) => v === '' || normalizePhone(v) !== null, 'Enter a valid phone number'),
  sms_opt_in: z.boolean(),
  website: z.string().trim().max(255),
  address_line1: z.string().trim().max(200),
  address_line2: z.string().trim().max(200),
  city: z.string().trim().max(100),
  region: z.string().trim().max(100),
  postal_code: z.string().trim().max(20),
  timezone: z.string().min(1),
  day_start_time: z.string().regex(/^\d{2}:\d{2}$/, 'Enter a time'),
  late_after_minutes: z.coerce.number<string | number>().int().min(0, 'Must be 0 or more').max(600, 'Max 600 minutes'),
})
type Values = z.output<typeof schema>
type FormValues = z.input<typeof schema>

const toForm = (o: Tables<'organizations'>): Values => ({
  name: o.name, org_type: o.org_type, contact_name: o.contact_name, contact_email: o.contact_email,
  contact_phone: formatPhone(o.contact_phone), sms_opt_in: o.sms_opt_in, website: o.website ?? '',
  address_line1: o.address_line1 ?? '', address_line2: o.address_line2 ?? '', city: o.city ?? '', region: o.region ?? '',
  postal_code: o.postal_code ?? '', timezone: o.timezone, day_start_time: o.day_start_time.slice(0, 5), late_after_minutes: o.late_after_minutes,
})

export function OrganizationSettingsPage() {
  const { organization } = useCurrentOrg()
  const qc = useQueryClient()
  const org = useQuery({
    queryKey: ['organization', organization.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('organizations').select('*').eq('id', organization.id).single()
      if (error) throw error
      return data
    },
  })
  const { register, handleSubmit, reset, control, formState: { errors, isDirty, isSubmitting } } = useForm<FormValues, unknown, Values>({ resolver: zodResolver(schema) })
  useEffect(() => { if (org.data) reset(toForm(org.data)) }, [org.data, reset])
  const late = useWatch({ control, name: 'late_after_minutes' })
  const start = useWatch({ control, name: 'day_start_time' })

  const onSubmit = handleSubmit(async (v) => {
    const phone = v.contact_phone ? normalizePhone(v.contact_phone) : null
    const { data, error } = await supabase.from('organizations').update({
      ...v, contact_phone: phone, sms_opt_in: v.sms_opt_in && !!phone, website: v.website || null,
      address_line1: v.address_line1 || null, address_line2: v.address_line2 || null, city: v.city || null,
      region: v.region || null, postal_code: v.postal_code || null,
    }).eq('id', organization.id).select('*').single()
    if (error) return toast.error(errorMessage(error))
    qc.setQueryData(['organization', organization.id], data)
    await qc.invalidateQueries({ queryKey: ['me'] })
    toast.success('Settings saved')
  })

  if (org.isLoading) return <FullPageSpinner />
  if (org.error || !org.data) return <Alert tone="danger">{errorMessage(org.error)}</Alert>

  return (
    <form onSubmit={onSubmit} noValidate>
      <PageHeader
        title="Organization settings"
        description="Profile, contact details and attendance rules."
        actions={<>
          <Button disabled={!isDirty || isSubmitting} onClick={() => reset(toForm(org.data))}>Discard</Button>
          <Button type="submit" variant="primary" disabled={!isDirty} loading={isSubmitting}>Save changes</Button>
        </>}
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel>
          <PanelHeader title="Profile & contact" />
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <Field label="Organization name" required error={errors.name?.message}><Input {...register('name')} /></Field>
            <Field label="Type"><Select {...register('org_type')}>{ORG_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></Field>
            <Field label="Contact name" error={errors.contact_name?.message}><Input {...register('contact_name')} /></Field>
            <Field label="Contact email" error={errors.contact_email?.message}><Input type="email" {...register('contact_email')} /></Field>
            <Field label="Contact mobile" error={errors.contact_phone?.message}><Input type="tel" {...register('contact_phone')} /></Field>
            <Field label="Website" error={errors.website?.message}><Input type="url" placeholder="https://" {...register('website')} /></Field>
            <Checkbox className="sm:col-span-2" {...register('sms_opt_in')} label="Send account status text messages to the contact mobile number." />
            <Field label="Address line 1" className="sm:col-span-2"><Input {...register('address_line1')} /></Field>
            <Field label="Address line 2" className="sm:col-span-2"><Input {...register('address_line2')} /></Field>
            <div className="grid grid-cols-[1fr_96px_112px] gap-3 sm:col-span-2">
              <Field label="City"><Input {...register('city')} /></Field>
              <Field label="State"><Input {...register('region')} /></Field>
              <Field label="ZIP"><Input {...register('postal_code')} /></Field>
            </div>
          </div>
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel>
            <PanelHeader title="Attendance rules" description="Defaults for every class unless a class overrides them." />
            <div className="grid gap-3 p-4">
              <Field label="Time zone"><Select {...register('timezone')}>{TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>)}</Select></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Day starts at" error={errors.day_start_time?.message}><Input type="time" {...register('day_start_time')} /></Field>
                <Field label="Late after (min)" error={errors.late_after_minutes?.message}><Input type="number" min={0} max={600} {...register('late_after_minutes')} /></Field>
              </div>
              <p className="rounded-control bg-subtle px-2.5 py-2 text-xs text-muted">
                Check-ins after <strong className="text-ink-2">{lateCutoff(start, Number(late))}</strong> are marked <span className="rounded bg-late px-1 text-late-ink">Late</span>. Staff can correct any status manually.
              </p>
            </div>
          </Panel>
          <LogoPanel org={org.data} />
        </div>
      </div>
    </form>
  )
}

function lateCutoff(start: string | undefined, minutes: number) {
  if (!start || !/^\d{2}:\d{2}$/.test(start) || Number.isNaN(minutes)) return '—'
  const [h, m] = start.split(':').map(Number) as [number, number]
  const d = new Date(2000, 0, 1, h, m + minutes)
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

const MAX_LOGO = 2 * 1024 * 1024
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

function LogoPanel({ org }: { org: Tables<'organizations'> }) {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const url = preview ?? publicLogoUrl(org.logo_path)

  const save = useMutation({
    mutationFn: async (file: File | null) => {
      let path: string | null = null
      if (file) {
        if (!LOGO_TYPES.includes(file.type)) throw new Error('Use a PNG, JPEG or WebP image.')
        if (file.size > MAX_LOGO) throw new Error('Logo must be 2 MB or smaller.')
        const ext = file.type.split('/')[1]
        path = `${org.id}/logo-${Date.now()}.${ext}`
        const { error } = await supabase.storage.from('org-logos').upload(path, file, { contentType: file.type, cacheControl: '31536000' })
        if (error) throw error
      }
      const { error } = await supabase.from('organizations').update({ logo_path: path }).eq('id', org.id)
      if (error) throw error
      if (org.logo_path) await supabase.storage.from('org-logos').remove([org.logo_path])
    },
    onSuccess: async () => {
      setPreview(null)
      await Promise.all([qc.invalidateQueries({ queryKey: ['organization', org.id] }), qc.invalidateQueries({ queryKey: ['me'] })])
      toast.success('Logo updated')
    },
    onError: (e) => { setPreview(null); toast.error(errorMessage(e)) },
  })

  return (
    <Panel>
      <PanelHeader title="Logo" description="PNG, JPEG or WebP, up to 2 MB. Square images work best." />
      <div className="flex items-center gap-4 p-4">
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-panel border border-line bg-subtle">
          {url ? <img src={url} alt="Organization logo" className="size-full object-contain" /> : <ImageUp className="size-5 text-faint" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept={LOGO_TYPES.join(',')} className="hidden" onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            setPreview(URL.createObjectURL(f))
            save.mutate(f)
          }} />
          <Button size="sm" loading={save.isPending} onClick={() => input.current?.click()}>{org.logo_path ? 'Replace' : 'Upload'}</Button>
          {org.logo_path && <Button size="sm" variant="danger-ghost" icon={<Trash2 className="size-3.5" />} disabled={save.isPending} onClick={() => save.mutate(null)}>Remove</Button>}
        </div>
      </div>
    </Panel>
  )
}
