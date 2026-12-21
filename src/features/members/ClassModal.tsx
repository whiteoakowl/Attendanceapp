import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Field, Input, Modal, Textarea, toast } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import type { ClassRow } from './api'

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#64748b']

const schema = z.object({
  name: z.string().trim().min(1, 'Required').max(120),
  teacher: z.string().trim().max(120),
  location: z.string().trim().max(120),
  description: z.string().trim().max(1000),
  start_time: z.string(),
  end_time: z.string(),
  late_after_minutes: z.string().regex(/^\d{0,3}$/, 'Minutes'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  meeting_days: z.array(z.number()),
}).refine((v) => !v.start_time || !v.end_time || v.end_time > v.start_time, { path: ['end_time'], message: 'End must be after start' })
type Values = z.infer<typeof schema>

export function ClassModal({ open, onOpenChange, orgId, cls, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; orgId: string; cls: ClassRow | null; onSaved?: (id: string) => void }) {
  const qc = useQueryClient()
  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) })
  useEffect(() => {
    if (!open) return
    reset({
      name: cls?.name ?? '', teacher: cls?.teacher ?? '', location: cls?.location ?? '', description: cls?.description ?? '',
      start_time: cls?.start_time?.slice(0, 5) ?? '', end_time: cls?.end_time?.slice(0, 5) ?? '',
      late_after_minutes: cls?.late_after_minutes?.toString() ?? '', color: cls?.color ?? COLORS[0]!, meeting_days: cls?.meeting_days ?? [],
    })
  }, [open, cls, reset])
  // eslint-disable-next-line react-hooks/incompatible-library
  const days = watch('meeting_days') ?? []
  const color = watch('color')

  const onSubmit = handleSubmit(async (v) => {
    const payload = {
      name: v.name, teacher: v.teacher || null, location: v.location || null, description: v.description || null,
      start_time: v.start_time || null, end_time: v.end_time || null,
      late_after_minutes: v.late_after_minutes === '' ? null : Number(v.late_after_minutes), color: v.color, meeting_days: v.meeting_days,
    }
    const res = cls
      ? await supabase.from('classes').update(payload).eq('id', cls.id).select('id').single()
      : await supabase.from('classes').insert({ ...payload, organization_id: orgId }).select('id').single()
    if (res.error) return toast.error(res.error.code === '23505' ? 'A class with this name already exists.' : errorMessage(res.error))
    await qc.invalidateQueries({ queryKey: ['classes'] })
    toast.success(cls ? 'Class updated' : 'Class created')
    onSaved?.(res.data.id)
    onOpenChange(false)
  })

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={cls ? 'Edit class' : 'New class'}
      footer={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" loading={isSubmitting} onClick={onSubmit}>{cls ? 'Save' : 'Create class'}</Button></>}>
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2">
        <Field label="Class name" required error={errors.name?.message} className="sm:col-span-2"><Input autoFocus {...register('name')} /></Field>
        <Field label="Teacher"><Input {...register('teacher')} /></Field>
        <Field label="Location"><Input {...register('location')} /></Field>
        <div className="sm:col-span-2">
          <p className="mb-1 text-sm font-medium text-ink-2">Meets on</p>
          <div className="flex gap-1">
            {DAYS.map((d, i) => {
              const on = days.includes(i)
              return <button type="button" key={d} aria-pressed={on} onClick={() => setValue('meeting_days', on ? days.filter((x) => x !== i) : [...days, i].sort(), { shouldDirty: true })}
                className={`h-8 flex-1 rounded-control border text-sm font-medium ${on ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line text-muted hover:bg-subtle'}`}>{d}</button>
            })}
          </div>
        </div>
        <Field label="Start time" hint="Used for late arrivals."><Input type="time" {...register('start_time')} /></Field>
        <Field label="End time" error={errors.end_time?.message}><Input type="time" {...register('end_time')} /></Field>
        <Field label="Late after (minutes)" error={errors.late_after_minutes?.message} hint="Blank = organization default."><Input inputMode="numeric" {...register('late_after_minutes')} /></Field>
        <div>
          <p className="mb-1 text-sm font-medium text-ink-2">Color</p>
          <div className="flex h-8 items-center gap-1.5">
            {COLORS.map((c) => <button type="button" key={c} aria-label={`Color ${c}`} onClick={() => setValue('color', c, { shouldDirty: true })}
              className={`size-6 rounded-full ring-offset-2 ${color === c ? 'ring-2 ring-ink-2' : ''}`} style={{ background: c }} />)}
          </div>
        </div>
        <Field label="Description" className="sm:col-span-2"><Textarea rows={2} {...register('description')} /></Field>
      </form>
    </Modal>
  )
}
