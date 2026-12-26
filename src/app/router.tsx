import { createBrowserRouter, Navigate, Outlet } from 'react-router'
import { AppShell } from './layouts/AppShell'
import { AppGate, RequirePlatformAdmin, RequireRole, RequireSession } from './guards'
import { NotFoundPage } from './NotFoundPage'
import { RouteError } from './RouteError'

// Every screen is code-split so the first load only carries the shell and auth client.
const lazy = (load: () => Promise<{ Component: React.ComponentType }>) => ({ lazy: load })
const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ Component: m[name] })))

export const router = createBrowserRouter([{ errorElement: <RouteError />, children: [
  { path: '/', ...page(() => import('@/features/marketing/HomePage'), 'HomePage') },
  { path: '/login', ...page(() => import('@/features/auth/LoginPage'), 'LoginPage') },
  { path: '/mfa', ...page(() => import('@/features/auth/mfa'), 'MfaVerifyPage') },
  { path: '/register', ...page(() => import('@/features/auth/RegisterPage'), 'RegisterPage') },
  { path: '/check-email', ...page(() => import('@/features/auth/CheckEmailPage'), 'CheckEmailPage') },
  { path: '/auth/callback', ...page(() => import('@/features/auth/AuthCallbackPage'), 'AuthCallbackPage') },
  { path: '/forgot-password', ...page(() => import('@/features/auth/ForgotPasswordPage'), 'ForgotPasswordPage') },
  { path: '/reset-password', ...page(() => import('@/features/auth/ResetPasswordPage'), 'ResetPasswordPage') },
  { path: '/absence/:slug', ...page(() => import('@/features/absences/PublicAbsencePage'), 'PublicAbsencePage') },
  { path: '/kiosk', ...page(() => import('@/features/kiosk/KioskRuntimePage'), 'KioskRuntimePage') },
  { path: '/invite/:token', ...page(() => import('@/features/onboarding/AcceptInvitePage'), 'AcceptInvitePage') },
  { path: '/terms', ...lazy(() => import('@/features/legal/LegalPage').then((m) => ({ Component: () => <m.LegalPage kind="terms" /> }))) },
  { path: '/privacy', ...lazy(() => import('@/features/legal/LegalPage').then((m) => ({ Component: () => <m.LegalPage kind="privacy" /> }))) },
  { path: '/onboarding', element: <RequireSession><Outlet /></RequireSession>, children: [{ index: true, ...page(() => import('@/features/onboarding/CompleteRegistrationPage'), 'CompleteRegistrationPage') }] },
  {
    path: '/app',
    element: <RequireSession><AppGate><AppShell /></AppGate></RequireSession>,
    children: [
      { index: true, ...page(() => import('@/features/dashboard/DashboardPage'), 'DashboardPage') },
      {
        path: 'attendance',
        children: [
          { index: true, element: <Navigate to="classes" replace /> },
          { path: 'classes', ...page(() => import('@/features/attendance/ClassAttendancePage'), 'ClassAttendancePage') },
          { path: 'overall', ...page(() => import('@/features/attendance/ClassAttendancePage'), 'OverallAttendancePage') },
          { path: 'history', ...page(() => import('@/features/attendance/HistoryPage'), 'HistoryPage') },
          { path: 'check-in', element: <RequireRole min="staff"><Outlet /></RequireRole>, children: [{ index: true, ...page(() => import('@/features/checkin/CheckInPage'), 'CheckInPage') }] },
        ],
      },
      {
        path: 'absences',
        children: [
          { index: true, element: <Navigate to="submissions" replace /> },
          { path: 'form', element: <RequireRole min="admin"><Outlet /></RequireRole>, children: [{ index: true, ...page(() => import('@/features/absences/AbsenceFormBuilderPage'), 'AbsenceFormBuilderPage') }] },
          { path: 'submissions', ...page(() => import('@/features/absences/AbsenceListPage'), 'AbsenceSubmissionsPage') },
          { path: 'log', ...page(() => import('@/features/absences/AbsenceListPage'), 'AbsenceLogPage') },
        ],
      },
      {
        path: 'design',
        children: [
          { index: true, element: <Navigate to="name-tags" replace /> },
          { path: 'name-tags', ...page(() => import('@/features/design/DesignsPage'), 'DesignsPage') },
          { path: 'name-tags/:id', handle: { fullBleed: true }, ...page(() => import('@/features/design/DesignerPage'), 'DesignerPage') },
          { path: 'templates', ...page(() => import('@/features/design/DesignsPage'), 'TemplatesPage') },
          { path: 'schedules', ...page(() => import('@/features/design/SchedulesPage'), 'SchedulesPage') },
          { path: 'print', element: <RequireRole min="staff"><Outlet /></RequireRole>, children: [{ index: true, ...page(() => import('@/features/design/PrintPage'), 'PrintPage') }] },
        ],
      },
      {
        path: 'reports',
        children: [
          { index: true, ...page(() => import('@/features/reports/ReportsPage'), 'ReportsPage') },
          { path: 'exports', ...page(() => import('@/features/reports/ExportCenterPage'), 'ExportCenterPage') },
        ],
      },
      {
        path: 'kiosk',
        element: <RequireRole min="admin"><Outlet /></RequireRole>,
        children: [
          { index: true, ...page(() => import('@/features/kiosk/KioskDashboardPage'), 'KioskDashboardPage') },
          { path: 'designer', ...page(() => import('@/features/kiosk/KioskDesignerPage'), 'KioskDesignerIndexPage') },
          { path: 'designer/:id', ...page(() => import('@/features/kiosk/KioskDesignerPage'), 'KioskDesignerPage') },
          { path: 'settings', ...page(() => import('@/features/kiosk/KioskSettingsPage'), 'KioskSettingsPage') },
        ],
      },
      {
        path: 'members',
        children: [
          { index: true, ...page(() => import('@/features/members/MemberRosterPage'), 'MemberRosterPage') },
          { path: 'classes', ...page(() => import('@/features/members/ClassRostersPage'), 'ClassRostersPage') },
          { path: 'import', element: <RequireRole min="staff"><Outlet /></RequireRole>, children: [{ index: true, ...page(() => import('@/features/members/ImportPage'), 'ImportPage') }] },
        ],
      },
      { path: 'profile', ...page(() => import('@/features/settings/ProfilePage'), 'ProfilePage') },
      {
        path: 'settings',
        element: <RequireRole min="admin"><Outlet /></RequireRole>,
        children: [
          { path: 'organization', ...page(() => import('@/features/settings/OrganizationSettingsPage'), 'OrganizationSettingsPage') },
          { path: 'staff', ...page(() => import('@/features/settings/StaffPage'), 'StaffPage') },
          { path: 'billing', ...page(() => import('@/features/billing/BillingPage'), 'BillingPage') },
        ],
      },
      {
        path: 'admin',
        element: <RequirePlatformAdmin><Outlet /></RequirePlatformAdmin>,
        children: [
          { index: true, element: <Navigate to="organizations" replace /> },
          { path: 'organizations', ...page(() => import('@/features/admin/OrganizationsAdminPage'), 'OrganizationsAdminPage') },
          { path: 'plans', ...page(() => import('@/features/admin/PlansAdminPage'), 'PlansAdminPage') },
          { path: 'system', ...page(() => import('@/features/admin/SystemAdminPage'), 'SystemAdminPage') },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]}])
