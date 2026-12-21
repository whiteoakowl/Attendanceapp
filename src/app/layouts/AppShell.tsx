import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useMatches, useNavigate } from 'react-router'
import { Check, ChevronsUpDown, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, UserRound, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { publicLogoUrl } from '@/lib/supabase'
import { IconButton, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Tooltip, Badge } from '@/design-system'
import { NAV, PLATFORM_NAV, type NavGroup } from '../nav'
import { signOut, useMyContext } from '../auth'
import { hasRole, useOrg } from '../org'
import { BillingBanner } from '@/features/billing/BillingBanner'
import { InstallAppButton, OfflineBanner, registerServiceWorker } from '@/pwa/pwa'

const COLLAPSE_KEY = 'rc.sidebarCollapsed'

export function AppShell() {
  // Routes with handle { fullBleed: true } (editors) get the whole content area without page padding.
  const fullBleed = useMatches().some((m) => (m.handle as { fullBleed?: boolean } | undefined)?.fullBleed)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  const { data: me } = useMyContext()
  const { current } = useOrg()

  // Close the mobile drawer when the route changes (state adjustment during render, no effect).
  const [lastPath, setLastPath] = useState(location.pathname)
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setMobileOpen(false)
  }
  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed])
  useEffect(registerServiceWorker, [])

  const groups: NavGroup[] = [
    ...(current ? NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.minRole || hasRole(current, i.minRole)) })).filter((g) => g.items.length) : []),
    ...(me?.is_platform_admin ? [PLATFORM_NAV] : []),
  ]

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* Mobile overlay */}
      {mobileOpen && <div className="fixed inset-0 z-40 bg-ink/30 lg:hidden" onClick={() => setMobileOpen(false)} />}

      <aside data-app-chrome
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-line bg-surface transition-[width,transform] duration-150 lg:static lg:translate-x-0',
          collapsed ? 'lg:w-14' : 'lg:w-60',
          mobileOpen ? 'w-64 translate-x-0' : 'w-64 -translate-x-full',
        )}
      >
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
          <OrgSwitcher collapsed={collapsed && !mobileOpen} />
          <IconButton label="Close menu" size="sm" className="ml-auto lg:hidden" icon={<X className="size-4" />} onClick={() => setMobileOpen(false)} />
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label="Main">
          {groups.map((g) => (
            <div key={g.label} className="mb-3">
              {!(collapsed && !mobileOpen) ? (
                <p className="px-2 pt-1 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">{g.label}</p>
              ) : (
                <div className="mx-2 my-2 h-px bg-line" />
              )}
              <ul className="flex flex-col gap-px">
                {g.items.map((item) => (
                  <li key={item.to}>
                    <Tooltip content={item.label} disabled={!collapsed || mobileOpen}>
                      <NavLink
                        to={item.to}
                        end={item.to === '/app' || item.to === '/app/members' || item.to === '/app/kiosk' || item.to === '/app/reports'}
                        className={({ isActive }) =>
                          cn(
                            'group flex h-8 items-center gap-2.5 rounded-control px-2 text-sm font-medium transition-colors',
                            isActive ? 'bg-accent-soft text-accent-ink' : 'text-ink-2 hover:bg-subtle hover:text-ink',
                            collapsed && !mobileOpen && 'justify-center px-0',
                          )
                        }
                      >
                        <item.icon className="size-4 shrink-0 opacity-80" />
                        {!(collapsed && !mobileOpen) && (
                          <>
                            <span className="truncate">{item.label}</span>
                            {item.phase > 1 && <span className="ml-auto text-[10px] font-medium text-faint">Soon</span>}
                          </>
                        )}
                      </NavLink>
                    </Tooltip>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="hidden shrink-0 border-t border-line p-2 lg:block">
          <IconButton
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            size="sm"
            icon={collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            onClick={() => setCollapsed((c) => !c)}
            className={cn(!collapsed && 'ml-auto flex')}
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header data-app-chrome className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 lg:px-4">
          <IconButton label="Open menu" className="lg:hidden" icon={<MenuIcon className="size-4" />} onClick={() => setMobileOpen(true)} />
          <div className="min-w-0 flex-1" />
          <InstallAppButton className="hidden sm:inline-flex" />
          <UserMenu />
        </header>
        <OfflineBanner />
        <BillingBanner />
        {fullBleed ? <main className="min-h-0 flex-1 overflow-hidden"><Outlet /></main> : (
          <main className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1600px] px-3 py-4 sm:px-4 lg:px-6">
              <Outlet />
            </div>
          </main>
        )}
      </div>
    </div>
  )
}

function OrgAvatar({ name, logo, size = 28 }: { name: string; logo?: string | null; size?: number }) {
  const url = publicLogoUrl(logo)
  return url ? (
    <img src={url} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-control border border-line object-contain" />
  ) : (
    <span style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-control bg-accent text-xs font-semibold text-white">
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

function OrgSwitcher({ collapsed }: { collapsed: boolean }) {
  const { current, memberships, switchOrg } = useOrg()
  if (!current) {
    return (
      <div className="flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-control bg-accent text-white"><Check className="size-4" /></span>
        {!collapsed && <span className="text-sm font-semibold">Rollcall</span>}
      </div>
    )
  }
  const trigger = (
    <button className={cn('flex min-w-0 items-center gap-2 rounded-control p-1 text-left hover:bg-subtle', !collapsed && 'flex-1')}>
      <OrgAvatar name={current.organization.name} logo={current.organization.logo_path} />
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{current.organization.name}</span>
          {memberships.length > 1 && <ChevronsUpDown className="size-3.5 shrink-0 text-faint" />}
        </>
      )}
    </button>
  )
  if (memberships.length < 2) return <div className={cn('flex min-w-0', !collapsed && 'flex-1')}>{trigger}</div>
  return (
    <Menu>
      <MenuTrigger asChild>{trigger}</MenuTrigger>
      <MenuContent align="start" className="w-60">
        <MenuLabel>Organizations</MenuLabel>
        {memberships.map((m) => (
          <MenuItem key={m.organization.id} onSelect={() => switchOrg(m.organization.id)} icon={m.organization.id === current.organization.id ? <Check /> : <span />}>
            <span className="truncate">{m.organization.name}</span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

function UserMenu() {
  const navigate = useNavigate()
  const { data: me } = useMyContext()
  const { current } = useOrg()
  const name = me?.profile?.full_name || me?.profile?.email || 'Account'
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  return (
    <Menu>
      <MenuTrigger asChild>
        <button className="flex items-center gap-2 rounded-control py-1 pr-2 pl-1 hover:bg-subtle" aria-label="Account menu">
          <span className="flex size-7 items-center justify-center rounded-full bg-subtle text-xs font-semibold text-ink-2">{initials}</span>
          <span className="hidden max-w-40 truncate text-sm font-medium text-ink-2 sm:block">{name}</span>
        </button>
      </MenuTrigger>
      <MenuContent className="w-60">
        <div className="px-2 py-1.5">
          <p className="truncate text-sm font-medium text-ink">{me?.profile?.full_name || '—'}</p>
          <p className="truncate text-xs text-muted">{me?.profile?.email}</p>
          {current && <Badge className="mt-1.5" tone="accent">{current.role}</Badge>}
        </div>
        <MenuSeparator />
        <MenuItem icon={<UserRound />} onSelect={() => navigate('/app/profile')}>Your profile</MenuItem>
        <MenuItem icon={<LogOut />} onSelect={() => void signOut()}>Sign out</MenuItem>
      </MenuContent>
    </Menu>
  )
}
