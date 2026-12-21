import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { supabase, type Tables } from '@/lib/supabase'

export type Student = Tables<'students'>
export type ClassRow = Tables<'classes'>

export interface StudentFilters { search: string; classId: string | null; status: 'active' | 'inactive' | 'archived' | 'all'; grade: string | null }
export const PAGE_SIZE = 50

export function useClasses(orgId: string, includeArchived = false) {
  return useQuery({
    queryKey: ['classes', orgId, includeArchived],
    staleTime: 60_000,
    queryFn: async () => {
      let q = supabase.from('classes').select('*').eq('organization_id', orgId).order('name')
      if (!includeArchived) q = q.is('archived_at', null)
      const { data, error } = await q
      if (error) throw error
      return data
    },
  })
}

/** Enrollment counts per class, in one query. */
export function useClassCounts(orgId: string) {
  return useQuery({
    queryKey: ['class-counts', orgId],
    queryFn: async () => {
      const { data, error } = await supabase.from('class_enrollments').select('class_id').eq('organization_id', orgId)
      if (error) throw error
      const m = new Map<string, number>()
      for (const r of data) m.set(r.class_id, (m.get(r.class_id) ?? 0) + 1)
      return m
    },
  })
}

const escapeLike = (s: string) => s.replace(/[%_\\,()]/g, ' ').trim()

export function useStudents(orgId: string, f: StudentFilters, page: number) {
  return useQuery({
    queryKey: ['students', orgId, f, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const select = f.classId
        ? '*, class_enrollments!inner(class_id)'
        : '*, class_enrollments(class_id)'
      let q = supabase.from('students').select(select, { count: 'exact' }).eq('organization_id', orgId).is('deleted_at', null)
        .order('last_name').order('first_name').range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)
      if (f.status !== 'all') q = q.eq('status', f.status)
      if (f.classId) q = q.eq('class_enrollments.class_id', f.classId)
      if (f.grade) q = q.eq('grade', f.grade)
      const s = escapeLike(f.search)
      if (s) q = q.or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%,preferred_name.ilike.%${s}%,student_code.ilike.%${s}%,guardian_name.ilike.%${s}%`)
      const { data, error, count } = await q
      if (error) throw error
      return { rows: data as unknown as (Student & { class_enrollments: { class_id: string }[] })[], count: count ?? 0 }
    },
  })
}

export function useGrades(orgId: string) {
  return useQuery({
    queryKey: ['grades', orgId],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('students').select('grade').eq('organization_id', orgId).not('grade', 'is', null).is('deleted_at', null).limit(5000)
      if (error) throw error
      return [...new Set(data.map((d) => d.grade!))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    },
  })
}

export const displayName = (s: { first_name: string; last_name: string; preferred_name?: string | null }) =>
  `${s.preferred_name || s.first_name} ${s.last_name}`
export const sortName = (s: { first_name: string; last_name: string }) => `${s.last_name}, ${s.first_name}`
