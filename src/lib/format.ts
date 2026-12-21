export const formatDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—'

export const ORG_TYPES: { value: string; label: string }[] = [
  { value: 'school', label: 'School' },
  { value: 'after_school', label: 'After-school program' },
  { value: 'tutoring', label: 'Tutoring / learning center' },
  { value: 'camp', label: 'Camp' },
  { value: 'sports', label: 'Sports / athletics' },
  { value: 'religious', label: 'Religious organization' },
  { value: 'nonprofit', label: 'Nonprofit' },
  { value: 'business', label: 'Business / training' },
  { value: 'other', label: 'Other' },
]
export const orgTypeLabel = (v: string) => ORG_TYPES.find((t) => t.value === v)?.label ?? v

export const ROLE_LABELS = { owner: 'Owner', admin: 'Administrator', staff: 'Staff', viewer: 'Viewer' } as const
export const ROLE_DESCRIPTIONS = {
  owner: 'Full control including billing and ownership.',
  admin: 'Manage settings, staff, members and all attendance.',
  staff: 'Take attendance, check students in and out, manage rosters.',
  viewer: 'Read-only access to attendance and reports.',
} as const
