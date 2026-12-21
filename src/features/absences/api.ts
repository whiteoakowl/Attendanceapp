import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { AbsenceFormSettings } from './types'

export function useAbsenceForm(orgId: string) {
  return useQuery({
    queryKey: ['absence-form', orgId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_absence_form', { org: orgId })
      if (error) throw error
      return data as unknown as AbsenceFormSettings
    },
  })
}

export const publicFormUrl = (slug: string) => `${window.location.origin}/absence/${slug}`
