import { useQuery } from '@tanstack/react-query'
import { supabase, type Tables } from '@/lib/supabase'
import type { BackMode, DesignDoc, MergeStudent, TemplateData } from './model'

export type TemplateRow = Omit<Tables<'name_tag_templates'>, 'front' | 'back' | 'back_mode' | 'width_in' | 'height_in'> & {
  front: DesignDoc; back: DesignDoc | null; back_mode: BackMode; width_in: number; height_in: number
}

const normalize = (r: Tables<'name_tag_templates'>): TemplateRow =>
  ({ ...r, width_in: Number(r.width_in), height_in: Number(r.height_in) }) as unknown as TemplateRow

export function useTemplates(orgId: string) {
  return useQuery({
    queryKey: ['templates', orgId],
    queryFn: async () => {
      const { data, error } = await supabase.from('name_tag_templates').select('*').eq('organization_id', orgId).is('archived_at', null).order('updated_at', { ascending: false })
      if (error) throw error
      return data.map(normalize)
    },
  })
}

export function useTemplate(id: string | undefined) {
  return useQuery({
    queryKey: ['template', id],
    enabled: !!id,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.from('name_tag_templates').select('*').eq('id', id!).single()
      if (error) throw error
      return normalize(data)
    },
  })
}

export async function createTemplate(orgId: string, t: TemplateData) {
  const { data, error } = await supabase.from('name_tag_templates').insert({
    organization_id: orgId, name: t.name, category: t.category, width_in: t.width_in, height_in: t.height_in,
    front: t.front as never, back: t.back as never, back_mode: t.back_mode,
  }).select('id').single()
  if (error) throw error
  return data.id
}

const STUDENT_SELECT = 'id, first_name, last_name, preferred_name, student_code, barcode_value, grade, guardian_name, class_enrollments(classes(name, meeting_days, start_time, end_time, location, teacher, archived_at))'
type RawStudent = { id: string; first_name: string; last_name: string; preferred_name: string | null; student_code: string; barcode_value: string | null; grade: string | null; guardian_name: string | null
  class_enrollments: { classes: { name: string; meeting_days: number[]; start_time: string | null; end_time: string | null; location: string | null; teacher: string | null; archived_at: string | null } | null }[] }

export type StudentWithSchedule = MergeStudent & { id: string }
export const toMerge = (s: RawStudent): StudentWithSchedule => ({
  ...s, classes: s.class_enrollments.map((e) => e.classes).filter((c): c is NonNullable<typeof c> => !!c && !c.archived_at),
})

/** Students with their class schedules, optionally filtered by class or ids. Paged through to fetch all. */
export async function fetchStudentsForPrint(orgId: string, opts: { classId?: string | null; ids?: string[] }) {
  const out: StudentWithSchedule[] = []
  for (let from = 0; ; from += 1000) {
    let q = supabase.from('students').select(opts.classId ? STUDENT_SELECT.replace('class_enrollments(', 'filter:class_enrollments!inner(class_id), class_enrollments(') : STUDENT_SELECT)
      .eq('organization_id', orgId).is('deleted_at', null).eq('status', 'active').order('last_name').order('first_name').range(from, from + 999)
    if (opts.classId) q = q.eq('filter.class_id', opts.classId)
    if (opts.ids) q = q.in('id', opts.ids)
    const { data, error } = await q
    if (error) throw error
    out.push(...(data as unknown as RawStudent[]).map(toMerge))
    if (data.length < 1000) break
  }
  return out
}

export function useStudentSearch(orgId: string, search: string) {
  return useQuery({
    queryKey: ['design-students', orgId, search],
    queryFn: async () => {
      let q = supabase.from('students').select(STUDENT_SELECT).eq('organization_id', orgId).is('deleted_at', null).eq('status', 'active').order('last_name').limit(30)
      const t = search.replace(/[%_,()]/g, '').trim()
      if (t) q = q.or(`first_name.ilike.${t}%,last_name.ilike.${t}%,preferred_name.ilike.${t}%,student_code.ilike.${t}%`)
      const { data, error } = await q
      if (error) throw error
      return (data as unknown as RawStudent[]).map(toMerge)
    },
  })
}
