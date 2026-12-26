import {
  BarChart3, Building2, CalendarCheck, ClipboardList, CreditCard, FileInput, FileSpreadsheet, FormInput, History,
  IdCard, Inbox, LayoutDashboard, LayoutTemplate, MonitorSmartphone, Palette, Printer, ScanLine, Settings2,
  Activity, ShieldCheck, Tags, Download, Users, UsersRound, CalendarDays, Wrench, type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  minRole?: 'viewer' | 'staff' | 'admin' | 'owner'
}
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: 'Dashboard', items: [{ to: '/app', label: 'Overview', icon: LayoutDashboard }] },
  {
    label: 'Attendance',
    items: [
      { to: '/app/attendance/classes', label: 'Class Attendance', icon: FileSpreadsheet },
      { to: '/app/attendance/overall', label: 'Overall Group', icon: UsersRound },
      { to: '/app/attendance/check-in', label: 'Check In / Out', icon: ScanLine, minRole: 'staff' },
      { to: '/app/attendance/history', label: 'Attendance History', icon: History },
    ],
  },
  {
    label: 'Members',
    items: [
      { to: '/app/members', label: 'Member Roster', icon: Users },
      { to: '/app/members/classes', label: 'Class Rosters', icon: ClipboardList },
      { to: '/app/members/import', label: 'Import Members', icon: FileInput, minRole: 'staff' },
    ],
  },
  {
    label: 'Absences',
    items: [
      { to: '/app/absences/form', label: 'Absence Form Builder', icon: FormInput, minRole: 'admin' },
      { to: '/app/absences/submissions', label: 'Absence Submissions', icon: Inbox },
      { to: '/app/absences/log', label: 'Absence Log', icon: CalendarCheck },
    ],
  },
  {
    label: 'Design Studio',
    items: [
      { to: '/app/design/name-tags', label: 'Name Tag Designer', icon: Palette, minRole: 'staff' },
      { to: '/app/design/templates', label: 'Name Tag Templates', icon: LayoutTemplate },
      { to: '/app/design/print', label: 'Print Name Tags', icon: Printer, minRole: 'staff' },
      { to: '/app/design/schedules', label: 'Member Schedules', icon: CalendarDays },
    ],
  },
  {
    label: 'Kiosk',
    items: [
      { to: '/app/kiosk', label: 'Kiosk Dashboard', icon: MonitorSmartphone, minRole: 'admin' },
      { to: '/app/kiosk/designer', label: 'Kiosk Designer', icon: IdCard, minRole: 'admin' },
      { to: '/app/kiosk/settings', label: 'Kiosk Setup', icon: Wrench, minRole: 'admin' },
    ],
  },
  {
    label: 'Reports',
    items: [
      { to: '/app/reports', label: 'Reports', icon: BarChart3 },
      { to: '/app/reports/exports', label: 'Export Center', icon: Download },
    ],
  },
  {
    label: 'Settings',
    items: [
      { to: '/app/settings/organization', label: 'Organization', icon: Building2, minRole: 'admin' },
      { to: '/app/settings/staff', label: 'Staff & Permissions', icon: Settings2, minRole: 'admin' },
      { to: '/app/settings/billing', label: 'Subscription & Billing', icon: CreditCard, minRole: 'admin' },
    ],
  },
]

export const PLATFORM_NAV: NavGroup = {
  label: 'Platform',
  items: [
    { to: '/app/admin/organizations', label: 'Organizations', icon: ShieldCheck },
    { to: '/app/admin/plans', label: 'Plans & Pricing', icon: Tags },
    { to: '/app/admin/system', label: 'System health', icon: Activity },
  ],
}

export const ALL_NAV_ITEMS = [...NAV, PLATFORM_NAV].flatMap((g) => g.items)
