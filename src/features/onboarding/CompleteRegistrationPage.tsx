import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { signOut, useMyContext } from '@/app/auth'
import { Alert, Button } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { browserTimezone } from '@/lib/timezones'
import { OrgFields, TermsCheckbox } from '../auth/OrgFields'
import { orgSchema as schema, toRegistration, type OrgValues } from '../auth/schemas'


/** Shown to a signed-in user who belongs to no organization (e.g. registration data was incomplete). */
export function CompleteRegistrationPage() {
  const { data: me } = useMyContext()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<OrgValues>({
    resolver: zodResolver(schema),
    defaultValues: { country: 'US', timezone: browserTimezone(), sms_opt_in: false, terms_accepted: false, organization_type: '', admin_name: me?.profile?.full_name ?? '' },
  })
  const onSubmit = handleSubmit(async (v) => {
    setError(null)
    const { error } = await supabase.rpc('register_organization', { registration: toRegistration(v) })
    if (error) return setError(errorMessage(error))
    await qc.invalidateQueries({ queryKey: ['me'] })
    navigate('/app', { replace: true })
  })
  return (
    <AuthLayout
      wide
      title="Set up your organization"
      description={<>Signed in as {me?.profile?.email}. You're not part of an organization yet — register one below, or ask an administrator to invite you.</>}
      footer={<button onClick={() => void signOut()} className="font-medium text-accent hover:underline">Sign out</button>}
    >
      <form onSubmit={onSubmit} noValidate>
        {error && <Alert tone="danger" className="mb-4">{error}</Alert>}
        <OrgFields register={register} errors={errors} />
        <div className="mt-5 flex flex-col gap-3">
          <TermsCheckbox register={register} error={errors.terms_accepted?.message} />
          <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">Submit for approval</Button>
        </div>
      </form>
    </AuthLayout>
  )
}
