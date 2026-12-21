import {
  BarChart3, Building2, CalendarCheck, ClipboardList, CreditCard, FileInput, FileSpreadsheet, FormInput, History,
  IdCard, Inbox, LayoutDashboard, LayoutTemplate, MonitorSmartphone, Palette, Printer, ScanLine, Settings2,
  ShieldCheck, Download, Users, UsersRound, CalendarDays, Wrench, type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Build phase in which this screen ships (1 = available now). */
  phase: number
  minRole?: 'viewer' | 'staff' | 'admin' | 'owner'
}
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: 'Dashboard', items: [{ to: '/app', label: 'Overview', icon: LayoutDashboard, phase: 1 }] },
  {
    label: 'Attendance',
    items: [
      { to: '/app/attendance/classes', label: 'Class Attendance', icon: FileSpreadsheet, phase: 1 },
      { to: '/app/attendance/overall', label: 'Overall Group', icon: UsersRound, phase: 1 },
      { to: '/app/attendance/check-in', label: 'Check In / Out', icon: ScanLine, phase: 1, minRole: 'staff' },
      { to: '/app/attendance/history', label: 'Attendance History', icon: History, phase: 1 },
    ],
  },
  {
    label: 'Members',
    items: [
      { to: '/app/members', label: 'Member Roster', icon: Users, phase: 1 },
      { to: '/app/members/classes', label: 'Class Rosters', icon: ClipboardList, phase: 1 },
      { to: '/app/members/import', label: 'Import Members', icon: FileInput, phase: 1, minRole: 'staff' },
    ],
  },
  {
    label: 'Absences',
    items: [
      { to: '/app/absences/form', label: 'Absence Form Builder', icon: FormInput, phase: 3, minRole: 'admin' },
      { to: '/app/absences/submissions', label: 'Absence Submissions', icon: Inbox, phase: 3 },
      { to: '/app/absences/log', label: 'Absence Log', icon: CalendarCheck, phase: 3 },
    ],
  },
  {
    label: 'Design Studio',
    items: [
      { to: '/app/design/name-tags', label: 'Name Tag Designer', icon: Palette, phase: 4, minRole: 'staff' },
      { to: '/app/design/templates', label: 'Name Tag Templates', icon: LayoutTemplate, phase: 4 },
      { to: '/app/design/print', label: 'Print Name Tags', icon: Printer, phase: 4, minRole: 'staff' },
      { to: '/app/design/schedules', label: 'Member Schedules', icon: CalendarDays, phase: 4 },
    ],
  },
  {
    label: 'Kiosk',
    items: [
      { to: '/app/kiosk', label: 'Kiosk Dashboard', icon: MonitorSmartphone, phase: 5, minRole: 'admin' },
      { to: '/app/kiosk/designer', label: 'Kiosk Designer', icon: IdCard, phase: 5, minRole: 'admin' },
      { to: '/app/kiosk/settings', label: 'Kiosk Settings', icon: Wrench, phase: 5, minRole: 'admin' },
    ],
  },
  {
    label: 'Reports',
    items: [
      { to: '/app/reports', label: 'Attendance Reports', icon: BarChart3, phase: 6 },
      { to: '/app/reports/exports', label: 'Export Center', icon: Download, phase: 6 },
    ],
  },
  {
    label: 'Settings',
    items: [
      { to: '/app/settings/organization', label: 'Organization', icon: Building2, phase: 1, minRole: 'admin' },
      { to: '/app/settings/staff', label: 'Staff & Permissions', icon: Settings2, phase: 1, minRole: 'admin' },
      { to: '/app/settings/billing', label: 'Subscription & Billing', icon: CreditCard, phase: 7, minRole: 'owner' },
    ],
  },
]

export const PLATFORM_NAV: NavGroup = {
  label: 'Platform',
  items: [{ to: '/app/admin/organizations', label: 'Organizations', icon: ShieldCheck, phase: 1 }],
}

export const ALL_NAV_ITEMS = [...NAV, PLATFORM_NAV].flatMap((g) => g.items)
