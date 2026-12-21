import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { callApi } from '@/lib/api'
import type { BillingOverview, Interval, PublicPlans, SquareConfig } from './types'

export function usePublicPlans() {
  return useQuery({
    queryKey: ['public-plans'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('public_plans')
      if (error) throw error
      return data as unknown as PublicPlans
    },
  })
}

export function useBillingOverview(orgId: string) {
  return useQuery({
    queryKey: ['billing', orgId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('billing_overview', { org: orgId })
      if (error) throw error
      return data as unknown as BillingOverview
    },
  })
}

export function useSquareConfig() {
  return useQuery({ queryKey: ['square-config'], staleTime: Infinity, queryFn: () => callApi<SquareConfig>('billing', { action: 'config' }) })
}

type Action =
  | { action: 'subscribe'; plan_id: string; interval: Interval; card_token: string; verification_token: string | null; idempotency_key: string }
  | { action: 'change_plan'; plan_id: string; interval: Interval }
  | { action: 'update_card'; card_token: string; verification_token: string | null }
  | { action: 'cancel' }
  | { action: 'resume' }
  | { action: 'sync' }

/** Runs a billing action on the server and refreshes everything that depends on billing state. */
export function useBillingAction(orgId: string) {
  const qc = useQueryClient()
  return async (body: Action) => {
    const data = await callApi<BillingOverview>('billing', { ...body, organization_id: orgId })
    qc.setQueryData(['billing', orgId], data)
    await qc.invalidateQueries({ queryKey: ['me'] })
    return data
  }
}
