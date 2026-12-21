import type { FieldErrors, UseFormRegister } from 'react-hook-form'
import { Link } from 'react-router'
import { Checkbox, Field, Input, Select } from '@/design-system'
import { ORG_TYPES } from '@/lib/format'
import { TIMEZONES } from '@/lib/timezones'
import type { OrgValues } from './schemas'

/** Organization + contact fields shared by sign-up and "finish registration". */
export function OrgFields({ register, errors }: { register: UseFormRegister<OrgValues>; errors: FieldErrors<OrgValues> }) {
  return (
    <>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">Organization</legend>
        <Field label="Organization name" required error={errors.organization_name?.message} className="sm:col-span-2">
          <Input autoComplete="organization" {...register('organization_name')} />
        </Field>
        <Field label="Organization type" required error={errors.organization_type?.message}>
          <Select {...register('organization_type')}>
            <option value="">Select…</option>
            {ORG_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </Field>
        <Field label="Time zone" required error={errors.timezone?.message} hint="Used for “today” and late arrivals.">
          <Select {...register('timezone')}>
            {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>)}
          </Select>
        </Field>
        <Field label="Website" error={errors.website?.message}>
          <Input type="url" placeholder="https://" autoComplete="url" {...register('website')} />
        </Field>
        <Field label="Street address" error={errors.address_line1?.message}>
          <Input autoComplete="street-address" {...register('address_line1')} />
        </Field>
        <div className="grid grid-cols-[1fr_88px_96px] gap-3 sm:col-span-2">
          <Field label="City"><Input autoComplete="address-level2" {...register('city')} /></Field>
          <Field label="State"><Input autoComplete="address-level1" {...register('region')} /></Field>
          <Field label="ZIP"><Input autoComplete="postal-code" {...register('postal_code')} /></Field>
        </div>
      </fieldset>

      <fieldset className="mt-5 grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">Administrator</legend>
        <Field label="Your name" required error={errors.admin_name?.message}>
          <Input autoComplete="name" {...register('admin_name')} />
        </Field>
        <Field label="Mobile phone" error={errors.contact_phone?.message} hint="For account approval updates.">
          <Input type="tel" autoComplete="tel" placeholder="(555) 555-0100" {...register('contact_phone')} />
        </Field>
        <Checkbox
          className="sm:col-span-2"
          {...register('sms_opt_in')}
          label="Text me about my account status (approval, denial, suspension). Message and data rates may apply. Reply STOP to opt out."
        />
      </fieldset>
    </>
  )
}

export function TermsCheckbox({ register, error }: { register: UseFormRegister<OrgValues>; error?: string }) {
  return (
    <div>
      <Checkbox
        {...register('terms_accepted')}
        label={
          <>
            I agree to the <Link to="/terms" target="_blank" className="font-medium text-accent hover:underline">Terms of Service</Link> and{' '}
            <Link to="/privacy" target="_blank" className="font-medium text-accent hover:underline">Privacy Policy</Link>.
          </>
        }
      />
      {error && <p className="mt-1 ml-6 text-xs text-danger">{error}</p>}
    </div>
  )
}
