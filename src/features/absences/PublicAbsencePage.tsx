import { useCallback, useState } from 'react'
import { useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '@/lib/api'
import { Turnstile } from '@/features/auth/Turnstile'
import { env } from '@/lib/env'
import { FullPageSpinner } from '@/design-system'
import { AbsenceFields, CodeStep, Confirmation, FormShell, type AbsenceValues, type StudentOption } from './PublicAbsenceForm'
import type { PublicForm } from './types'

const TOKEN_KEY = (slug: string) => `rc.absenceToken.${slug}`

export function PublicAbsencePage() {
  const { slug = '' } = useParams()
  const info = useQuery({
    queryKey: ['absence-public', slug],
    retry: false,
    queryFn: () => callApi<{ form: PublicForm }>('absence', { action: 'info', slug }).then((r) => r.form),
  })
  // The unlock token lives only in this tab's session storage (expires server-side after 2 hours).
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_KEY(slug)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ duplicate: boolean; status: string } | null>(null)
  const [captcha, setCaptcha] = useState<string | null>(null)
  const [formKey, setFormKey] = useState(0)
  const [idem, setIdem] = useState(() => crypto.randomUUID())

  const expire = (e: unknown) => {
    const msg = (e as Error).message
    if (/session expired/i.test(msg)) { sessionStorage.removeItem(TOKEN_KEY(slug)); setToken(null) }
    return msg
  }

  const unlock = async (code: string) => {
    setBusy(true); setError(null)
    try {
      const r = await callApi<{ token: string }>('absence', { action: 'unlock', slug, code })
      sessionStorage.setItem(TOKEN_KEY(slug), r.token); setToken(r.token)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const search = useCallback(async (q: string) => {
    try { return (await callApi<{ students: StudentOption[] }>('absence', { action: 'search', token, q })).students }
    catch (e) { setError(expire(e)); return [] }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const submit = async (v: AbsenceValues) => {
    setBusy(true); setError(null)
    try {
      const answers = (info.data?.questions ?? []).filter((q) => v.answers[q.id] !== undefined && v.answers[q.id] !== '')
        .map((q) => ({ id: q.id, label: q.label, value: v.answers[q.id]! }))
      const r = await callApi<{ status: string; duplicate: boolean }>('absence', {
        action: 'submit', token, turnstile: captcha,
        absence: {
          idempotency_key: idem, student_id: v.student!.id, start_date: v.start_date, end_date: v.multi ? v.end_date : v.start_date,
          reason: v.reason || null, details: v.details || null, submitter_name: v.submitter_name, submitter_email: v.submitter_email || null,
          submitter_phone: v.submitter_phone || null, submitter_relationship: v.submitter_relationship || null, answers,
        },
      })
      setDone(r)
    } catch (e) { setError(expire(e)) } finally { setBusy(false) }
  }

  if (info.isLoading) return <FullPageSpinner />
  if (!info.data) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-center">
        <div><h1 className="text-lg font-semibold text-ink">Form not available</h1><p className="mt-1 text-sm text-muted">This absence form doesn’t exist or isn’t accepting responses. Contact your organization for the correct link.</p></div>
      </div>
    )
  }
  const form = info.data
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: form.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return (
    <FormShell form={form}>
      {!token ? <CodeStep onUnlock={unlock} busy={busy} error={error} />
        : done ? <Confirmation message={form.confirmation_message} duplicate={done.duplicate} pending={done.status === 'pending'}
            onAnother={() => { setDone(null); setIdem(crypto.randomUUID()); setFormKey((k) => k + 1) }} />
        : <AbsenceFields key={formKey} form={form} today={today} onSearch={search} onSubmit={submit} busy={busy} serverError={error}
            captcha={env.turnstileSiteKey ? <Turnstile onToken={setCaptcha} /> : null} />}
    </FormShell>
  )
}
