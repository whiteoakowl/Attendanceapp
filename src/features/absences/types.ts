import { supabase } from '@/lib/supabase'

export type QuestionType = 'short_text' | 'long_text' | 'select' | 'checkbox' | 'date'
export interface Question { id: string; label: string; type: QuestionType; required: boolean; options?: string[]; help?: string }

/** Everything the public form renders (no access code, no student data). */
export interface PublicForm {
  organization_name: string
  logo_path: string | null
  title: string
  description: string
  header_image_path: string | null
  primary_color: string
  background_color: string
  reason_options: string[]
  require_reason: boolean
  allow_date_range: boolean
  ask_contact_phone: boolean
  questions: Question[]
  confirmation_message: string
  timezone: string
}

export interface AbsenceFormSettings extends Omit<PublicForm, 'organization_name' | 'logo_path' | 'timezone'> {
  organization_id: string
  slug: string
  published: boolean
  show_logo: boolean
  auto_approve: boolean
  apply_to_classes: boolean
  access_code?: string
  updated_at: string
}

export interface AbsenceRow {
  id: string
  student_id: string
  student_name: string
  student_code: string
  grade: string | null
  start_date: string
  end_date: string
  reason: string | null
  details: string | null
  answers: { id: string; label: string; value: string | boolean }[]
  submitter_name: string
  submitter_email: string | null
  submitter_phone: string | null
  submitter_relationship: string | null
  status: 'pending' | 'approved' | 'rejected'
  review_note: string | null
  reviewer: string | null
  reviewed_at: string | null
  source: 'form' | 'staff'
  created_at: string
}

export const formAssetUrl = (path: string | null | undefined) =>
  path ? supabase.storage.from('form-assets').getPublicUrl(path).data.publicUrl : null

export const QUESTION_TYPES: Record<QuestionType, string> = {
  short_text: 'Short answer', long_text: 'Paragraph', select: 'Dropdown', checkbox: 'Checkbox', date: 'Date',
}

/** Readable text color (black/white) for a background hex. */
export function onColor(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  const L = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  return L > 0.4 ? '#0f172a' : '#ffffff'
}

export const RELATIONSHIPS = ['Parent', 'Guardian', 'Grandparent', 'Self', 'Other']
