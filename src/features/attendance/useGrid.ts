import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { AttendanceStatus } from './status'

export interface GridStudent { id: string; student_code: string; first_name: string; last_name: string; preferred_name: string | null; grade: string | null; classes: string[] }
export interface GridSession { id: string; date: string; start_time: string; late_after_minutes: number }
export interface GridRecord { session_id: string; student_id: string; status: AttendanceStatus; check_in_at: string | null; check_out_at: string | null; note: string | null }
export interface GridData { students: GridStudent[]; sessions: GridSession[]; records: GridRecord[] }

export const gridKey = (orgId: string, classId: string | null, from: string, to: string) => ['grid', orgId, classId ?? 'overall', from, to] as const

export function useAttendanceGrid(orgId: string, classId: string | null, from: string, to: string, enabled = true) {
  const qc = useQueryClient()
  const key = gridKey(orgId, classId, from, to)
  const query = useQuery({
    queryKey: key,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('attendance_grid', { org: orgId, class: classId as string, from_date: from, to_date: to })
      if (error) throw error
      return data as unknown as GridData
    },
  })

  // Live updates: patch records for the sessions on screen as they change anywhere.
  const sessionIds = query.data?.sessions.map((s) => s.id).join(',') ?? ''
  useEffect(() => {
    if (!sessionIds) return
    const channel = supabase.channel(`grid-${key.join('-')}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_records', filter: `session_id=in.(${sessionIds})` }, (payload) => {
        const row = payload.new as GridRecord & { id: string }
        if (!row?.session_id) return
        qc.setQueryData<GridData>(key, (prev) => {
          if (!prev) return prev
          const records = prev.records.filter((r) => !(r.session_id === row.session_id && r.student_id === row.student_id))
          records.push({ session_id: row.session_id, student_id: row.student_id, status: row.status, check_in_at: row.check_in_at, check_out_at: row.check_out_at, note: row.note })
          return { ...prev, records }
        })
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionIds, qc])

  return query
}

export function indexRecords(records: GridRecord[]) {
  const m = new Map<string, GridRecord>()
  for (const r of records) m.set(`${r.session_id}:${r.student_id}`, r)
  return m
}

export function sessionTotals(data: GridData, sessionId: string, studentIds?: Set<string>) {
  const t = { present: 0, late: 0, absent: 0, not_checked_in: 0, checked_out: 0 }
  const recs = indexRecords(data.records.filter((r) => r.session_id === sessionId))
  for (const s of data.students) {
    if (studentIds && !studentIds.has(s.id)) continue
    const r = recs.get(`${sessionId}:${s.id}`)
    t[r?.status ?? 'not_checked_in']++
    if (r?.check_out_at) t.checked_out++
  }
  return t
}
