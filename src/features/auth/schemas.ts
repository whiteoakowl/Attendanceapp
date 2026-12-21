import { z } from 'zod'
import { normalizePhone } from '@/lib/phone'

export const TERMS_VERSION = '2026-12'

export const password = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(72, 'Use 72 characters or fewer')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number')

const orgBase = z.object({
  organization_name: z.string().trim().min(2, 'Enter your organization name').max(120),
  organization_type: z.string().min(1, 'Choose a type'),
  admin_name: z.string().trim().min(2, 'Enter your name').max(120),
  contact_phone: z.string().trim().refine((v) => v === '' || normalizePhone(v) !== null, 'Enter a valid phone number'),
  sms_opt_in: z.boolean(),
  website: z.string().trim().max(255).optional(),
  address_line1: z.string().trim().max(200).optional(),
  city: z.string().trim().max(100).optional(),
  region: z.string().trim().max(100).optional(),
  postal_code: z.string().trim().max(20).optional(),
  country: z.string().length(2),
  timezone: z.string().min(1),
  terms_accepted: z.boolean().refine((v) => v, 'You must accept the terms to continue'),
})

const smsNeedsPhone = (v: { sms_opt_in: boolean; contact_phone: string }) => !v.sms_opt_in || v.contact_phone !== ''
const smsIssue = { path: ['contact_phone'], message: 'Enter a mobile number to receive text updates' }

/** Organization-only registration (signed-in user completing setup). */
export const orgSchema = orgBase.refine(smsNeedsPhone, smsIssue)
export type OrgValues = z.infer<typeof orgSchema>

export const registerSchema = orgBase
  .extend({ email: z.email('Enter a valid email').max(254), password, confirm_password: z.string() })
  .refine((v) => v.password === v.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match' })
  .refine(smsNeedsPhone, smsIssue)

export type RegisterValues = z.infer<typeof registerSchema>

/** Registration metadata stored on the auth user and turned into an organization once the email is verified. */
export function toRegistration(v: OrgValues) {
  return {
    organization_name: v.organization_name,
    organization_type: v.organization_type,
    admin_name: v.admin_name,
    contact_phone: v.contact_phone ? normalizePhone(v.contact_phone) : null,
    sms_opt_in: v.sms_opt_in,
    website: v.website || null,
    address_line1: v.address_line1 || null,
    city: v.city || null,
    region: v.region || null,
    postal_code: v.postal_code || null,
    country: v.country,
    timezone: v.timezone,
    terms_accepted: v.terms_accepted,
    terms_version: TERMS_VERSION,
  }
}
