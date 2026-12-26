import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth, useMyContext } from '@/app/auth'
import { Button, Field, Input, PageHeader, Panel, PanelHeader, toast } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { formatPhone, normalizePhone } from '@/lib/phone'
import { password } from '../auth/schemas'
import { TwoStepPanel } from '../auth/mfa'

const profileSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter your name').max(120),
  phone: z.string().trim().refine((v) => v === '' || normalizePhone(v) !== null, 'Enter a valid phone number'),
})
const pwSchema = z.object({ password, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })

export function ProfilePage() {
  const { data: me } = useMyContext()
  const { session } = useAuth()
  const qc = useQueryClient()
  const profile = useForm({ resolver: zodResolver(profileSchema) })
  const pw = useForm({ resolver: zodResolver(pwSchema) })
  useEffect(() => {
    if (me?.profile) profile.reset({ full_name: me.profile.full_name, phone: formatPhone(me.profile.phone) })
  }, [me?.profile, profile])

  const saveProfile = profile.handleSubmit(async (v) => {
    const { error } = await supabase.from('user_profiles').update({ full_name: v.full_name, phone: v.phone ? normalizePhone(v.phone) : null }).eq('id', session!.user.id)
    if (error) return toast.error(errorMessage(error))
    await qc.invalidateQueries({ queryKey: ['me'] })
    toast.success('Profile saved')
  })
  const savePw = pw.handleSubmit(async (v) => {
    const { error } = await supabase.auth.updateUser({ password: v.password })
    if (error) return toast.error(errorMessage(error))
    pw.reset({ password: '', confirm: '' })
    toast.success('Password changed')
  })

  return (
    <>
      <PageHeader title="Your profile" description={me?.profile?.email} />
      <div className="grid max-w-4xl gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Details" />
          <form onSubmit={saveProfile} noValidate className="flex flex-col gap-3 p-4">
            <Field label="Full name" error={profile.formState.errors.full_name?.message}><Input {...profile.register('full_name')} /></Field>
            <Field label="Mobile phone" error={profile.formState.errors.phone?.message}><Input type="tel" {...profile.register('phone')} /></Field>
            <Button type="submit" variant="primary" className="self-end" loading={profile.formState.isSubmitting} disabled={!profile.formState.isDirty}>Save</Button>
          </form>
        </Panel>
        <Panel>
          <PanelHeader title="Change password" />
          <form onSubmit={savePw} noValidate className="flex flex-col gap-3 p-4">
            <Field label="New password" error={pw.formState.errors.password?.message} hint="8+ characters with a letter and a number."><Input type="password" autoComplete="new-password" {...pw.register('password')} /></Field>
            <Field label="Confirm password" error={pw.formState.errors.confirm?.message}><Input type="password" autoComplete="new-password" {...pw.register('confirm')} /></Field>
            <Button type="submit" className="self-end" loading={pw.formState.isSubmitting}>Change password</Button>
          </form>
        </Panel>
        <TwoStepPanel />
      </div>
    </>
  )
}
