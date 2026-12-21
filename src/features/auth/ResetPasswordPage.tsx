import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useNavigate } from 'react-router'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { useAuth } from '@/app/auth'
import { Alert, Button, Field, FullPageSpinner, Input, toast } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { password } from './schemas'

const schema = z.object({ password, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })

/** Used both after a recovery link and for invited users setting their first password. */
export function ResetPasswordPage() {
  const { session, ready, clearRecovery } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) })

  if (!ready) return <FullPageSpinner />
  if (!session) {
    return (
      <AuthLayout title="Reset link expired" footer={<Link to="/forgot-password" className="font-medium text-accent hover:underline">Request a new link</Link>}>
        <Alert tone="warning">This password reset link is invalid or has expired.</Alert>
      </AuthLayout>
    )
  }
  const onSubmit = handleSubmit(async (v) => {
    setError(null)
    const { error } = await supabase.auth.updateUser({ password: v.password, data: { needs_password: false } })
    if (error) return setError(errorMessage(error))
    clearRecovery()
    toast.success('Password updated')
    navigate('/app', { replace: true })
  })
  return (
    <AuthLayout title="Choose a new password" description={session.user.email}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="New password" error={errors.password?.message} hint="8+ characters with a letter and a number.">
          <Input type="password" autoComplete="new-password" autoFocus {...register('password')} />
        </Field>
        <Field label="Confirm password" error={errors.confirm?.message}><Input type="password" autoComplete="new-password" {...register('confirm')} /></Field>
        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">Save password</Button>
      </form>
    </AuthLayout>
  )
}
