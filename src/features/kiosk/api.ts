import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { withDefaults, type KioskRow, type KioskSettings, type KioskTemplate } from './types'

export const KIOSK_COLUMNS = 'id, organization_id, name, template, layout, mode, class_id, inputs, name_format, idle_seconds, result_seconds, sound, theme, content, is_active, has_exit_pin, updated_at'

const normalize = (r: Record<string, unknown>): KioskRow => {
  const row = r as unknown as KioskRow
  return { ...row, ...withDefaults(row.theme, row.content) }
}

export function useKiosks(orgId: string) {
  return useQuery({
    queryKey: ['kiosks', orgId],
    queryFn: async () => {
      const { data, error } = await supabase.from('kiosks').select(KIOSK_COLUMNS).eq('organization_id', orgId).order('name')
      if (error) throw error
      return (data ?? []).map((r) => normalize(r as Record<string, unknown>))
    },
  })
}

export function useKiosk(id: string | undefined) {
  return useQuery({
    queryKey: ['kiosk', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from('kiosks').select(KIOSK_COLUMNS).eq('id', id!).maybeSingle()
      if (error) throw error
      return data ? normalize(data as Record<string, unknown>) : null
    },
  })
}

export interface KioskOverview {
  id: string; name: string; is_active: boolean; mode: KioskRow['mode']; layout: KioskRow['layout']; class_id: string | null
  class_name: string | null; has_exit_pin: boolean; updated_at: string; devices_active: number; last_seen_at: string | null
  scans_today: number; checked_in_today: number; checked_out_today: number; problems_today: number
}

export function useKioskOverview(orgId: string) {
  return useQuery({
    queryKey: ['kiosk-overview', orgId],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('kiosk_overview', { org: orgId })
      if (error) throw error
      return data as unknown as KioskOverview[]
    },
  })
}

export interface KioskDevice { id: string; kiosk_id: string; name: string; user_agent: string | null; created_at: string; last_seen_at: string | null; revoked_at: string | null }

export function useKioskDevices(orgId: string) {
  return useQuery({
    queryKey: ['kiosk-devices', orgId],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('kiosk_devices').select('id, kiosk_id, name, user_agent, created_at, last_seen_at, revoked_at')
        .eq('organization_id', orgId).order('revoked_at', { nullsFirst: true }).order('created_at', { ascending: false }).limit(200)
      if (error) throw error
      return data as KioskDevice[]
    },
  })
}

export interface KioskActivity {
  occurred_at: string; direction: 'in' | 'out'; result: string; message: string; kiosk_name: string
  first_name: string | null; last_name: string | null; preferred_name: string | null; student_code: string | null
}

export function useKioskActivity(orgId: string, kioskId?: string) {
  return useQuery({
    queryKey: ['kiosk-activity', orgId, kioskId ?? null],
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('kiosk_activity', { org: orgId, kiosk: kioskId, max_rows: 25 })
      if (error) throw error
      return data as unknown as KioskActivity[]
    },
  })
}

export async function createKiosk(orgId: string, name: string, template: KioskTemplate, classId: string | null) {
  const row = { ...(toDb(template.settings) as Record<string, unknown>), organization_id: orgId, name, template: template.key, class_id: classId }
  const { data, error } = await supabase.from('kiosks').insert(row as never).select('id').single()
  if (error) throw error
  return data.id
}

/** Columns the designer may write (never ids, PIN hash or timestamps). */
export function toDb(s: Partial<KioskSettings>) {
  const out: Record<string, unknown> = {}
  for (const k of ['name', 'template', 'layout', 'mode', 'class_id', 'inputs', 'name_format', 'idle_seconds', 'result_seconds', 'sound', 'is_active', 'theme', 'content'] as const) {
    if (k in s) out[k] = s[k]
  }
  return out as Record<string, unknown> as never
}

export const kioskUrl = () => `${window.location.origin}/kiosk`
