type Status = 'pending' | 'approved' | 'denied' | 'suspended'

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Account-status SMS copy. Kept short (≤ 2 segments) and always includes opt-out wording. */
export function statusMessage(opts: { org: string; previous: Status; status: Status; reason?: string | null; appUrl: string }): { template: string; text: string } | null {
  const org = clip(opts.org, 60)
  const reason = opts.reason ? ` Reason: ${clip(opts.reason.trim(), 120)}` : ''
  const stop = ' Reply STOP to opt out.'
  switch (opts.status) {
    case 'approved':
      return opts.previous === 'suspended'
        ? { template: 'org_reactivated', text: `Rollcall: Access for ${org} has been restored. Sign in at ${opts.appUrl}/login.${stop}` }
        : { template: 'org_approved', text: `Rollcall: ${org} has been approved! Sign in at ${opts.appUrl}/login to get started.${stop}` }
    case 'denied':
      return { template: 'org_denied', text: `Rollcall: The registration for ${org} was not approved.${reason}${stop}` }
    case 'suspended':
      return { template: 'org_suspended', text: `Rollcall: Access for ${org} has been suspended.${reason}${stop}` }
    default:
      return null
  }
}
