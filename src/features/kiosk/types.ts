/** Kiosk look and behavior. `theme` and `content` are free-form JSON in the database; defaults fill gaps. */
export type KioskLayout = 'centered' | 'split' | 'minimal'
export type KioskMode = 'in' | 'out' | 'choose'
export type KioskInput = 'keypad' | 'camera' | 'scanner'
export type NameFormat = 'first' | 'first_last_initial' | 'full'

export interface KioskTheme {
  primary: string
  background: string
  surface: string
  text: string
  /** Rounded (soft) or square (crisp) corners. */
  corners: 'soft' | 'crisp'
  /** Base text scale (1 = default). */
  scale: number
}

export interface KioskContent {
  title: string
  subtitle: string
  prompt: string
  in_label: string
  out_label: string
  success_in: string
  success_out: string
  show_logo: boolean
  show_clock: boolean
  footer: string
}

export interface KioskSettings {
  name: string
  template: string
  layout: KioskLayout
  mode: KioskMode
  class_id: string | null
  inputs: KioskInput[]
  name_format: NameFormat
  idle_seconds: number
  result_seconds: number
  sound: boolean
  is_active: boolean
  theme: KioskTheme
  content: KioskContent
}

export interface KioskRow extends KioskSettings {
  id: string
  organization_id: string
  has_exit_pin: boolean
  updated_at: string
}

/** What a paired device receives (kiosk_device_config). */
export interface DeviceKiosk {
  device_name: string
  kiosk_id: string
  name: string
  template: string
  layout: KioskLayout
  mode: KioskMode
  class_name: string | null
  inputs: KioskInput[]
  name_format: NameFormat
  idle_seconds: number
  result_seconds: number
  sound: boolean
  theme: Partial<KioskTheme>
  content: Partial<KioskContent>
  has_exit_pin: boolean
  organization_name: string
  logo_path: string | null
  timezone: string
  unavailable: 'organization' | 'kiosk' | null
}

export type ScanOutcome =
  | 'checked_in' | 'checked_out' | 'already_checked_in' | 'already_checked_out' | 'not_checked_in'
  | 'not_found' | 'inactive' | 'not_enrolled' | 'unpaired' | 'unavailable' | 'queued' | 'error'

export interface ScanResult {
  result: ScanOutcome
  message: string
  name?: string
  status?: string
  time?: string
  replayed?: boolean
}

export const DEFAULT_THEME: KioskTheme = {
  primary: '#4f46e5', background: '#f5f6fb', surface: '#ffffff', text: '#0f172a', corners: 'soft', scale: 1,
}
export const DEFAULT_CONTENT: KioskContent = {
  title: 'Welcome!',
  subtitle: 'Check in for today',
  prompt: 'Scan your badge or type your ID',
  in_label: 'Check in',
  out_label: 'Check out',
  success_in: 'You’re checked in, {{name}}!',
  success_out: 'See you next time, {{name}}!',
  show_logo: true,
  show_clock: true,
  footer: 'Need help? Ask a staff member.',
}

export const withDefaults = (theme: Partial<KioskTheme> | null | undefined, content: Partial<KioskContent> | null | undefined) => ({
  theme: { ...DEFAULT_THEME, ...(theme ?? {}) },
  content: { ...DEFAULT_CONTENT, ...(content ?? {}) },
})

export interface KioskTemplate {
  key: string
  name: string
  description: string
  settings: Omit<KioskSettings, 'name' | 'class_id' | 'is_active' | 'template'>
}

const base = { name_format: 'first_last_initial' as const, idle_seconds: 30, result_seconds: 4, sound: true }

export const KIOSK_TEMPLATES: KioskTemplate[] = [
  {
    key: 'front-desk', name: 'Front desk', description: 'Keypad and scanner, check in only. Good for a lobby tablet.',
    settings: { ...base, layout: 'centered', mode: 'in', inputs: ['keypad', 'scanner'], theme: DEFAULT_THEME, content: DEFAULT_CONTENT },
  },
  {
    key: 'in-and-out', name: 'Check in & out', description: 'Members pick check in or check out first. Split layout with branding.',
    settings: {
      ...base, layout: 'split', mode: 'choose', inputs: ['keypad', 'camera', 'scanner'],
      theme: { ...DEFAULT_THEME, primary: '#0f766e', background: '#effaf8' },
      content: { ...DEFAULT_CONTENT, title: 'Hello!', subtitle: 'Arriving or leaving?', prompt: 'Scan or type your ID' },
    },
  },
  {
    key: 'pickup', name: 'Pickup / dismissal', description: 'Check out only, with full names so staff can confirm.',
    settings: {
      ...base, layout: 'split', mode: 'out', inputs: ['keypad', 'scanner'], name_format: 'full',
      theme: { ...DEFAULT_THEME, primary: '#b45309', background: '#fff8eb' },
      content: { ...DEFAULT_CONTENT, title: 'Pickup', subtitle: 'Check out at the end of the day', prompt: 'Scan the badge or type the ID' },
    },
  },
  {
    key: 'scanner-station', name: 'Scanner station', description: 'No touch needed: a big prompt for a USB/Bluetooth or camera scanner.',
    settings: {
      ...base, layout: 'minimal', mode: 'in', inputs: ['scanner', 'camera'], result_seconds: 3,
      theme: { ...DEFAULT_THEME, primary: '#22d3ee', background: '#0b1220', surface: '#111a2e', text: '#e2e8f0' },
      content: { ...DEFAULT_CONTENT, title: 'Scan to check in', subtitle: '', prompt: 'Hold your badge up to the scanner', show_clock: true },
    },
  },
]

export const fillName = (template: string, name?: string) => template.replaceAll('{{name}}', name ?? '').replace(/\s+([!.,])/g, '$1').trim()

export const OUTCOME_TONE: Record<ScanOutcome, 'success' | 'warning' | 'error' | 'info'> = {
  checked_in: 'success', checked_out: 'success',
  already_checked_in: 'warning', already_checked_out: 'warning', not_checked_in: 'warning',
  not_found: 'error', inactive: 'error', not_enrolled: 'error', unpaired: 'error', unavailable: 'error', error: 'error',
  queued: 'info',
}
